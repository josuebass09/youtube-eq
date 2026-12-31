/*
 * Persistence:
 * - chrome.storage.sync: curve, mode, presets… (follow you across computers with Chrome Sync).
 *   Each user preset has its own item ("preset:<name>"): storage.sync limits each item to 8 KB
 *   and the total to 100 KB, so a single list of all presets used to fill up at about 20 presets.
 * - chrome.storage.local: settings specific to THIS computer: output gain, panel position and size.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  const SYNC_KEYS = ['enabled', 'mode', 'gains', 'preampDb', 'limiter', 'presetName', 'theme'];
  // Panel themes (styles/theme-*.css); the first one is the default. The options page lists the same.
  const THEMES = ['console', 'holo', 'deck'];
  const PRESET_PREFIX = 'preset:';
  const LEGACY_PRESETS_KEY = 'userPresets'; // up to 1.0.0: all presets in one item
  const MAX_PRESETS = 100; // ~50 KB with 31 bands and long names: always fits within 100 KB
  const NAME_MAX = 40;
  const MAX_POINTS = 64; // presets saved here have up to 31; more would not fit the 8 KB per item
  const EXPORT_FORMAT = 'youtube-eq-presets';
  const EXPORT_VERSION = 1;
  const IMPORT_MAX_BYTES = 1024 * 1024; // 100 presets of 31 bands take about 60 KB
  const WRITER = Math.random().toString(36).slice(2);
  const DEBOUNCE_MS = 600; // storage.sync limits writes per minute
  const DEVICE_KEY = 'device';
  const DEVICE_DEBOUNCE_MS = 300;

  let pending = {};
  let timer = null;
  let devPending = null;
  let devTimer = null;

  function defaults() {
    return {
      enabled: true,
      mode: 10,
      gains: new Array(10).fill(0),
      preampDb: 0,
      limiter: true,
      presetName: 'b:Flat',
      theme: THEMES[0],
      userPresets: [],
    };
  }

  function sanitize(raw) {
    const s = Object.assign(defaults(), raw || {});
    const out = {};
    out.mode = B.isValidMode(s.mode) ? Number(s.mode) : 10;
    out.gains =
      Array.isArray(s.gains) && s.gains.length === out.mode
        ? s.gains.map(B.clampGain)
        : new Array(out.mode).fill(0);
    out.preampDb = B.clampPreamp(s.preampDb);
    out.enabled = s.enabled !== false;
    out.limiter = s.limiter !== false;
    out.presetName = typeof s.presetName === 'string' ? s.presetName : '';
    out.theme = THEMES.includes(s.theme) ? s.theme : THEMES[0];
    out.userPresets = applyPresetChanges([], Array.isArray(s.userPresets) ? s.userPresets : []);
    return out;
  }

  // ---------- user presets ----------

  const presetKey = (name) => PRESET_PREFIX + name;

  /** A valid preset ({ name, points: [[hz, dB], …], preampDb }) or null. Never trust stored data. */
  function sanitizePreset(p) {
    if (!p || typeof p.name !== 'string' || !p.name || p.name.length > NAME_MAX) return null;
    if (!Array.isArray(p.points) || p.points.length > MAX_POINTS) return null;
    const points = p.points
      .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && pt[0] > 0 && Number.isFinite(pt[1]))
      .map((pt) => [pt[0], B.clampGain(pt[1])]);
    if (!points.length) return null;
    return { name: p.name, points, preampDb: B.clampPreamp(p.preampDb) };
  }

  /**
   * New list (sorted by name) after applying changes. `changes` can be:
   * - an array of presets (added or replaced by name), or
   * - an object { name: preset | null } (null or undefined = delete it).
   */
  function applyPresetChanges(list, changes) {
    const byName = new Map();
    for (const p of list) byName.set(p.name, p);
    const entries = Array.isArray(changes)
      ? changes.map((p) => [p && p.name, p])
      : Object.keys(changes).map((name) => [name, changes[name] && Object.assign({}, changes[name], { name })]);
    for (const [name, value] of entries) {
      const p = sanitizePreset(value);
      if (p) byName.set(p.name, p);
      else if (!Array.isArray(changes)) byName.delete(name);
    }
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** State from everything in storage.sync: settings + one item per preset (+ legacy format). */
  function fromStorage(all) {
    all = all || {};
    const raw = {};
    for (const k of SYNC_KEYS) if (k in all) raw[k] = all[k];
    const legacy = Array.isArray(all[LEGACY_PRESETS_KEY]) ? all[LEGACY_PRESETS_KEY] : [];
    const items = {};
    for (const k of Object.keys(all)) if (k.startsWith(PRESET_PREFIX)) items[k.slice(PRESET_PREFIX.length)] = all[k];
    raw.userPresets = applyPresetChanges(applyPresetChanges([], legacy), items);
    return sanitize(raw);
  }

  /**
   * What to write to migrate from the legacy format (array in "userPresets") to one item per preset,
   * or null if there is nothing to migrate. If a preset already has its own item (migrated by another
   * computer), that item takes precedence.
   */
  function migration(all) {
    if (!all || !(LEGACY_PRESETS_KEY in all)) return null;
    const set = {};
    for (const p of applyPresetChanges([], Array.isArray(all[LEGACY_PRESETS_KEY]) ? all[LEGACY_PRESETS_KEY] : [])) {
      if (!(presetKey(p.name) in all)) set[presetKey(p.name)] = p;
    }
    return { set, remove: [LEGACY_PRESETS_KEY] };
  }

  const alive = () => !!(root.chrome && chrome.runtime && chrome.runtime.id);
  const stamp = () => ({ w: WRITER, t: Date.now() }); // ignore change events from our own writes

  async function load() {
    let all;
    try {
      all = (await chrome.storage.sync.get(null)) || {};
    } catch (e) {
      console.warn('[YouTube EQ] could not read the settings', e);
      return sanitize({});
    }
    const plan = migration(all);
    if (plan) {
      try {
        if (Object.keys(plan.set).length) await chrome.storage.sync.set(plan.set);
        await chrome.storage.sync.remove(plan.remove);
        all = Object.assign({}, all, plan.set);
        delete all[LEGACY_PRESETS_KEY];
      } catch (e) {
        // Presets are still read from the legacy format; retry migration on the next load.
        console.warn('[YouTube EQ] could not migrate the presets', e);
      }
    }
    return fromStorage(all);
  }

  /** Run a storage write and return a promise that rejects if Chrome did not save it. */
  function write(fn) {
    if (!alive()) return Promise.reject(new Error('extension context invalidated'));
    try {
      return Promise.resolve(fn());
    } catch (e) {
      return Promise.reject(e);
    }
  }

  /** Save (or replace) a preset in its own item without waiting for the debounce. */
  function savePreset(preset) {
    const p = sanitizePreset(preset);
    if (!p) return Promise.reject(new Error('invalid preset'));
    return write(() => chrome.storage.sync.set({ [presetKey(p.name)]: p, _rev: stamp() }));
  }

  function deletePreset(name) {
    return write(() => chrome.storage.sync.remove(presetKey(name)));
  }

  // ---------- export / import ----------

  /** Contents of an exported file: the user presets, readable and with a format version. */
  function exportPresets(list, date) {
    const data = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exported: (date || new Date()).toISOString(),
      presets: applyPresetChanges([], list || []),
    };
    return JSON.stringify(data, null, 2) + '\n';
  }

  /**
   * Presets in an imported file. It accepts an export ({ format, presets: [...] }), a bare array of
   * presets, or a chrome.storage.sync dump ({ "preset:<name>": preset, … }). Invalid presets are
   * skipped. A repeated name keeps the last one. Throws if the text is not JSON or is too big.
   * Returns { presets (sorted by name), skipped }.
   */
  function parseImport(text) {
    if (typeof text !== 'string' || text.length > IMPORT_MAX_BYTES) throw new Error('invalid file');
    const data = JSON.parse(text);
    let raw = [];
    if (Array.isArray(data)) raw = data;
    else if (data && typeof data === 'object') {
      if (Array.isArray(data.presets)) raw = data.presets;
      else {
        if (Array.isArray(data[LEGACY_PRESETS_KEY])) raw = raw.concat(data[LEGACY_PRESETS_KEY]);
        for (const k of Object.keys(data)) {
          const p = data[k];
          if (k.startsWith(PRESET_PREFIX) && p && typeof p === 'object') {
            raw.push(Object.assign({}, p, { name: k.slice(PRESET_PREFIX.length) }));
          }
        }
      }
    }
    const presets = applyPresetChanges([], raw);
    return { presets, skipped: raw.filter((p) => !sanitizePreset(p)).length };
  }

  /**
   * Which imported presets fit: one with the name of a saved preset replaces it, and new names go in
   * until there are MAX_PRESETS. Returns { presets, dropped }.
   */
  function planImport(current, incoming) {
    const names = new Set((current || []).map((p) => p.name));
    let room = MAX_PRESETS - names.size;
    const presets = [];
    let dropped = 0;
    for (const p of incoming) {
      if (names.has(p.name)) presets.push(p);
      else if (room > 0) {
        presets.push(p);
        room--;
      } else dropped++;
    }
    return { presets, dropped };
  }

  /** Save several presets (each in its own item) in a single write. */
  function savePresets(list) {
    const items = {};
    for (const preset of list) {
      const p = sanitizePreset(preset);
      if (!p) return Promise.reject(new Error('invalid preset'));
      items[presetKey(p.name)] = p;
    }
    if (!Object.keys(items).length) return Promise.resolve();
    items._rev = stamp();
    return write(() => chrome.storage.sync.set(items));
  }

  /** Is storage.sync full (rather than just hitting the writes-per-minute limit)? */
  function isQuotaError(e) {
    return /QUOTA_BYTES|MAX_ITEMS/.test(String(e && e.message));
  }

  function save(partial) {
    Object.assign(pending, partial);
    clearTimeout(timer);
    timer = setTimeout(flush, DEBOUNCE_MS);
  }

  function flush() {
    flushDevice();
    clearTimeout(timer);
    timer = null;
    const data = pending;
    pending = {};
    if (!Object.keys(data).length || !alive()) return;
    data._rev = stamp();
    try {
      chrome.storage.sync.set(data).catch(report);
    } catch (e) {
      report(e);
    }
  }

  function report(e) {
    console.warn('[YouTube EQ] could not save', e);
    if (api.onError) api.onError(e);
  }

  /**
   * Notify when another tab or computer changes the settings. `partial` contains the changed
   * settings and, if any preset changed, `presetChanges` = { name: preset | null }.
   */
  function onRemoteChange(cb) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      const rev = changes._rev && changes._rev.newValue;
      if (rev && rev.w === WRITER) return;
      const partial = {};
      for (const k of SYNC_KEYS) if (k in changes) partial[k] = changes[k].newValue;
      for (const k of Object.keys(changes)) {
        if (!k.startsWith(PRESET_PREFIX)) continue;
        partial.presetChanges = partial.presetChanges || {};
        partial.presetChanges[k.slice(PRESET_PREFIX.length)] = changes[k].newValue || null;
      }
      if (Object.keys(partial).length) cb(partial);
    });
  }

  /** New state after a remote change (see onRemoteChange). */
  function applyRemote(state, partial) {
    const next = Object.assign({}, state, partial);
    delete next.presetChanges;
    if (partial.presetChanges) next.userPresets = applyPresetChanges(state.userPresets, partial.presetChanges);
    return sanitize(next);
  }

  // ---------- settings for this computer ----------

  function sanitizeDevice(raw) {
    return { boostDb: B.clampBoost((raw || {}).boostDb) };
  }

  async function loadDevice() {
    try {
      const r = await chrome.storage.local.get(DEVICE_KEY);
      return sanitizeDevice(r[DEVICE_KEY]);
    } catch {
      return sanitizeDevice({});
    }
  }

  function saveDevice(device) {
    devPending = Object.assign({}, device);
    clearTimeout(devTimer);
    devTimer = setTimeout(flushDevice, DEVICE_DEBOUNCE_MS);
  }

  function flushDevice() {
    clearTimeout(devTimer);
    devTimer = null;
    if (!devPending || !alive()) return;
    const value = Object.assign({}, devPending, { _w: WRITER });
    devPending = null;
    try {
      chrome.storage.local.set({ [DEVICE_KEY]: value }).catch(report);
    } catch (e) {
      report(e);
    }
  }

  /** Notify when another tab on this computer changes the gain. */
  function onDeviceChange(cb) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[DEVICE_KEY]) return;
      const v = changes[DEVICE_KEY].newValue;
      if (v && v._w !== WRITER) cb(sanitizeDevice(v));
    });
  }

  /**
   * Panel size on this computer, chosen with the corner grip: w = panel width in px (null = the
   * default width), fh = fader height, dh = display height, compact = only the bar and the meter
   * bridge. Out-of-range or broken values fall back to the defaults.
   */
  const LAYOUT = { W_MIN: 460, W_MAX: 4000, FH: [84, 140, 240], DH: [64, 112, 180] };

  function sanitizeLayout(raw) {
    const r = raw || {};
    const num = (v, [lo, def, hi]) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def);
    return {
      w: Number.isFinite(r.w) ? Math.min(LAYOUT.W_MAX, Math.max(LAYOUT.W_MIN, Math.round(r.w))) : null,
      fh: num(r.fh, LAYOUT.FH),
      dh: num(r.dh, LAYOUT.DH),
      compact: r.compact === true,
    };
  }

  /**
   * The saved panel settings with their defaults. A new install starts docked to the page; whoever
   * already used the panel before docking existed (saved settings without `dock`) keeps it floating.
   */
  function panelSettings(saved) {
    const r = saved || {};
    return Object.assign({}, r, {
      open: r.open === true,
      dock: typeof r.dock === 'boolean' ? r.dock : !('open' in r),
    });
  }

  async function loadLocal(key, fallback) {
    try {
      const r = await chrome.storage.local.get(key);
      return Object.assign({}, fallback, r[key]);
    } catch {
      return Object.assign({}, fallback);
    }
  }

  let panelQueue = Promise.resolve();

  /**
   * Saves only the panel settings that changed, on top of what is stored now: each tab has its own
   * copy of them, and an old one must not undo what was chosen in another tab.
   */
  function savePanel(patch) {
    panelQueue = panelQueue
      .then(async () => {
        if (!alive()) return;
        const r = await chrome.storage.local.get('panel');
        await chrome.storage.local.set({ panel: Object.assign(panelSettings(r.panel), patch) });
      })
      .catch(() => {}); // could not read them, or the extension was reloaded: leave them as they are
    return panelQueue;
  }

  const api = {
    SYNC_KEYS,
    THEMES,
    PRESET_PREFIX,
    MAX_PRESETS,
    NAME_MAX,
    MAX_POINTS,
    EXPORT_FORMAT,
    IMPORT_MAX_BYTES,
    defaults,
    sanitize,
    sanitizePreset,
    applyPresetChanges,
    fromStorage,
    migration,
    load,
    save,
    flush,
    savePreset,
    deletePreset,
    exportPresets,
    parseImport,
    planImport,
    savePresets,
    isQuotaError,
    onRemoteChange,
    applyRemote,
    sanitizeDevice,
    loadDevice,
    saveDevice,
    onDeviceChange,
    LAYOUT,
    sanitizeLayout,
    panelSettings,
    loadLocal,
    savePanel,
    onError: null,
  };
  YTEQ.storage = api;
})(globalThis);
