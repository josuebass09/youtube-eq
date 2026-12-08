'use strict';
// Prints the CHANGELOG.md section for a version (used by the release workflow).
// Usage: node tools/release-notes.js 1.2.0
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
// Without the link definitions at the end ("[1.0.0]: https://...").
const body = lines.slice(start + 1, end).filter((l) => !/^\[[^\]]+\]:\s/.test(l));
console.log(body.join('\n').trim());
