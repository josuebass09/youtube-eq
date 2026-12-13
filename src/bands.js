/* Bands, frequencies and EQ math. No DOM or Chrome APIs: testable in Node. */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  // Center frequencies per mode. `octaves` = spacing between bands (sets the Q).
  // `lowShelf`: the lowest band is a low-shelf (boosts/cuts everything below it, all the way down
  // to 20 Hz). Mode 31 doesn't use it: it already has a band at 20 Hz, and a shelf there would boost
  // infrasound (<20 Hz) that only wastes subwoofer excursion.
  const MODES = {
    8: { octaves: 1.3, lowShelf: true, freqs: [32, 80, 200, 500, 1200, 3000, 7000, 16000] },
    10: { octaves: 1, lowShelf: true, freqs: [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] },
    15: {
      octaves: 2 / 3,
      lowShelf: true,
      freqs: [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000],
    },
    31: {
      octaves: 1 / 3,
      freqs: [
        20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250,
        1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
      ],
    },
  };
  const MODE_LIST = [8, 10, 15, 31];

  const GAIN_MIN = -12;
  const GAIN_MAX = 12;
  const GAIN_STEP = 0.5;
  const PREAMP_MIN = -24;
  const PREAMP_MAX = 6;
  const BOOST_MIN = 0;
  const BOOST_MAX = 12;

  /** Q of a peaking filter whose bandwidth is `n` octaves. */
  function qForOctaves(n) {
    const p = Math.pow(2, n);
    return Math.sqrt(p) / (p - 1);
  }

  function isValidMode(count) {
    return Object.prototype.hasOwnProperty.call(MODES, count);
  }

  function getMode(count) {
    if (!isValidMode(count)) throw new Error('Invalid band mode: ' + count);
    const m = MODES[count];
    const types = m.freqs.map((_, i) => (i === 0 && m.lowShelf ? 'lowshelf' : 'peaking'));
    return { count: Number(count), freqs: m.freqs.slice(), q: qForOctaves(m.octaves), types };
  }

  function snap(value, step, min, max) {
    const v = Math.round(value / step) * step;
    const clamped = Math.min(max, Math.max(min, v));
    return Object.is(clamped, -0) ? 0 : clamped;
  }

  const clampGain = (db) => snap(Number(db) || 0, GAIN_STEP, GAIN_MIN, GAIN_MAX);
  const clampPreamp = (db) => snap(Number(db) || 0, GAIN_STEP, PREAMP_MIN, PREAMP_MAX);
  const clampBoost = (db) => snap(Number(db) || 0, GAIN_STEP, BOOST_MIN, BOOST_MAX);

  // ---------- pitch (transpose by semitones) ----------

  const PITCH_MIN = -12;
  const PITCH_MAX = 12;
  const clampPitch = (st) => snap(Number(st) || 0, 1, PITCH_MIN, PITCH_MAX);
  const pitchRatio = (st) => Math.pow(2, st / 12);

  /**
   * Pitch text, e.g. "-3 semitones (1 and a half tones down)".
   * t = translation function (YTEQ.t): bands.js doesn't depend on Chrome and is testable in Node.
   */
  function describePitch(st, t) {
    if (!st) return t('pitchOriginal');
    const n = Math.abs(st);
    const whole = Math.floor(n / 2);
    const half = n % 2 === 1;
    let tones;
    if (n === 12) tones = t('pitchOctave');
    else if (whole === 0) tones = t('pitchHalfTone');
    else if (whole === 1) tones = t(half ? 'pitchOneToneHalf' : 'pitchOneTone');
    else tones = t(half ? 'pitchTonesHalf' : 'pitchTones', [whole]);
    const semis = t(n === 1 ? 'pitchSemitone' : 'pitchSemitones', [(st > 0 ? '+' : '-') + n]);
    return t(st > 0 ? 'pitchUp' : 'pitchDown', [semis, tones]);
  }

  /**
   * Resamples a curve (freqsA, gainsA) at the frequencies freqsB.
   * Linear interpolation in log2(f); outside the range the nearest end value is repeated.
   * freqsA must be sorted in ascending order.
   */
  function remap(freqsA, gainsA, freqsB) {
    const n = Math.min(freqsA.length, gainsA.length);
    if (n === 0) return freqsB.map(() => 0);
    const xa = [];
    for (let i = 0; i < n; i++) xa.push(Math.log2(freqsA[i]));
    return freqsB.map((f) => {
      const x = Math.log2(f);
      if (x <= xa[0]) return gainsA[0];
      if (x >= xa[n - 1]) return gainsA[n - 1];
      let i = 1;
      while (xa[i] < x) i++;
      if (xa[i] === x) return gainsA[i];
      const t = (x - xa[i - 1]) / (xa[i] - xa[i - 1]);
      return gainsA[i - 1] + t * (gainsA[i] - gainsA[i - 1]);
    });
  }

  /** Converts gains from one mode to another, rounded to the slider step. */
  function remapGains(fromCount, gains, toCount) {
    return remap(getMode(fromCount).freqs, gains, getMode(toCount).freqs).map(clampGain);
  }

  /** Magnitude in dB of a biquad evaluated at frequency f. */
  function biquadDb(b0, b1, b2, a0, a1, a2, f, fs) {
    const w = (2 * Math.PI * f) / fs;
    const c1 = Math.cos(w);
    const s1 = Math.sin(w);
    const c2 = Math.cos(2 * w);
    const s2 = Math.sin(2 * w);
    const nr = b0 + b1 * c1 + b2 * c2;
    const ni = -(b1 * s1 + b2 * s2);
    const dr = a0 + a1 * c1 + a2 * c2;
    const di = -(a1 * s1 + a2 * s2);
    return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
  }

  /**
   * Response in dB of a "peaking" BiquadFilterNode (RBJ formulas, the same ones the Web Audio
   * spec uses) at frequency f.
   */
  function peakingResponseDb(f, f0, gainDb, q, fs) {
    if (!gainDb || f0 <= 0 || f0 >= fs / 2) return 0;
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f0) / fs;
    const alpha = Math.sin(w0) / (2 * q);
    const cosw0 = Math.cos(w0);
    return biquadDb(1 + alpha * A, -2 * cosw0, 1 - alpha * A, 1 + alpha / A, -2 * cosw0, 1 - alpha / A, f, fs);
  }

  /**
   * Response in dB of a "lowshelf" BiquadFilterNode (Web Audio uses slope S = 1 and ignores Q).
   * Full gain below f0, half at f0, ~0 dB above.
   */
  function lowshelfResponseDb(f, f0, gainDb, fs) {
    if (!gainDb || f0 <= 0) return 0;
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(f0, fs / 2)) / fs;
    const cosw0 = Math.cos(w0);
    const k = 2 * (Math.sin(w0) / 2) * Math.SQRT2 * Math.sqrt(A); // 2·alphaS·√A with S = 1
    return biquadDb(
      A * (A + 1 - (A - 1) * cosw0 + k),
      2 * A * (A - 1 - (A + 1) * cosw0),
      A * (A + 1 - (A - 1) * cosw0 - k),
      A + 1 + (A - 1) * cosw0 + k,
      -2 * (A - 1 + (A + 1) * cosw0),
      A + 1 + (A - 1) * cosw0 - k,
      f,
      fs,
    );
  }

  function bandResponseDb(type, f, f0, gainDb, q, fs) {
    return type === 'lowshelf' ? lowshelfResponseDb(f, f0, gainDb, fs) : peakingResponseDb(f, f0, gainDb, q, fs);
  }

  /**
   * Total EQ curve: sum in dB of all bands + offset (e.g. the preamp).
   * Optional `types` (per band: 'peaking' | 'lowshelf'); all peaking by default.
   */
  function curveDb(freqs, bandFreqs, gains, q, fs, offsetDb, types) {
    const out = new Float32Array(freqs.length);
    const rate = fs || 48000;
    for (let k = 0; k < freqs.length; k++) {
      let s = offsetDb || 0;
      for (let i = 0; i < bandFreqs.length; i++) {
        s += bandResponseDb(types ? types[i] : 'peaking', freqs[k], bandFreqs[i], gains[i], q, rate);
      }
      out[k] = s;
    }
    return out;
  }

  /** n frequencies spaced logarithmically between fMin and fMax (inclusive). */
  function logspace(fMin, fMax, n) {
    const out = new Float32Array(n);
    const a = Math.log(fMin);
    const b = Math.log(fMax);
    for (let i = 0; i < n; i++) out[i] = Math.exp(a + ((b - a) * i) / (n - 1));
    return out;
  }

  function formatFreq(f) {
    if (f < 1000) return String(f);
    return String(Math.round((f / 1000) * 100) / 100) + 'k';
  }

  /** With its unit, for tooltips and screen readers: "31.5 Hz", "1 kHz", "12.5 kHz". */
  function formatFreqUnit(f) {
    return f < 1000 ? f + ' Hz' : formatFreq(f).slice(0, -1) + ' kHz';
  }

  function formatDb(db) {
    const v = Math.round(db * 10) / 10;
    if (v === 0) return '0';
    return (v > 0 ? '+' : '') + (Number.isInteger(v) ? String(v) : v.toFixed(1));
  }

  YTEQ.bands = {
    MODE_LIST,
    GAIN_MIN,
    GAIN_MAX,
    GAIN_STEP,
    PREAMP_MIN,
    PREAMP_MAX,
    BOOST_MIN,
    BOOST_MAX,
    qForOctaves,
    isValidMode,
    getMode,
    snap,
    clampGain,
    clampPreamp,
    clampBoost,
    PITCH_MIN,
    PITCH_MAX,
    clampPitch,
    pitchRatio,
    describePitch,
    remap,
    remapGains,
    peakingResponseDb,
    lowshelfResponseDb,
    bandResponseDb,
    curveDb,
    logspace,
    formatFreq,
    formatFreqUnit,
    formatDb,
  };
})(globalThis);
