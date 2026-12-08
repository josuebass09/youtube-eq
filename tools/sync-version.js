'use strict';
// Copia la versión de package.json a manifest.json. Lo corre `npm version <patch|minor|major>`
// (script "version" de package.json) antes de crear el commit y el tag.
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, readJson } = require('./lib');

const { version } = readJson('package.json');
const file = path.join(ROOT, 'manifest.json');
const src = fs.readFileSync(file, 'utf8');
const next = src.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
if (next === src && !src.includes(`"version": "${version}"`)) {
  console.error('manifest.json: no se encontró el campo "version"');
  process.exit(1);
}
fs.writeFileSync(file, next);
console.log(`manifest.json → ${version}`);
