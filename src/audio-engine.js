/*
 * Grafo Web Audio:
 *
 *   source → input → [pitch] → eqIn ─┬─ preamp → [N bandas] → wet ─┐
 *                                    └──────────── dry ─────────────┴→ mix → boost → limiter → master → analyser → destination
 *
 * - Bypass A/B = crossfade wet/dry. La ganancia (boost) y el limitador quedan después de la
 *   mezcla: suben el volumen en ambos caminos, así el A/B compara solo el EQ.
 * - El cambio de tono (AudioWorklet, ver pitch-worklet.js) va antes de la división: aplica con
 *   el EQ en ON u OFF. Con tono 0 el nodo sale del grafo (no suma latencia ni CPU). El módulo
 *   se carga recién la primera vez que se cambia el tono.
 * - Cambios de estructura (modo de bandas, limitador on/off, tono on/off) se hacen con fade
 *   corto para que no haga click: `wet` para las bandas, `master` para la salida, `eqIn` para
 *   el tono.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  const dbToGain = (db) => Math.pow(10, db / 20);
  const SMOOTH = 0.01; // constante de tiempo para cambios de ganancia (s)
  const XFADE = 0.005; // ~15 ms hasta asentarse
  const REWIRE_MS = 25;

  async function addWorklet(ctx, url) {
    if (!url) throw new Error('falta la URL del módulo de tono');
    try {
      await ctx.audioWorklet.addModule(url);
    } catch (e) {
      // Por si la página bloquea la URL de la extensión: reintentar desde un blob.
      const code = await (await fetch(url)).text();
      const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  class AudioEngine {
    /** opts.pitchModuleUrl: URL de src/pitch-worklet.js (chrome.runtime.getURL). */
    constructor(opts = {}) {
      this.pitchModuleUrl = opts.pitchModuleUrl || null;
      this.ctx = null;
      this.sources = new WeakMap(); // createMediaElementSource solo se puede llamar 1 vez por elemento
      this.source = null;
      this.media = null;
      this.filters = [];
      this.cfg = {
        freqs: [],
        types: [],
        q: 1,
        gains: [],
        preampDb: 0,
        boostDb: 0,
        limiter: true,
        enabled: true,
        pitch: 0, // semitonos
      };
      this.onStateChange = null;
      this.onPitchError = null;
      this.pitchNode = null;
      this._pitchLoad = null;
      this._pitchWired = false;
      this._timers = {};
    }

    get state() {
      return this.ctx ? this.ctx.state : 'none';
    }
    get attached() {
      return !!this.source;
    }
    get sampleRate() {
      return this.ctx ? this.ctx.sampleRate : 48000;
    }

    ensureContext() {
      if (this.ctx) return this.ctx;
      const ctx = new AudioContext();
      this.ctx = ctx;
      ctx.onstatechange = () => this.onStateChange && this.onStateChange(ctx.state);

      this.input = ctx.createGain();
      this.eqIn = ctx.createGain();
      this.preamp = ctx.createGain();
      this.wet = ctx.createGain();
      this.dry = ctx.createGain();
      this.mix = ctx.createGain();
      this.boost = ctx.createGain();
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.25;
      this.master = ctx.createGain();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.8;
      this.analyser.minDecibels = -100;
      this.analyser.maxDecibels = -20;

      this.preamp.gain.value = dbToGain(this.cfg.preampDb);
      this.boost.gain.value = dbToGain(this.cfg.boostDb);
      this.wet.gain.value = this.cfg.enabled ? 1 : 0;
      this.dry.gain.value = this.cfg.enabled ? 0 : 1;

      this.eqIn.connect(this.preamp);
      this.eqIn.connect(this.dry);
      this.wet.connect(this.mix);
      this.dry.connect(this.mix);
      this.mix.connect(this.boost);
      this.master.connect(this.analyser);
      this.analyser.connect(ctx.destination);
      this._wireIn();
      this._rebuild();
      this._wireOut();
      if (this.cfg.pitch) this._syncPitch();
      return ctx;
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') return this.ctx.resume().catch(() => {});
      return Promise.resolve();
    }

    /** Conecta un <video>/<audio>. Si ya había otro, lo desconecta. */
    attach(media) {
      this.ensureContext();
      if (this.media === media) return;
      let src = this.sources.get(media);
      if (!src) {
        src = this.ctx.createMediaElementSource(media); // puede lanzar si otro contexto ya lo tomó
        this.sources.set(media, src);
      }
      if (this.source) this.source.disconnect();
      src.connect(this.input);
      this.source = src;
      this.media = media;
    }

    setBands(freqs, q, gains, types) {
      this.cfg.freqs = freqs.slice();
      this.cfg.types = (types || []).slice();
      this.cfg.q = q;
      this.cfg.gains = gains.slice();
      if (this.ctx) this._withFade('eq', this.wet.gain, () => (this.cfg.enabled ? 1 : 0), () => this._rebuild());
    }

    setGains(gains) {
      this.cfg.gains = gains.slice();
      this.filters.forEach((f, i) => this._smooth(f.gain, gains[i] || 0));
    }

    setGain(i, db) {
      this.cfg.gains[i] = db;
      if (this.filters[i]) this._smooth(this.filters[i].gain, db);
    }

    setPreamp(db) {
      this.cfg.preampDb = db;
      if (this.ctx) this._smooth(this.preamp.gain, dbToGain(db));
    }

    /** Ganancia de salida (dB ≥ 0) para cuando a la computadora le falta volumen. */
    setBoost(db) {
      this.cfg.boostDb = db;
      if (this.ctx) this._smooth(this.boost.gain, dbToGain(db));
    }

    setLimiter(on) {
      if (this.cfg.limiter === on) return;
      this.cfg.limiter = on;
      if (this.ctx) this._withFade('out', this.master.gain, () => 1, () => this._wireOut());
    }

    setEnabled(on) {
      this.cfg.enabled = on;
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.wet.gain.setTargetAtTime(on ? 1 : 0, t, XFADE);
      this.dry.gain.setTargetAtTime(on ? 0 : 1, t, XFADE);
    }

    /**
     * Transponer en semitonos sin cambiar la velocidad (0 = original).
     * Si el módulo no carga, avisa por onPitchError(e).
     */
    setPitch(st) {
      this.cfg.pitch = st;
      if (this.ctx) this._syncPitch();
    }

    _syncPitch() {
      const st = this.cfg.pitch;
      if (st && !this.pitchNode) {
        this._loadPitch().then(
          () => this._syncPitch(),
          (e) => this.onPitchError && this.onPitchError(e),
        );
        return;
      }
      // Al volver a 0 no se toca el ratio: el nodo sale del grafo con fade.
      if (st) this.pitchNode.parameters.get('ratio').setValueAtTime(Math.pow(2, st / 12), this.ctx.currentTime);
      const on = !!st && !!this.pitchNode;
      if (on === this._pitchWired) return;
      this._pitchWired = on;
      this._withFade('pitch', this.eqIn.gain, () => 1, () => this._wireIn());
    }

    _loadPitch() {
      if (!this._pitchLoad) {
        const ctx = this.ctx;
        this._pitchLoad = addWorklet(ctx, this.pitchModuleUrl).then(() => {
          this.pitchNode = new AudioWorkletNode(ctx, 'yteq-pitch', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
            channelCount: 2,
            channelCountMode: 'explicit',
            channelInterpretation: 'speakers',
          });
        });
        this._pitchLoad.catch(() => (this._pitchLoad = null)); // permitir reintentar
      }
      return this._pitchLoad;
    }

    _smooth(param, value) {
      if (this.ctx) param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH);
    }

    /** Baja `param` a 0, ejecuta fn (recablear) y lo vuelve a subir a target(). */
    _withFade(key, param, target, fn) {
      param.setTargetAtTime(0, this.ctx.currentTime, 0.003);
      clearTimeout(this._timers[key]);
      this._timers[key] = setTimeout(() => {
        fn();
        param.setTargetAtTime(target(), this.ctx.currentTime, 0.003);
      }, REWIRE_MS);
    }

    _rebuild() {
      const old = this.filters;
      this.filters = this.cfg.freqs.map((f, i) => {
        const b = this.ctx.createBiquadFilter();
        b.type = this.cfg.types[i] || 'peaking'; // 'lowshelf' ignora Q
        b.frequency.value = f;
        b.Q.value = this.cfg.q;
        b.gain.value = this.cfg.gains[i] || 0;
        return b;
      });
      this._wireEq(old);
    }

    _wireEq(old = []) {
      for (const n of [this.preamp, ...old, ...this.filters]) n.disconnect();
      const chain = [this.preamp, ...this.filters, this.wet];
      for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    }

    _wireIn() {
      this.input.disconnect();
      if (this.pitchNode) this.pitchNode.disconnect();
      if (this._pitchWired) {
        this.input.connect(this.pitchNode);
        this.pitchNode.connect(this.eqIn);
      } else {
        this.input.connect(this.eqIn);
      }
    }

    _wireOut() {
      this.boost.disconnect();
      this.limiter.disconnect();
      if (this.cfg.limiter) {
        this.boost.connect(this.limiter);
        this.limiter.connect(this.master);
      } else {
        this.boost.connect(this.master);
      }
    }
  }

  YTEQ.AudioEngine = AudioEngine;
})(globalThis);
