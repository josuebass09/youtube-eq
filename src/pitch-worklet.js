/*
 * Cambio de tono (transponer) sin cambiar la velocidad.
 *
 * Por canal, en dos pasos:
 *  1. Estirar el audio en el tiempo ×r con un phase vocoder (ventanas Hann de N muestras,
 *     salto de análisis Ha = N/4, salto de síntesis Hs = Ha·r) con "phase locking" por picos
 *     (Laroche & Dolson, 1999): cada pico del espectro arrastra a su región (los bins hasta el
 *     mínimo con el pico vecino) con la misma rotación de fase, así se conserva la forma de
 *     cada parcial y no hay batidos ni pérdida de volumen.
 *  2. Re-muestrear ese audio estirado leyéndolo a velocidad r (sinc con ventana, filtrado para
 *     no generar aliasing al subir): vuelve a durar lo mismo y todo suena r veces más agudo.
 *
 * r = Hs/Ha con Hs entero: error de afinación < 1 cent.
 * Latencia ≈ N − Ha muestras (≈64 ms a 48 kHz); por eso el motor saca este nodo del grafo
 * cuando el tono es 0.
 *
 * Este archivo se carga como módulo de AudioWorklet (registra 'yteq-pitch') y también desde
 * los tests en Node (expone PitchShifter).
 */
(function (root) {
  'use strict';

  const TWO_PI = 2 * Math.PI;
  const MIN_RATIO = 0.5; // −12 semitonos
  const MAX_RATIO = 2; // +12 semitonos
  const TAPS = 8; // sinc: muestras a cada lado
  const PHASES = 512; // resolución de la tabla del sinc

  /** Tamaño de ventana ≈85 ms redondeado a potencia de 2 (4096 a 44.1/48 kHz). */
  function fftSizeFor(sampleRate) {
    return Math.pow(2, Math.round(Math.log2(sampleRate * 0.085)));
  }

  class FFT {
    constructor(n) {
      this.n = n;
      this.cos = new Float64Array(n / 2);
      this.sin = new Float64Array(n / 2);
      for (let i = 0; i < n / 2; i++) {
        this.cos[i] = Math.cos((TWO_PI * i) / n);
        this.sin[i] = Math.sin((TWO_PI * i) / n);
      }
      this.rev = new Uint32Array(n);
      const bits = Math.log2(n);
      for (let i = 0; i < n; i++) {
        let r = 0;
        for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
        this.rev[i] = r;
      }
    }

    /** In-place, sin normalizar. inverse = true usa e^{+i}. */
    run(re, im, inverse) {
      const { n, rev, cos, sin } = this;
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) {
          let t = re[i];
          re[i] = re[j];
          re[j] = t;
          t = im[i];
          im[i] = im[j];
          im[j] = t;
        }
      }
      const sign = inverse ? 1 : -1;
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1;
        const step = n / size;
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = sign * sin[k * step];
          for (let a = k; a < n; a += size) {
            const b = a + half;
            const xr = re[b] * wr - im[b] * wi;
            const xi = re[b] * wi + im[b] * wr;
            re[b] = re[a] - xr;
            im[b] = im[a] - xi;
            re[a] += xr;
            im[a] += xi;
          }
        }
      }
    }
  }

  class PitchShifter {
    constructor(n = 4096, osamp = 4) {
      const bins = n / 2 + 1;
      this.n = n;
      this.half = n / 2;
      this.ha = n / osamp;
      this.latency = n - this.ha;
      this.fft = new FFT(n);
      this.win = new Float64Array(n);
      for (let i = 0; i < n; i++) this.win[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / n);

      this.inFifo = new Float64Array(n);
      this.outFifo = new Float64Array(this.ha);
      this.rover = this.latency;

      // phase vocoder
      this.re = new Float64Array(n);
      this.im = new Float64Array(n);
      this.prevRe = new Float64Array(bins);
      this.prevIm = new Float64Array(bins);
      this.power = new Float64Array(bins);
      this.peaks = new Int32Array(bins);
      this.rot = new Float64Array(bins); // rotación de fase acumulada por bin (síntesis − análisis)
      this.rotNext = new Float64Array(bins);
      this.acc = new Float64Array(n); // overlap-add
      this.wacc = new Float64Array(n); // suma de ventanas² para normalizar

      // re-muestreo del audio estirado
      this.sbuf = new Float64Array(n + 2 * TAPS + 2);
      this.kernel = new Float64Array((PHASES + 1) * 2 * TAPS);
      this.kernelHs = 0;
      this._resetStretch();
    }

    reset() {
      for (const a of [this.inFifo, this.outFifo, this.prevRe, this.prevIm, this.rot, this.acc, this.wacc]) a.fill(0);
      this.rover = this.latency;
      this._resetStretch();
    }

    _resetStretch() {
      this.sbuf.fill(0);
      this.sLen = 2 * TAPS; // ceros iniciales para que el sinc tenga muestras a ambos lados
      this.pos = TAPS * this.ha; // posición de lectura, en unidades de 1/Ha (exacto)
    }

    /** Procesa input → output (mismo largo). ratio > 1 sube el tono. */
    process(input, output, ratio) {
      const { latency, n } = this;
      for (let i = 0; i < input.length; i++) {
        this.inFifo[this.rover] = input[i];
        output[i] = this.outFifo[this.rover - latency];
        if (++this.rover >= n) {
          this.rover = latency;
          this._frame(ratio);
        }
      }
    }

    _frame(ratio) {
      const r = Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio || 1));
      const hs = Math.round(this.ha * r);
      this._stretch(hs);
      this._resample(hs);
      this.inFifo.copyWithin(0, this.ha);
    }

    /** Analiza la ventana actual y suma una ventana sintetizada; deja hs muestras listas en sbuf. */
    _stretch(hs) {
      const { n, half, ha, re, im, win, power, peaks, prevRe, prevIm, acc, wacc } = this;

      for (let i = 0; i < n; i++) {
        re[i] = this.inFifo[i] * win[i];
        im[i] = 0;
      }
      this.fft.run(re, im, false);

      // Picos: máximos locales en ±2 bins.
      let maxP = 0;
      for (let k = 0; k <= half; k++) {
        power[k] = re[k] * re[k] + im[k] * im[k];
        if (power[k] > maxP) maxP = power[k];
      }
      const floor = Math.max(maxP * 1e-12, 1e-24);
      let np = 0;
      for (let k = 2; k <= half - 2; k++) {
        const p = power[k];
        if (p > floor && p > power[k - 1] && p >= power[k + 1] && p > power[k - 2] && p >= power[k + 2]) {
          peaks[np++] = k;
        }
      }

      const expct = (TWO_PI * ha) / n; // giro de fase esperado por bin entre ventanas
      const rot = this.rot;
      const rotNext = this.rotNext;
      rotNext.fill(0);
      let lo = 0;
      for (let i = 0; i < np; i++) {
        const kp = peaks[i];
        // Región del pico: hasta el mínimo entre este pico y el siguiente.
        let hi = half;
        if (i + 1 < np) {
          hi = kp;
          for (let k = kp + 1; k < peaks[i + 1]; k++) if (power[k] < power[hi]) hi = k;
          if (hi === kp) hi = peaks[i + 1] - 1;
        }

        // Frecuencia real del pico (en bins) por cuánto giró su fase desde la ventana anterior.
        const dr = re[kp] * prevRe[kp] + im[kp] * prevIm[kp];
        const di = im[kp] * prevRe[kp] - re[kp] * prevIm[kp];
        let d = Math.atan2(di, dr) - kp * expct;
        d -= TWO_PI * Math.round(d / TWO_PI);
        const freq = kp + (d * n) / (TWO_PI * ha);

        // Rotación para que la fase avance según el salto de síntesis (hs) y no el de análisis.
        let theta = rot[kp] + (TWO_PI * freq * (hs - ha)) / n;
        theta -= TWO_PI * Math.round(theta / TWO_PI);
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        for (let k = lo; k <= hi; k++) {
          rotNext[k] = theta;
          prevRe[k] = re[k];
          prevIm[k] = im[k];
          const x = re[k];
          re[k] = x * c - im[k] * s;
          im[k] = x * s + im[k] * c;
        }
        lo = hi + 1;
      }
      for (let k = lo; k <= half; k++) {
        // Sin picos (silencio): igual hay que recordar el espectro.
        prevRe[k] = re[k];
        prevIm[k] = im[k];
      }
      this.rot = rotNext;
      this.rotNext = rot;

      // IFFT de la mitad positiva: DC y Nyquist van una sola vez.
      re[0] *= 0.5;
      im[0] *= 0.5;
      re[half] *= 0.5;
      im[half] *= 0.5;
      for (let k = half + 1; k < n; k++) re[k] = im[k] = 0;
      this.fft.run(re, im, true);

      const scale = 2 / n;
      for (let i = 0; i < n; i++) {
        acc[i] += win[i] * re[i] * scale;
        wacc[i] += win[i] * win[i];
      }
      // Las primeras hs muestras ya no reciben más ventanas: normalizar y pasarlas a sbuf.
      const sbuf = this.sbuf;
      let j = this.sLen;
      for (let i = 0; i < hs; i++) sbuf[j++] = acc[i] / Math.max(wacc[i], 0.25);
      this.sLen = j;
      acc.copyWithin(0, hs);
      acc.fill(0, n - hs);
      wacc.copyWithin(0, hs);
      wacc.fill(0, n - hs);
    }

    /** Lee Ha muestras de sbuf avanzando hs/Ha por muestra → outFifo. */
    _resample(hs) {
      const { ha, sbuf, outFifo } = this;
      if (hs !== this.kernelHs) this._makeKernel(hs);
      const kernel = this.kernel;
      const w = 2 * TAPS;
      let pos = this.pos;
      for (let j = 0; j < ha; j++) {
        const idx = Math.floor(pos / ha);
        const frac = (pos - idx * ha) / ha;
        const row = Math.round(frac * PHASES) * w;
        const base = idx - TAPS + 1;
        let sum = 0;
        for (let t = 0; t < w; t++) sum += sbuf[base + t] * kernel[row + t];
        outFifo[j] = sum;
        pos += hs;
      }
      const drop = Math.floor(pos / ha) - TAPS;
      sbuf.copyWithin(0, drop, this.sLen);
      this.sLen -= drop;
      this.pos = pos - drop * ha;
    }

    /** Tabla de sinc con ventana Blackman; al subir el tono corta en Nyquist/r (anti-aliasing). */
    _makeKernel(hs) {
      this.kernelHs = hs;
      const fc = 0.95 * Math.min(1, this.ha / hs);
      const w = 2 * TAPS;
      for (let p = 0; p <= PHASES; p++) {
        const frac = p / PHASES;
        let sum = 0;
        for (let t = 0; t < w; t++) {
          const x = t - TAPS + 1 - frac; // distancia de la muestra a la posición de lectura
          const sinc = x === 0 ? 1 : Math.sin(Math.PI * fc * x) / (Math.PI * fc * x);
          const win = 0.42 + 0.5 * Math.cos((Math.PI * x) / TAPS) + 0.08 * Math.cos((TWO_PI * x) / TAPS);
          const v = Math.abs(x) >= TAPS ? 0 : sinc * win;
          this.kernel[p * w + t] = v;
          sum += v;
        }
        for (let t = 0; t < w; t++) this.kernel[p * w + t] /= sum;
      }
    }
  }

  if (typeof registerProcessor === 'function') {
    class PitchProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [{ name: 'ratio', defaultValue: 1, minValue: MIN_RATIO, maxValue: MAX_RATIO, automationRate: 'k-rate' }];
      }

      constructor() {
        super();
        this.size = fftSizeFor(sampleRate); // global del AudioWorkletGlobalScope
        this.shifters = [];
        this.idle = true;
      }

      process(inputs, outputs, params) {
        const input = inputs[0];
        const output = outputs[0];
        if (!input || !input.length) {
          // Desconectado: vaciar para que al volver no salga audio viejo.
          if (!this.idle) this.shifters.forEach((s) => s.reset());
          this.idle = true;
          return true;
        }
        this.idle = false;
        const ratio = params.ratio[0];
        for (let c = 0; c < output.length; c++) {
          const sh = this.shifters[c] || (this.shifters[c] = new PitchShifter(this.size));
          sh.process(input[c] || input[0], output[c], ratio);
        }
        return true;
      }
    }
    registerProcessor('yteq-pitch', PitchProcessor);
  }

  root.YTEQ_PITCH = { PitchShifter, fftSizeFor, MIN_RATIO, MAX_RATIO };
})(globalThis);
