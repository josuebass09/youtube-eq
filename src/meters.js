/*
 * VU meters (canvas): cream faces lit from behind, needles with VU ballistics, PEAK LED with hold.
 * Values come from MASTER.md (colours, physics). The Visualizer's animation loop drives them, so
 * the panel has a single requestAnimationFrame.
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
    peak: '#ff3b2f',
    peakOff: '#4a1612',
  };
  const FONT = "yteq-din, Bahnschrift, 'DIN Alternate', 'Arial Narrow', sans-serif";

  const VU_REF_DB = -14; // 0 VU = -14 dBFS RMS, YouTube's loudness target
  const VU_MIN = -20;
  const VU_MAX = 3;
  const SWEEP = 48; // degrees each side of vertical, from -20 to +3 VU
  const STOP_LO = -51; // mechanical stops
  const STOP_HI = 52;
  const K = 365; // spring stiffness (mass 1): ~300 ms to the reading...
  const C = 30.7; // ...with 1.5 % overshoot
  const C_REDUCED = 38.2; // critically damped: no overshoot
  const PEAK_HOLD = 1200;
  const PEAK_FADE = 300;
  const PEAK_REDUCTION_DB = -1; // limiter working harder than this lights PEAK
  const WARM_MS = 400;
  const SCALE = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
  const V_LO = Math.pow(10, VU_MIN / 20);
  const V_HI = Math.pow(10, VU_MAX / 20);

  /** A VU face is linear in voltage, not in dB: that's why 0 VU sits right of centre. */
  function vuAngle(vu) {
    const t = (Math.pow(10, vu / 20) - V_LO) / (V_HI - V_LO);
    return -SWEEP + 2 * SWEEP * t;
  }

  const rad = (deg) => ((deg - 90) * Math.PI) / 180; // 0° = straight up
  const easeOut = (x) => 1 - Math.pow(1 - x, 3); // close to --e-lamp: fast rise, slow tail

  class Meters {
    /** canvases = [left, right]; labels = ['L', 'R'] */
    constructor(canvases, labels) {
      this.cv = canvases;
      this.g = canvases.map((c) => c.getContext('2d'));
      this.labels = labels;
      this.angle = [STOP_LO, STOP_LO];
      this.vel = [0, 0];
      this.peakAt = -1e9;
      this.warmAt = -1e9;
      this.faces = [null, null];
      this.glass = null;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.lv = { l: 0, r: 0, peak: 0, reduction: 0 };
    }

    /** The faces' lamps warm up (panel opened). */
    warmUp(now) {
      this.warmAt = this.reduced.matches ? -1e9 : now;
    }

    /** Redraw the cached faces (fonts loaded, size changed). */
    invalidate() {
      this.faces = [null, null];
      this.glass = null;
    }

    /**
     * Advances the needles and the PEAK LED to `now`.
     * readLevels(out) fills the output levels, or is null when nothing plays (needles go to rest).
     * Returns true while something still moves (the loop keeps running until it settles).
     */
    step(now, dt, readLevels) {
      const lv = this.lv;
      if (readLevels) readLevels(lv);
      else lv.l = lv.r = lv.peak = lv.reduction = 0;
      if (lv.reduction < PEAK_REDUCTION_DB || lv.peak >= 0.999) this.peakAt = now;

      const damping = this.reduced.matches ? C_REDUCED : C;
      let moving = false;
      for (let ch = 0; ch < 2; ch++) {
        const rms = ch === 0 ? lv.l : lv.r;
        const vu = 20 * Math.log10(rms + 1e-9) - VU_REF_DB;
        const target = rms > 0 ? Math.min(STOP_HI, Math.max(STOP_LO, vuAngle(Math.max(-40, Math.min(8, vu))))) : STOP_LO;
        let a = this.angle[ch];
        let v = this.vel[ch];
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
        this.angle[ch] = a;
        this.vel[ch] = v;
        if (Math.abs(v) > 0.05 || Math.abs(target - a) > 0.05) moving = true;
      }
      const sincePeak = now - this.peakAt;
      const sinceWarm = now - this.warmAt;
      return moving || sincePeak < PEAK_HOLD + PEAK_FADE || sinceWarm < WARM_MS;
    }

    draw(now) {
      this._resize();
      if (!this.w) return;
      const warm = easeOut(Math.min(1, Math.max(0, (now - this.warmAt) / WARM_MS)));
      const sincePeak = now - this.peakAt;
      let led = 0;
      if (sincePeak < PEAK_HOLD) led = 1;
      else if (!this.reduced.matches && sincePeak < PEAK_HOLD + PEAK_FADE) {
        led = 1 - easeOut((sincePeak - PEAK_HOLD) / PEAK_FADE);
      }
      for (let ch = 0; ch < 2; ch++) {
        const g = this.g[ch];
        if (!this.faces[ch]) this.faces[ch] = this._face(this.labels[ch]);
        if (!this.glass) this.glass = this._glass();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(this.faces[ch], 0, 0);
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        if (warm < 1) {
          // Lamp still warming up: the face starts in the dark.
          g.fillStyle = `rgba(20,16,10,${(0.72 * (1 - warm)).toFixed(3)})`;
          g.fillRect(0, 0, this.w, this.h);
        }
        this._needle(g, this.angle[ch]);
        this._led(g, led);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(this.glass, 0, 0);
      }
    }

    // ---------- drawing ----------

    _resize() {
      const c = this.cv[0];
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (!w || !h || (w === this.w && h === this.h && dpr === this.dpr)) return;
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      for (const cv of this.cv) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      this.invalidate();
    }

    _geom() {
      const cx = this.w / 2;
      const cy = this.h * 0.97; // pivot just above the bottom edge
      const r = Math.min(this.h * 0.74, this.w * 0.44);
      return { cx, cy, r };
    }

    _offscreen() {
      const c = document.createElement('canvas');
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
      const g = c.getContext('2d');
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      return { c, g };
    }

    _face(label) {
      const { c, g } = this._offscreen();
      const { w, h } = this;
      const { cx, cy, r } = this._geom();

      // Paper lit from behind: brighter where the lamp sits (low centre).
      const bg = g.createRadialGradient(cx, h * 0.72, 4, cx, h * 0.72, w * 0.62);
      bg.addColorStop(0, COL.creamHi);
      bg.addColorStop(0.45, COL.cream);
      bg.addColorStop(1, COL.creamEdge);
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      const lamp = g.createRadialGradient(cx, h, 2, cx, h, h * 0.6);
      lamp.addColorStop(0, 'rgba(255,200,120,0.35)');
      lamp.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = lamp;
      g.fillRect(0, 0, w, h);

      // Scale: arc, red zone above 0 VU, ticks and numbers.
      g.strokeStyle = COL.ink;
      g.lineWidth = 1;
      g.beginPath();
      g.arc(cx, cy, r - 3, rad(-SWEEP), rad(SWEEP));
      g.stroke();
      g.strokeStyle = COL.redZone;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(cx, cy, r - 5, rad(vuAngle(0)), rad(SWEEP));
      g.stroke();
      g.font = `9px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const vu of SCALE) {
        const a = rad(vuAngle(vu));
        const col = vu > 0 ? COL.redZone : COL.ink;
        g.strokeStyle = col;
        g.fillStyle = col;
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1));
        g.lineTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9));
        g.stroke();
        g.fillText(String(Math.abs(vu)), cx + Math.cos(a) * (r + 7), cy + Math.sin(a) * (r + 7));
      }
      g.fillStyle = COL.ink;
      g.font = `600 13px ${FONT}`;
      g.fillText('VU', cx, cy - r * 0.46);
      g.font = `9px ${FONT}`;
      g.textAlign = 'left';
      g.fillText(label, 9, h - 9);
      g.textAlign = 'right';
      g.font = `700 7.5px ${FONT}`;
      g.fillText('PEAK', w - 21, h - 9);

      // Bezel shadow falling on the face (an inset box-shadow would sit under the canvas).
      const top = g.createLinearGradient(0, 0, 0, 12);
      top.addColorStop(0, 'rgba(0,0,0,0.38)');
      top.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = top;
      g.fillRect(0, 0, w, 12);
      const vig = g.createRadialGradient(cx, h * 0.6, h * 0.35, cx, h * 0.6, w * 0.75);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(60,40,10,0.28)');
      g.fillStyle = vig;
      g.fillRect(0, 0, w, h);
      return c;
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

    _led(g, on) {
      const x = this.w - 13;
      const y = this.h - 9;
      g.fillStyle = COL.peakOff;
      g.beginPath();
      g.arc(x, y, 3.5, 0, Math.PI * 2);
      g.fill();
      if (on <= 0) return;
      g.globalAlpha = on;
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
