/*
 * Canvas: real-time spectrum (1/6-octave segment bars with peak caps) + the EQ's actual response
 * curve, glowing. Also runs the panel's single animation loop: it drives the loudness meter (meters.js)
 * and the bass pulse that the panel's neon follows. Colours and timings come from MASTER.md.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  const F_MIN = 20;
  const F_MAX = 20000;
  const BARS = 60; // ~1/6 octave over 10 octaves
  const SPEC_MIN = -100;
  const SPEC_MAX = -20;
  const TILT_DB_PER_OCT = 3; // compensates for the natural treble roll-off in music (visual only)
  const CURVE_RANGE = 15; // ±dB visible for the curve
  const GRID_F = [
    [50, '50'], [100, '100'], [200, '200'], [500, '500'],
    [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k'],
  ];
  const GRID_DB = [-12, -6, 0, 6, 12];
  const FONT = "yteq-din, Bahnschrift, 'DIN Alternate', 'Arial Narrow', sans-serif";

  const SEG = 3; // segment height and gap (px)
  const GAP = 2;
  const LABEL_H = 13; // frequency labels under the bars
  const FALL_PER_S = 1.5; // bars drop at 120 dB/s (in 0..1 units of the 80 dB range)
  const PEAK_HOLD_MS = 600; // peak caps hold, then fall at 20 dB/s
  const PEAK_FALL_PER_S = 20 / (SPEC_MAX - SPEC_MIN);
  const GLIDE_MS = 220; // --d-glide
  const PULSE_ATTACK = 0.03; // s
  const PULSE_RELEASE = 0.25;
  const BASS_LO = 30;
  const BASS_HI = 120;

  const C = {
    cyan: '61,232,255',
    violet: '163,92,255',
    blue: '63,109,255',
    core: '#c9f8ff',
    ghost: '#13233d',
    mute: '#a39d90',
  };

  /** cubic-bezier(.45,0,.2,1) (--e-motor), solved for x by Newton's method. */
  const bez = (t, p1, p2) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
  function motor(x) {
    let t = x;
    for (let i = 0; i < 6; i++) {
      const d = (bez(t + 1e-4, 0.45, 0.2) - bez(t, 0.45, 0.2)) / 1e-4;
      if (!d) break;
      t = Math.min(1, Math.max(0, t - (bez(t, 0.45, 0.2) - x) / d));
    }
    return bez(t, 0, 1);
  }

  class Visualizer {
    /**
     * getModel() → { analyser, sampleRate, freqs, types, gains, q, offsetDb, enabled, limiter, playing, readLevels }
     * offsetDb = preamp + output gain (shifts the curve). opts: { meters, onPulse(p) }
     */
    constructor(canvas, getModel, opts = {}) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.getModel = getModel;
      this.meters = opts.meters || null;
      this.onPulse = opts.onPulse || null;
      this.visible = false;
      this.running = false;
      this.raf = 0;
      this.last = 0;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.curve = null;
      this.curveF = null;
      this.curveFrom = null;
      this.curveTo = null;
      this.glideAt = -1e9;
      this.curveDirty = true;
      this.spec = null;
      this.bars = new Float32Array(BARS);
      this.peaks = new Float32Array(BARS);
      this.peakAt = new Float64Array(BARS);
      this.pulse = 0;
      this.bassAvg = 0;
      this.pulseSent = -1;
      this.ghost = null;
      this.litGrad = null;
      this.fillGrad = null;
      this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.ro = new ResizeObserver(() => {
        this._resize();
        if (!this.running) this.draw(performance.now());
      });
      this.ro.observe(canvas);
    }

    setVisible(v) {
      this.visible = v;
      if (v && this.meters) this.meters.warmUp(performance.now());
      this.update(v); // a short run even when paused: the meter lamps warm up
    }

    /** The curve changed. glide = it came from a preset, Flat or Auto: it moves like a motorised fader. */
    markDirty(glide) {
      this.curveDirty = true;
      this.glide = !!glide && !this.reduced.matches;
      if (this.glide) this.update(true);
      else if (!this.running && this.visible) this.draw(performance.now());
    }

    /** Fonts arrived: redraw what caches text. */
    refreshText() {
      if (this.meters) this.meters.invalidate();
      if (!this.running && this.visible) this.draw(performance.now());
    }

    /**
     * Starts/stops the loop. It runs while the panel and the tab are visible and the video plays, and
     * a little longer while something still settles (needles, peak caps, curve glide, lamps).
     */
    update(kick) {
      const m = this.getModel();
      const want = this.visible && !document.hidden && (m.playing || kick || this.running);
      if (want && !this.running) {
        this.running = true;
        this.last = performance.now();
        const loop = (now) => {
          if (!this.running) return;
          const busy = this.draw(now);
          const mm = this.getModel();
          if (!this.visible || document.hidden || (!mm.playing && !busy)) {
            this.running = false;
            this._sendPulse(0);
            return;
          }
          this.raf = requestAnimationFrame(loop);
        };
        this.raf = requestAnimationFrame(loop);
      } else if (!want && this.running) {
        this.running = false;
        cancelAnimationFrame(this.raf);
        this._sendPulse(0);
      }
      if (!this.running && this.visible) this.draw(performance.now());
    }

    _resize() {
      const w = this.canvas.clientWidth;
      const h = this.canvas.clientHeight;
      if (!w || !h) return;
      this.dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      this.w = w;
      this.h = h;
      this.curveDirty = true;
      this.curve = null;
      this.ghost = null;
      this.litGrad = null;
      this.fillGrad = null;
    }

    _x(f) {
      return (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * this.w;
    }

    _yCurve(db) {
      return this.h / 2 - (db / CURVE_RANGE) * (this.h / 2 - 6);
    }

    /** Draws one frame. Returns true while something is still moving. */
    draw(now) {
      if (!this.w) this._resize();
      if (!this.w) return false;
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      const m = this.getModel();
      const live = this.running && m.playing && !!m.analyser;
      let busy = false;

      if (this.meters) {
        busy = this.meters.step(now, dt, live ? m.readLevels : null, m.limiter) || busy;
        this.meters.draw(now);
      }

      const g = this.g;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.w, this.h);
      this._drawGrid(g);
      busy = this._drawSpectrum(g, m, live, now, dt) || busy;
      busy = this._drawCurve(g, m, now) || busy;
      return busy;
    }

    _drawGrid(g) {
      g.lineWidth = 1;
      g.font = `9px ${FONT}`;
      g.fillStyle = `rgba(${C.cyan},0.5)`;
      g.textBaseline = 'bottom';
      g.textAlign = 'left';
      g.strokeStyle = `rgba(${C.cyan},0.07)`;
      for (const [f, label] of GRID_F) {
        const x = Math.round(this._x(f)) + 0.5;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, this.h - LABEL_H);
        g.stroke();
        g.fillText(label, x + 3, this.h - 2);
      }
      g.textBaseline = 'middle';
      g.textAlign = 'right';
      g.fillStyle = `rgba(${C.cyan},0.45)`;
      for (const db of GRID_DB) {
        const y = Math.round(this._yCurve(db)) + 0.5;
        g.strokeStyle = db === 0 ? `rgba(${C.cyan},0.22)` : `rgba(${C.cyan},0.06)`;
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(this.w, y);
        g.stroke();
        g.fillText((db > 0 ? '+' : '') + db, this.w - 4, y - 6);
      }
      g.textAlign = 'left';
    }

    /** Bar geometry: segments stacked from the bottom of the bar area. */
    _barArea() {
      const top = 6;
      const bottom = this.h - LABEL_H;
      const segs = Math.max(1, Math.floor((bottom - top + GAP) / (SEG + GAP)));
      return { bottom, segs };
    }

    /** Bar positions, computed once per size (nothing is allocated per frame). */
    _barGeom() {
      if (this.barX && this.barW && this.barGeomW === this.w) return;
      this.barX = new Float32Array(BARS);
      this.barW = new Float32Array(BARS);
      const ratio = Math.pow(F_MAX / F_MIN, 1 / BARS);
      for (let b = 0; b < BARS; b++) {
        const f0 = F_MIN * Math.pow(ratio, b);
        const x0 = this._x(f0);
        const x1 = this._x(f0 * ratio);
        this.barX[b] = x0 + 0.5;
        this.barW[b] = Math.max(1, x1 - x0 - 1.5);
      }
      this.barGeomW = this.w;
    }

    _ghostLayer() {
      this._barGeom();
      const c = document.createElement('canvas');
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
      const g = c.getContext('2d');
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const { bottom, segs } = this._barArea();
      g.fillStyle = C.ghost;
      g.globalAlpha = 0.55;
      g.beginPath();
      for (let b = 0; b < BARS; b++) {
        const x = this.barX[b];
        const w = this.barW[b];
        for (let s = 0; s < segs; s++) g.rect(x, bottom - (s + 1) * SEG - s * GAP, w, SEG);
      }
      g.fill();
      return c;
    }

    _drawSpectrum(g, m, live, now, dt) {
      if (!this.ghost) this.ghost = this._ghostLayer();
      this._barGeom();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.ghost, 0, 0);
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      let bass = 0;
      let bassN = 0;
      if (live) {
        const an = m.analyser;
        const len = an.frequencyBinCount;
        if (!this.spec || this.spec.length !== len) this.spec = new Float32Array(len);
        an.getFloatFrequencyData(this.spec);
        const binHz = m.sampleRate / an.fftSize;
        const ratio = Math.pow(F_MAX / F_MIN, 1 / BARS);
        for (let b = 0; b < BARS; b++) {
          const f0 = F_MIN * Math.pow(ratio, b);
          const f1 = f0 * ratio;
          const i0 = Math.min(len - 1, Math.floor(f0 / binHz));
          const i1 = Math.min(len - 1, Math.max(i0, Math.ceil(f1 / binHz)));
          let mx = -Infinity;
          for (let i = i0; i <= i1; i++) if (this.spec[i] > mx) mx = this.spec[i];
          let v = 0;
          if (Number.isFinite(mx)) {
            if (f1 > BASS_LO && f0 < BASS_HI) {
              bass += Math.min(1, Math.max(0, (mx + 75) / 45));
              bassN++;
            }
            mx += TILT_DB_PER_OCT * Math.log2(Math.sqrt(f0 * f1) / 1000);
            v = Math.min(1, Math.max(0, (mx - SPEC_MIN) / (SPEC_MAX - SPEC_MIN)));
          }
          this._setBar(b, v, now, dt);
        }
      } else {
        for (let b = 0; b < BARS; b++) this._setBar(b, 0, now, dt);
      }
      const busy = this._updatePulse(live ? bass / Math.max(1, bassN) : 0, dt);

      const { bottom, segs } = this._barArea();
      if (!this.litGrad) {
        const gr = g.createLinearGradient(0, bottom, 0, bottom - segs * (SEG + GAP));
        gr.addColorStop(0, `rgb(${C.cyan})`);
        gr.addColorStop(0.55, `rgb(${C.blue})`);
        gr.addColorStop(1, `rgb(${C.violet})`);
        this.litGrad = gr;
      }
      let any = false;
      g.beginPath();
      for (let b = 0; b < BARS; b++) {
        const n = Math.round(this.bars[b] * segs);
        if (!n) continue;
        any = true;
        const x = this.barX[b];
        const w = this.barW[b];
        for (let s = 0; s < n; s++) g.rect(x, bottom - (s + 1) * SEG - s * GAP, w, SEG);
      }
      g.globalAlpha = (m.enabled ? 0.8 : 0.45) + 0.2 * this.pulse;
      g.fillStyle = this.litGrad;
      if (any) g.fill();
      // Peak caps: the brightest segment, held for a moment.
      g.beginPath();
      let caps = false;
      for (let b = 0; b < BARS; b++) {
        const s = Math.round(this.peaks[b] * segs) - 1;
        if (s < 0) continue;
        caps = true;
        g.rect(this.barX[b], bottom - (s + 1) * SEG - s * GAP, this.barW[b], SEG);
      }
      g.fillStyle = C.core;
      g.globalAlpha = 0.85;
      if (caps) g.fill();
      g.globalAlpha = 1;
      return busy || any || caps;
    }

    _setBar(b, v, now, dt) {
      const cur = this.bars[b];
      this.bars[b] = v >= cur ? v : Math.max(v, cur - FALL_PER_S * dt);
      if (this.bars[b] >= this.peaks[b]) {
        this.peaks[b] = this.bars[b];
        this.peakAt[b] = now;
      } else if (now - this.peakAt[b] > PEAK_HOLD_MS) {
        this.peaks[b] = Math.max(this.bars[b], this.peaks[b] - PEAK_FALL_PER_S * dt);
      }
    }

    /** Envelope follower on the bass hits: 30 ms attack, 250 ms release. The panel's neon follows it. */
    _updatePulse(bass, dt) {
      if (this.reduced.matches) {
        this._sendPulse(0);
        return false;
      }
      this.bassAvg += (bass - this.bassAvg) * (1 - Math.exp(-dt / 0.4));
      const hit = Math.min(1, Math.max(0, (bass - this.bassAvg) * 4 + bass * 0.15));
      const tau = hit > this.pulse ? PULSE_ATTACK : PULSE_RELEASE;
      this.pulse += (hit - this.pulse) * (1 - Math.exp(-dt / tau));
      if (this.pulse < 0.005) this.pulse = 0;
      this._sendPulse(this.pulse);
      return this.pulse > 0;
    }

    _sendPulse(p) {
      if (!p) this.pulse = 0;
      const q = Math.round(p * 50) / 50; // 2 % steps: fewer style recalculations in the panel
      if (q === this.pulseSent) return;
      this.pulseSent = q;
      if (this.onPulse) this.onPulse(q);
    }

    _drawCurve(g, m, now) {
      if (this.curveDirty || !this.curve) {
        const n = Math.max(2, Math.round(this.w / 2));
        this.curveF = B.logspace(F_MIN, F_MAX, n);
        const next = B.curveDb(this.curveF, m.freqs, m.gains, m.q, m.sampleRate, m.offsetDb, m.types);
        if (this.glide && this.curve && this.curve.length === next.length) {
          this.curveFrom = Float64Array.from(this.curve);
          this.curveTo = next;
          this.glideAt = now;
        } else {
          this.curve = Float64Array.from(next);
          this.curveTo = null;
        }
        this.curveDirty = false;
        this.glide = false;
      }
      let busy = false;
      if (this.curveTo) {
        const t = Math.min(1, (now - this.glideAt) / GLIDE_MS);
        const k = motor(t);
        for (let i = 0; i < this.curve.length; i++) {
          this.curve[i] = this.curveFrom[i] + (this.curveTo[i] - this.curveFrom[i]) * k;
        }
        if (t >= 1) this.curveTo = null;
        else busy = true;
      }

      const y0 = this._yCurve(0);
      const clampY = (db) => this._yCurve(Math.max(-CURVE_RANGE, Math.min(CURVE_RANGE, db)));
      g.beginPath();
      for (let i = 0; i < this.curve.length; i++) {
        const x = this._x(this.curveF[i]);
        const y = clampY(this.curve[i]);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      if (!m.enabled) {
        // EQ bypassed: the light goes out, a dashed trace remains.
        g.lineWidth = 1.5;
        g.strokeStyle = C.mute;
        g.setLineDash([5, 4]);
        g.stroke();
        g.setLineDash([]);
        return busy;
      }
      g.lineWidth = 5;
      g.strokeStyle = `rgba(${C.cyan},0.28)`;
      g.stroke();
      g.lineWidth = 1.6;
      g.strokeStyle = C.core;
      g.stroke();
      // Fill toward 0 dB: violet where the EQ boosts, blue where it cuts.
      g.lineTo(this.w, y0);
      g.lineTo(0, y0);
      g.closePath();
      if (!this.fillGrad) {
        const gr = g.createLinearGradient(0, 0, 0, this.h);
        gr.addColorStop(0, `rgba(${C.violet},0.45)`);
        gr.addColorStop(0.5, `rgba(${C.cyan},0)`);
        gr.addColorStop(1, `rgba(${C.blue},0.45)`);
        this.fillGrad = gr;
      }
      g.fillStyle = this.fillGrad;
      g.fill();
      return busy;
    }
  }

  YTEQ.Visualizer = Visualizer;
})(globalThis);
