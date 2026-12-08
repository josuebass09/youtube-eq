/* Arranque: detecta el <video> de YouTube y conecta audio + panel + storage. */
(function () {
  'use strict';
  const YTEQ = globalThis.YTEQ;
  if (!YTEQ || YTEQ.started) return;
  YTEQ.started = true;

  const { bands: B, presets: P, storage: S, AudioEngine, Visualizer, Panel, toast, t } = YTEQ;
  const LOG = '[YouTube EQ]';
  const engine = new AudioEngine({ pitchModuleUrl: chrome.runtime.getURL('src/pitch-worklet.js') });

  let state = null; // ajustes sincronizados (ver storage.js)
  let device = { boostDb: 0 }; // ajustes de esta computadora
  let pitch = 0; // semitonos. Solo esta pestaña y no se guarda: al recargar vuelve al tono original
  let mode = null; // { count, freqs, q, types }
  let panelLocal = { open: false };
  let panel = null;
  let viz = null;
  let video = null;
  let wantAudio = false; // enganchar el audio solo si el EQ o el tono están activos, o el panel abierto
  let waitingGesture = false;

  // ---------- audio ----------

  function findVideo() {
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }

  function onPlay() {
    engine.resume();
    refreshAudio();
    if (viz) viz.update();
  }

  function onPause() {
    if (viz) viz.update();
  }

  function trackVideo(v) {
    if (v === video) return;
    if (video) {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onPause);
    }
    video = v;
    if (v) {
      v.addEventListener('play', onPlay);
      v.addEventListener('pause', onPause);
      v.addEventListener('ended', onPause);
    }
  }

  function refreshAudio() {
    trackVideo(findVideo());
    if (wantAudio && video) {
      engine.ensureContext();
      if (engine.state === 'running') attachNow();
      else {
        // Sin gesto del usuario Chrome deja el AudioContext suspendido. No enganchamos todavía:
        // el video sigue sonando normal (sin EQ) hasta el primer click/tecla.
        engine.resume();
        waitForGesture();
      }
    }
    updateStatus();
  }

  function attachNow() {
    if (!video || !wantAudio || engine.state !== 'running') return;
    try {
      engine.attach(video);
    } catch (e) {
      console.warn(LOG, 'no se pudo enganchar el audio', e);
      if (panel) panel.setStatus(t('errAttach', [e.message]), 'err');
      return;
    }
    updateStatus();
    if (viz) viz.update();
  }

  function waitForGesture() {
    if (waitingGesture) return;
    waitingGesture = true;
    const go = () => {
      window.removeEventListener('pointerdown', go, true);
      window.removeEventListener('keydown', go, true);
      waitingGesture = false;
      engine.resume();
    };
    window.addEventListener('pointerdown', go, true);
    window.addEventListener('keydown', go, true);
  }

  engine.onStateChange = (st) => {
    if (st === 'running') attachNow();
    else if (st === 'suspended' && wantAudio) waitForGesture();
    updateStatus();
  };

  engine.onPitchError = (e) => {
    console.warn(LOG, 'no se pudo cambiar el tono', e);
    if (!pitch) return;
    pitch = 0;
    engine.setPitch(0);
    updateWant();
    renderUI();
    const msg = t('errPitch', [(e && e.message) || e]);
    if (panel && panel.open) flash(msg, 'err');
    else toast(msg);
  };

  function updateWant() {
    wantAudio = state.enabled || pitch !== 0 || !!(panel && panel.open);
    refreshAudio();
  }

  function updateStatus() {
    if (!panel) return;
    let text = '';
    let kind = '';
    if (wantAudio) {
      if (!video) [text, kind] = [t('statusWaitingVideo'), 'warn'];
      else if (engine.state !== 'running') [text, kind] = [t('statusClickToActivate'), 'warn'];
      else if (!engine.attached) [text, kind] = [t('statusWaitingVideo'), 'warn'];
    }
    if (!text && device.boostDb > 0 && !state.limiter) {
      [text, kind] = [t('statusBoostNoLimiter'), 'warn'];
    }
    panel.setStatus(text, kind);
  }

  function flash(text, kind) {
    if (!panel) return;
    panel.setStatus(text, kind);
    setTimeout(updateStatus, 2000);
  }

  function saveError(e) {
    if (!panel) return;
    panel.setStatus(S.isQuotaError(e) ? t('errSyncFull') : t('errSave', [e && e.message]), 'err');
  }

  // ---------- estado ----------

  function applyAll(prevCount) {
    mode = B.getMode(state.mode);
    if (prevCount !== mode.count) engine.setBands(mode.freqs, mode.q, state.gains, mode.types);
    else engine.setGains(state.gains);
    engine.setPreamp(state.preampDb);
    engine.setLimiter(state.limiter);
    engine.setEnabled(state.enabled);
    renderUI();
  }

  function renderUI() {
    if (panel) panel.render(state, mode, device, pitch);
    if (viz) viz.markDirty();
  }

  function model() {
    return {
      analyser: engine.attached ? engine.analyser : null,
      sampleRate: engine.sampleRate,
      freqs: mode.freqs,
      types: mode.types,
      gains: state.gains,
      q: mode.q,
      offsetDb: state.preampDb + device.boostDb, // la curva muestra la ganancia total
      enabled: state.enabled,
      playing: !!video && !video.paused && !video.ended,
    };
  }

  const actions = {
    gain(i, db) {
      db = B.clampGain(db);
      if (state.gains[i] === db) return;
      state.gains[i] = db;
      state.presetName = '';
      engine.setGain(i, db);
      S.save({ gains: state.gains, presetName: '' });
      renderUI();
    },

    mode(n) {
      if (!B.isValidMode(n) || n === state.mode) return;
      const prev = mode;
      const next = B.getMode(n);
      const preset = P.find(state.presetName, state.userPresets);
      // Con un preset activo se recalcula desde sus puntos (más fiel); si no, se adapta la curva.
      state.gains = preset ? P.toGains(preset.points, next.freqs) : B.remapGains(prev.count, state.gains, n);
      state.mode = n;
      applyAll(prev.count);
      S.save({ mode: n, gains: state.gains });
    },

    preset(id) {
      const p = P.find(id, state.userPresets);
      if (!p) return;
      state.gains = P.toGains(p.points, mode.freqs);
      state.preampDb = B.clampPreamp(p.preampDb || 0);
      state.presetName = id;
      engine.setGains(state.gains);
      engine.setPreamp(state.preampDb);
      S.save({ gains: state.gains, preampDb: state.preampDb, presetName: id });
      renderUI();
    },

    savePreset(name) {
      name = name.slice(0, S.NAME_MAX);
      const id = 'u:' + name;
      const old = P.find(id, state.userPresets);
      if (!old && state.userPresets.length >= S.MAX_PRESETS) {
        flash(t('presetLimit', [S.MAX_PRESETS]), 'err');
        return;
      }
      const preset = P.fromGains(name, mode.freqs, state.gains, state.preampDb);
      const prevName = state.presetName;
      state.userPresets = S.applyPresetChanges(state.userPresets, { [name]: preset });
      state.presetName = id;
      renderUI();
      S.savePreset(preset).then(
        () => {
          if (state.presetName === id) S.save({ presetName: id });
          flash(t('presetSaved', [name]), 'ok');
        },
        (e) => {
          // Chrome no lo guardó: la lista vuelve a mostrar lo que de verdad está guardado.
          state.userPresets = S.applyPresetChanges(state.userPresets, { [name]: old });
          if (!old && state.presetName === id) state.presetName = prevName;
          renderUI();
          saveError(e);
        },
      );
    },

    deletePreset(id) {
      const name = id.slice(2);
      const old = P.find(id, state.userPresets);
      if (!old) return;
      state.userPresets = S.applyPresetChanges(state.userPresets, { [name]: null });
      if (state.presetName === id) {
        state.presetName = '';
        S.save({ presetName: '' });
      }
      renderUI();
      S.deletePreset(name).then(
        () => flash(t('presetDeleted', [name]), 'ok'),
        (e) => {
          state.userPresets = S.applyPresetChanges(state.userPresets, { [name]: old });
          renderUI();
          saveError(e);
        },
      );
    },

    preamp(db) {
      db = B.clampPreamp(db);
      if (state.preampDb === db) return renderUI();
      state.preampDb = db;
      engine.setPreamp(db);
      S.save({ preampDb: db });
      renderUI();
    },

    autoPreamp() {
      // Usa la curva real (las bandas vecinas se suman), no solo el slider más alto.
      const f = B.logspace(20, 20000, 400);
      const curve = B.curveDb(f, mode.freqs, state.gains, mode.q, engine.sampleRate, 0, mode.types);
      const peak = Math.max(0, ...curve);
      actions.preamp(-Math.ceil(peak * 2) / 2);
    },

    boost(db) {
      db = B.clampBoost(db);
      if (device.boostDb === db) return renderUI();
      device = Object.assign({}, device, { boostDb: db });
      engine.setBoost(db);
      S.saveDevice(device);
      renderUI();
      updateStatus();
    },

    limiter(on) {
      state.limiter = !!on;
      engine.setLimiter(state.limiter);
      S.save({ limiter: state.limiter });
      renderUI();
      updateStatus();
    },

    enabled(on) {
      state.enabled = !!on;
      engine.setEnabled(state.enabled);
      S.save({ enabled: state.enabled });
      updateWant();
      renderUI();
    },

    pitch(st) {
      st = B.clampPitch(st);
      if (st === pitch) return renderUI();
      pitch = st;
      engine.setPitch(st);
      updateWant();
      renderUI();
    },

    reset() {
      state.gains = state.gains.map(() => 0);
      state.preampDb = 0;
      state.presetName = 'b:Flat';
      engine.setGains(state.gains);
      engine.setPreamp(0);
      S.save({ gains: state.gains, preampDb: 0, presetName: state.presetName });
      renderUI();
    },

    close() {
      setPanelOpen(false);
    },

    moved(pos) {
      panelLocal = Object.assign({}, panelLocal, pos);
      S.saveLocal('panel', panelLocal);
    },

    interact() {
      engine.resume();
    },
  };

  // ---------- panel ----------

  function setPanelOpen(open) {
    if (open && !panel) {
      panel = new Panel(actions);
      if (panelLocal.x != null) panel.pos = { x: panelLocal.x, y: panelLocal.y };
      panel.mount(document.fullscreenElement || document.body);
      viz = new Visualizer(panel.canvas, model);
    }
    if (panel) {
      if (open) {
        panel.render(state, mode, device, pitch);
        panel.show();
      } else panel.hide();
    }
    if (viz) viz.setVisible(open);
    panelLocal = Object.assign({}, panelLocal, { open });
    S.saveLocal('panel', panelLocal);
    updateWant();
  }

  // ---------- arranque ----------

  async function init() {
    state = await S.load();
    device = await S.loadDevice();
    panelLocal = await S.loadLocal('panel', { open: false });
    engine.setBoost(device.boostDb);
    applyAll(null);

    S.onError = saveError;
    S.onRemoteChange((partial) => {
      const prev = state.mode;
      state = S.applyRemote(state, partial);
      applyAll(prev);
      updateWant();
    });
    S.onDeviceChange((d) => {
      device = d;
      engine.setBoost(d.boostDb);
      renderUI();
      updateStatus();
    });

    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg) return;
      if (msg.type === 'toggle-panel') setPanelOpen(!(panel && panel.open));
      else if (msg.type === 'toggle-bypass') {
        actions.enabled(!state.enabled);
        toast(t(state.enabled ? 'toastEqOn' : 'toastEqOff'));
      }
    });

    // YouTube es SPA: al navegar puede cambiar el <video>.
    document.addEventListener('yt-navigate-finish', () => {
      refreshAudio();
      // El tono se mantiene entre videos: recordarlo para que no sorprenda.
      if (pitch) toast(t('toastPitch', [B.describePitch(pitch, t)]));
    });
    let moPending = false;
    new MutationObserver(() => {
      if (moPending) return;
      moPending = true;
      setTimeout(() => {
        moPending = false;
        if (findVideo() !== video) refreshAudio();
      }, 500);
    }).observe(document.documentElement, { childList: true, subtree: true });

    document.addEventListener('fullscreenchange', () => {
      if (panel) panel.reparent(document.fullscreenElement || document.body);
    });
    document.addEventListener('visibilitychange', () => viz && viz.update());
    window.addEventListener('resize', () => panel && panel.clamp());
    window.addEventListener('pagehide', () => S.flush());

    updateWant();
    if (panelLocal.open) setPanelOpen(true);
  }

  init().catch((e) => console.error(LOG, e));
})();
