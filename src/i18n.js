/*
 * Translations: wrapper around chrome.i18n (strings in _locales/<language>/messages.json).
 * t('key', ['substitution', ...]) returns the text in Chrome's language, or the key if it doesn't exist
 * (so a missing string shows up on screen instead of being blank). Outside Chrome (tests) it also
 * returns the key.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  function t(key, subs) {
    const i18n = root.chrome && root.chrome.i18n;
    const msg = i18n ? i18n.getMessage(key, subs == null ? undefined : [].concat(subs).map(String)) : '';
    return msg || key;
  }

  YTEQ.t = t;
})(globalThis);
