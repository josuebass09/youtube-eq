/*
 * Options page: the panel's theme. It's saved in chrome.storage.sync ("theme"), so it follows the user
 * to their other computers; open YouTube tabs pick it up through storage.onRemoteChange.
 * The previews are built with h() and the panel's own classes (no innerHTML).
 */
(function () {
  'use strict';
  const t = globalThis.YTEQ.t;

  function h(tag, cls, children) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    for (const c of [].concat(children || [])) if (c != null) el.append(c);
    return el;
  }

  /** A miniature of the panel: bar, display with a static spectrum, five faders. */
  function preview() {
    const key = h('span', 'key toggle on', [h('i', 'lamp'), 'ON']);
    const bar = h('span', 'bar', [h('span', 'title', 'EQ'), key, h('span', 'win seg', '10')]);
    const spectrum = h('span', 'pv-spectrum', Array.from({ length: 16 }, () => h('i')));
    const display = h('span', 'display', spectrum);
    const faders = h(
      'span',
      'pv-faders',
      ['up', 'up', 'dn', '', 'dn'].map((dir) =>
        h('span', 'fader ' + dir, [h('span', 'slot'), h('span', 'lt up'), h('span', 'lt dn'), h('span', 'cap')]),
      ),
    );
    return [h('span', 'cheek'), h('span', 'face', [bar, display, faders]), h('span', 'cheek')];
  }

  document.documentElement.lang = t('langCode');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('.preview')) el.append(...preview());

  const radios = [...document.querySelectorAll('input[name="theme"]')];
  const saved = document.querySelector('.saved');
  const show = (theme) => {
    const id = radios.some((r) => r.value === theme) ? theme : radios[0].value;
    for (const r of radios) r.checked = r.value === id;
  };

  chrome.storage.sync.get('theme').then(({ theme }) => show(theme), () => show(null));
  for (const r of radios) {
    r.addEventListener('change', () => {
      if (!r.checked) return;
      chrome.storage.sync.set({ theme: r.value }).then(
        () => (saved.textContent = t('themeSaved')),
        (e) => (saved.textContent = t('errSave', [e && e.message])),
      );
    });
  }
  // Changed on another computer (or in another options page): follow it.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.theme) show(changes.theme.newValue);
  });
})();
