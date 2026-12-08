/*
 * Pitch shifting (transposition) without changing speed.
 *
 * Per channel, in two steps:
 *  1. Stretch the audio in time ×r with a phase vocoder (Hann windows of N samples,
 *     analysis hop Ha = N/4, synthesis hop Hs = Ha·r) with peak "phase locking"
 *     (Laroche & Dolson, 1999): each spectral peak carries its region (the bins up to the
 *     minimum shared with the neighboring peak) with the same phase rotation, which preserves
 *     the shape of each partial with no beating or loss of volume.
 *  2. Resample the stretched audio by reading it at speed r (windowed sinc, filtered so that
 *     raising the pitch doesn't alias): it lasts the original length again and everything
 *     sounds r times higher.
 *
 * r = Hs/Ha with integer Hs: tuning error < 1 cent.
 * Latency ≈ N − Ha samples (≈64 ms at 48 kHz); that's why the engine takes this node out of the
 * graph when the pitch is 0.
 *
 * This file is loaded as an AudioWorklet module (registers 'yteq-pitch') and also by the
 * Node tests (exposes PitchShifter).
 */
(function (root) {
  'use strict';

  const TWO_PI = 2 * Math.PI;
  const MIN_RATIO = 0.5; // −12 semitones
  const MAX_RATIO = 2; // +12 semitones
  const TAPS = 8; // sinc: samples on each side
  const PHASES = 512; // sinc table resolution

  /** Window size ≈85 ms rounded to a power of 2 (4096 at 44.1/48 kHz). */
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

    /** In place, unnormalized. inverse = true uses e^{+i}. */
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
      this.rot = new Float64Array(bins); // accumulated phase rotation per bin (synthesis − analysis)
      this.rotNext = new Float64Array(bins);
      this.acc = new Float64Array(n); // overlap-add
      this.wacc = new Float64Array(n); // sum of window² for normalization

      // resampling of the stretched audio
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
      this.sLen = 2 * TAPS; // leading zeros so the sinc has samples on both sides
      this.pos = TAPS * this.ha; // read position, in units of 1/Ha (exact)
    }

    /** Processes input → output (same length). ratio > 1 raises the pitch. */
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

    /** Analyzes the current window and adds a synthesized window; leaves hs samples ready in sbuf. */
    _stretch(hs) {
      const { n, half, ha, re, im, win, power, peaks, prevRe, prevIm, acc, wacc } = this;

      for (let i = 0; i < n; i++) {
        re[i] = this.inFifo[i] * win[i];
        im[i] = 0;
      }
      this.fft.run(re, im, false);

      // Peaks: local maxima within ±2 bins.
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

      const expct = (TWO_PI * ha) / n; // expected phase advance per bin between windows
      const rot = this.rot;
      const rotNext = this.rotNext;
      rotNext.fill(0);
      let lo = 0;
      for (let i = 0; i < np; i++) {
        const kp = peaks[i];
        // Peak region: up to the minimum between this peak and the next one.
        let hi = half;
        if (i + 1 < np) {
          hi = kp;
          for (let k = kp + 1; k < peaks[i + 1]; k++) if (power[k] < power[hi]) hi = k;
          if (hi === kp) hi = peaks[i + 1] - 1;
        }

        // True frequency of the peak (in bins), from how far its phase rotated since the previous window.
        const dr = re[kp] * prevRe[kp] + im[kp] * prevIm[kp];
        const di = im[kp] * prevRe[kp] - re[kp] * prevIm[kp];
        let d = Math.atan2(di, dr) - kp * expct;
        d -= TWO_PI * Math.round(d / TWO_PI);
        const freq = kp + (d * n) / (TWO_PI * ha);

        // Rotation so the phase advances by the synthesis hop (hs) instead of the analysis hop.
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
        // No peaks (silence): the spectrum still has to be remembered.
        prevRe[k] = re[k];
        prevIm[k] = im[k];
      }
      this.rot = rotNext;
      this.rotNext = rot;

      // IFFT of the positive half: DC and Nyquist are counted only once.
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
      // The first hs samples won't get any more windows: normalize them and move them to sbuf.
      const sbuf = this.sbuf;
      let j = this.sLen;
      for (let i = 0; i < hs; i++) sbuf[j++] = acc[i] / Math.max(wacc[i], 0.25);
      this.sLen = j;
      acc.copyWithin(0, hs);
      acc.fill(0, n - hs);
      wacc.copyWithin(0, hs);
      wacc.fill(0, n - hs);
    }

    /** Reads Ha samples from sbuf, advancing hs/Ha per sample → outFifo. */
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

    /** Sinc table with a Blackman window; when raising the pitch it cuts off at Nyquist/r (anti-aliasing). */
    _makeKernel(hs) {
      this.kernelHs = hs;
      const fc = 0.95 * Math.min(1, this.ha / hs);
      const w = 2 * TAPS;
      for (let p = 0; p <= PHASES; p++) {
        const frac = p / PHASES;
        let sum = 0;
        for (let t = 0; t < w; t++) {
          const x = t - TAPS + 1 - frac; // distance from the sample to the read position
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
        this.size = fftSizeFor(sampleRate); // AudioWorkletGlobalScope global
        this.shifters = [];
        this.idle = true;
      }

      process(inputs, outputs, params) {
        const input = inputs[0];
        const output = outputs[0];
        if (!input || !input.length) {
          // Disconnected: flush so stale audio doesn't play when it reconnects.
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
