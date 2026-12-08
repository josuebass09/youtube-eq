/*
 * Persistence:
 * - chrome.storage.sync: curve, mode, presets… (follow you across computers with Chrome Sync).
 * - chrome.storage.local: settings specific to THIS computer: output gain and panel position.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  const SYNC_KEYS = ['enabled', 'mode', 'gains', 'preampDb', 'limiter', 'presetName', 'userPresets'];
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
    out.userPresets = Array.isArray(s.userPresets)
      ? s.userPresets.filter((p) => p && typeof p.name === 'string' && Array.isArray(p.points))
      : [];
    return out;
  }

  const alive = () => !!(root.chrome && chrome.runtime && chrome.runtime.id);

  async function load() {
    try {
      return sanitize(await chrome.storage.sync.get(SYNC_KEYS));
    } catch (e) {
      console.warn('[YouTube EQ] no se pudo leer la configuración', e);
      return sanitize({});
    }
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
    data._rev = { w: WRITER, t: Date.now() }; // ignore change events from our own writes
    try {
      chrome.storage.sync.set(data).catch(report);
    } catch (e) {
      report(e);
    }
  }

  function report(e) {
    console.warn('[YouTube EQ] no se pudo guardar', e);
    if (api.onError) api.onError(e);
  }

  /** Notify when another tab changes the settings. */
  function onRemoteChange(cb) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      const rev = changes._rev && changes._rev.newValue;
      if (rev && rev.w === WRITER) return;
      const partial = {};
      for (const k of SYNC_KEYS) if (k in changes) partial[k] = changes[k].newValue;
      if (Object.keys(partial).length) cb(partial);
    });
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

  async function loadLocal(key, fallback) {
    try {
      const r = await chrome.storage.local.get(key);
      return Object.assign({}, fallback, r[key]);
    } catch {
      return Object.assign({}, fallback);
    }
  }

  function saveLocal(key, value) {
    if (!alive()) return;
    try {
      chrome.storage.local.set({ [key]: value }).catch(() => {});
    } catch {
      /* extension context invalidated (extension reloaded): ignore */
    }
  }

  const api = {
    SYNC_KEYS,
    defaults,
    sanitize,
    load,
    save,
    flush,
    onRemoteChange,
    sanitizeDevice,
    loadDevice,
    saveDevice,
    onDeviceChange,
    loadLocal,
    saveLocal,
    onError: null,
  };
  YTEQ.storage = api;
})(globalThis);
