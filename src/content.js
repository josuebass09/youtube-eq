/* Startup: finds YouTube's <video> and wires up audio + panel + storage. */
(function () {
  'use strict';
  const YTEQ = globalThis.YTEQ;
  if (!YTEQ || YTEQ.started) return;
  YTEQ.started = true;

  const { bands: B, presets: P, storage: S, AudioEngine, Visualizer, Panel, dock, toast, t } = YTEQ;
  const LOG = '[YouTube EQ]';
  const engine = new AudioEngine({ pitchModuleUrl: chrome.runtime.getURL('src/pitch-worklet.js') });

  let state = null; // synced settings (see storage.js)
  let device = { boostDb: 0 }; // settings for this computer
  let pitch = 0; // semitones. This tab only, not saved: reloading goes back to the original pitch
  let mode = null; // { count, freqs, q, types }
  let panelLocal = S.panelSettings(null);
  const dockable = dock.supported(location.hostname);
  let peek = null; // docked, but opened by hand where there is no slot, so it floats: { wasOpen }
  let panel = null;
  let viz = null;
  let video = null;
  let wantAudio = false; // hook up the audio only if the EQ or pitch is active, or the panel is open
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
        // Without a user gesture Chrome keeps the AudioContext suspended. We don't hook in yet:
        // the video keeps playing normally (no EQ) until the first click/key press.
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
      console.warn(LOG, 'could not hook up the audio', e);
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
    console.warn(LOG, 'could not change the pitch', e);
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

  // One timer for every brief notice: an older notice's timer must not erase a newer one early.
  let flashTimer = null;
  function flash(text, kind) {
    if (!panel) return;
    panel.setStatus(text, kind);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(updateStatus, 2000);
  }

  function saveError(e) {
    if (!panel) return;
    panel.setStatus(S.isQuotaError(e) ? t('errSyncFull') : t('errSave', [e && e.message]), 'err');
  }

  /** Hands a text file to the browser's downloads (no "downloads" permission needed). */
  function downloadFile(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  // ---------- state ----------

  function applyAll(prevCount) {
    mode = B.getMode(state.mode);
    if (prevCount !== mode.count) engine.setBands(mode.freqs, mode.q, state.gains, mode.types);
    else engine.setGains(state.gains);
    engine.setPreamp(state.preampDb);
    engine.setLimiter(state.limiter);
    engine.setEnabled(state.enabled);
    renderUI();
  }

  /** glide = the change came from a preset, Flat or Auto: faders and curve move like motorised ones. */
  function renderUI(glide) {
    if (panel) panel.render(state, mode, device, pitch, glide);
    if (viz) viz.markDirty(glide);
  }

  function model() {
    return {
      analyser: engine.attached ? engine.analyser : null,
      sampleRate: engine.sampleRate,
      freqs: mode.freqs,
      types: mode.types,
      gains: state.gains,
      q: mode.q,
      offsetDb: state.preampDb + device.boostDb, // the curve shows the total gain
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
      // With an active preset, recompute from its points (more accurate); otherwise adapt the curve.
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
      renderUI(true);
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
          // Chrome didn't save it: the list goes back to showing what's actually stored.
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

    /** Downloads the user presets as a JSON file, to load them in Chrome on another computer. */
    exportPresets() {
      const list = state.userPresets;
      if (!list.length) return flash(t('exportNone'), 'warn');
      const day = new Date().toISOString().slice(0, 10);
      downloadFile(`youtube-eq-presets-${day}.json`, S.exportPresets(list), 'application/json');
      flash(t('presetsExported', [list.length]), 'ok');
    },

    /** Adds the presets of an exported file; one with the name of a saved preset replaces it. */
    async importPresets(file) {
      let parsed;
      try {
        if (file.size > S.IMPORT_MAX_BYTES) throw new Error('file too big');
        parsed = S.parseImport(await file.text());
      } catch (e) {
        console.warn(LOG, 'invalid presets file', e);
        return flash(t('importInvalid'), 'err');
      }
      if (!parsed.presets.length) return flash(t('importNone'), 'err');
      const plan = S.planImport(state.userPresets, parsed.presets);
      if (!plan.presets.length) return flash(t('presetLimit', [S.MAX_PRESETS]), 'err');
      const old = {};
      for (const p of plan.presets) old[p.name] = P.find('u:' + p.name, state.userPresets);
      state.userPresets = S.applyPresetChanges(state.userPresets, plan.presets);
      renderUI();
      S.savePresets(plan.presets).then(
        () => {
          const n = plan.presets.length;
          if (plan.dropped) flash(t('importPartial', [n, plan.dropped, S.MAX_PRESETS]), 'warn');
          else flash(t('presetsImported', [n]), 'ok');
        },
        (e) => {
          // Chrome didn't save them: the list goes back to showing what's actually stored.
          state.userPresets = S.applyPresetChanges(state.userPresets, old);
          renderUI();
          saveError(e);
        },
      );
    },

    preamp(db, glide) {
      db = B.clampPreamp(db);
      if (state.preampDb === db) return renderUI(glide);
      state.preampDb = db;
      engine.setPreamp(db);
      S.save({ preampDb: db });
      renderUI(glide);
    },

    autoPreamp() {
      // Uses the real curve (neighboring bands add up), not just the highest slider.
      const f = B.logspace(20, 20000, 400);
      const curve = B.curveDb(f, mode.freqs, state.gains, mode.q, engine.sampleRate, 0, mode.types);
      const peak = Math.max(0, ...curve);
      actions.preamp(-Math.ceil(peak * 2) / 2, true);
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
      renderUI(true);
    },

    /** From the panel's gear menu: applied at once, then saved (and synced). */
    theme(id) {
      if (!S.THEMES.includes(id) || state.theme === id) return;
      state.theme = id;
      S.save({ theme: id });
      renderUI();
    },

    close: closePanel,

    /** Docked to the page <-> floating over it. */
    dock() {
      placePanel(); // the page may have just changed under it
      if (!panel.canDock) return flash(t('dockNoVideo'));
      const next = !panelLocal.dock;
      actions.moved({ dock: next });
      panel.setDockMode(next);
      placePanel();
      panel.reveal();
      panel.dockBtn.focus({ preventScroll: true }); // moving it in the page can drop the focus
    },

    /** Position ({ x, y }) or layout ({ w, fh, dh, compact }) changed: remember it on this computer. */
    moved(patch) {
      panelLocal = Object.assign({}, panelLocal, patch);
      S.savePanel(patch);
    },

    interact() {
      engine.resume();
    },
  };

  // ---------- panel ----------

  /**
   * Puts the open panel where it belongs now. Docked: in its slot of the page, or out of sight where the
   * page has none (home, Shorts, full screen), unless it was opened by hand there: then it floats.
   */
  function placePanel() {
    if (!panel || !panel.open) return;
    const inPage = dockable && panelLocal.dock;
    const slot = dockable ? dock.findSlot(document) : null;
    panel.setCanDock(!!slot);
    if (inPage && slot) {
      peek = null;
      panel.dockIn(slot);
    } else if (inPage && !peek) panel.park();
    else panel.floatIn(document.fullscreenElement || document.body);
  }

  /** The icon or the shortcut. */
  function togglePanel() {
    placePanel(); // the page may have just changed under it
    if (panel && panel.open && panel.parked) {
      peek = { wasOpen: true };
      placePanel();
    } else if (panel && panel.open) closePanel();
    else {
      if (dockable && panelLocal.dock && !dock.findSlot(document)) peek = { wasOpen: false };
      setPanelOpen(true);
      panel.reveal();
    }
  }

  /** Closing a panel that was only floating for a moment leaves the docked one as it was. */
  function closePanel() {
    const back = peek && peek.wasOpen;
    peek = null;
    if (back) placePanel();
    else setPanelOpen(false);
  }

  function setPanelOpen(open) {
    if (open && !panel) {
      panel = new Panel(actions);
      if (panelLocal.x != null) panel.pos = { x: panelLocal.x, y: panelLocal.y };
      panel.layout = S.sanitizeLayout(panelLocal);
      panel.dockable = dockable;
      panel.setDockMode(panelLocal.dock);
      panel.mount(document.fullscreenElement || document.body);
      viz = new Visualizer(panel.canvas, model, {
        onPulse: (p) => panel.setPulse(p),
      });
      panel.onSeen = () => viz.setVisible(panel.open && panel.seen); // scrolled away: no drawing
      panel.onResize = placePanel; // e.g. the side column got too narrow for it
      panel.onFonts = () => viz.refreshText();
      panel.onTheme = () => viz.setPalette(YTEQ.readPalette(panel.panelEl));
    }
    if (panel) {
      if (open) {
        panel.render(state, mode, device, pitch);
        panel.show();
        placePanel();
      } else panel.hide();
    }
    if (viz) viz.setVisible(open && panel.seen);
    panelLocal = Object.assign({}, panelLocal, { open });
    S.savePanel({ open });
    updateWant();
  }

  // ---------- startup ----------

  async function init() {
    state = await S.load();
    device = await S.loadDevice();
    panelLocal = S.panelSettings(await S.loadLocal('panel', {}));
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
      if (msg.type === 'toggle-panel') togglePanel();
      else if (msg.type === 'toggle-bypass') {
        actions.enabled(!state.enabled);
        toast(t(state.enabled ? 'toastEqOn' : 'toastEqOff'));
      }
    });

    // YouTube is a SPA: navigating can replace the <video>.
    document.addEventListener('yt-navigate-finish', () => {
      refreshAudio();
      placePanel();
      // The pitch carries over between videos: remind the user so it isn't a surprise.
      if (pitch) toast(t('toastPitch', [B.describePitch(pitch, t)]));
    });
    let moPending = false;
    new MutationObserver(() => {
      if (moPending) return;
      moPending = true;
      setTimeout(() => {
        moPending = false;
        if (findVideo() !== video) refreshAudio();
        placePanel(); // YouTube builds the page in steps: its slot may have just arrived (or gone)
      }, 500);
      // `collapsed`: the live chat was opened or closed.
    }).observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['collapsed'] });

    document.addEventListener('fullscreenchange', placePanel);
    document.addEventListener('visibilitychange', () => viz && viz.update());
    window.addEventListener('resize', placePanel);
    window.addEventListener('pagehide', () => S.flush());

    updateWant();
    if (panelLocal.open) setPanelOpen(true);
  }

  init().catch((e) => console.error(LOG, e));
})();
