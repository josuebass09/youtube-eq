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

test('manifest: uses Manifest V3 and a valid version matching package.json', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'the Web Store requires 1 to 4 dot-separated numbers');
  assert.equal(manifest.version, pkg.version, 'use `npm version` to update both versions together');
});

test('manifest: all referenced files exist', () => {
  const refs = [
    manifest.background.service_worker,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...manifest.web_accessible_resources.flatMap((w) => w.resources),
  ];
  for (const r of refs) assert.ok(exists(r), `missing ${r}`);
});

test('manifest: 16, 32, 48 and 128 px icons', () => {
  for (const size of ['16', '32', '48', '128']) {
    const file = manifest.icons[size];
    assert.ok(file, `missing ${size}px icon`);
    const png = fs.readFileSync(path.join(ROOT, file));
    assert.equal(png.readUInt32BE(16), Number(size), `${file}: width`);
    assert.equal(png.readUInt32BE(20), Number(size), `${file}: height`);
  }
});

test('manifest: minimal permissions (changes require Web Store justification)', () => {
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  for (const cs of manifest.content_scripts) {
    assert.deepEqual(cs.matches, ['https://www.youtube.com/*', 'https://music.youtube.com/*']);
  }
});

test('manifest: no remote code or relaxed CSP', () => {
  assert.equal(manifest.content_security_policy, undefined, 'keep the default MV3 CSP');
  assert.equal(manifest.externally_connectable, undefined);
});

test('manifest: translated text meets Web Store limits', () => {
  assert.ok(exists(`_locales/${manifest.default_locale}/messages.json`), 'default_locale is missing messages.json');
  for (const lang of locales()) {
    const name = resolve(manifest.name, lang);
    const short = resolve(manifest.short_name, lang);
    const desc = resolve(manifest.description, lang);
    assert.ok(name && name.length <= 75, `[${lang}] name is empty or exceeds 75 characters: "${name}"`);
    assert.ok(short && short.length <= 12, `[${lang}] short_name is empty or exceeds 12 characters: "${short}"`);
    assert.ok(desc && desc.length <= 132, `[${lang}] description is empty or exceeds 132 characters (${desc.length})`);
    // Trademark policy: the name can't start with someone else's brand ("YouTube EQ" is rejected;
    // "... for YouTube™" is allowed).
    assert.ok(!/^youtube/i.test(name), `[${lang}] the name must not start with "YouTube"`);
    for (const cmd of Object.values(manifest.commands)) assert.ok(resolve(cmd.description, lang));
    assert.ok(resolve(manifest.action.default_title, lang));
  }
});

test('code: no innerHTML, eval or remote scripts (YouTube Trusted Types and MV3 policies)', () => {
  const files = [
    'background.js',
    ...fs.readdirSync(path.join(ROOT, 'src')).map((f) => 'src/' + f),
    ...fs.readdirSync(path.join(ROOT, 'options')).filter((f) => f.endsWith('.js')).map((f) => 'options/' + f),
  ];
  for (const f of files) {
    const code = readText(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\.(inner|outer)HTML\s*=|insertAdjacentHTML|document\.write/, `${f}: HTML as text`);
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/, `${f}: eval`);
    // The SVG namespace is an identifier for createElementNS, not something fetched.
    const noNs = code.replaceAll("'http://www.w3.org/2000/svg'", "'svg-namespace'");
    assert.doesNotMatch(noNs, /https?:\/\//i, `${f}: external URL (remote code and data are prohibited)`);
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
