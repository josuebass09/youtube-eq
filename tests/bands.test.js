'use strict';
// Tests for the pure logic (no Chrome). Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(...files) {
  const ctx = vm.createContext({ console });
  for (const f of files) {
    const file = path.join(__dirname, '..', 'src', f);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  return ctx.YTEQ;
}

const { bands: B, presets: P, storage: S } = load('bands.js', 'presets.js', 'storage.js');
const arr = (a) => Array.from(a); // the vm's arrays come from another realm
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≉ ${b} (±${eps})`);

test('modes: band count and ascending frequencies', () => {
  assert.deepEqual(arr(B.MODE_LIST), [8, 10, 15, 31]);
  for (const n of B.MODE_LIST) {
    const m = B.getMode(n);
    assert.equal(m.count, n);
    assert.equal(m.freqs.length, n);
    for (let i = 1; i < n; i++) assert.ok(m.freqs[i] > m.freqs[i - 1], `mode ${n} is out of order at index ${i}`);
  }
  const m31 = B.getMode(31);
  assert.equal(m31.freqs[0], 20);
  assert.equal(m31.freqs[30], 20000);
  assert.throws(() => B.getMode(12));
  assert.equal(B.isValidMode('10'), true);
  assert.equal(B.isValidMode(9), false);
});

test('Q from bandwidth in octaves', () => {
  close(B.qForOctaves(1), 1.4142, 1e-3);
  close(B.qForOctaves(2 / 3), 2.145, 1e-3);
  close(B.qForOctaves(1 / 3), 4.318, 1e-3);
  close(B.getMode(10).q, 1.4142, 1e-3);
  close(B.getMode(31).q, 4.318, 1e-3);
});

test('clampGain / clampPreamp: range, 0.5 steps and no negative zero', () => {
  assert.equal(B.clampGain(13), 12);
  assert.equal(B.clampGain(-40), -12);
  assert.equal(B.clampGain(2.3), 2.5);
  assert.equal(B.clampGain(2.2), 2);
  assert.ok(Object.is(B.clampGain(-0.2), 0));
  assert.equal(B.clampGain('x'), 0);
  assert.equal(B.clampPreamp(-30), -24);
  assert.equal(B.clampPreamp(10), 6);
});

test('remap: identical frequencies preserve gains', () => {
  const f = B.getMode(15).freqs;
  const g = arr(f).map((_, i) => (i % 5) - 2);
  assert.deepEqual(arr(B.remap(f, g, f)), g);
});

test('remap: clamps at the endpoints', () => {
  assert.deepEqual(arr(B.remap([100, 1000], [3, -2], [20, 50, 5000, 20000])), [3, 3, -2, -2]);
});

test('remap: interpolates on a logarithmic scale', () => {
  close(B.remap([100, 400], [0, 6], [200])[0], 3, 1e-9);
  close(B.remap([100, 400], [0, 6], [141.42])[0], 1.5, 1e-3);
});

test('remap: a single point gives a constant curve', () => {
  assert.deepEqual(arr(B.remap([1000], [4], [20, 1000, 20000])), [4, 4, 4]);
});

test('remap 10 → 31 → 10 preserves the curve shape', () => {
  const g = [6, 4.5, 2, 0, -1.5, -3, 0, 2.5, 4, 6];
  const back = B.remapGains(31, B.remapGains(10, g, 31), 10);
  assert.equal(back.length, 10);
  back.forEach((v, i) => close(v, g[i], 0.5, `band ${i}`));
});

test('remap 31 → 8 preserves the sign of a smooth curve', () => {
  const f31 = B.getMode(31).freqs;
  const g31 = f31.map((f) => (f < 300 ? 6 : f > 3000 ? -6 : 0));
  const g8 = B.remapGains(31, g31, 8);
  assert.ok(g8[0] > 0 && g8[1] > 0, 'positive bass gain');
  assert.ok(g8[6] < 0 && g8[7] < 0, 'negative treble gain');
});

test('peaking response: exact gain at f0 and about 0 dB far away', () => {
  for (const g of [-12, -6, 6, 12]) close(B.peakingResponseDb(1000, 1000, g, 1.414, 48000), g, 1e-6, `g=${g}`);
  close(B.peakingResponseDb(16000, 1000, 12, 4.318, 48000), 0, 0.3);
  close(B.peakingResponseDb(30, 1000, 12, 4.318, 44100), 0, 0.3);
  assert.equal(B.peakingResponseDb(500, 1000, 0, 1.4, 48000), 0);
  assert.equal(B.peakingResponseDb(500, 30000, 6, 1.4, 48000), 0, 'f0 above Nyquist has no effect');
});

test('curveDb: sums the band responses and offset', () => {
  const c = B.curveDb([1000], [1000], [6], 1.414, 48000, -3);
  close(c[0], 3, 1e-4);
  const flat = B.curveDb(B.logspace(20, 20000, 50), [100, 1000], [0, 0], 1.414, 48000, -2);
  for (const v of flat) close(v, -2, 1e-9);
});

test('band types: low shelf first in 8/10/15, all peaking in 31', () => {
  for (const n of [8, 10, 15]) {
    const t = arr(B.getMode(n).types);
    assert.equal(t.length, n);
    assert.equal(t[0], 'lowshelf', `mode ${n}`);
    assert.ok(t.slice(1).every((x) => x === 'peaking'), `mode ${n}`);
  }
  assert.ok(arr(B.getMode(31).types).every((x) => x === 'peaking'));
});

test('low-shelf response: full gain at low frequencies, half at f0 and about 0 dB at high frequencies', () => {
  for (const g of [-12, 6, 12]) {
    close(B.lowshelfResponseDb(2, 31.5, g, 48000), g, 0.05, `DC g=${g}`);
    close(B.lowshelfResponseDb(31.5, 31.5, g, 48000), g / 2, 1e-3, `f0 g=${g}`);
    close(B.lowshelfResponseDb(1000, 31.5, g, 48000), 0, 0.05, `1k g=${g}`);
  }
  assert.equal(B.lowshelfResponseDb(20, 31.5, 0, 48000), 0);
  assert.equal(B.bandResponseDb('lowshelf', 2, 31.5, 6, 1, 48000), B.lowshelfResponseDb(2, 31.5, 6, 48000));
  assert.equal(B.bandResponseDb('peaking', 900, 1000, 6, 1.4, 48000), B.peakingResponseDb(900, 1000, 6, 1.4, 48000));
});

test('20 Hz: boosting the lowest band by 12 dB reaches 20 Hz in every mode', () => {
  for (const n of B.MODE_LIST) {
    const m = B.getMode(n);
    const g = m.freqs.map((_, i) => (i === 0 ? 12 : 0));
    const at20 = B.curveDb([20], m.freqs, g, m.q, 48000, 0, m.types)[0];
    // With peaking (before the low-shelf), modes 8/10/15 only reached 4.5–6.2 dB at 20 Hz.
    assert.ok(at20 >= 8, `mode ${n}: ${at20.toFixed(1)} dB at 20 Hz`);
    if (n === 31) close(at20, 12, 1e-3, 'exact gain in 31-band mode');
  }
});

test('logspace: endpoints and geometric progression', () => {
  const f = B.logspace(20, 20000, 4);
  close(f[0], 20, 1e-3);
  close(f[1], 200, 1e-2);
  close(f[3], 20000, 1e-1);
});

test('frequency and dB formatting', () => {
  assert.equal(B.formatFreq(31.5), '31.5');
  assert.equal(B.formatFreq(500), '500');
  assert.equal(B.formatFreq(1000), '1k');
  assert.equal(B.formatFreq(1250), '1.25k');
  assert.equal(B.formatFreq(3150), '3.15k');
  assert.equal(B.formatFreq(12500), '12.5k');
  assert.equal(B.formatDb(0), '0');
  assert.equal(B.formatDb(-0), '0');
  assert.equal(B.formatDb(3.5), '+3.5');
  assert.equal(B.formatDb(6), '+6');
  assert.equal(B.formatDb(-12), '-12');
});

test('built-in presets are valid in every mode', () => {
  for (const p of P.BUILTIN) {
    for (const n of B.MODE_LIST) {
      const g = P.toGains(p.points, B.getMode(n).freqs);
      assert.equal(g.length, n);
      for (const v of g) assert.ok(Number.isFinite(v) && v >= B.GAIN_MIN && v <= B.GAIN_MAX, `${p.name}/${n}: ${v}`);
    }
  }
  assert.deepEqual(arr(P.toGains(P.find('b:Flat').points, B.getMode(31).freqs)), new Array(31).fill(0));
});

test('presets: finds built-in and user presets by ID', () => {
  const mine = [P.fromGains('Mío', [100, 1000], [3, -1], -3)];
  assert.equal(P.find('b:Bass Boost').name, 'Bass Boost');
  assert.equal(P.find('u:Mío', mine).preampDb, -3);
  assert.equal(P.find('u:Nada', mine), null);
  assert.equal(P.find('', mine), null);
  assert.equal(P.find(undefined), null);
});

test('storage.sanitize: corrects invalid data', () => {
  const d = S.sanitize({});
  assert.equal(d.mode, 10);
  assert.equal(d.gains.length, 10);
  assert.equal(d.enabled, true);
  const bad = S.sanitize({ mode: 12, gains: [1, 2], preampDb: -99, enabled: false, userPresets: [null, { name: 'x' }] });
  assert.equal(bad.mode, 10);
  assert.deepEqual(arr(bad.gains), new Array(10).fill(0));
  assert.equal(bad.preampDb, -24);
  assert.equal(bad.enabled, false);
  assert.equal(bad.userPresets.length, 0);
  const ok = S.sanitize({ mode: 31, gains: new Array(31).fill(20) });
  assert.equal(ok.mode, 31);
  assert.ok(ok.gains.every((v) => v === 12));
});

test('clampBoost: 0 to +12 dB in 0.5 steps, never negative', () => {
  assert.equal(B.clampBoost(-3), 0);
  assert.equal(B.clampBoost(20), 12);
  assert.equal(B.clampBoost(3.3), 3.5);
  assert.equal(B.clampBoost(undefined), 0);
});

test('storage.sanitizeDevice: validates per-device gain', () => {
  assert.deepEqual({ ...S.sanitizeDevice(undefined) }, { boostDb: 0 });
  assert.deepEqual({ ...S.sanitizeDevice({ boostDb: 6, _w: 'x' }) }, { boostDb: 6 });
  assert.deepEqual({ ...S.sanitizeDevice({ boostDb: 99 }) }, { boostDb: 12 });
});

test('pitch: clampPitch limits whole semitones to the range -12 to +12', () => {
  assert.equal(B.clampPitch(3), 3);
  assert.equal(B.clampPitch(-1.4), -1);
  assert.equal(B.clampPitch(40), 12);
  assert.equal(B.clampPitch(-40), -12);
  assert.ok(Object.is(B.clampPitch(-0.2), 0));
  assert.equal(B.clampPitch('x'), 0);
});

test('pitch: pitchRatio', () => {
  close(B.pitchRatio(12), 2, 1e-12);
  close(B.pitchRatio(-12), 0.5, 1e-12);
  close(B.pitchRatio(7), 1.4983, 1e-4);
  // describePitch (translated text) is tested in i18n.test.js.
});

test('formatFreqUnit: frequencies with their unit, for tooltips and screen readers', () => {
  assert.equal(B.formatFreqUnit(31.5), '31.5 Hz');
  assert.equal(B.formatFreqUnit(500), '500 Hz');
  assert.equal(B.formatFreqUnit(1000), '1 kHz');
  assert.equal(B.formatFreqUnit(1250), '1.25 kHz');
  assert.equal(B.formatFreqUnit(12500), '12.5 kHz');
});
