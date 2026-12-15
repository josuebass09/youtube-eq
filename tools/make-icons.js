'use strict';
// Generates icons/16.png, 32.png, 48.png and 128.png with no dependencies (PNG written by hand with zlib).
// The icon is a miniature of the panel: walnut end cheeks, a graphite face, and fader caps set to an
// EQ curve, with the curve glowing behind them like the panel's display. Colors come from styles/panel.css.
// Usage: npm run icons
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { crc32 } = require('./lib');

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bits
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // "none" filter
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Tokens from styles/panel.css.
const C = {
  walnut: [91, 58, 34],
  walnutHi: [107, 69, 41],
  walnutDk: [46, 27, 14],
  faceHi: [49, 50, 54],
  face: [38, 39, 42],
  faceLo: [32, 33, 36],
  edgeHi: [69, 70, 75],
  edgeLo: [17, 17, 18],
  well: [5, 5, 6],
  legendMute: [163, 157, 144],
  cyan: [61, 232, 255],
  core: [201, 248, 255],
  capHi: [185, 185, 189],
  capMid: [142, 142, 147],
  capLo: [108, 108, 113],
  capLine: [244, 241, 234],
};

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Signed distance to a rounded rectangle centered at (cx, cy) with half sizes hw, hh and radius r. */
function sdRoundRect(u, v, cx, cy, hw, hh, r) {
  const qx = Math.abs(u - cx) - hw + r;
  const qy = Math.abs(v - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * The EQ curve across the face, x in [0, 1] from the lowest band to the highest, returned as the height
 * in [0, 1] from the top: a bass bump, a scooped mid and a high shelf, like a typical "smile" setting.
 */
function eqCurve(x) {
  const bell = (m, w) => Math.exp(-(((x - m) / w) ** 2));
  const shelf = (m, w) => 1 / (1 + Math.exp(-(x - m) / w));
  return 0.5 - 0.16 * bell(0.12, 0.16) + 0.13 * bell(0.5, 0.17) - 0.12 * shelf(0.86, 0.07);
}

/**
 * Each size gets its own drawing: the big ones show the whole console, the small ones keep only
 * what survives at that size (fewer faders, a stronger curve and no glow at 16 and 32 px).
 */
// Toolbar sizes: a lighter face, a brighter rim and a bolder curve, so the icon still stands out on
// Chrome's dark toolbar, whose gray is close to the panel's graphite. The curve is thicker and stays cyan.
const SMALL = { face: [[84, 86, 92], [62, 64, 69]], rim: [140, 142, 148], core: 0.45 };

const DESIGNS = {
  128: { faders: 5, amp: 1, cheek: 0.115, ticks: true, grain: true, cap: [0.068, 0.046], line: 0.024, glow: 0.45, capDetail: true },
  48: { faders: 5, amp: 1.05, cheek: 0.12, ticks: false, grain: true, cap: [0.07, 0.05], line: 0.032, glow: 0.35, capDetail: true },
  32: { faders: 4, amp: 1.2, cheek: 0.125, ticks: false, grain: false, cap: [0.08, 0.06], line: 0.07, glow: 0.15, capDetail: false, ...SMALL },
  16: { faders: 3, amp: 1.35, cheek: 0.125, ticks: false, grain: false, cap: [0.1, 0.075], line: 0.105, glow: 0, capDetail: false, ...SMALL },
};

const SLOT_TOP = 0.15;
const SLOT_BOTTOM = 0.85;

/** Height of the curve at face position x for a design, with the design's amplitude. */
const curveAt = (d, x) => 0.5 + d.amp * (eqCurve(x) - 0.5);

/** The curve as a polyline in tile coordinates, inset a little from the cheeks. */
function curveFor(d) {
  const faceL = d.cheek + 0.015;
  const faceR = 1 - d.cheek - 0.015;
  const poly = [];
  for (let i = 0; i <= 160; i++) {
    const x = i / 160;
    poly.push([faceL + (faceR - faceL) * x, curveAt(d, x)]);
  }
  return poly;
}

function distToPoly(u, v, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp01(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy));
    const d = Math.hypot(u - ax - dx * t, v - ay - dy * t);
    if (d < best) best = d;
  }
  return best;
}

function makeSampler(size) {
  const d = DESIGNS[size];
  const n = d.faders;
  const faceL = d.cheek;
  const faceR = 1 - d.cheek;
  const pitch = (faceR - faceL) / n;
  const xs = Array.from({ length: n }, (_, i) => faceL + pitch * (i + 0.5));
  // Each cap sits on the curve, at its band's position across the inset face.
  const levels = xs.map((x) => curveAt(d, (x - faceL - 0.015) / (faceR - faceL - 0.03)));
  const poly = curveFor(d);
  const [capW, capH] = d.cap;
  const slotW = Math.max(0.016, capW * 0.24);

  /** Color and alpha of point (u, v) in [0,1]², composited front to back over the tile. */
  return function sample(u, v) {
    // Tile: rounded square.
    if (sdRoundRect(u, v, 0.5, 0.5, 0.5, 0.5, 0.2) > 0) return null;

    let c;
    if (u < faceL || u > faceR) {
      // Walnut end cheeks with vertical grain, rounded like the panel's side pieces.
      const local = u < faceL ? u / faceL : (1 - u) / (1 - faceR);
      c = C.walnut;
      if (d.grain) {
        const t = u * 70 + 1.4 * Math.sin(v * 7.3 + u * 11) + 0.5 * Math.sin(v * 21 + 1.7);
        const s = 0.5 + 0.5 * Math.sin(t * Math.PI);
        c = mix(c, C.walnutHi, s * s * 0.8);
        if (s < 0.12) c = mix(c, C.walnutDk, 0.45);
      }
      const roll = 0.72 + 0.38 * Math.sin(Math.PI * clamp01(local * 0.9 + 0.1));
      c = c.map((x) => x * roll);
      // Dark seam where the wood meets the face.
      if (local > 0.86) c = mix(c, C.edgeLo, 0.85);
    } else {
      // Graphite face, lighter at the top, with a faint horizontal brush.
      c = d.face ? mix(d.face[0], d.face[1], v) : v < 0.5 ? mix(C.faceHi, C.face, v * 2) : mix(C.face, C.faceLo, (v - 0.5) * 2);
      const brush = Math.sin(v * 517.3) * Math.sin(v * 1311.7 + u * 3) * 2.2;
      c = c.map((x) => x + brush);
      // Rim so the tile keeps its outline on Chrome's dark toolbar.
      const rim = sdRoundRect(u, v, 0.5, 0.5, 0.5, 0.5, 0.2);
      if (rim > -0.022) c = mix(c, d.rim || C.edgeHi, v < 0.5 ? 0.9 : 0.55);
      // Bevel: a highlight right inside each seam.
      if (u - faceL < 0.012 || faceR - u < 0.012) c = mix(c, C.edgeHi, 0.7);

      // Scale ticks between the slots (largest size only).
      if (d.ticks) {
        for (let i = 0; i <= n; i++) {
          const tx = faceL + pitch * i;
          if (Math.abs(u - tx) < 0.022 && i > 0 && i < n) {
            for (let k = 0; k <= 8; k++) {
              const ty = SLOT_TOP + 0.02 + ((SLOT_BOTTOM - SLOT_TOP - 0.04) * k) / 8;
              const long = k === 4;
              if (Math.abs(v - ty) < 0.0055 && Math.abs(u - tx) < (long ? 0.022 : 0.012)) {
                c = mix(c, C.legendMute, long ? 0.55 : 0.32);
              }
            }
          }
        }
      }

      // Slots.
      for (const x of xs) {
        const sd = sdRoundRect(u, v, x, 0.5, slotW, (SLOT_BOTTOM - SLOT_TOP) / 2, slotW);
        if (sd < 0) c = sd > -0.006 && v > 0.5 ? mix(C.well, C.edgeHi, 0.35) : C.well;
      }

      // The EQ curve: a soft glow, the line and a bright core.
      const dc = distToPoly(u, v, poly);
      const half = d.line / 2;
      const glow = Math.exp(-((dc / (d.line * 1.8)) ** 2)) * d.glow;
      c = mix(c, C.cyan, glow);
      if (dc < half) c = mix(C.cyan, C.core, clamp01(1 - dc / (half * (d.core || 0.55))));

      // Fader caps with a drop shadow, brushed-metal gradient and the cream index line.
      for (let i = 0; i < n; i++) {
        const cy = levels[i];
        const shadow = sdRoundRect(u, v, xs[i], cy + capH * 0.45, capW, capH, capH * 0.35);
        if (shadow < 0.02) c = mix(c, [0, 0, 0], 0.55 * clamp01(1 - (shadow + 0.005) / 0.025));
        const sd = sdRoundRect(u, v, xs[i], cy, capW, capH, capH * 0.3);
        if (sd < 0) {
          const t = (v - (cy - capH)) / (2 * capH);
          c = t < 0.5 ? mix(C.capHi, C.capMid, t * 2) : mix(C.capMid, C.capLo, (t - 0.5) * 2);
          if (t < 0.1) c = mix(c, [235, 235, 238], 0.6);
          // Small sizes have no index-line detail, so the whole cap gets brighter to stay readable.
          if (!d.capDetail) c = mix(c, C.capLine, 0.35);
          if (t > 0.9) c = mix(c, C.edgeLo, 0.5);
          if (d.capDetail && Math.abs(u - xs[i]) > capW * 0.82) c = mix(c, C.edgeLo, 0.35);
          const lineH = Math.max(0.008, capH * 0.15);
          if (d.capDetail && Math.abs(v - cy) < lineH * 2.2) c = mix(C.edgeLo, C.capLo, 0.3);
          if (Math.abs(v - cy) < lineH) c = C.capLine;
        }
      }
    }
    return c;
  };
}

// Transparent margin per side. The Chrome Web Store asks for 96x96 artwork inside the 128x128 store icon;
// the toolbar sizes use the whole canvas so they stay legible.
const PADDING = { 128: 16 };

function render(size) {
  const SS = 8; // supersampling for smooth edges
  const sample = makeSampler(size);
  const pad = PADDING[size] || 0;
  const art = size - 2 * pad;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x - pad + (sx + 0.5) / SS) / art;
          const v = (y - pad + (sy + 0.5) / SS) / art;
          const c = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? sample(u, v) : null;
          if (!c) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          a++;
        }
      }
      const o = (y * size + x) * 4;
      if (a) {
        out[o] = Math.round(clamp01(r / a / 255) * 255);
        out[o + 1] = Math.round(clamp01(g / a / 255) * 255);
        out[o + 2] = Math.round(clamp01(b / a / 255) * 255);
      }
      out[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return out;
}

const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(dir, size + '.png'), png(size, render(size)));
  console.log('icons/' + size + '.png');
}
