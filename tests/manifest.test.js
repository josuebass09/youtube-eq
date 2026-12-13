'use strict';
// Chrome Web Store requirements and project rules that can be checked without a browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, readJson, readText, locales, makeGetMessage } = require('./helpers');

const manifest = readJson('manifest.json');
const pkg = readJson('package.json');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

/** Resolves "__MSG_key__" with a language's messages.json. */
function resolve(value, lang) {
  const get = makeGetMessage(readJson(`_locales/${lang}/messages.json`));
  return value.replace(/__MSG_(\w+)__/g, (_, k) => get(k));
}

test('manifest: Manifest V3 y versión válida e igual a package.json', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'la Web Store solo acepta 1 a 4 números separados por puntos');
  assert.equal(manifest.version, pkg.version, 'usa `npm version` para cambiar ambas a la vez');
});

test('manifest: todos los archivos referenciados existen', () => {
  const refs = [
    manifest.background.service_worker,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...manifest.web_accessible_resources.flatMap((w) => w.resources),
  ];
  for (const r of refs) assert.ok(exists(r), `falta ${r}`);
});

test('manifest: íconos de 16, 32, 48 y 128 px', () => {
  for (const size of ['16', '32', '48', '128']) {
    const file = manifest.icons[size];
    assert.ok(file, `falta el ícono de ${size}px`);
    const png = fs.readFileSync(path.join(ROOT, file));
    assert.equal(png.readUInt32BE(16), Number(size), `${file}: ancho`);
    assert.equal(png.readUInt32BE(20), Number(size), `${file}: alto`);
  }
});

test('manifest: permisos mínimos (cambiar esto requiere justificarlo en la Web Store)', () => {
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  for (const cs of manifest.content_scripts) {
    assert.deepEqual(cs.matches, ['https://www.youtube.com/*', 'https://music.youtube.com/*']);
  }
});

test('manifest: sin código remoto ni CSP relajada', () => {
  assert.equal(manifest.content_security_policy, undefined, 'la CSP por defecto de MV3 es la más segura');
  assert.equal(manifest.externally_connectable, undefined);
});

test('manifest: textos traducidos y dentro de los límites de la Web Store', () => {
  assert.ok(exists(`_locales/${manifest.default_locale}/messages.json`), 'default_locale sin messages.json');
  for (const lang of locales()) {
    const name = resolve(manifest.name, lang);
    const short = resolve(manifest.short_name, lang);
    const desc = resolve(manifest.description, lang);
    assert.ok(name && name.length <= 75, `[${lang}] name vacío o > 75: "${name}"`);
    assert.ok(short && short.length <= 12, `[${lang}] short_name vacío o > 12: "${short}"`);
    assert.ok(desc && desc.length <= 132, `[${lang}] description vacía o > 132 (${desc.length})`);
    // Trademark policy: the name can't start with someone else's brand ("YouTube EQ" is rejected;
    // "... for YouTube™" is allowed).
    assert.ok(!/^youtube/i.test(name), `[${lang}] el nombre no debe empezar con "YouTube"`);
    for (const cmd of Object.values(manifest.commands)) assert.ok(resolve(cmd.description, lang));
    assert.ok(resolve(manifest.action.default_title, lang));
  }
});

test('código: sin innerHTML, eval ni scripts remotos (Trusted Types de YouTube y políticas MV3)', () => {
  const files = [
    'background.js',
    ...fs.readdirSync(path.join(ROOT, 'src')).map((f) => 'src/' + f),
    ...fs.readdirSync(path.join(ROOT, 'options')).filter((f) => f.endsWith('.js')).map((f) => 'options/' + f),
  ];
  for (const f of files) {
    const code = readText(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\.(inner|outer)HTML\s*=|insertAdjacentHTML|document\.write/, `${f}: HTML como texto`);
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/, `${f}: eval`);
    // The SVG namespace is an identifier for createElementNS, not something fetched.
    const noNs = code.replaceAll("'http://www.w3.org/2000/svg'", "'svg-namespace'");
    assert.doesNotMatch(noNs, /https?:\/\//i, `${f}: URL externa (no se permite código ni datos remotos)`);
  }
});

test('themes: the options page offers exactly the themes storage accepts, each with its stylesheet', () => {
  const { storage: S } = require('./helpers').load(['bands.js', 'presets.js', 'storage.js']);
  const html = readText('options/options.html');
  const offered = [...html.matchAll(/name="theme" value="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(offered, [...S.THEMES]);
  const manifest = JSON.parse(readText('manifest.json'));
  const resources = manifest.web_accessible_resources.flatMap((w) => w.resources);
  for (const id of S.THEMES.slice(1)) {
    assert.ok(fs.existsSync(path.join(ROOT, `styles/theme-${id}.css`)), `styles/theme-${id}.css is missing`);
    assert.ok(resources.includes(`styles/theme-${id}.css`), `styles/theme-${id}.css is not web-accessible`);
    assert.match(html, new RegExp(`theme-${id}\\.css`), `the options page doesn't load theme-${id}.css`);
  }
  assert.equal(manifest.options_ui.page, 'options/options.html');
});
