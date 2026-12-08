/*
 * Traducciones: envoltorio de chrome.i18n (textos en _locales/<idioma>/messages.json).
 * t('clave', ['sustitución', ...]) devuelve el texto en el idioma de Chrome, o la clave si no existe
 * (así un texto faltante se ve en pantalla en vez de quedar vacío). Fuera de Chrome (tests) también
 * devuelve la clave.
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
