'use strict';
// Generates icons/16.png, 32.png, 48.png and 128.png with no dependencies (PNG written by hand with zlib).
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

const BG = [22, 22, 26];
const BAR = [62, 166, 255];
const PEAK = [246, 173, 85];
const HEIGHTS = [0.45, 0.7, 0.9, 0.6, 0.75];

/** Color of point (u, v) in [0,1]², or null if transparent. */
function sample(u, v) {
  const r = 0.22;
  const cx = Math.min(Math.max(u, r), 1 - r);
  const cy = Math.min(Math.max(v, r), 1 - r);
  if ((u - cx) ** 2 + (v - cy) ** 2 > r * r) return null; // outside the rounded square
  const n = HEIGHTS.length;
  const left = 0.16;
  const slot = (1 - 2 * left) / n;
  const i = Math.floor((u - left) / slot);
  if (i >= 0 && i < n) {
    const x = (u - left) / slot - i;
    const bottom = 0.84;
    const top = bottom - HEIGHTS[i] * 0.68;
    if (x > 0.18 && x < 0.82 && v < bottom && v > top) return v < top + 0.07 ? PEAK : BAR;
  }
  return BG;
}

// Transparent margin per side. The Chrome Web Store asks for 96x96 artwork inside the 128x128 store icon;
// the toolbar sizes use the whole canvas so they stay legible.
const PADDING = { 128: 16 };

function render(size) {
  const SS = 4; // supersampling for smooth edges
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
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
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
