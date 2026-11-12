/* Persistencia: ajustes en chrome.storage.sync, posición del panel en chrome.storage.local. */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  const SYNC_KEYS = ['enabled', 'mode', 'gains', 'preampDb', 'limiter', 'presetName', 'userPresets'];
  const WRITER = Math.random().toString(36).slice(2);
  const DEBOUNCE_MS = 600; // storage.sync limita las escrituras por minuto

  let pending = {};
  let timer = null;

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
    clearTimeout(timer);
    timer = null;
    const data = pending;
    pending = {};
    if (!Object.keys(data).length || !alive()) return;
    data._rev = { w: WRITER, t: Date.now() }; // para ignorar el eco de nuestras propias escrituras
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

  /** Avisa cuando otra pestaña cambia la configuración. */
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
      /* contexto de la extensión invalidado (se recargó): ignorar */
    }
  }

  const api = { SYNC_KEYS, defaults, sanitize, load, save, flush, onRemoteChange, loadLocal, saveLocal, onError: null };
  YTEQ.storage = api;
})(globalThis);
