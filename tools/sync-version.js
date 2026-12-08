'use strict';
// Copies the version from package.json to manifest.json. Run by `npm version <patch|minor|major>`
// (the "version" script in package.json) before it creates the commit and the tag.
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
