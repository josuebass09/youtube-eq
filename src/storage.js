/*
 * Persistencia:
 * - chrome.storage.sync: curva, modo, presets… (te siguen entre computadoras con Chrome Sync).
 *   Cada preset del usuario va en su propio item ("preset:<nombre>"): storage.sync limita cada
 *   item a 8 KB y el total a 100 KB, así que una sola lista con todos se llenaba con ~20 presets.
 * - chrome.storage.local: lo propio de ESTA computadora: ganancia de salida y posición del panel.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  const SYNC_KEYS = ['enabled', 'mode', 'gains', 'preampDb', 'limiter', 'presetName'];
  const PRESET_PREFIX = 'preset:';
  const LEGACY_PRESETS_KEY = 'userPresets'; // hasta 1.0.0: todos los presets en un solo item
  const MAX_PRESETS = 100; // ~50 KB con 31 bandas y nombres largos: siempre entra en los 100 KB
  const NAME_MAX = 40;
  const WRITER = Math.random().toString(36).slice(2);
  const DEBOUNCE_MS = 600; // storage.sync limita las escrituras por minuto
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
    out.userPresets = applyPresetChanges([], Array.isArray(s.userPresets) ? s.userPresets : []);
    return out;
  }

  // ---------- presets del usuario ----------

  const presetKey = (name) => PRESET_PREFIX + name;

  /** Preset válido ({ name, points: [[hz, dB], …], preampDb }) o null. Nunca confiar en lo guardado. */
  function sanitizePreset(p) {
    if (!p || typeof p.name !== 'string' || !p.name || p.name.length > NAME_MAX) return null;
    if (!Array.isArray(p.points)) return null;
    const points = p.points
      .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && pt[0] > 0 && Number.isFinite(pt[1]))
      .map((pt) => [pt[0], B.clampGain(pt[1])]);
    if (!points.length) return null;
    return { name: p.name, points, preampDb: B.clampPreamp(p.preampDb) };
  }

  /**
   * Lista nueva (ordenada por nombre) tras aplicar cambios. `changes` puede ser:
   * - un array de presets (se agregan o reemplazan por nombre), o
   * - un objeto { nombre: preset | null } (null o undefined = borrarlo).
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

  /** Estado a partir de todo lo que hay en storage.sync: ajustes + un item por preset (+ formato viejo). */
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
   * Qué escribir para pasar del formato viejo (array en "userPresets") a un item por preset, o null
   * si no hay nada que migrar. Si un preset ya tiene su item (lo migró otra computadora), gana el item.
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
  const stamp = () => ({ w: WRITER, t: Date.now() }); // para ignorar el eco de nuestras propias escrituras

  async function load() {
    let all;
    try {
      all = (await chrome.storage.sync.get(null)) || {};
    } catch (e) {
      console.warn('[YouTube EQ] no se pudo leer la configuración', e);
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
        // Los presets se siguen leyendo del formato viejo; se reintenta en la próxima carga.
        console.warn('[YouTube EQ] no se pudieron migrar los presets', e);
      }
    }
    return fromStorage(all);
  }

  /** Corre una escritura de storage y devuelve una promesa que rechaza si Chrome no guardó. */
  function write(fn) {
    if (!alive()) return Promise.reject(new Error('extension context invalidated'));
    try {
      return Promise.resolve(fn());
    } catch (e) {
      return Promise.reject(e);
    }
  }

  /** Guarda (o reemplaza) un preset en su propio item, sin esperar al debounce. */
  function savePreset(preset) {
    const p = sanitizePreset(preset);
    if (!p) return Promise.reject(new Error('invalid preset'));
    return write(() => chrome.storage.sync.set({ [presetKey(p.name)]: p, _rev: stamp() }));
  }

  function deletePreset(name) {
    return write(() => chrome.storage.sync.remove(presetKey(name)));
  }

  /** ¿storage.sync está lleno? (y no es solo el límite de escrituras por minuto). */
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
    console.warn('[YouTube EQ] no se pudo guardar', e);
    if (api.onError) api.onError(e);
  }

  /**
   * Avisa cuando otra pestaña u otra computadora cambia la configuración. `partial` trae los ajustes
   * que cambiaron y, si cambió algún preset, `presetChanges` = { nombre: preset | null }.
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

  /** Estado nuevo tras un cambio remoto (ver onRemoteChange). */
  function applyRemote(state, partial) {
    const next = Object.assign({}, state, partial);
    delete next.presetChanges;
    if (partial.presetChanges) next.userPresets = applyPresetChanges(state.userPresets, partial.presetChanges);
    return sanitize(next);
  }

  // ---------- ajustes de esta computadora ----------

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

  /** Avisa cuando otra pestaña de esta computadora cambia la ganancia. */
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
      /* contexto de la extensión invalidado (se recargó): ignorar */
    }
  }

  const api = {
    SYNC_KEYS,
    PRESET_PREFIX,
    MAX_PRESETS,
    NAME_MAX,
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
    isQuotaError,
    onRemoteChange,
    applyRemote,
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
