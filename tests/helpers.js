'use strict';
// Utilities shared by the tests (no Chrome).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** Loads src/ files in an isolated context (like content scripts) and returns globalThis.YTEQ. */
function load(files, globals = {}) {
  const ctx = vm.createContext({ console, ...globals });
  for (const f of files) {
    const file = path.join(ROOT, 'src', f);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  return ctx.YTEQ;
}

/** Languages present in _locales/. */
const locales = () => fs.readdirSync(path.join(ROOT, '_locales')).sort();

/**
 * Mimics chrome.i18n.getMessage for a messages.json: named placeholders ($NAME$) whose
 * "content" uses $1..$9, and "$$" = "$". Returns '' if the key doesn't exist (same as Chrome).
 */
function makeGetMessage(messages) {
  return (key, subs) => {
    const entry = messages[key];
    if (!entry) return '';
    const args = [].concat(subs == null ? [] : subs).map(String);
    const fill = (s) => s.replace(/\$(\d)/g, (_, d) => args[Number(d) - 1] ?? '');
    const ph = entry.placeholders || {};
    return entry.message
      .replace(/\$([A-Za-z0-9_@]+)\$/g, (m, name) => {
        const p = ph[name.toLowerCase()];
        return p ? fill(p.content) : m;
      })
      .replace(/\$\$/g, '$');
  };
}

/** t() function equivalent to src/i18n.js, but reading _locales/<lang>/messages.json. */
function makeT(lang) {
  const get = makeGetMessage(readJson(`_locales/${lang}/messages.json`));
  return (key, subs) => get(key, subs) || key;
}

module.exports = { ROOT, readJson, readText, load, locales, makeGetMessage, makeT };
