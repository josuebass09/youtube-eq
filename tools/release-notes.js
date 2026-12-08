'use strict';
// Imprime la sección de CHANGELOG.md de una versión (la usa el workflow de release).
// Uso: node tools/release-notes.js 1.2.0
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./lib');

const version = (process.argv[2] || '').replace(/^v/, '');
if (!version) {
  console.error('Uso: node tools/release-notes.js <versión>');
  process.exit(1);
}
const lines = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').split('\n');
const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
if (start < 0) {
  console.error(`CHANGELOG.md no tiene una sección "## [${version}]"`);
  process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && /^## \[/.test(l));
if (end < 0) end = lines.length;
// Sin las definiciones de links del final ("[1.0.0]: https://...").
const body = lines.slice(start + 1, end).filter((l) => !/^\[[^\]]+\]:\s/.test(l));
console.log(body.join('\n').trim());
