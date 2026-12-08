'use strict';
// Chequeo rápido y multiplataforma: sintaxis de todos los .js y JSON válidos.
// Las reglas del manifest y de las traducciones están en tests/manifest.test.js.
// Uso: npm run check
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, listFiles } = require('./lib');

let failed = 0;
const files = listFiles(['background.js', 'src', 'tools', 'tests', 'e2e', 'eslint.config.js', 'manifest.json', '_locales']);
for (const rel of files) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  try {
    if (rel.endsWith('.json')) JSON.parse(src);
    else if (rel.endsWith('.js')) new vm.Script(src, { filename: rel });
  } catch (e) {
    failed++;
    console.error(`✗ ${rel}: ${e.message}`);
  }
}
if (failed) process.exit(1);
console.log(`OK (${files.length} files)`);
