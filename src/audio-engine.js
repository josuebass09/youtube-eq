/*
 * Grafo Web Audio:
 *
 *   source ─┬─ preamp → [N peaking] → limiter → wet ─┐
 *           └──────────────── dry ─────────────────────┴→ output → analyser → destination
 *
 * Bypass A/B = crossfade wet/dry. Cambios de estructura (modo, limitador) se hacen con
 * fade corto para que no haga click.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  const dbToGain = (db) => Math.pow(10, db / 20);
  const SMOOTH = 0.01; // constante de tiempo para cambios de ganancia (s)
  const XFADE = 0.005; // ~15 ms hasta asentarse
  const REWIRE_MS = 25;

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.sources = new WeakMap(); // createMediaElementSource solo se puede llamar 1 vez por elemento
      this.source = null;
      this.media = null;
      this.filters = [];
      this.cfg = { freqs: [], types: [], q: 1, gains: [], preampDb: 0, limiter: true, enabled: true };
      this.onStateChange = null;
      this._fadeTimer = null;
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
      this.preamp = ctx.createGain();
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.25;
      this.wet = ctx.createGain();
      this.dry = ctx.createGain();
      this.output = ctx.createGain();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.8;
      this.analyser.minDecibels = -100;
      this.analyser.maxDecibels = -20;

      this.preamp.gain.value = dbToGain(this.cfg.preampDb);
      this.wet.gain.value = this.cfg.enabled ? 1 : 0;
      this.dry.gain.value = this.cfg.enabled ? 0 : 1;

      this.input.connect(this.preamp);
      this.input.connect(this.dry);
      this.wet.connect(this.output);
      this.dry.connect(this.output);
      this.output.connect(this.analyser);
      this.analyser.connect(ctx.destination);
      this._rebuild();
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
      if (this.ctx) this._withFade(() => this._rebuild());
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

    setLimiter(on) {
      if (this.cfg.limiter === on) return;
      this.cfg.limiter = on;
      if (this.ctx) this._withFade(() => this._wire());
    }

    setEnabled(on) {
      this.cfg.enabled = on;
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.wet.gain.setTargetAtTime(on ? 1 : 0, t, XFADE);
      this.dry.gain.setTargetAtTime(on ? 0 : 1, t, XFADE);
    }

    _smooth(param, value) {
      if (this.ctx) param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH);
    }

    _withFade(fn) {
      this.wet.gain.setTargetAtTime(0, this.ctx.currentTime, 0.003);
      clearTimeout(this._fadeTimer);
      this._fadeTimer = setTimeout(() => {
        fn();
        this.wet.gain.setTargetAtTime(this.cfg.enabled ? 1 : 0, this.ctx.currentTime, 0.003);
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
      this._wire(old);
    }

    _wire(old = []) {
      for (const n of [this.preamp, this.limiter, ...old, ...this.filters]) n.disconnect();
      const chain = [this.preamp, ...this.filters];
      if (this.cfg.limiter) chain.push(this.limiter);
      chain.push(this.wet);
      for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    }
  }

  YTEQ.AudioEngine = AudioEngine;
})(globalThis);
