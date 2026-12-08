'use strict';
// Helpers compartidos por los scripts de tools/ (sin dependencias).
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

/** Archivos y carpetas que forman la extensión (lo que va en el .zip de la Chrome Web Store). */
const EXTENSION_ENTRIES = ['manifest.json', 'background.js', 'src', 'styles', 'icons', '_locales'];

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Lista recursiva de archivos (rutas relativas a ROOT con "/"), ordenada para builds reproducibles. */
function listFiles(entries = EXTENSION_ENTRIES) {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(ROOT, rel);
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(abs)) {
        if (name.startsWith('.')) continue; // .DS_Store, etc.
        walk(rel + '/' + name);
      }
    } else out.push(rel);
  };
  for (const e of entries) walk(e);
  return out.sort();
}

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

module.exports = { ROOT, EXTENSION_ENTRIES, crc32, listFiles, readJson };
