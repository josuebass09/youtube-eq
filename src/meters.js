/*
 * Loudness meter (canvas), one box over the master section:
 * - a cream face lit from behind, with a needle for the momentary loudness (LUFS, ITU-R BS.1770,
 *   400 ms window) and a mark at -14 LUFS, the level YouTube plays music at;
 * - a glass window beside it with the short-term loudness (3 s), the limiter's gain reduction as a
 *   row of LEDs (GR) and the PEAK LED (a sample reached full scale).
 * Values come from MASTER.md (colours, physics). The Visualizer's animation loop drives it, so the
 * panel has a single requestAnimationFrame.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  const COL = {
    cream: '#efe2c2',
    creamHi: '#fff4d8',
    creamEdge: '#d9c393',
    ink: '#1d1b17',
    redZone: '#b8321f',
    glass: '#04070d',
    glassHi: '#02050a',
    divider: '#0f0f10', // --c-bezel
    legend: '#d9d2c3',
    legendMute: '#a39d90',
    cyan: '#3de8ff',
    gr: '#e9c46a',
    grHot: '#ff3b2f',
    grOff: '#3a2f16',
    peak: '#ff3b2f',
    peakOff: '#4a1612',
  };
  const FONT = "yteq-din, Bahnschrift, 'DIN Alternate', 'Arial Narrow', sans-serif";

  const LUFS_MIN = -30; // the scale, linear in dB
  const LUFS_MAX = -2;
  const TARGET = -14; // YouTube's loudness reference
  const RED_FROM = -8; // far above the reference: the Gain or the bands are pushing into the limiter
  const LABELS = [-26, -20, -14, -8, -2];
  const SWEEP = 48; // degrees each side of vertical
  const STOP_LO = -51; // mechanical stops
  const STOP_HI = 52;
  const K = 365; // spring stiffness (mass 1): ~300 ms to the reading...
  const C = 30.7; // ...with 1.5 % overshoot
  const C_REDUCED = 38.2; // critically damped: no overshoot
  const MOMENTARY = 0.4; // s, the needle
  const SHORT_TERM = 3; // s, the number
  const READOUT_MS = 250; // the number changes 4 times a second, so it can be read
  const GR_STEPS = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12]; // dB of reduction that light each LED
  const GR_HOT = 7; // from the 8th LED on (8 dB), red
  const PEAK_AT = 0.999; // sample peak, 1 = full scale
  const PEAK_HOLD = 1200;
  const PEAK_FADE = 300;
  const WARM_MS = 400;
  const RING = 1024; // frames of history: 3 s even at 240 fps

  const lufs = (z) => (z > 1e-10 ? -0.691 + 10 * Math.log10(z) : -Infinity);
  const angleOf = (l) => -SWEEP + (2 * SWEEP * (l - LUFS_MIN)) / (LUFS_MAX - LUFS_MIN);
  const rad = (deg) => ((deg - 90) * Math.PI) / 180; // 0° = straight up
  const easeOut = (x) => 1 - Math.pow(1 - x, 3); // close to --e-lamp: fast rise, slow tail
  const fmt = (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1);

  class Meters {
    constructor(canvas) {
      this.cv = canvas;
      this.g = canvas.getContext('2d');
      this.angle = STOP_LO;
      this.vel = 0;
      this.peakAt = -1e9;
      this.warmAt = -1e9;
      this.face = null;
      this.glass = null;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.lv = { z: 0, peak: 0, reduction: 0 };
      this.limiter = true;
      // Loudness history: K-weighted mean square of each frame and how long that frame lasted.
      this.zs = new Float64Array(RING);
      this.dts = new Float64Array(RING);
      this.head = 0;
      this.count = 0;
      this.gr = 0;
      this.shown = null; // short-term LUFS on the readout, or null (nothing plays)
      this.shownGr = 0;
      this.shownAt = -1e9;
    }

    /** The face's lamp warms up (panel opened). */
    warmUp(now) {
      this.warmAt = this.reduced.matches ? -1e9 : now;
    }

    /** Redraw the cached layers (fonts loaded, size changed). */
    invalidate() {
      this.face = null;
      this.glass = null;
    }

    /** Mean loudness over the last `win` seconds of history, in LUFS. */
    _loudness(win) {
      let z = 0;
      let t = 0;
      for (let i = 0; i < this.count && t < win; i++) {
        const k = (this.head - 1 - i + RING) % RING;
        z += this.zs[k] * this.dts[k];
        t += this.dts[k];
      }
      return t > 0 ? lufs(z / t) : -Infinity;
    }

    /**
     * Advances the needle, the GR LEDs, the readout and the PEAK LED to `now`.
     * readLevels(out, seconds) fills the levels, or is null when nothing plays (needle to rest).
     * limiter = whether the limiter is on (GR shows OFF otherwise).
     * Returns true while something still moves (the loop keeps running until it settles).
     */
    step(now, dt, readLevels, limiter) {
      const lv = this.lv;
      this.limiter = limiter !== false;
      if (readLevels && dt > 0) {
        readLevels(lv, dt);
        this.zs[this.head] = lv.z;
        this.dts[this.head] = dt;
        this.head = (this.head + 1) % RING;
        if (this.count < RING) this.count++;
      } else if (!readLevels) {
        lv.z = lv.peak = lv.reduction = 0;
        this.count = 0;
      }
      if (lv.peak >= PEAK_AT) this.peakAt = now;
      this.gr = -lv.reduction;

      const live = this.count > 0;
      const m = live ? this._loudness(MOMENTARY) : -Infinity;
      const target = m > -70 ? Math.min(STOP_HI, Math.max(STOP_LO, angleOf(m))) : STOP_LO;
      const damping = this.reduced.matches ? C_REDUCED : C;
      let a = this.angle;
      let v = this.vel;
      const n = Math.max(1, Math.ceil(dt / 0.004)); // small steps keep the spring stable at low frame rates
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        v += (K * (target - a) - damping * v) * h;
        a += v * h;
        if (a < STOP_LO) {
          a = STOP_LO;
          if (v < 0) v = 0;
        } else if (a > STOP_HI) {
          a = STOP_HI;
          if (v > 0) v = 0;
        }
      }
      this.angle = a;
      this.vel = v;

      if (!live) {
        this.shown = null;
        this.shownGr = 0;
      } else if (now - this.shownAt >= READOUT_MS) {
        const s = this._loudness(SHORT_TERM);
        this.shown = s > -70 ? s : null;
        this.shownGr = this.gr;
        this.shownAt = now;
      }

      const moving = Math.abs(v) > 0.05 || Math.abs(target - a) > 0.05;
      return moving || this.gr > 0.05 || now - this.peakAt < PEAK_HOLD + PEAK_FADE || now - this.warmAt < WARM_MS;
    }

    draw(now) {
      this._resize();
      if (!this.w) return;
      const g = this.g;
      const warm = easeOut(Math.min(1, Math.max(0, (now - this.warmAt) / WARM_MS)));
      const sincePeak = now - this.peakAt;
      let led = 0;
      if (sincePeak < PEAK_HOLD) led = 1;
      else if (!this.reduced.matches && sincePeak < PEAK_HOLD + PEAK_FADE) {
        led = 1 - easeOut((sincePeak - PEAK_HOLD) / PEAK_FADE);
      }
      if (!this.face) this.face = this._face();
      if (!this.glass) this.glass = this._glass();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.face, 0, 0);
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (warm < 1) {
        // Lamp still warming up: the face starts in the dark.
        g.fillStyle = `rgba(20,16,10,${(0.72 * (1 - warm)).toFixed(3)})`;
        g.fillRect(0, 0, this._fw(), this.h);
      }
      this._needle(g, this.angle);
      this._window(g, led);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.glass, 0, 0);
    }

    // ---------- drawing ----------

    _resize() {
      const c = this.cv;
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (!w || !h || (w === this.w && h === this.h && dpr === this.dpr)) return;
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      this.invalidate();
    }

    /** Width of the cream face; the glass window takes the rest. */
    _fw() {
      return Math.round(this.w * 0.62);
    }

    _geom() {
      const fw = this._fw();
      const cx = fw / 2;
      const cy = this.h * 0.97; // pivot just above the bottom edge
      const r = Math.min(this.h * 0.74, fw * 0.44);
      return { fw, cx, cy, r };
    }

    _offscreen() {
      const c = document.createElement('canvas');
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
      const g = c.getContext('2d');
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      return { c, g };
    }

    /** The static layer: the cream face with its scale, and the glass window's background and legends. */
    _face() {
      const { c, g } = this._offscreen();
      const { w, h } = this;
      const { fw, cx, cy, r } = this._geom();

      // Paper lit from behind: brighter where the lamp sits (low centre).
      const bg = g.createRadialGradient(cx, h * 0.72, 4, cx, h * 0.72, fw * 0.62);
      bg.addColorStop(0, COL.creamHi);
      bg.addColorStop(0.45, COL.cream);
      bg.addColorStop(1, COL.creamEdge);
      g.fillStyle = bg;
      g.fillRect(0, 0, fw, h);
      const lamp = g.createRadialGradient(cx, h, 2, cx, h, h * 0.6);
      lamp.addColorStop(0, 'rgba(255,200,120,0.35)');
      lamp.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = lamp;
      g.fillRect(0, 0, fw, h);

      // Scale: arc, red zone, a tick every 2 dB, numbers, the -14 mark.
      g.strokeStyle = COL.ink;
      g.lineWidth = 1;
      g.beginPath();
      g.arc(cx, cy, r - 3, rad(-SWEEP), rad(SWEEP));
      g.stroke();
      g.strokeStyle = COL.redZone;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(cx, cy, r - 5, rad(angleOf(RED_FROM)), rad(SWEEP));
      g.stroke();
      const small = r < 60; // a short display: fewer numbers, so they don't touch
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let l = LUFS_MIN; l <= LUFS_MAX; l += 2) {
        const a = rad(angleOf(l));
        const major = LABELS.includes(l);
        const col = l >= RED_FROM ? COL.redZone : COL.ink;
        g.strokeStyle = col;
        g.fillStyle = col;
        g.lineWidth = major ? 1.3 : 1;
        const inner = major ? r - 9 : r - 6;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1));
        g.lineTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        g.stroke();
        if (major && (!small || l % 12 === -2)) {
          g.font = `${l === TARGET ? 700 : 400} 9px ${FONT}`;
          g.fillText(fmt(l).replace('.0', ''), cx + Math.cos(a) * (r + 7), cy + Math.sin(a) * (r + 7));
        }
      }
      // The reference: a small triangle under the -14 tick.
      const at = rad(angleOf(TARGET));
      const tx = cx + Math.cos(at) * (r - 13);
      const ty = cy + Math.sin(at) * (r - 13);
      g.save();
      g.translate(tx, ty);
      g.rotate(at + Math.PI / 2);
      g.fillStyle = COL.ink;
      g.beginPath();
      g.moveTo(0, -3);
      g.lineTo(3, 2);
      g.lineTo(-3, 2);
      g.closePath();
      g.fill();
      g.restore();
      g.fillStyle = COL.ink;
      g.font = `600 ${small ? 10 : 12}px ${FONT}`;
      g.fillText('LUFS', cx, cy - r * 0.42);
      g.font = `9px ${FONT}`;
      g.textAlign = 'left';
      g.fillText('M', 8, h - 9);

      // Bezel shadow falling on the face (an inset box-shadow would sit under the canvas).
      const top = g.createLinearGradient(0, 0, 0, 12);
      top.addColorStop(0, 'rgba(0,0,0,0.38)');
      top.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = top;
      g.fillRect(0, 0, fw, 12);
      const vig = g.createRadialGradient(cx, h * 0.6, h * 0.35, cx, h * 0.6, fw * 0.75);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(60,40,10,0.28)');
      g.fillStyle = vig;
      g.fillRect(0, 0, fw, h);

      // Glass window: recessed, separated from the face by the bezel.
      const gl = g.createLinearGradient(0, 0, 0, h);
      gl.addColorStop(0, COL.glassHi);
      gl.addColorStop(1, COL.glass);
      g.fillStyle = gl;
      g.fillRect(fw, 0, w - fw, h);
      g.fillStyle = COL.divider;
      g.fillRect(fw, 0, 2, h);
      const inset = g.createLinearGradient(0, 0, 0, 10);
      inset.addColorStop(0, 'rgba(0,0,0,0.85)');
      inset.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = inset;
      g.fillRect(fw, 0, w - fw, 10);

      const L = this._layout();
      g.font = `700 7.5px ${FONT}`;
      g.letterSpacing = '0.08em';
      g.fillStyle = COL.legendMute;
      g.textAlign = 'right';
      g.textBaseline = 'alphabetic';
      g.fillText('LUFS S', L.x1, L.unitY);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = COL.legend;
      g.fillText('GR', L.x0, L.grY);
      g.fillText('PEAK', L.x0, L.peakY);
      g.letterSpacing = '0px';
      return c;
    }

    /** Positions inside the glass window, in CSS px. */
    _layout() {
      const fw = this._fw();
      const { w, h } = this;
      const x0 = fw + 9;
      const x1 = w - 8;
      const big = Math.max(13, Math.min(24, h * 0.21));
      return {
        x0,
        x1,
        big,
        readY: h * 0.08 + big * 0.95, // baseline of the big number
        unitY: h * 0.08 + big * 0.95 + 10,
        grY: h * 0.56,
        ledY: h * 0.64,
        ledH: Math.max(4, Math.min(7, h * 0.065)),
        peakY: h * 0.86,
      };
    }

    _glass() {
      const { c, g } = this._offscreen();
      const sheen = g.createLinearGradient(0, 0, this.w * 0.6, this.h);
      sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
      sheen.addColorStop(0.4, 'rgba(255,255,255,0.02)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sheen;
      g.fillRect(0, 0, this.w, this.h);
      return c;
    }

    _needle(g, deg) {
      const { cx, cy, r } = this._geom();
      const a = rad(deg);
      const px = cx;
      const py = cy + 4;
      g.strokeStyle = 'rgba(0,0,0,0.18)'; // soft shadow on the paper
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(px + 2, py + 1);
      g.lineTo(px + 2 + Math.cos(a) * (r + 4), py + 1 + Math.sin(a) * (r + 4));
      g.stroke();
      g.strokeStyle = COL.ink;
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + Math.cos(a) * (r + 4), py + Math.sin(a) * (r + 4));
      g.stroke();
      g.fillStyle = '#2b2925';
      g.beginPath();
      g.arc(px, py, 5, 0, Math.PI * 2);
      g.fill();
    }

    /** The live part of the glass window: short-term readout, GR value and LEDs, PEAK LED. */
    _window(g, peak) {
      const L = this._layout();
      const lim = this.limiter;

      g.textBaseline = 'alphabetic';
      g.textAlign = 'right';
      g.font = `700 ${L.big.toFixed(1)}px ${FONT}`;
      g.fillStyle = COL.cyan;
      g.shadowColor = 'rgba(61,232,255,0.5)';
      g.shadowBlur = 4;
      g.fillText(this.shown == null ? '−−.−' : fmt(this.shown), L.x1, L.readY);
      g.shadowBlur = 0;

      g.textBaseline = 'middle';
      g.font = `700 8px ${FONT}`;
      g.fillStyle = lim ? COL.legend : COL.legendMute;
      g.fillText(lim ? (this.shownGr >= 0.05 ? fmt(-this.shownGr) : '0.0') + ' dB' : 'OFF', L.x1, L.grY);

      // GR LEDs, left to right as the limiter cuts deeper.
      const n = GR_STEPS.length;
      const gap = 2;
      const segW = (L.x1 - L.x0 - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const on = lim && this.gr >= GR_STEPS[i];
        const x = L.x0 + i * (segW + gap);
        g.fillStyle = on ? (i >= GR_HOT ? COL.grHot : COL.gr) : COL.grOff;
        if (on) {
          g.shadowColor = i >= GR_HOT ? 'rgba(255,59,47,0.8)' : 'rgba(233,196,106,0.7)';
          g.shadowBlur = 4;
        }
        g.fillRect(x, L.ledY, segW, L.ledH);
        g.shadowBlur = 0;
      }

      const x = L.x1 - 4;
      const y = L.peakY;
      g.fillStyle = COL.peakOff;
      g.beginPath();
      g.arc(x, y, 3.5, 0, Math.PI * 2);
      g.fill();
      if (peak <= 0) return;
      g.globalAlpha = peak;
      g.shadowColor = 'rgba(255,59,47,0.9)';
      g.shadowBlur = 6;
      g.fillStyle = COL.peak;
      g.beginPath();
      g.arc(x, y, 3.5, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      g.globalAlpha = 1;
    }
  }

  YTEQ.Meters = Meters;
})(globalThis);
