'use strict';
// Pitch shifting tests (DSP in src/pitch-worklet.js, no Web Audio).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file = path.join(__dirname, '..', 'src', 'pitch-worklet.js');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
const { PitchShifter, fftSizeFor } = ctx.YTEQ_PITCH;

const SR = 48000;
const N = fftSizeFor(SR);

/** Runs `x` through the shifter in blocks of 128 (like the AudioWorklet). ratio can be a function of the block. */
function run(x, ratio) {
  const sh = new PitchShifter(N);
  const y = new Float32Array(x.length);
  for (let i = 0, b = 0; i < x.length; i += 128, b++) {
    const r = typeof ratio === 'function' ? ratio(b) : ratio;
    sh.process(x.subarray(i, i + 128), y.subarray(i, i + 128), r);
  }
  return y;
}

function sines(freqs, amp, secs) {
  const x = new Float32Array(Math.round(SR * secs));
  for (let i = 0; i < x.length; i++) {
    let v = 0;
    for (const f of freqs) v += amp * Math.sin((2 * Math.PI * f * i) / SR);
    x[i] = v;
  }
  return x;
}

/** Amplitude of component `f` in sig[start, start+n) (Goertzel). */
function amp(sig, f, start, n) {
  let s1 = 0;
  let s2 = 0;
  const c = 2 * Math.cos((2 * Math.PI * f) / SR);
  for (let i = 0; i < n; i++) {
    const s = sig[start + i] + c * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2))) / n;
}

test('window size: 4096 at 44.1/48 kHz, 8192 at 96 kHz', () => {
  assert.equal(fftSizeFor(44100), 4096);
  assert.equal(fftSizeFor(48000), 4096);
  assert.equal(fftSizeFor(96000), 8192);
});

test('shifts the note to the target frequency without losing volume', () => {
  const x = sines([440], 0.3, 1.5);
  for (const st of [-12, -5, -1, 1, 2, 7, 12]) {
    const y = run(x, Math.pow(2, st / 12));
    const target = 440 * Math.pow(2, st / 12);
    // 100 ms windows: steady volume, no beating
    for (let s = 24000; s + 4800 <= y.length; s += 4800) {
      const a = amp(y, target, s, 4800);
      assert.ok(Math.abs(a - 0.3) < 0.01, `${st} st: amplitude ${a.toFixed(4)} at ${s}`);
    }
    assert.ok(amp(y, 440, 24000, 24000) < 0.01, `${st} st: original 440 Hz tone remains`);
  }
});

test('bass: shifts low E (E1) down a whole tone cleanly', () => {
  const freqs = [41.2, 82.4, 123.6];
  const y = run(sines(freqs, 0.2, 3), Math.pow(2, -2 / 12));
  for (const f of freqs) {
    const a = amp(y, f * Math.pow(2, -2 / 12), 48000, 96000);
    assert.ok(Math.abs(a - 0.2) < 0.012, `${f} Hz: ${a.toFixed(4)}`);
  }
});

test('shifting up produces no audible aliasing', () => {
  // 20 kHz shifted up 5 semitones is out of band: it must not come back mirrored as 21.3 kHz
  const r = Math.pow(2, 5 / 12);
  const y = run(sines([20000], 0.3, 1), r);
  assert.ok(amp(y, SR - 20000 * r, 24000, 24000) < 0.01);
});

test('silence, live pitch changes and reset produce no NaNs or spikes', () => {
  const x = sines([220, 660], 0.3, 2);
  x.fill(0, 0, 20000); // starts in silence
  const steps = [1, 1.0595, 0.5, 2, 0.749, 1.335];
  const y = run(x, (b) => steps[Math.floor(b / 60) % steps.length]);
  let peak = 0;
  for (const v of y) {
    assert.ok(Number.isFinite(v));
    peak = Math.max(peak, Math.abs(v));
  }
  assert.ok(peak < 0.9, `peak ${peak}`);

  const sh = new PitchShifter(N);
  const out = new Float32Array(128);
  for (let i = 0; i < 100; i++) sh.process(x.subarray(30000 + i * 128, 30128 + i * 128), out, 1.2);
  sh.reset();
  sh.process(new Float32Array(128), out, 1.2);
  assert.ok(out.every((v) => v === 0), 'no stale audio after reset');
});
