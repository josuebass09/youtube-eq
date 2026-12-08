/* Bandas, frecuencias y matemática del EQ. Sin DOM ni APIs de Chrome: se puede testear en Node. */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  // Frecuencias centrales por modo. `octaves` = separación entre bandas (define el Q).
  // `lowShelf`: la banda más baja es low-shelf (sube/baja todo lo que está debajo, hasta 20 Hz
  // completo). El modo 31 no lo usa: ya tiene banda en 20 Hz y un shelf ahí reforzaría
  // infrasonidos (<20 Hz) que solo gastan excursión del subwoofer.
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

  /** Q de un filtro peaking cuyo ancho de banda es `n` octavas. */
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

  // ---------- tono (transponer en semitonos) ----------

  const PITCH_MIN = -12;
  const PITCH_MAX = 12;
  const clampPitch = (st) => snap(Number(st) || 0, 1, PITCH_MIN, PITCH_MAX);
  const pitchRatio = (st) => Math.pow(2, st / 12);

  /**
   * Texto del tono, p. ej. "-3 semitonos (1 tono y medio abajo)".
   * t = función de traducción (YTEQ.t): bands.js no depende de Chrome y se puede testear en Node.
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
   * Re-muestrea una curva (freqsA, gainsA) en las frecuencias freqsB.
   * Interpolación lineal en log2(f); fuera del rango se repite el extremo.
   * freqsA debe estar ordenado de menor a mayor.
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

  /** Pasa ganancias de un modo a otro, redondeadas al paso del slider. */
  function remapGains(fromCount, gains, toCount) {
    return remap(getMode(fromCount).freqs, gains, getMode(toCount).freqs).map(clampGain);
  }

  /** Magnitud en dB de un biquad evaluado en la frecuencia f. */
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
   * Respuesta en dB de un BiquadFilterNode "peaking" (fórmulas RBJ, las mismas de la spec
   * de Web Audio) en la frecuencia f.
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
   * Respuesta en dB de un BiquadFilterNode "lowshelf" (Web Audio usa pendiente S = 1 e ignora Q).
   * Ganancia completa por debajo de f0, la mitad en f0, ~0 dB por encima.
   */
  function lowshelfResponseDb(f, f0, gainDb, fs) {
    if (!gainDb || f0 <= 0) return 0;
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(f0, fs / 2)) / fs;
    const cosw0 = Math.cos(w0);
    const k = 2 * (Math.sin(w0) / 2) * Math.SQRT2 * Math.sqrt(A); // 2·alphaS·√A con S = 1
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
   * Curva total del EQ: suma en dB de todas las bandas + offset (p. ej. el preamp).
   * `types` opcional (por banda: 'peaking' | 'lowshelf'); por defecto todas peaking.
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

  /** n frecuencias repartidas en escala logarítmica entre fMin y fMax (incluidos). */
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
    formatDb,
  };
})(globalThis);
