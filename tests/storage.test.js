'use strict';
// Tests for src/storage.js against a fake chrome.storage.sync with the same quotas as Chrome.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers');

const QUOTA_BYTES = 102400;
const QUOTA_BYTES_PER_ITEM = 8192;
const MAX_ITEMS = 512;
const FREQS_31 = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500,
  3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const itemBytes = (k, v) => Buffer.byteLength(k) + Buffer.byteLength(JSON.stringify(v));
const plain = (v) => clone(v); // the vm's objects come from another realm

/** In-memory chrome.storage.sync. Like Chrome: per-item, total and item-count quotas; onChanged. */
function fakeChrome(initial = {}) {
  let data = new Map(Object.entries(clone(initial)));
  const listeners = [];
  const calls = { set: 0, remove: 0 };
  const failNext = { set: null };
  const emit = (changes) => {
    for (const l of listeners) l(clone(changes), 'sync');
  };
  const sync = {
    async get(keys) {
      const out = {};
      for (const k of keys == null ? [...data.keys()] : [].concat(keys)) if (data.has(k)) out[k] = clone(data.get(k));
      return out;
    },
    async set(items) {
      calls.set++;
      if (failNext.set) {
        const e = failNext.set;
        failNext.set = null;
        throw e;
      }
      items = clone(items);
      const next = new Map(data);
      for (const [k, v] of Object.entries(items)) {
        if (itemBytes(k, v) > QUOTA_BYTES_PER_ITEM) throw new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
        next.set(k, v);
      }
      if (next.size > MAX_ITEMS) throw new Error('MAX_ITEMS quota exceeded');
      if ([...next].reduce((s, [k, v]) => s + itemBytes(k, v), 0) > QUOTA_BYTES) {
        throw new Error('QUOTA_BYTES quota exceeded');
      }
      const changes = {};
      for (const [k, v] of Object.entries(items)) changes[k] = { oldValue: data.get(k), newValue: v };
      data = next;
      emit(changes);
    },
    async remove(keys) {
      calls.remove++;
      const changes = {};
      for (const k of [].concat(keys)) {
        if (!data.has(k)) continue;
        changes[k] = { oldValue: data.get(k) };
        data.delete(k);
      }
      if (Object.keys(changes).length) emit(changes);
    },
  };
  const chrome = {
    runtime: { id: 'test' },
    storage: { sync, onChanged: { addListener: (l) => listeners.push(l) } },
  };
  return {
    chrome,
    calls,
    failNext,
    data: () => Object.fromEntries(data),
    bytes: () => [...data].reduce((s, [k, v]) => s + itemBytes(k, v), 0),
  };
}

/** A fresh instance of the modules (like a tab) on top of the given storage. */
function tab(fake, globals = {}) {
  return load(['bands.js', 'presets.js', 'storage.js'], { chrome: fake.chrome, setTimeout, clearTimeout, ...globals });
}

/** "Worst case" 31-band preset: 40-character name and gains with decimals. */
function bigPreset(P, i) {
  const name = `Preset ${String(i).padStart(3, '0')} `.padEnd(40, 'x');
  const gains = FREQS_31.map((_, j) => -11.5 + ((i * 7 + j * 3) % 47) * 0.5);
  return P.fromGains(name, FREQS_31, gains, -12.5);
}

const tick = () => new Promise((r) => setImmediate(r));

test('storage: one item per preset fits 100 31-band presets', async () => {
  const fake = fakeChrome();
  const { storage: S, presets: P } = tab(fake);
  const all = [];
  for (let i = 0; i < S.MAX_PRESETS; i++) {
    const p = bigPreset(P, i);
    all.push(p);
    await S.savePreset(p);
  }
  // The old format (all in one item) didn't fit even a quarter of them.
  assert.ok(itemBytes('userPresets', all.slice(0, 25)) > QUOTA_BYTES_PER_ITEM);
  // MAX_PRESETS leaves plenty of headroom within the 100 KB total.
  assert.ok(fake.bytes() < QUOTA_BYTES * 0.6, `uses ${fake.bytes()} bytes`);

  const state = await tab(fake).storage.load();
  assert.equal(state.userPresets.length, S.MAX_PRESETS);
  assert.deepEqual(
    plain(state.userPresets.map((p) => p.name)),
    all.map((p) => p.name).sort((a, b) => a.localeCompare(b)),
  );
  assert.deepEqual(plain(state.userPresets[0]), plain(S.sanitizePreset(all[0])));
});

test('storage: migrates legacy "userPresets" to one item per preset only once', async () => {
  const a = { name: 'Bajos', points: [[60, 6], [1000, 0]], preampDb: -6 };
  const b = { name: 'Agudos', points: [[8000, 4]], preampDb: -3 };
  const fake = fakeChrome({ mode: 31, presetName: 'u:Bajos', userPresets: [a, b] });
  const state = await tab(fake).storage.load();

  assert.deepEqual(plain(state.userPresets.map((p) => p.name)), ['Agudos', 'Bajos']);
  assert.equal(state.presetName, 'u:Bajos');
  assert.equal(state.mode, 31);
  const data = fake.data();
  assert.equal('userPresets' in data, false);
  assert.deepEqual(data['preset:Bajos'], a);
  assert.deepEqual(data['preset:Agudos'], b);

  const writes = { ...fake.calls };
  const again = await tab(fake).storage.load();
  assert.deepEqual(fake.calls, writes, 'the second load performs no writes');
  assert.deepEqual(plain(again.userPresets), plain(state.userPresets));
});

test('storage: an existing preset item from another device wins during migration', async () => {
  const viejo = { name: 'Voz', points: [[2000, 3]], preampDb: 0 };
  const nuevo = { name: 'Voz', points: [[2000, 6]], preampDb: -4 };
  const fake = fakeChrome({ userPresets: [viejo], 'preset:Voz': nuevo });
  const state = await tab(fake).storage.load();
  assert.deepEqual(plain(state.userPresets), [nuevo]);
  assert.deepEqual(fake.data()['preset:Voz'], nuevo);
  assert.equal('userPresets' in fake.data(), false);
});

test('storage: failed migration keeps presets readable and retries on the next load', async () => {
  const p = { name: 'Mío', points: [[100, 5]], preampDb: -5 };
  const fake = fakeChrome({ userPresets: [p] });
  fake.failNext.set = new Error('MAX_WRITE_OPERATIONS_PER_MINUTE quota exceeded');
  const warnings = [];
  const state = await tab(fake, { console: { warn: (...a) => warnings.push(a.join(' ')) } }).storage.load();
  assert.match(warnings.join('\n'), /could not migrate/);
  assert.deepEqual(plain(state.userPresets), [p]);
  assert.ok('userPresets' in fake.data());

  await tab(fake).storage.load();
  assert.equal('userPresets' in fake.data(), false);
  assert.deepEqual(fake.data()['preset:Mío'], p);
});

test('storage: savePreset rejects when storage.sync is full and isQuotaError recognizes the error', async () => {
  // Other data until only 200 bytes of the 100 KB are left free.
  const relleno = {};
  for (let i = 0; i < 12; i++) relleno[`x${i}`] = 'x'.repeat(8000);
  const used = Object.entries(relleno).reduce((s, [k, v]) => s + itemBytes(k, v), 0);
  relleno.y = 'y'.repeat(QUOTA_BYTES - 200 - used - itemBytes('y', ''));
  const fake = fakeChrome(relleno);
  assert.equal(fake.bytes(), QUOTA_BYTES - 200);
  const { storage: S, presets: P } = tab(fake);
  const p = bigPreset(P, 1);
  await assert.rejects(S.savePreset(p), (e) => S.isQuotaError(e));
  assert.equal(`preset:${p.name}` in fake.data(), false);

  assert.equal(S.isQuotaError(new Error('QUOTA_BYTES_PER_ITEM quota exceeded')), true);
  assert.equal(S.isQuotaError(new Error('MAX_ITEMS quota exceeded')), true);
  assert.equal(S.isQuotaError(new Error('MAX_WRITE_OPERATIONS_PER_MINUTE quota exceeded')), false);
  assert.equal(S.isQuotaError(undefined), false);
  await assert.rejects(S.savePreset({ name: '', points: [] }), /invalid preset/);
});

test('storage: deletePreset removes only the selected item', async () => {
  const fake = fakeChrome({
    'preset:A': { name: 'A', points: [[100, 1]], preampDb: 0 },
    'preset:B': { name: 'B', points: [[100, 2]], preampDb: 0 },
    mode: 10,
  });
  const { storage: S } = tab(fake);
  await S.deletePreset('A');
  assert.deepEqual(Object.keys(fake.data()).sort(), ['mode', 'preset:B']);
});

test('storage: onRemoteChange receives presets saved in other tabs and ignores local writes', async () => {
  const fake = fakeChrome();
  const A = tab(fake);
  const B = tab(fake);
  let stateB = await B.storage.load();
  const seenA = [];
  const seenB = [];
  A.storage.onRemoteChange((p) => seenA.push(p));
  B.storage.onRemoteChange((p) => {
    seenB.push(p);
    stateB = B.storage.applyRemote(stateB, p);
  });

  const p = A.presets.fromGains('Fiesta', [100, 1000], [6, -2], -6);
  await A.storage.savePreset(p);
  await tick();
  assert.equal(seenA.length, 0, 'the tab that saved the preset ignores its own update');
  assert.deepEqual(plain(stateB.userPresets.map((x) => x.name)), ['Fiesta']);
  assert.deepEqual(plain(stateB.userPresets[0].points), [[100, 6], [1000, -2]]);

  A.storage.save({ presetName: 'u:Fiesta', gains: new Array(10).fill(1) });
  A.storage.flush();
  await tick();
  assert.equal(stateB.presetName, 'u:Fiesta');
  assert.equal(stateB.gains[0], 1);
  assert.equal(stateB.userPresets.length, 1, 'changing settings leaves presets alone');

  await A.storage.deletePreset('Fiesta');
  await tick();
  assert.equal(stateB.userPresets.length, 0);
  assert.deepEqual(plain(seenB.at(-1)), { presetChanges: { Fiesta: null } });
});

test('storage: sanitizePreset and applyPresetChanges validate, sort, replace and delete presets', () => {
  const { storage: S } = tab(fakeChrome());
  assert.equal(S.sanitizePreset(null), null);
  assert.equal(S.sanitizePreset({ name: '', points: [[100, 1]] }), null);
  assert.equal(S.sanitizePreset({ name: 'x'.repeat(41), points: [[100, 1]] }), null);
  assert.equal(S.sanitizePreset({ name: 'sin puntos', points: [[NaN, 1], [100, 'a'], [-5, 2], 'x'] }), null);
  assert.deepEqual(plain(S.sanitizePreset({ name: 'ok', points: [[100, 40], [200, 1.26], [NaN, 0]], preampDb: -99 })), {
    name: 'ok',
    points: [[100, 12], [200, 1.5]],
    preampDb: -24,
  });

  const a = { name: 'b', points: [[100, 1]], preampDb: 0 };
  const b = { name: 'A', points: [[100, 2]], preampDb: 0 };
  let list = S.applyPresetChanges([], [a, b, null, { name: 'roto' }]);
  assert.deepEqual(plain(list.map((p) => p.name)), ['A', 'b']);
  list = S.applyPresetChanges(list, { b: { points: [[100, 5]], preampDb: -3 } }); // the name comes from the key
  assert.equal(list.find((p) => p.name === 'b').points[0][1], 5);
  list = S.applyPresetChanges(list, { A: null, noExiste: null });
  assert.deepEqual(plain(list.map((p) => p.name)), ['b']);
  assert.equal(S.applyPresetChanges(list, [{ name: 'b', points: 'mal' }]).length, 1, 'an array never deletes presets');
});

test('storage: sanitizeLayout keeps valid sizes and falls back on broken or out-of-range ones', () => {
  const { storage } = tab(fakeChrome());
  const { FH, DH, W_MIN } = storage.LAYOUT;
  assert.deepEqual(plain(storage.sanitizeLayout(undefined)), { w: null, fh: FH[1], dh: DH[1], compact: false });
  assert.deepEqual(plain(storage.sanitizeLayout({ w: 720.4, fh: 100, dh: 90, compact: true, open: true, x: 3 })), {
    w: 720,
    fh: 100,
    dh: 90,
    compact: true,
  });
  const out = plain(storage.sanitizeLayout({ w: 10, fh: 9999, dh: -5, compact: 'yes' }));
  assert.deepEqual(out, { w: W_MIN, fh: FH[2], dh: DH[0], compact: false });
  const junk = plain(storage.sanitizeLayout({ w: 'wide', fh: NaN, dh: null }));
  assert.deepEqual(junk, { w: null, fh: FH[1], dh: DH[1], compact: false });
});

test('storage: panelSettings docks new installs and leaves earlier users floating', () => {
  const { storage: S } = tab(fakeChrome());
  assert.deepEqual(plain(S.panelSettings({})), { open: false, dock: true }, 'nothing saved: new install');
  assert.deepEqual(plain(S.panelSettings(null)), { open: false, dock: true });
  const old = plain(S.panelSettings({ open: true, x: 10, y: 20, w: 700 }));
  assert.deepEqual(old, { open: true, x: 10, y: 20, w: 700, dock: false }, 'saved before docking existed');
  assert.equal(S.panelSettings({ open: false, dock: true }).dock, true, 'the choice is kept');
  assert.equal(S.panelSettings({ open: true, dock: false }).dock, false);
  assert.equal(S.panelSettings({ open: true, dock: 'yes' }).dock, false, 'broken value');
});

// ---------- export / import ----------

test('export/import: versioned presets survive a round trip', () => {
  const { storage: S, presets: P } = tab(fakeChrome());
  const list = [bigPreset(P, 2), { name: 'Bajos', points: [[60, 6], [1000, 0]], preampDb: -6 }];
  const text = S.exportPresets(list, new Date('2026-12-23T12:00:00Z'));
  const file = JSON.parse(text);
  assert.equal(file.format, S.EXPORT_FORMAT);
  assert.equal(file.version, 1);
  assert.equal(file.exported, '2026-12-23T12:00:00.000Z');
  assert.deepEqual(file.presets.map((p) => p.name), ['Bajos', list[0].name]); // sorted by name

  const back = S.parseImport(text);
  assert.equal(back.skipped, 0);
  assert.deepEqual(plain(back.presets), plain(S.applyPresetChanges([], list)));
});

test('import: accepts a plain list or chrome.storage.sync dump and skips invalid presets', () => {
  const { storage: S } = tab(fakeChrome());
  const good = { name: 'Voz', points: [[2500, 3]], preampDb: -3 };
  assert.deepEqual(plain(S.parseImport(JSON.stringify([good])).presets), [good]);

  // What a copy of chrome.storage.sync looks like: settings + one item per preset (+ the 1.0.0 list).
  const dump = {
    enabled: true,
    mode: 31,
    gains: new Array(31).fill(1),
    'preset:JBL 1000': { name: 'JBL 1000', points: [[20, 0], [50, 6]], preampDb: 2.5 },
    'preset:Otro nombre': { name: 'ignorado', points: [[100, 2]], preampDb: 0 }, // the key's name wins
    userPresets: [good],
  };
  const r = S.parseImport(JSON.stringify(dump));
  assert.deepEqual(plain(r.presets.map((p) => p.name)), ['JBL 1000', 'Otro nombre', 'Voz']);
  assert.equal(r.skipped, 0);

  const bad = [
    good,
    { name: 'x'.repeat(S.NAME_MAX + 1), points: [[100, 1]] }, // name too long
    { name: 'Sin puntos', points: [] },
    { name: 'Demasiados', points: Array.from({ length: S.MAX_POINTS + 1 }, (_, i) => [20 + i, 1]) },
    null,
    'texto',
  ];
  const r2 = S.parseImport(JSON.stringify({ format: S.EXPORT_FORMAT, version: 1, presets: bad }));
  assert.deepEqual(plain(r2.presets.map((p) => p.name)), ['Voz']);
  assert.equal(r2.skipped, 5);
  // Gains out of range are clamped, as with stored presets.
  assert.deepEqual(plain(S.parseImport('[{"name":"Fuerte","points":[[60,99]]}]').presets[0].points), [[60, 12]]);
});

test('import: rejects invalid JSON and oversized files', () => {
  const { storage: S } = tab(fakeChrome());
  assert.throws(() => S.parseImport('no es json'));
  assert.throws(() => S.parseImport(' '.repeat(S.IMPORT_MAX_BYTES + 1) + '[]'));
  assert.throws(() => S.parseImport(null));
  assert.deepEqual(plain(S.parseImport('{"algo": 1}')), { presets: [], skipped: 0 });
});

test('import: replacements use no extra slots and new presets stop at the limit', () => {
  const { storage: S, presets: P } = tab(fakeChrome());
  const current = Array.from({ length: S.MAX_PRESETS - 2 }, (_, i) => bigPreset(P, i));
  const incoming = [bigPreset(P, 0), bigPreset(P, 500), bigPreset(P, 501), bigPreset(P, 502)];
  const plan = S.planImport(current, incoming);
  assert.deepEqual(
    plain(plan.presets.map((p) => p.name)),
    [incoming[0].name, incoming[1].name, incoming[2].name], // the replacement + 2 new ones fit
  );
  assert.equal(plan.dropped, 1);
  assert.equal(S.planImport([], incoming).dropped, 0);
});

test('import: savePresets writes once and other tabs see the changes', async () => {
  const fake = fakeChrome({ 'preset:Viejo': { name: 'Viejo', points: [[60, 1]], preampDb: 0 } });
  const { storage: S, presets: P } = tab(fake);
  const other = tab(fake).storage;
  let state = await other.load();
  other.onRemoteChange((partial) => (state = other.applyRemote(state, partial)));

  const list = Array.from({ length: 30 }, (_, i) => bigPreset(P, i)).concat([
    { name: 'Viejo', points: [[60, 5]], preampDb: -5 },
  ]);
  await S.savePresets(list);
  assert.equal(fake.calls.set, 1);
  assert.equal(state.userPresets.length, 31);
  assert.deepEqual(plain(state.userPresets.find((p) => p.name === 'Viejo').points), [[60, 5]]);

  await assert.rejects(S.savePresets([{ name: '', points: [] }]), /invalid preset/);
  await S.savePresets([]); // nothing to write
  assert.equal(fake.calls.set, 1);

  fake.failNext.set = new Error('QUOTA_BYTES quota exceeded');
  await assert.rejects(S.savePresets([bigPreset(P, 99)]), (e) => S.isQuotaError(e));
});

/** In-memory chrome.storage.local on top of a fake chrome. */
function withLocal(fake, initial = {}) {
  const data = clone(initial);
  const local = {
    failGet: false,
    async get(key) {
      if (local.failGet) throw new Error('read failed');
      return key in data ? { [key]: clone(data[key]) } : {};
    },
    async set(items) {
      Object.assign(data, clone(items));
    },
  };
  fake.chrome.storage.local = local;
  return { local, data };
}

test('storage: savePanel keeps what another tab chose', async () => {
  const fake = fakeChrome();
  const { data } = withLocal(fake, { panel: { open: true, dock: false, x: 10, y: 20 } });
  const a = tab(fake).storage;
  const b = tab(fake).storage;
  await a.savePanel({ dock: true });
  await b.savePanel({ open: false });
  await b.savePanel({ w: 700 });
  assert.deepEqual(data.panel, { open: false, dock: true, x: 10, y: 20, w: 700 });
});

test('storage: savePanel applies quick changes in order, and records the default mode of a new install', async () => {
  const fake = fakeChrome();
  const { data } = withLocal(fake);
  const S = tab(fake).storage;
  await Promise.all([S.savePanel({ open: true }), S.savePanel({ x: 1, y: 2 }), S.savePanel({ x: 3, y: 4 })]);
  assert.deepEqual(data.panel, { open: true, dock: true, x: 3, y: 4 });
});

test('storage: savePanel writes nothing over settings it could not read, and works again later', async () => {
  const fake = fakeChrome();
  const { local, data } = withLocal(fake, { panel: { open: true, dock: true, x: 10, y: 20 } });
  const S = tab(fake).storage;
  local.failGet = true;
  await S.savePanel({ open: false });
  assert.deepEqual(data.panel, { open: true, dock: true, x: 10, y: 20 });
  local.failGet = false;
  await S.savePanel({ open: false });
  assert.deepEqual(data.panel, { open: false, dock: true, x: 10, y: 20 });
});
