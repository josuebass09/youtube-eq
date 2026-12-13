/*
 * Loudness meter (canvas), one box over the master section: a wide cream face lit from behind,
 * with a needle for the momentary loudness (LUFS, ITU-R BS.1770, 400 ms window), a mark at
 * -14 LUFS (the level YouTube plays music at) and a PEAK LED (the limiter is cutting hard, or a
 * sample reached full scale).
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
    housing: '#2b2925',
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
  const MOMENTARY = 0.4; // s
  const PEAK_REDUCTION_DB = -1; // the limiter cutting more than this lights PEAK...
  const PEAK_AT = 0.999; // ...and so does a sample at full scale (1 = 0 dBFS)
  const PEAK_HOLD = 1200;
  const PEAK_FADE = 300;
  const WARM_MS = 400;
  const RING = 256; // frames of history: 400 ms even at 240 fps

  const lufs = (z) => (z > 1e-10 ? -0.691 + 10 * Math.log10(z) : -Infinity);
  const angleOf = (l) => -SWEEP + (2 * SWEEP * (l - LUFS_MIN)) / (LUFS_MAX - LUFS_MIN);
  const rad = (deg) => ((deg - 90) * Math.PI) / 180; // 0° = straight up
  const easeOut = (x) => 1 - Math.pow(1 - x, 3); // close to --e-lamp: fast rise, slow tail
  const COS_SWEEP = Math.cos((SWEEP * Math.PI) / 180);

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
      // Loudness history: K-weighted mean square of each frame and how long that frame lasted.
      this.zs = new Float64Array(RING);
      this.dts = new Float64Array(RING);
      this.head = 0;
      this.count = 0;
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

    /** Momentary loudness (the last 400 ms of history), in LUFS. */
    _momentary() {
      let z = 0;
      let t = 0;
      for (let i = 0; i < this.count && t < MOMENTARY; i++) {
        const k = (this.head - 1 - i + RING) % RING;
        z += this.zs[k] * this.dts[k];
        t += this.dts[k];
      }
      return t > 0 ? lufs(z / t) : -Infinity;
    }

    /**
     * Advances the needle and the PEAK LED to `now`.
     * readLevels(out, seconds) fills the levels, or is null when nothing plays (needle to rest).
     * Returns true while something still moves (the loop keeps running until it settles).
     */
    step(now, dt, readLevels) {
      const lv = this.lv;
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
      if (lv.reduction < PEAK_REDUCTION_DB || lv.peak >= PEAK_AT) this.peakAt = now;

      const m = this.count > 0 ? this._momentary() : -Infinity;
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

      const moving = Math.abs(v) > 0.05 || Math.abs(target - a) > 0.05;
      return moving || now - this.peakAt < PEAK_HOLD + PEAK_FADE || now - this.warmAt < WARM_MS;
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
        g.fillRect(0, 0, this.w, this.h);
      }
      this._needle(g, this.angle);
      this._led(g, led);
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

    /**
     * A wide face: the pivot sits below the bottom edge, so the arc spans most of the width. The
     * arc and its numbers are centred in the height left over.
     */
    _geom() {
      const { w, h } = this;
      const r = Math.min(w * 0.565, h * 1.69);
      const span = r * (1 - COS_SWEEP); // the arc's height
      const top = (h - span) * 0.4 + 8;
      return { cx: w / 2, cy: top + r, r, top, span };
    }

    _offscreen() {
      const c = document.createElement('canvas');
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
      const g = c.getContext('2d');
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      return { c, g };
    }

    /** Housing the needle comes out of (its pivot is below the face). */
    _housing(g) {
      g.fillStyle = COL.housing;
      g.beginPath();
      g.ellipse(this.w / 2, this.h + 3, Math.min(26, this.w * 0.09), Math.min(11, this.h * 0.1), 0, Math.PI, 0);
      g.fill();
    }

    /** The static layer: paper, scale, the -14 mark, legends. */
    _face() {
      const { c, g } = this._offscreen();
      const { w, h } = this;
      const { cx, cy, r, top, span } = this._geom();

      // Paper lit from behind: brighter where the lamp sits (low centre).
      const bg = g.createRadialGradient(cx, h * 0.72, 4, cx, h * 0.72, w * 0.62);
      bg.addColorStop(0, COL.creamHi);
      bg.addColorStop(0.45, COL.cream);
      bg.addColorStop(1, COL.creamEdge);
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      const lamp = g.createRadialGradient(cx, h, 2, cx, h, h * 0.8);
      lamp.addColorStop(0, 'rgba(255,200,120,0.35)');
      lamp.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = lamp;
      g.fillRect(0, 0, w, h);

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
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let l = LUFS_MIN; l <= LUFS_MAX; l += 2) {
        const a = rad(angleOf(l));
        const major = LABELS.includes(l);
        const col = l >= RED_FROM ? COL.redZone : COL.ink;
        g.strokeStyle = col;
        g.fillStyle = col;
        g.lineWidth = major ? 1.3 : 1;
        const inner = major ? r - 10 : r - 7;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1));
        g.lineTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        g.stroke();
        if (major) {
          g.font = `${l === TARGET ? 700 : 400} 9px ${FONT}`;
          g.fillText('−' + Math.abs(l), cx + Math.cos(a) * (r + 8), cy + Math.sin(a) * (r + 8));
        }
      }
      // The reference: a small triangle under the -14 tick.
      const at = rad(angleOf(TARGET));
      g.save();
      g.translate(cx + Math.cos(at) * (r - 14), cy + Math.sin(at) * (r - 14));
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
      g.font = `600 ${h < 80 ? 11 : 13}px ${FONT}`;
      g.fillText('LUFS', cx, top + span * 0.72); // inside the arc, clear of the housing at any height
      g.textAlign = 'right';
      g.font = `700 7.5px ${FONT}`;
      g.fillText('PEAK', w - 21, h - 9);

      // Bezel shadow falling on the face (an inset box-shadow would sit under the canvas).
      const shade = g.createLinearGradient(0, 0, 0, 12);
      shade.addColorStop(0, 'rgba(0,0,0,0.38)');
      shade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = shade;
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
      const tip = r + 4;
      g.strokeStyle = 'rgba(0,0,0,0.18)'; // soft shadow on the paper
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx + 2, cy + 1);
      g.lineTo(cx + 2 + Math.cos(a) * tip, cy + 1 + Math.sin(a) * tip);
      g.stroke();
      g.strokeStyle = COL.ink;
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a) * tip, cy + Math.sin(a) * tip);
      g.stroke();
      this._housing(g); // over the needle's base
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
