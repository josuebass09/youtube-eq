/*
 * Web Audio graph:
 *
 *   source → input → [pitch] → eqIn ─┬─ preamp → [N bands] → wet ──┐
 *                                    └──────────── dry ─────────────┴→ mix → boost → limiter → master → analyser → destination
 *                                                                                                  └→ splitter → level L / level R
 *
 * - The level analysers (L/R) only feed the VU meters; they have no output.
 * - A/B bypass = wet/dry crossfade. Output gain (boost) and the limiter come after the
 *   mix: they raise the volume on both paths, so A/B compares only the EQ.
 * - Pitch shifting (AudioWorklet, see pitch-worklet.js) comes before the split: it applies with
 *   the EQ ON or OFF. At pitch 0 the node leaves the graph (no added latency or CPU). The module
 *   is loaded only the first time the pitch is changed.
 * - Structural changes (band mode, limiter on/off, pitch on/off) use a short fade so they
 *   don't click: `wet` for the bands, `master` for the output, `eqIn` for the pitch.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  const dbToGain = (db) => Math.pow(10, db / 20);
  const SMOOTH = 0.01; // time constant for gain changes (s)
  const XFADE = 0.005; // ~15 ms to settle
  const REWIRE_MS = 25;

  async function addWorklet(ctx, url) {
    if (!url) throw new Error('falta la URL del módulo de tono');
    try {
      await ctx.audioWorklet.addModule(url);
    } catch (e) {
      // In case the page blocks the extension URL: retry from a blob.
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
    /** opts.pitchModuleUrl: URL of src/pitch-worklet.js (chrome.runtime.getURL). */
    constructor(opts = {}) {
      this.pitchModuleUrl = opts.pitchModuleUrl || null;
      this.ctx = null;
      this.sources = new WeakMap(); // createMediaElementSource can only be called once per element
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
        pitch: 0, // semitones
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
      // Stereo level taps for the VU meters. They only read the signal: nothing comes out of them.
      this.splitter = ctx.createChannelSplitter(2);
      this.levelL = ctx.createAnalyser();
      this.levelR = ctx.createAnalyser();
      for (const a of [this.levelL, this.levelR]) {
        a.fftSize = 2048;
        a.smoothingTimeConstant = 0;
      }
      this._lvBuf = new Float32Array(2048);
      this._lvPeak = 0;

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
      this.master.connect(this.splitter);
      this.splitter.connect(this.levelL, 0);
      this.splitter.connect(this.levelR, 1);
      this.analyser.connect(ctx.destination);
      this._wireIn();
      this._rebuild();
      this._wireOut();
      if (this.cfg.pitch) this._syncPitch();
      return ctx;
    }

    /**
     * Output levels for the meters, written into `out` (no allocation per frame):
     * l, r = RMS per channel (linear, 1 = full scale), peak = highest sample, reduction = limiter gain
     * reduction in dB (<= 0, 0 when the limiter is off).
     */
    readLevels(out) {
      if (!this.ctx || !this.source) {
        out.l = out.r = out.peak = out.reduction = 0;
        return out;
      }
      this._lvPeak = 0;
      out.l = this._rms(this.levelL);
      out.r = this._rms(this.levelR);
      if (out.r === 0 && out.l > 0) out.r = out.l; // mono source: the right channel is silent
      out.peak = this._lvPeak;
      out.reduction = this.cfg.limiter ? this.limiter.reduction : 0;
      return out;
    }

    _rms(an) {
      const buf = this._lvBuf;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      let peak = this._lvPeak;
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        sum += v * v;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      this._lvPeak = peak;
      return Math.sqrt(sum / buf.length);
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') return this.ctx.resume().catch(() => {});
      return Promise.resolve();
    }

    /** Connects a <video>/<audio>. If another one was connected, disconnects it. */
    attach(media) {
      this.ensureContext();
      if (this.media === media) return;
      let src = this.sources.get(media);
      if (!src) {
        src = this.ctx.createMediaElementSource(media); // may throw if another context already took it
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

    /** Output gain (dB ≥ 0) for when the computer's volume isn't loud enough. */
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
     * Transposes by semitones without changing speed (0 = original).
     * If the module fails to load, reports it through onPitchError(e).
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
      // When going back to 0 the ratio isn't touched: the node leaves the graph with a fade.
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
        this._pitchLoad.catch(() => (this._pitchLoad = null)); // allow retrying
      }
      return this._pitchLoad;
    }

    _smooth(param, value) {
      if (this.ctx) param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH);
    }

    /** Ramps `param` down to 0, runs fn (rewiring) and ramps it back up to target(). */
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
        b.type = this.cfg.types[i] || 'peaking'; // 'lowshelf' ignores Q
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
