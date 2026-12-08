/* Presets as control points [frequency, dB]: they adapt to any band mode. */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;

  // Approximate starting values: fine-tune by ear.
  // name = stable id (saved as "b:<name>", don't translate); msg = key of the display name in _locales.
  const BUILTIN = [
    { name: 'Flat', msg: 'presetFlat', points: [[1000, 0]], preampDb: 0 },
    {
      // Small speakers can't reproduce sub-bass: cut <40 Hz and boost 80–150 Hz,
      // where bass is actually perceived, without wasting power on what the cone can't move.
      name: 'Parlantes',
      msg: 'presetSpeakers',
      points: [
        [20, -4], [40, 0], [80, 4], [125, 4], [250, 1], [500, -1],
        [1000, 0], [3000, -1], [6000, 1], [12000, 2], [20000, 1],
      ],
      preampDb: -5,
    },
    {
      // For subwoofers that reach 20 Hz: boosts sub-bass (20–60 Hz) and cleans up the 200–400 Hz
      // range a little, which sounds "muddy" with a lot of bass.
      name: 'Subwoofer',
      msg: 'presetSubwoofer',
      points: [
        [20, 6], [31.5, 6], [40, 5], [63, 3.5], [100, 1.5], [160, 0],
        [250, -1], [400, -1], [630, 0], [20000, 0],
      ],
      preampDb: -8,
    },
    {
      name: 'Bass Boost',
      msg: 'presetBassBoost',
      points: [[32, 6], [63, 6], [125, 4], [250, 1.5], [500, 0], [20000, 0]],
      preampDb: -6,
    },
    {
      name: 'Voz',
      msg: 'presetVoice',
      points: [
        [32, -3], [100, -2], [250, -1], [500, 0], [1000, 1.5],
        [2500, 3], [4000, 2.5], [8000, 0], [16000, -1],
      ],
      preampDb: -3,
    },
    {
      name: 'Loudness',
      msg: 'presetLoudness',
      points: [[32, 5], [100, 3], [300, 0.5], [1000, 0], [4000, 0.5], [8000, 2], [16000, 4]],
      preampDb: -5,
    },
    {
      name: 'Agudos',
      msg: 'presetTreble',
      points: [[1000, 0], [2000, 0.5], [4000, 2], [8000, 4], [16000, 5]],
      preampDb: -5,
    },
  ];

  function toGains(points, freqs) {
    return B.remap(points.map((p) => p[0]), points.map((p) => p[1]), freqs).map(B.clampGain);
  }

  function fromGains(name, freqs, gains, preampDb) {
    return { name, points: freqs.map((f, i) => [f, gains[i]]), preampDb };
  }

  /** id = "b:<name>" (built-in) or "u:<name>" (user). */
  function find(id, userPresets) {
    if (typeof id !== 'string') return null;
    const name = id.slice(2);
    if (id.startsWith('b:')) return BUILTIN.find((p) => p.name === name) || null;
    if (id.startsWith('u:')) return (userPresets || []).find((p) => p.name === name) || null;
    return null;
  }

  YTEQ.presets = { BUILTIN, toGains, fromGains, find };
})(globalThis);
