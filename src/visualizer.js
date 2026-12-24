/*
 * Canvas: real-time spectrum (1/6-octave segment bars with peak caps) + the EQ's actual response
 * curve, glowing. Also runs the panel's single animation loop, which drives the bass pulse that the
 * panel's neon follows. Colours and timings come from MASTER.md.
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

  const LABEL_H = 13; // frequency labels under the bars
  const FALL_PER_S = 1.5; // bars drop at 120 dB/s (in 0..1 units of the 80 dB range)
  const PEAK_HOLD_MS = 600; // peak caps hold, then fall at 20 dB/s
  const PEAK_FALL_PER_S = 20 / (SPEC_MAX - SPEC_MIN);
  const GLIDE_MS = 220; // --d-glide
  const PULSE_ATTACK = 0.03; // s
  const PULSE_RELEASE = 0.25;
  const BASS_LO = 30;
  const BASS_HI = 120;
  // Blocks: the eye sits above the display's centre (1.5 heights up); a prism's back face is its
  // front moved this fraction of the way toward that point.
  const PERSP_K = 0.05;

  // The console theme's palette. A theme sets its own in CSS (--viz-* on .panel); see readPalette.
  const DEFAULT_PALETTE = {
    info: '61,232,255',
    up: '163,92,255',
    down: '63,109,255',
    core: '#c9f8ff',
    ghost: '#13233d',
    mute: '#a39d90',
    lo: '61,232,255',
    mid: '63,109,255',
    hi: '163,92,255',
    zones: false,
    blocks: false,
    seg: 3,
    gap: 2,
  };

  /** The spectrum's palette from the panel's CSS custom properties (the active theme's). */
  function readPalette(el) {
    const cs = getComputedStyle(el);
    const v = (name) => cs.getPropertyValue(name).trim();
    const rgb = (name, def) => v(name).replace(/\s+/g, '') || def;
    const num = (name, def) => (Number(v(name)) > 0 ? Number(v(name)) : def);
    const d = DEFAULT_PALETTE;
    return {
      info: rgb('--viz-info', d.info),
      up: rgb('--viz-up', d.up),
      down: rgb('--viz-down', d.down),
      core: v('--viz-core') || d.core,
      ghost: v('--viz-ghost') || d.ghost,
      mute: v('--viz-mute') || d.mute,
      lo: rgb('--viz-bar-lo', d.lo),
      mid: rgb('--viz-bar-mid', d.mid),
      hi: rgb('--viz-bar-hi', d.hi),
      zones: v('--viz-bar-zones') === 'hard',
      blocks: v('--viz-bar-shape') === 'blocks',
      seg: num('--viz-seg', d.seg),
      gap: num('--viz-gap', d.gap),
    };
  }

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
     * getModel() → { analyser, sampleRate, freqs, types, gains, q, offsetDb, enabled, playing }
     * offsetDb = preamp + output gain (shifts the curve). opts: { onPulse(p) }
     */
    constructor(canvas, getModel, opts = {}) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.getModel = getModel;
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
      this.pal = DEFAULT_PALETTE;
      this.ro = new ResizeObserver(() => {
        this._resize();
        if (!this.running) this.draw(performance.now());
      });
      this.ro.observe(canvas);
    }

    setVisible(v) {
      this.visible = v;
      this.update(false);
    }

    /** The curve changed. glide = it came from a preset, Flat or Auto: it moves like a motorised fader. */
    markDirty(glide) {
      this.curveDirty = true;
      this.glide = !!glide && !this.reduced.matches;
      if (this.glide) this.update(true);
      else if (!this.running && this.visible) this.draw(performance.now());
    }

    /** A new theme: its palette and bar shape, read from the panel's CSS. */
    setPalette(pal) {
      this.pal = pal || DEFAULT_PALETTE;
      this.ghost = null;
      this.litGrad = null;
      this.fillGrad = null;
      this.reflGrad = null;
      this.barGeomW = 0;
      if (!this.running && this.visible) this.draw(performance.now());
    }

    /** Fonts arrived: redraw what caches text. */
    refreshText() {
      if (!this.running && this.visible) this.draw(performance.now());
    }

    /**
     * Starts/stops the loop. It runs while the panel and the tab are visible and the video plays, and
     * a little longer while something still settles (peak caps, curve glide).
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
      this.reflGrad = null;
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
      const P = this.pal;
      g.fillStyle = `rgba(${P.info},0.5)`;
      g.textBaseline = 'bottom';
      g.textAlign = 'left';
      g.strokeStyle = `rgba(${P.info},0.07)`;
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
      g.fillStyle = `rgba(${P.info},0.45)`;
      for (const db of GRID_DB) {
        const y = Math.round(this._yCurve(db)) + 0.5;
        g.strokeStyle = db === 0 ? `rgba(${P.info},0.22)` : `rgba(${P.info},0.06)`;
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(this.w, y);
        g.stroke();
        g.fillText((db > 0 ? '+' : '') + db, this.w - 4, y - 6);
      }
      g.textAlign = 'left';
    }

    /** Bar geometry: segments stacked from the bottom of the bar area (blocks: one step per pixel,
        and room above for the prisms' top faces). */
    _barArea() {
      const blocks = this.pal.blocks;
      const top = 6 + (blocks ? Math.ceil((1.5 * this.h + 6) * PERSP_K) + 1 : 0);
      const bottom = this.h - LABEL_H;
      const step = blocks ? 1 : this.pal.seg + this.pal.gap;
      const segs = Math.max(1, Math.floor((bottom - top + (blocks ? 0 : this.pal.gap)) / step));
      return { bottom, segs, step, seg: blocks ? 1 : this.pal.seg };
    }

    /** Segments from..to of a bar (0 = bottom), as rects. */
    _rects(g, x, w, from, to, area) {
      const { bottom, step, seg } = area;
      for (let s = from; s < to; s++) g.rect(x, bottom - s * step - seg, w, seg);
    }

    /**
     * One face of a bar seen as a prism, in perspective from above the display's centre: the top
     * shows, and the side that faces the centre. face: 'front' | 'top' | 'side'.
     */
    _face(g, face, x, w, top, bottom) {
      if (face === 'front') {
        g.rect(x, top, w, bottom - top);
        return;
      }
      const vx = this.w / 2;
      const vy = -1.5 * this.h;
      const tb = top + (vy - top) * PERSP_K; // the top edge, at the back
      if (face === 'top') {
        g.moveTo(x, top);
        g.lineTo(x + (vx - x) * PERSP_K, tb);
        g.lineTo(x + w + (vx - x - w) * PERSP_K, tb);
        g.lineTo(x + w, top);
      } else {
        const sx = x + w / 2 < vx ? x + w : x;
        const bx = sx + (vx - sx) * PERSP_K;
        g.moveTo(sx, top);
        g.lineTo(bx, tb);
        g.lineTo(bx, bottom + (vy - bottom) * PERSP_K);
        g.lineTo(sx, bottom);
      }
      g.closePath();
    }

    /** A point moved toward the eye like a prism's back face (blocks), as [x, y]. */
    _back(x, y) {
      return [x + (this.w / 2 - x) * PERSP_K, y + (-1.5 * this.h - y) * PERSP_K];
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
        // Prisms are narrower, so their sides show between them.
        this.barW[b] = Math.max(1, this.pal.blocks ? (x1 - x0) * 0.62 - 0.5 : x1 - x0 - 1.5);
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
      const area = this._barArea();
      g.fillStyle = this.pal.ghost;
      if (this.pal.blocks) {
        // The stage: a floor strip under the bars, its edges and lines receding toward the eye.
        const { bottom } = area;
        const [bx0, fb] = this._back(0, bottom);
        const [bx1] = this._back(this.w, bottom);
        const info = this.pal.info;
        g.beginPath();
        g.moveTo(0, bottom);
        g.lineTo(bx0, fb);
        g.lineTo(bx1, fb);
        g.lineTo(this.w, bottom);
        g.closePath();
        g.fillStyle = `rgba(${info},0.07)`;
        g.fill();
        g.beginPath();
        g.moveTo(0, bottom + 0.5);
        g.lineTo(this.w, bottom + 0.5);
        g.moveTo(bx0, fb + 0.5);
        g.lineTo(bx1, fb + 0.5);
        for (const [f] of GRID_F) {
          const x = this._x(f);
          const [bx] = this._back(x, bottom);
          g.moveTo(x, bottom);
          g.lineTo(bx, fb);
        }
        g.lineWidth = 1;
        g.strokeStyle = `rgba(${info},0.3)`;
        g.stroke();
        // Empty glass columns: full-height prisms, the sides darker than the fronts, the tops catching light.
        const top = bottom - area.segs;
        for (const [face, fill, a] of [
          ['side', this.pal.ghost, 0.3],
          ['front', this.pal.ghost, 0.45],
          ['top', `rgb(${info})`, 0.16],
        ]) {
          g.fillStyle = fill;
          g.globalAlpha = a;
          g.beginPath();
          for (let b = 0; b < BARS; b++) this._face(g, face, this.barX[b], this.barW[b], top, bottom);
          g.fill();
        }
        return c;
      }
      g.globalAlpha = 0.55;
      g.beginPath();
      for (let b = 0; b < BARS; b++) this._rects(g, this.barX[b], this.barW[b], 0, area.segs, area);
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

      const area = this._barArea();
      const { bottom, segs, step } = area;
      const P = this.pal;
      if (!this.litGrad) {
        const gr = g.createLinearGradient(0, bottom, 0, bottom - segs * step);
        if (P.zones) {
          // LED zones with hard edges: low, middle (from 60 %), top (from 85 %).
          gr.addColorStop(0, `rgb(${P.lo})`);
          gr.addColorStop(0.6, `rgb(${P.lo})`);
          gr.addColorStop(0.6, `rgb(${P.mid})`);
          gr.addColorStop(0.85, `rgb(${P.mid})`);
          gr.addColorStop(0.85, `rgb(${P.hi})`);
          gr.addColorStop(1, `rgb(${P.hi})`);
        } else {
          gr.addColorStop(0, `rgb(${P.lo})`);
          gr.addColorStop(0.55, `rgb(${P.mid})`);
          gr.addColorStop(1, `rgb(${P.hi})`);
        }
        this.litGrad = gr;
      }
      if (P.blocks) return this._drawBlocks(g, m, area) || busy;
      let any = false;
      g.beginPath();
      for (let b = 0; b < BARS; b++) {
        const n = Math.round(this.bars[b] * segs);
        if (!n) continue;
        any = true;
        this._rects(g, this.barX[b], this.barW[b], 0, n, area);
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
        this._rects(g, this.barX[b], this.barW[b], s, s + 1, area);
      }
      g.fillStyle = P.core;
      g.globalAlpha = 0.85;
      if (caps) g.fill();
      g.globalAlpha = 1;
      return busy || any || caps;
    }

    /**
     * The 3D spectrum: lit prisms (sides, then tops, then fronts, so nearer faces cover farther ones),
     * their reflection on the floor under the bars, and floating peak slabs. Returns true while lit.
     */
    _drawBlocks(g, m, area) {
      const { bottom, segs } = area;
      const P = this.pal;
      const lit = (b) => Math.round(this.bars[b] * segs);
      let any = false;
      for (let b = 0; b < BARS; b++) if (lit(b)) any = true;
      g.globalAlpha = m.enabled ? 1 : 0.5;
      if (any) {
        // Reflection: the bars' feet mirrored into the label strip, fading out.
        if (!this.reflGrad) {
          const gr = g.createLinearGradient(0, bottom, 0, this.h);
          gr.addColorStop(0, `rgba(${P.lo},0.35)`);
          gr.addColorStop(1, `rgba(${P.lo},0)`);
          this.reflGrad = gr;
        }
        g.beginPath();
        for (let b = 0; b < BARS; b++) {
          const n = lit(b);
          if (n) g.rect(this.barX[b], bottom + 1, this.barW[b], Math.min(n, LABEL_H));
        }
        g.fillStyle = this.reflGrad;
        g.fill();
        const shade = [
          ['side', 'rgba(0,0,0,0.55)'],
          ['top', `rgba(255,255,255,${0.4 + 0.35 * this.pulse})`],
          ['front', null],
        ];
        for (const [face, over] of shade) {
          g.beginPath();
          for (let b = 0; b < BARS; b++) {
            const n = lit(b);
            if (n) this._face(g, face, this.barX[b], this.barW[b], bottom - n, bottom);
          }
          g.fillStyle = this.litGrad;
          g.fill();
          if (over) {
            g.fillStyle = over;
            g.fill();
          }
        }
      }
      // Peak caps: thin slabs that float, then fall.
      let caps = false;
      for (const [face, fill, a] of [['top', `rgb(${P.info})`, 0.55], ['front', P.core, 0.95]]) {
        g.beginPath();
        for (let b = 0; b < BARS; b++) {
          const s = Math.round(this.peaks[b] * segs);
          if (s < 1) continue;
          caps = true;
          this._face(g, face, this.barX[b], this.barW[b], bottom - s - 2, bottom - s);
        }
        g.fillStyle = fill;
        g.globalAlpha = a * (m.enabled ? 1 : 0.6);
        if (caps) g.fill();
      }
      g.globalAlpha = 1;
      return any || caps;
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
      const P = this.pal;
      if (P.blocks && m.enabled) {
        // A ribbon: the curve with depth, its back edge receding toward the eye like the prisms'.
        const n = this.curve.length;
        const vx = this.w / 2;
        const vy = -1.5 * this.h;
        const bx = (x) => x + (vx - x) * PERSP_K;
        const by = (y) => y + (vy - y) * PERSP_K;
        g.beginPath();
        for (let i = 0; i < n; i++) {
          const x = this._x(this.curveF[i]);
          const y = clampY(this.curve[i]);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        for (let i = n - 1; i >= 0; i--) g.lineTo(bx(this._x(this.curveF[i])), by(clampY(this.curve[i])));
        g.closePath();
        g.fillStyle = `rgba(${P.info},0.14)`;
        g.fill();
        g.beginPath();
        for (let i = 0; i < n; i++) {
          const x = bx(this._x(this.curveF[i]));
          const y = by(clampY(this.curve[i]));
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.lineWidth = 1;
        g.strokeStyle = `rgba(${P.info},0.4)`;
        g.stroke();
      }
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
        g.strokeStyle = this.pal.mute;
        g.setLineDash([5, 4]);
        g.stroke();
        g.setLineDash([]);
        return busy;
      }
      g.lineWidth = 5;
      g.strokeStyle = `rgba(${P.info},0.28)`;
      g.stroke();
      g.lineWidth = 1.6;
      g.strokeStyle = P.core;
      g.stroke();
      // Fill toward 0 dB: violet where the EQ boosts, blue where it cuts.
      g.lineTo(this.w, y0);
      g.lineTo(0, y0);
      g.closePath();
      if (!this.fillGrad) {
        const gr = g.createLinearGradient(0, 0, 0, this.h);
        gr.addColorStop(0, `rgba(${P.up},0.45)`);
        gr.addColorStop(0.5, `rgba(${P.info},0)`);
        gr.addColorStop(1, `rgba(${P.down},0.45)`);
        this.fillGrad = gr;
      }
      g.fillStyle = this.fillGrad;
      g.fill();
      return busy;
    }
  }

  YTEQ.Visualizer = Visualizer;
  YTEQ.readPalette = readPalette;
})(globalThis);
