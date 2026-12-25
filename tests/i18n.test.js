'use strict';
// Complete and consistent translations. If you add a language in _locales/, these tests cover it automatically.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, readJson, readText, load, locales, makeT } = require('./helpers');

const DEFAULT = readJson('manifest.json').default_locale;
const base = readJson(`_locales/${DEFAULT}/messages.json`);
const placeholdersOf = (entry) => Object.keys(entry.placeholders || {}).sort();

/** Keys used in the code: t('key'), t(cond ? 'a' : 'b', ...), msg: 'key', __MSG_key__ and data-i18n="key". */
function usedKeys() {
  const keys = new Set();
  const scripts = [
    ...fs.readdirSync(path.join(ROOT, 'src')).map((f) => 'src/' + f),
    ...fs.readdirSync(path.join(ROOT, 'options')).filter((f) => f.endsWith('.js')).map((f) => 'options/' + f),
  ];
  for (const f of fs.readdirSync(path.join(ROOT, 'options')).filter((n) => n.endsWith('.html'))) {
    for (const m of readText('options/' + f).matchAll(/data-i18n="(\w+)"/g)) keys.add(m[1]);
  }
  for (const f of scripts) {
    const code = readText(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of code.matchAll(/\bt\(([^,)]*)/g)) {
      for (const k of m[1].matchAll(/'(\w+)'/g)) keys.add(k[1]);
    }
    for (const m of code.matchAll(/\bmsg:\s*'(\w+)'/g)) keys.add(m[1]);
  }
  for (const m of readText('manifest.json').matchAll(/__MSG_(\w+)__/g)) keys.add(m[1]);
  return keys;
}

test('i18n: every key used in the code exists in the default locale', () => {
  const used = usedKeys();
  assert.ok(used.size > 40, 'the key extractor found too few keys');
  for (const k of used) assert.ok(base[k], `missing "${k}" in _locales/${DEFAULT}/messages.json`);
});

test('i18n: the default locale has no unused keys', () => {
  const used = usedKeys();
  for (const k of Object.keys(base)) assert.ok(used.has(k), `remove unused key "${k}"`);
});

for (const lang of locales()) {
  test(`i18n [${lang}]: matches the keys and placeholders in "${DEFAULT}" and has no empty messages`, () => {
    const msgs = readJson(`_locales/${lang}/messages.json`);
    for (const [k, entry] of Object.entries(base)) {
      assert.ok(msgs[k], `[${lang}] missing "${k}"`);
      assert.ok(String(msgs[k].message || '').trim(), `[${lang}] "${k}" is empty`);
      assert.deepEqual(placeholdersOf(msgs[k]), placeholdersOf(entry), `[${lang}] placeholders for "${k}"`);
      for (const name of placeholdersOf(entry)) {
        assert.match(msgs[k].message, new RegExp(`\\$${name}\\$`, 'i'), `[${lang}] "${k}" does not use $${name}$`);
      }
    }
    for (const k of Object.keys(msgs)) assert.ok(base[k], `[${lang}] extra key "${k}" is absent from "${DEFAULT}"`);
    assert.equal(msgs.langCode.message, lang.replace('_', '-'), `[${lang}] incorrect langCode for "${lang}"`);
  });
}

test('i18n: describePitch builds the description from translated messages', () => {
  const { bands: B } = load(['bands.js']);
  const es = makeT('es');
  const en = makeT('en');
  assert.equal(B.describePitch(0, es), 'Tono original');
  assert.equal(B.describePitch(1, es), '+1 semitono (medio tono arriba)');
  assert.equal(B.describePitch(-2, es), '-2 semitonos (1 tono abajo)');
  assert.equal(B.describePitch(-3, es), '-3 semitonos (1 tono y medio abajo)');
  assert.equal(B.describePitch(4, es), '+4 semitonos (2 tonos arriba)');
  assert.equal(B.describePitch(-5, es), '-5 semitonos (2 tonos y medio abajo)');
  assert.equal(B.describePitch(12, es), '+12 semitonos (1 octava arriba)');
  assert.equal(B.describePitch(2, en), '+2 semitones (1 tone up)');
  assert.equal(B.describePitch(-12, en), '-12 semitones (1 octave down)');
  for (let st = -12; st <= 12; st++) {
    for (const lang of locales()) {
      const text = B.describePitch(st, makeT(lang));
      assert.doesNotMatch(text, /pitch[A-Z]|\$/, `[${lang}] ${st}: unresolved key or placeholder: ${text}`);
    }
  }
});

test('i18n: src/i18n.js uses chrome.i18n and falls back to the key for missing messages', () => {
  const getMessage = (key, subs) => (key === 'hello' ? `Hola ${subs[0]}` : '');
  const { t } = load(['i18n.js'], { chrome: { i18n: { getMessage } } });
  assert.equal(t('hello', ['mundo']), 'Hola mundo');
  assert.equal(t('hello', 5), 'Hola 5');
  assert.equal(t('missing'), 'missing');
  assert.equal(load(['i18n.js']).t('noChrome'), 'noChrome');
});
