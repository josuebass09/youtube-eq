/* Canvas: espectro en tiempo real (barras de 1/6 de octava) + curva de respuesta real del EQ. */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  const F_MIN = 20;
  const F_MAX = 20000;
  const BARS = 60; // ~1/6 de octava en 10 octavas
  const SPEC_MIN = -100;
  const SPEC_MAX = -20;
  const TILT_DB_PER_OCT = 3; // compensa la caída natural de agudos en música (solo visual)
  const CURVE_RANGE = 15; // ±dB visibles para la curva
  const GRID_F = [
    [50, '50'], [100, '100'], [200, '200'], [500, '500'],
    [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k'],
  ];
  const GRID_DB = [-12, -6, 0, 6, 12];

  class Visualizer {
    /**
     * getModel() → { analyser, sampleRate, freqs, types, gains, q, offsetDb, enabled, playing }
     * offsetDb = preamp + ganancia de salida (desplaza la curva).
     */
    constructor(canvas, getModel) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.getModel = getModel;
      this.visible = false;
      this.running = false;
      this.raf = 0;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.curve = null;
      this.curveF = null;
      this.curveDirty = true;
      this.spec = null;
      this.ro = new ResizeObserver(() => {
        this._resize();
        if (!this.running) this.draw();
      });
      this.ro.observe(canvas);
    }

    setVisible(v) {
      this.visible = v;
      this.update();
    }

    markDirty() {
      this.curveDirty = true;
      if (!this.running && this.visible) this.draw();
    }

    /** Arranca/para el loop según visibilidad del panel, de la pestaña y si el video suena. */
    update() {
      const m = this.getModel();
      const should = this.visible && !document.hidden && m.playing && !!m.analyser;
      if (should && !this.running) {
        this.running = true;
        const loop = () => {
          if (!this.running) return;
          this.draw();
          this.raf = requestAnimationFrame(loop);
        };
        loop();
      } else if (!should && this.running) {
        this.running = false;
        cancelAnimationFrame(this.raf);
      }
      if (!this.running && this.visible) this.draw();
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
    }

    _x(f) {
      return (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * this.w;
    }

    _yCurve(db) {
      return this.h / 2 - (db / CURVE_RANGE) * (this.h / 2 - 6);
    }

    draw() {
      if (!this.w) this._resize();
      if (!this.w) return;
      const g = this.g;
      const m = this.getModel();
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.w, this.h);
      this._drawGrid(g);
      if (this.running && m.analyser) this._drawSpectrum(g, m);
      this._drawCurve(g, m);
    }

    _drawGrid(g) {
      g.lineWidth = 1;
      g.font = '10px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.textBaseline = 'bottom';
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      for (const [f, label] of GRID_F) {
        const x = Math.round(this._x(f)) + 0.5;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, this.h);
        g.stroke();
        g.fillText(label, x + 3, this.h - 2);
      }
      g.textBaseline = 'middle';
      g.textAlign = 'right';
      for (const db of GRID_DB) {
        const y = Math.round(this._yCurve(db)) + 0.5;
        g.strokeStyle = db === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)';
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(this.w, y);
        g.stroke();
        g.fillText((db > 0 ? '+' : '') + db, this.w - 4, y - 6);
      }
      g.textAlign = 'left';
    }

    _drawSpectrum(g, m) {
      const an = m.analyser;
      const len = an.frequencyBinCount;
      if (!this.spec || this.spec.length !== len) this.spec = new Float32Array(len);
      an.getFloatFrequencyData(this.spec);
      const binHz = m.sampleRate / an.fftSize;
      const ratio = Math.pow(F_MAX / F_MIN, 1 / BARS);
      const grad = g.createLinearGradient(0, this.h, 0, 0);
      grad.addColorStop(0, 'rgba(62,166,255,0.15)');
      grad.addColorStop(1, 'rgba(62,166,255,0.55)');
      g.fillStyle = grad;
      for (let b = 0; b < BARS; b++) {
        const f0 = F_MIN * Math.pow(ratio, b);
        const f1 = f0 * ratio;
        const i0 = Math.min(len - 1, Math.floor(f0 / binHz));
        const i1 = Math.min(len - 1, Math.max(i0, Math.ceil(f1 / binHz)));
        let mx = -Infinity;
        for (let i = i0; i <= i1; i++) if (this.spec[i] > mx) mx = this.spec[i];
        if (!Number.isFinite(mx)) continue;
        mx += TILT_DB_PER_OCT * Math.log2(Math.sqrt(f0 * f1) / 1000);
        const v = Math.min(1, Math.max(0, (mx - SPEC_MIN) / (SPEC_MAX - SPEC_MIN)));
        if (v <= 0) continue;
        const x0 = this._x(f0);
        const x1 = this._x(f1);
        g.fillRect(x0 + 0.5, this.h - v * this.h, Math.max(1, x1 - x0 - 1), v * this.h);
      }
    }

    _drawCurve(g, m) {
      if (this.curveDirty || !this.curve) {
        const n = Math.max(2, Math.round(this.w / 2));
        this.curveF = B.logspace(F_MIN, F_MAX, n);
        this.curve = B.curveDb(this.curveF, m.freqs, m.gains, m.q, m.sampleRate, m.offsetDb, m.types);
        this.curveDirty = false;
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
      const color = m.enabled ? '246,173,85' : '160,160,170';
      g.lineWidth = 2;
      g.strokeStyle = `rgba(${color},${m.enabled ? 1 : 0.6})`;
      g.setLineDash(m.enabled ? [] : [5, 4]);
      g.stroke();
      g.setLineDash([]);
      g.lineTo(this.w, y0);
      g.lineTo(0, y0);
      g.closePath();
      g.fillStyle = `rgba(${color},0.12)`;
      g.fill();
    }
  }

  YTEQ.Visualizer = Visualizer;
})(globalThis);
