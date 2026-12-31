/*
 * Floating panel in a Shadow DOM.
 * YouTube enforces Trusted Types: NEVER use innerHTML. Everything is built with h().
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;
  const P = YTEQ.presets;
  const S = YTEQ.storage;
  const t = YTEQ.t;

  function h(tag, props, children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of [].concat(children || [])) if (c != null) el.append(c);
    return el;
  }

  // Keep YouTube from receiving keys/clicks from the panel (e.g. arrows = seek the video,
  // click inside the player in fullscreen = pause).
  const STOP_EVENTS = [
    'keydown', 'keyup', 'keypress', 'click', 'dblclick', 'mousedown', 'mouseup',
    'pointerdown', 'pointerup', 'wheel', 'contextmenu',
  ];

  // Bundled faces (MASTER.md: D-DIN for legends, DSEG14 for readouts), under private family names.
  const FONTS = [
    ['yteq-din', 'fonts/D-DIN.ttf', { weight: '400' }],
    ['yteq-din', 'fonts/D-DIN-Bold.ttf', { weight: '700' }],
    ['yteq-seg', 'fonts/DSEG14Classic-Regular.woff2', {}],
  ];
  let fontsReady = null;

  /**
   * Registers the faces on the page's FontFaceSet (Chrome ignores @font-face inside a shadow root).
   * The bytes come from the extension itself: no network request, and the page's CSP doesn't apply.
   */
  function loadFonts() {
    if (!fontsReady) {
      fontsReady = Promise.all(
        FONTS.map(async ([family, file, desc]) => {
          try {
            const res = await fetch(chrome.runtime.getURL(file));
            const face = new FontFace(family, await res.arrayBuffer(), desc);
            await face.load();
            document.fonts.add(face);
          } catch {
            // The fallback stack (Bahnschrift, DIN Alternate, sans-serif) takes over.
          }
        }),
      );
    }
    return fontsReady;
  }

  // The theme menu: each theme's name and description (options page strings).
  const THEME_TEXT = {
    console: ['themeConsole', 'themeConsoleDesc'],
    holo: ['themeHolo', 'themeHoloDesc'],
    deck: ['themeDeck', 'themeDeckDesc'],
  };

  /** A gear drawn with the DOM (no innerHTML): a ring, a hub and eight teeth, in currentColor. */
  function gearIcon() {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    const svg = el('svg', { viewBox: '0 0 16 16', width: '13', height: '13', 'aria-hidden': 'true' });
    for (let i = 0; i < 8; i++) {
      svg.append(el('rect', { x: '6.9', y: '0.8', width: '2.2', height: '3.4', rx: '0.4', fill: 'currentColor', transform: `rotate(${i * 45} 8 8)` }));
    }
    svg.append(el('circle', { cx: '8', cy: '8', r: '4.6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }));
    svg.append(el('circle', { cx: '8', cy: '8', r: '1.6', fill: 'currentColor' }));
    return svg;
  }

  /** Docked/floating icon: a page with the panel as a strip of it, or as a window over it (CSS picks). */
  function dockIcon() {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    const svg = el('svg', { viewBox: '0 0 14 14', width: '14', height: '14', 'aria-hidden': 'true' });
    svg.append(
      el('rect', { x: '1', y: '2', width: '12', height: '10', rx: '1.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.3' }),
      el('rect', { class: 'to-dock', x: '8.2', y: '3.6', width: '3.2', height: '6.8', rx: '0.5', fill: 'currentColor' }),
      el('rect', { class: 'to-float', x: '3.6', y: '4.6', width: '5.4', height: '4', rx: '0.6', fill: 'currentColor' }),
    );
    return svg;
  }

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GLIDE_MS = 260; // --d-glide (220 ms) plus a margin before the transition is switched off
  const CLOSE_MS = 120; // --d-close

  class Panel {
    /**
     * handlers: gain(i, db), mode(n), preset(id), savePreset(name), deletePreset(id),
     * exportPresets(), importPresets(file), preamp(db), autoPreamp(), boost(db), limiter(on),
     * enabled(on), pitch(st), reset(), theme(id), close(), dock(), moved(pos or layout),
     * interact()
     */
    constructor(handlers) {
      this.on = handlers;
      this.host = null;
      this.open = false;
      this.pos = null;
      this.layout = null; // { w, fh, dh, compact }, see storage.sanitizeLayout
      this.state = null;
      this.pitch = 0;
      this.count = 0;
      this.bandEls = [];
      this.saving = false;
      this.docked = null; // the slot's name while docked to the page (see dock.js), null while floating
      this.parked = false; // open, but out of sight: docked on a page that has no slot for it
      this.seen = false; // any part of it is on screen
      this.onSeen = null; // called when that changes
      this.onResize = null; // called when its width changes
      this.dockable = true; // false = no dock key (YouTube Music)
      this.canDock = true; // false = no place for it on this page now: the dock key is dimmed
      this.cssReady = false;
      this.revealSoon = false; // reveal() was asked for before the styles arrived
      this._presetKey = null;
      this._confirmDel = null;
      this._glideTimer = null;
      this._hideTimer = null;
      this._returnFocus = null;
      this._pitchSaid = null;
      this.onFonts = null;
      this.onTheme = null; // called when the theme (or its styles) changes
      this.theme = null;
    }

    mount(parent) {
      if (this.host) return;
      const host = (this.host = h('div', { id: 'yteq-host' }));
      host.style.cssText = 'left:0;top:0;visibility:hidden;';
      for (const t of STOP_EVENTS) host.addEventListener(t, (e) => e.stopPropagation());

      this.root = host.attachShadow({ mode: 'open' });
      // The console styles, then each theme's overrides (all loaded, so switching is instant).
      const sheets = ['styles/panel.css', ...S.THEMES.slice(1).map((id) => `styles/theme-${id}.css`)].map((f) =>
        h('link', { rel: 'stylesheet', href: chrome.runtime.getURL(f) }),
      );
      let pending = sheets.length;
      const loaded = () => {
        if (--pending) return;
        this.cssReady = true;
        host.style.visibility = 'visible';
        this._place();
        this.clamp();
        if (this.revealSoon) this.reveal();
        if (this.onTheme) this.onTheme(); // the canvas reads the theme's colours from the CSS
      };
      for (const l of sheets) {
        l.addEventListener('load', loaded);
        l.addEventListener('error', loaded); // a missing theme file must not hide the panel
      }
      this.root.addEventListener('pointerdown', () => this.on.interact());
      // Escape closes the panel; focus goes back to where it was before it entered the panel.
      host.addEventListener('focusin', (e) => {
        if (e.relatedTarget && e.relatedTarget !== host) this._returnFocus = e.relatedTarget;
      });
      // A press outside the open theme menu (and its gear) closes the menu.
      this.root.addEventListener('pointerdown', (e) => {
        if (!this.menuEl.hidden && !this.menuEl.contains(e.target) && !this.gearBtn.contains(e.target)) this._menu(false);
      });
      this.root.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !this.open) return;
        e.preventDefault();
        const back = this._returnFocus;
        this.on.close();
        if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
        else if (this.root.activeElement) this.root.activeElement.blur();
      });
      this.root.append(...sheets, this._build());
      this._setLayout(this.layout || {});
      // A small window narrows the panel too (CSS max-width): the responsive steps follow.
      let width = 0;
      new ResizeObserver(() => {
        this._responsive();
        const w = this.panelEl.offsetWidth;
        if (w !== width && this.onResize) requestAnimationFrame(() => this.onResize());
        width = w;
      }).observe(this.panelEl);
      new IntersectionObserver((entries) => {
        this.seen = entries[entries.length - 1].isIntersecting;
        if (this.onSeen) this.onSeen();
      }).observe(this.panelEl);
      this._place();
      (parent || document.body).append(host);
      loadFonts().then(() => this.onFonts && this.onFonts());
    }

    /** Docks the panel in a slot of the page (see dock.js), as one more element of its flow. */
    dockIn(slot) {
      YTEQ.dock.move(slot.el, this.host, true);
      this._setPlace(slot.name, false);
    }

    /** Floats the panel over the page (or over the full-screen element). */
    floatIn(parent) {
      YTEQ.dock.move(parent, this.host, false);
      this._setPlace(null, false);
    }

    /** Docked, but this page has no slot: the panel waits out of sight. */
    park() {
      this._setPlace(this.docked, true);
    }

    _setPlace(docked, parked) {
      const changed = this.docked !== docked || this.parked !== parked;
      this.docked = docked;
      this.parked = parked;
      if (changed) this._place();
      this.clamp();
    }

    /** The host's styles for its place: in the page's flow when docked, fixed over it when floating. */
    _place() {
      const st = this.host.style;
      const inPage = !!this.docked;
      st.position = inPage ? 'relative' : 'fixed';
      // Docked: level 0, under YouTube's own menus and bars.
      st.zIndex = inPage ? '0' : '2147483000';
      st.margin = this.docked === 'side' ? '0 0 16px' : inPage ? '12px 0' : '0';
      st.scrollMarginTop = '72px'; // YouTube's fixed top bar
      if (inPage) st.left = st.top = '0';
      // Docked, it takes up room: not before its styles arrive.
      if (this.open) st.display = this.parked || (inPage && !this.cssReady) ? 'none' : 'block';
      else if (!this.panelEl.classList.contains('closing')) st.display = 'none';
      this.panelEl.classList.toggle('docked', inPage);
      this.panelEl.setAttribute('role', inPage ? 'region' : 'dialog');
      this._renderDock();
    }

    /** The dock key says what it will do. `dock` = the chosen mode. */
    setDockMode(dock) {
      this.dockMode = dock;
      if (this.host) this._renderDock();
    }

    /** Without a place to dock on this page both modes float, so the dock key has nothing to switch. */
    setCanDock(can) {
      if (can === this.canDock) return;
      this.canDock = can;
      if (this.host) this._renderDock();
    }

    _renderDock() {
      this.dockBtn.hidden = !this.dockable;
      this.dockBtn.classList.toggle('on', !!this.dockMode && this.canDock);
      // Not `disabled`: pressing it says why it does nothing.
      this.dockBtn.setAttribute('aria-disabled', String(!this.canDock));
      this.dockBtn.title = t(!this.canDock ? 'dockNoVideo' : this.dockMode ? 'floatTitle' : 'dockTitle');
      this.dockBtn.setAttribute('aria-label', this.dockBtn.title);
    }

    /** Scrolls the page just enough to show the docked panel. */
    reveal() {
      this.revealSoon = !this.cssReady; // it takes no room until its styles arrive: nothing to scroll to yet
      if (this.revealSoon || !this.docked || this.parked) return;
      this.host.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }

    show() {
      this.open = true;
      clearTimeout(this._hideTimer);
      this.panelEl.classList.remove('closing');
      this._place();
      this.clamp();
    }

    /** Fades out (--d-close), then leaves the page layout. */
    hide() {
      const wasOpen = this.open;
      if (this.menuEl) this._menu(false);
      this.open = false;
      this._cancelSave();
      if (!this.host) return;
      clearTimeout(this._hideTimer);
      if (!wasOpen || this.parked || reducedMotion()) {
        this.host.style.display = 'none';
        return;
      }
      this.panelEl.classList.add('closing');
      this._hideTimer = setTimeout(() => {
        if (!this.open) this.host.style.display = 'none';
      }, CLOSE_MS);
    }

    /** Bass pulse 0..1 from the visualizer: the neon of the strips follows it. */
    setPulse(p) {
      if (this.panelEl) this.panelEl.style.setProperty('--pulse', String(p));
    }

    setStatus(text, kind) {
      if (!this.statusEl) return;
      this.statusEl.textContent = text || '';
      this.statusEl.className = 'status' + (kind ? ' ' + kind : '');
      this.statusEl.title = text || '';
    }

    /**
     * mode = { count, freqs, types } (see bands.getMode); device = { boostDb }; pitch in semitones.
     * glide = the change came from a preset, Flat or Auto: the faders move like motorised ones.
     */
    render(state, mode, device, pitch, glide) {
      this.state = state;
      if (state.theme !== this.theme) {
        this.theme = state.theme;
        this.panelEl.dataset.theme = state.theme;
        for (const b of this.themeBtns) {
          const on = b.dataset.id === state.theme;
          b.setAttribute('aria-checked', String(on));
          b.tabIndex = on ? 0 : -1; // the radio group is one tab stop
        }
        if (this.cssReady && this.onTheme) this.onTheme();
      }
      if (glide && !reducedMotion()) {
        this.panelEl.classList.add('glide');
        clearTimeout(this._glideTimer);
        this._glideTimer = setTimeout(() => this.panelEl.classList.remove('glide'), GLIDE_MS);
      }
      if (this.count !== mode.count) {
        this._buildBands(mode.freqs, mode.types);
        this.count = mode.count;
        requestAnimationFrame(() => this.clamp());
      }
      this.bandEls.forEach((b, i) => this._setSlider(b, state.gains[i]));
      this._setSlider(this.preampEl, state.preampDb);
      this._setSlider(this.boostEl, device ? device.boostDb : 0);
      this._renderPitch(pitch || 0);
      this.limiterChk.checked = state.limiter;
      this.enabledTxt.textContent = state.enabled ? 'ON' : 'OFF';
      this.enabledBtn.classList.toggle('on', state.enabled);
      this.enabledBtn.setAttribute('aria-pressed', String(state.enabled));
      this.panelEl.classList.toggle('bypassed', !state.enabled);
      this.modeSel.value = String(state.mode);
      this._renderPresets(state);
    }

    /**
     * Fits the panel to the window (see _fit) and keeps it inside; with no saved position it goes to
     * the bottom right. Docked, the page's layout places it.
     */
    clamp() {
      if (!this.host) return;
      this._fit();
      if (this.docked || !this.open || !this.cssReady) return;
      const w = this.host.offsetWidth;
      const ht = this.host.offsetHeight;
      const maxX = Math.max(0, window.innerWidth - w);
      const maxY = Math.max(0, window.innerHeight - ht);
      if (!this.pos) this.pos = { x: maxX - 16, y: maxY - 16 };
      this.pos = {
        x: Math.min(maxX, Math.max(0, this.pos.x)),
        y: Math.min(maxY, Math.max(0, this.pos.y)),
      };
      this.host.style.left = this.pos.x + 'px';
      this.host.style.top = this.pos.y + 'px';
    }

    // ---------- UI construction ----------

    _build() {
      this.enabledTxt = h('span', { text: 'ON' });
      this.enabledBtn = h(
        'button',
        {
          class: 'key toggle',
          title: t('toggleTitle'),
          onclick: () => this.on.enabled(!this.state.enabled),
        },
        [h('i', { class: 'lamp', 'aria-hidden': 'true' }), this.enabledTxt],
      );
      this.modeSel = h(
        'select',
        { class: 'win seg', title: t('modeTitle'), onchange: (e) => this.on.mode(Number(e.target.value)) },
        B.MODE_LIST.map((n) => h('option', { value: n, text: t('modeOption', [n]) })),
      );
      this.presetSel = h('select', {
        class: 'preset win',
        title: t('presetsTitle'),
        onchange: (e) => e.target.value && this.on.preset(e.target.value),
      });
      this.nameInput = h('input', {
        class: 'name win',
        type: 'text',
        placeholder: t('presetNamePlaceholder'),
        maxlength: 40,
        hidden: true,
        onkeydown: (e) => {
          if (e.key === 'Enter') this._commitSave();
          else if (e.key === 'Escape') {
            e.preventDefault(); // cancels the name only; the panel stays open
            this._cancelSave();
          }
        },
      });
      this.saveBtn = h('button', {
        class: 'key',
        text: t('save'),
        title: t('saveTitle'),
        onclick: () => (this.saving ? this._commitSave() : this._startSave()),
      });
      this.delBtn = h('button', {
        class: 'key',
        text: t('delete'),
        title: t('deleteTitle'),
        onclick: () => this._deleteClick(),
      });
      // Export / import the user presets as a file: Chrome Sync doesn't carry them to a copy of the
      // extension loaded from another folder (another id), e.g. the same extension on another OS.
      this.exportBtn = h(
        'button',
        {
          class: 'key io export',
          title: t('exportTitle'),
          'aria-label': t('exportTitle'),
          onclick: () => this.on.exportPresets(),
        },
        [h('i', { class: 'ico', 'aria-hidden': 'true' })],
      );
      this.fileInput = h('input', {
        type: 'file',
        accept: '.json,application/json',
        hidden: true,
        onchange: (e) => {
          const file = e.target.files && e.target.files[0];
          e.target.value = ''; // choosing the same file again fires change again
          if (file) this.on.importPresets(file);
        },
      });
      this.importBtn = h(
        'button',
        {
          class: 'key io import',
          title: t('importTitle'),
          'aria-label': t('importTitle'),
          onclick: () => this.fileInput.click(),
        },
        [h('i', { class: 'ico', 'aria-hidden': 'true' })],
      );
      this.statusEl = h('span', { class: 'status', role: 'status' }); // read out by screen readers
      this.gearBtn = h(
        'button',
        {
          class: 'key gear',
          title: t('settingsTitle'),
          'aria-label': t('settingsTitle'),
          'aria-expanded': 'false',
          'aria-controls': 'yteq-settings',
          // detail 0 = opened with the keyboard: then the focus moves into the menu.
          onclick: (e) => this._menu(this.menuEl.hidden, e.detail === 0),
        },
        [gearIcon()],
      );
      this.themeBtns = S.THEMES.map((id) =>
        h(
          'button',
          {
            class: 'theme-opt',
            role: 'radio',
            'aria-checked': 'false',
            tabindex: '-1',
            title: t(THEME_TEXT[id][1]),
            'data-id': id,
            onclick: () => this.on.theme(id),
            onkeydown: (e) => this._themeKey(e, id),
          },
          [h('span', { class: 'swatch', 'data-theme': id, 'aria-hidden': 'true' }), h('span', { text: t(THEME_TEXT[id][0]) })],
        ),
      );
      this.menuEl = h('div', { class: 'menu', id: 'yteq-settings', hidden: true }, [
        h('div', { class: 'menu-title', id: 'yteq-theme-label', text: t('themeHeading') }),
        h('div', { class: 'theme-opts', role: 'radiogroup', 'aria-labelledby': 'yteq-theme-label' }, this.themeBtns),
      ]);
      this.compactBtn = h(
        'button',
        {
          class: 'key fold',
          title: t('compactTitle'),
          'aria-label': t('compactTitle'),
          'aria-pressed': 'false',
          onclick: () => this._toggleCompact(),
        },
        [h('i', { class: 'ico', 'aria-hidden': 'true' })],
      );

      this.dockBtn = h('button', { class: 'key dock', onclick: () => this.on.dock() }, [dockIcon()]);

      const header = h('div', { class: 'bar' }, [
        h('span', { class: 'title', text: 'EQ' }),
        this.enabledBtn,
        this.modeSel,
        this.presetSel,
        this.nameInput,
        this.saveBtn,
        this.delBtn,
        this.exportBtn,
        this.importBtn,
        this.fileInput,
        h('span', { class: 'spacer' }),
        this.statusEl,
        this.gearBtn,
        this.dockBtn,
        this.compactBtn,
        h('button', { class: 'key close', title: t('closeTitle'), text: '×', onclick: () => this.on.close() }),
      ]);
      this._initDrag(header);

      // Display bridge: the spectrum and the EQ curve, across the whole console.
      this.canvas = h('canvas', { class: 'viz' });
      const bridge = h('div', { class: 'bridge' }, [h('div', { class: 'display' }, [this.canvas])]);

      this.bandsEl = h('div', { class: 'bands' });
      const scale = h(
        'div',
        { class: 'dbscale', 'aria-hidden': 'true' },
        ['+12', '+6', '0', '-6', '-12'].map((v) => h('span', { text: v })),
      );

      this.preampEl = this._fader({
        min: B.PREAMP_MIN,
        max: B.PREAMP_MAX,
        name: t('preampName'),
        title: t('preampTitle'),
        oninput: (e) => this.on.preamp(Number(e.target.value)),
        ondblclick: () => this.on.preamp(0),
      });
      this.boostEl = this._fader({
        min: B.BOOST_MIN,
        max: B.BOOST_MAX,
        name: t('boostName'),
        title: t('boostTitle'),
        oninput: (e) => this.on.boost(Number(e.target.value)),
        ondblclick: () => this.on.boost(0),
      });
      this.limiterChk = h('input', { type: 'checkbox', onchange: (e) => this.on.limiter(e.target.checked) });

      this.pitchUp = h('button', {
        class: 'key step up',
        text: '▲',
        title: t('pitchUpTitle'),
        'aria-label': t('pitchUpTitle'),
        onclick: () => this.on.pitch(this.pitch + 1),
      });
      this.pitchDown = h('button', {
        class: 'key step down',
        text: '▼',
        title: t('pitchDownTitle'),
        'aria-label': t('pitchDownTitle'),
        onclick: () => this.on.pitch(this.pitch - 1),
      });
      this.pitchVal = h('span', { class: 'pitch-val', ondblclick: () => this.on.pitch(0) });
      this.pitchSaid = h('span', { class: 'sr-only', 'aria-live': 'polite' }); // the new pitch, read out

      const side = h('div', { class: 'side' }, [
        h('div', { class: 'band preamp' }, [
          this.preampEl.val,
          this.preampEl.fader,
          h('span', { class: 'freq', text: t('labelPreamp') }),
        ]),
        h('div', { class: 'band boost' }, [
          this.boostEl.val,
          this.boostEl.fader,
          h('span', { class: 'freq', text: t('labelBoost') }),
        ]),
        h('div', { class: 'master' }, [
          h('div', { class: 'band pitch' }, [
            h('div', { class: 'pitch-ctrl' }, [this.pitchUp, this.pitchVal, this.pitchDown, this.pitchSaid]),
            h('span', { class: 'freq', text: t('labelPitch') }),
          ]),
          h('div', { class: 'side-ctrls' }, [
            h('button', {
              class: 'key',
              text: t('auto'),
              title: t('autoTitle'),
              onclick: () => this.on.autoPreamp(),
            }),
            h('label', { class: 'chk key', title: t('limiterTitle') }, [
              this.limiterChk,
              h('i', { class: 'lamp', 'aria-hidden': 'true' }),
              t('limiter'),
            ]),
            h('button', { class: 'key', text: t('flat'), title: t('flatTitle'), onclick: () => this.on.reset() }),
          ]),
        ]),
      ]);

      const deco = (cls) => h('i', { class: cls, 'aria-hidden': 'true' });
      this.grip = h('button', {
        class: 'grip',
        title: t('resizeTitle'),
        'aria-label': t('resizeLabel'),
        ondblclick: () => this._resetSize(),
        onkeydown: (e) => this._resizeKey(e),
      });
      this._initResize(this.grip, 'se');
      // Every side and corner resizes too (invisible strips; the grip is the visible, keyboard one).
      const edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((dir) => {
        const edge = h('i', { class: 'edge ' + dir, 'aria-hidden': 'true' });
        this._initResize(edge, dir);
        return edge;
      });
      this.panelEl = h('div', { class: 'panel', lang: t('langCode'), role: 'dialog', 'aria-label': t('extName') }, [
        deco('cheek'),
        h('div', { class: 'face' }, [
          deco('screw tl'),
          deco('screw tr'),
          deco('screw bl'),
          header,
          this.menuEl,
          bridge,
          h('div', { class: 'body' }, [scale, this.bandsEl, side]),
          h('div', { class: 'foot', text: t('footer') }),
          this.grip,
        ]),
        deco('cheek'),
        ...edges,
      ]);
      return this.panelEl;
    }

    /**
     * One fader: the slot, the light strips and the cap are drawn; a transparent range input sits on
     * top, so keyboard, screen readers, dragging and double-click stay native.
     */
    _fader({ min, max, name, title, oninput, ondblclick, shelf }) {
      const input = h('input', {
        type: 'range',
        class: 'vslider',
        min,
        max,
        step: B.GAIN_STEP,
        title,
        'aria-label': name, // what a screen reader says; the tooltip becomes the description
        'aria-orientation': 'vertical',
        oninput,
        ondblclick,
      });
      const fader = h('div', { class: 'fader' }, [
        h('span', { class: 'slot', 'aria-hidden': 'true' }),
        h('span', { class: 'lt up', 'aria-hidden': 'true' }),
        h('span', { class: 'lt dn', 'aria-hidden': 'true' }),
        h('span', { class: shelf ? 'cap shelf' : 'cap', 'aria-hidden': 'true' }),
        input,
      ]);
      const zero = max > 0 ? max / (max - min) : 1; // 0 dB position, from the top
      fader.style.setProperty('--z', zero.toFixed(4));
      return { input, fader, min, max, zero, val: h('span', { class: 'val' }) };
    }

    _buildBands(freqs, types) {
      this.bandEls = freqs.map((f, i) => {
        const label = B.formatFreq(f);
        const shelf = types && types[i] === 'lowshelf';
        const b = this._fader({
          min: B.GAIN_MIN,
          max: B.GAIN_MAX,
          name: B.formatFreqUnit(f), // what a screen reader says; the tooltip becomes the description
          title: t(shelf ? 'bandShelfTitle' : 'bandTitle', [B.formatFreqUnit(f)]),
          oninput: (e) => this.on.gain(i, Number(e.target.value)),
          ondblclick: () => this.on.gain(i, 0),
          shelf,
        });
        const freqEl = h('span', { class: shelf ? 'freq shelf' : 'freq', text: shelf ? '↓' + label : label });
        b.col = h('div', { class: 'band' }, [b.val, b.fader, freqEl]);
        return b;
      });
      this.bandsEl.replaceChildren(...this.bandEls.map((b) => b.col));
    }

    /** Value, readout and the drawn fader: cap position and how far each light strip reaches. */
    _setSlider(b, db) {
      b.input.value = String(db);
      b.val.textContent = B.formatDb(db);
      b.input.setAttribute('aria-valuetext', B.formatDb(db) + ' dB');
      b.val.classList.toggle('pos', db > 0);
      b.val.classList.toggle('neg', db < 0);
      const p = (b.max - db) / (b.max - b.min); // 0 = top, 1 = bottom
      const up = b.zero > 0 ? Math.max(0, b.zero - p) / b.zero : 0;
      const dn = b.zero < 1 ? Math.max(0, p - b.zero) / (1 - b.zero) : 0;
      const st = b.fader.style;
      st.setProperty('--p', p.toFixed(4));
      st.setProperty('--su', up.toFixed(4));
      st.setProperty('--sd', dn.toFixed(4));
      st.setProperty('--k', Math.max(up, dn).toFixed(3));
      b.fader.classList.toggle('up', db > 0);
      b.fader.classList.toggle('dn', db < 0);
    }

    _renderPitch(st) {
      this.pitch = st;
      this.pitchVal.textContent = B.formatDb(st);
      this.pitchVal.classList.toggle('pos', st > 0);
      this.pitchVal.classList.toggle('neg', st < 0);
      this.pitchVal.title = t('pitchValueTitle', [B.describePitch(st, t)]);
      // Read the new pitch out when it changes (not when the panel first shows it).
      if (this._pitchSaid !== null && this._pitchSaid !== st) this.pitchSaid.textContent = B.describePitch(st, t);
      this._pitchSaid = st;
      this.pitchUp.disabled = st >= B.PITCH_MAX;
      this.pitchDown.disabled = st <= B.PITCH_MIN;
    }

    _renderPresets(state) {
      const key = state.presetName + '|' + state.userPresets.map((p) => p.name).join('\u0001');
      if (key === this._presetKey) return;
      this._presetKey = key;
      const opts = [];
      if (!state.presetName) opts.push(h('option', { value: '', text: t('presetCustom') }));
      opts.push(
        h('optgroup', { label: t('presetGroupBuiltin') }, P.BUILTIN.map((p) => h('option', { value: 'b:' + p.name, text: t(p.msg) }))),
      );
      if (state.userPresets.length) {
        opts.push(
          h(
            'optgroup',
            { label: t('presetGroupUser') },
            state.userPresets.map((p) => h('option', { value: 'u:' + p.name, text: p.name })),
          ),
        );
      }
      this.presetSel.replaceChildren(...opts);
      this.presetSel.value = state.presetName;
      this.delBtn.disabled = !state.presetName.startsWith('u:');
    }

    // ---------- save / delete presets ----------

    _startSave() {
      this.saving = true;
      this.presetSel.hidden = true;
      this.delBtn.hidden = true;
      this.exportBtn.hidden = true;
      this.importBtn.hidden = true;
      this.nameInput.hidden = false;
      const cur = this.state.presetName;
      this.nameInput.value = cur.startsWith('u:') ? cur.slice(2) : '';
      this.saveBtn.textContent = t('ok');
      this.nameInput.focus();
    }

    _commitSave() {
      const name = this.nameInput.value.trim();
      this._cancelSave();
      if (name) this.on.savePreset(name);
    }

    _cancelSave() {
      if (!this.saving) return;
      this.saving = false;
      this.presetSel.hidden = false;
      this.delBtn.hidden = false;
      this.exportBtn.hidden = false;
      this.importBtn.hidden = false;
      this.nameInput.hidden = true;
      this.saveBtn.textContent = t('save');
    }

    _deleteClick() {
      const id = this.state.presetName;
      if (!id.startsWith('u:')) return;
      if (this._confirmDel) {
        clearTimeout(this._confirmDel);
        this._confirmDel = null;
        this.delBtn.textContent = t('delete');
        this.on.deletePreset(id);
        return;
      }
      this.delBtn.textContent = t('deleteConfirm');
      this._confirmDel = setTimeout(() => {
        this._confirmDel = null;
        this.delBtn.textContent = t('delete');
      }, 3000);
    }

    // ---------- theme menu ----------

    /** Opens or closes the theme menu; with focus, the current theme gets the keyboard focus. */
    _menu(open, focus) {
      this.menuEl.hidden = !open;
      this.gearBtn.setAttribute('aria-expanded', String(open));
      if (open && focus) {
        const cur = this.themeBtns.find((b) => b.dataset.id === this.theme) || this.themeBtns[0];
        cur.focus({ preventScroll: true });
      }
    }

    /** A radio group: the arrows move to the next theme and apply it; Escape closes the menu. */
    _themeKey(e, id) {
      const ids = S.THEMES;
      const i = ids.indexOf(id);
      let next;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = ids[(i + 1) % ids.length];
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = ids[(i - 1 + ids.length) % ids.length];
      else if (e.key === 'Home') next = ids[0];
      else if (e.key === 'End') next = ids[ids.length - 1];
      else if (e.key === 'Escape') {
        e.preventDefault(); // closes the menu only; the panel stays open
        this._menu(false);
        this.gearBtn.focus({ preventScroll: true });
        return;
      } else return;
      e.preventDefault();
      this.on.theme(next);
      this.themeBtns[ids.indexOf(next)].focus({ preventScroll: true });
    }

    // ---------- size ----------

    /** Applies (and with save, remembers) a size: { w, fh, dh, compact }, merged into the current one. */
    _setLayout(patch, save) {
      this.layout = S.sanitizeLayout(Object.assign({}, this.layout, patch));
      const folded = this.layout.compact;
      this.compactBtn.setAttribute('aria-pressed', String(folded));
      this.compactBtn.title = t(folded ? 'expandTitle' : 'compactTitle');
      this.compactBtn.setAttribute('aria-label', this.compactBtn.title);
      this.clamp();
      if (save) this.on.moved(this.layout);
    }

    /** Responsive steps by the panel's own width. The classes never change the width itself. */
    _responsive() {
      const w = this.panelEl.offsetWidth;
      if (!w) return;
      this.panelEl.classList.toggle('narrow', w < 760); // the bar tightens
      this.panelEl.classList.toggle('tiny', w < 730); // the bar wraps, the master section goes below
      this.panelEl.classList.toggle('micro', w < 420); // YouTube's side column on a laptop: no dB scale
    }

    _applyVars(L) {
      const p = this.panelEl;
      p.style.setProperty('--fh', L.fh + 'px');
      p.style.setProperty('--display-h', L.dh + 'px');
      const w = this.docked ? null : L.w; // docked, it fills its slot
      if (w) p.style.width = w + 'px';
      else p.style.removeProperty('width');
      p.classList.toggle('sized', !!w);
      p.classList.toggle('compact', L.compact);
    }

    /**
     * Puts the chosen size on the panel, shorter if the window is too short for it. The chosen size is kept
     * and comes back when the window grows. The width already follows the window in CSS.
     */
    _fit() {
      const L = this.layout;
      if (!L || !this.panelEl) return;
      this._applyVars(L);
      if (this.docked || !this.open || !this.cssReady) return;
      this._responsive(); // now, not at the next frame: the height below depends on it
      const over = this.host.offsetHeight - window.innerHeight;
      if (over > 0) this._applyVars(Object.assign({}, L, this._resized(L, null, 0, -over)));
    }

    /**
     * The size for an edge moved by (dx, dy) from `from` (panel width w0, or null to keep the width):
     * the width follows dx; the height goes to the faders and the display (only the display when
     * compact).
     */
    _resized(from, w0, dx, dy) {
      const clamp = (v, [lo, , hi]) => Math.min(hi, Math.max(lo, v));
      const { FH, DH, W_MIN } = S.LAYOUT;
      let fh = from.fh;
      let dh;
      if (from.compact) dh = clamp(from.dh + dy, DH);
      else {
        fh = clamp(from.fh + dy * 0.55, FH);
        dh = clamp(from.dh + dy - (fh - from.fh), DH);
      }
      return { w: w0 == null ? from.w : Math.max(W_MIN, w0 + dx), fh, dh };
    }

    /** Resizing from a side or corner: dir is n, s, e, w or a corner (ne, nw, se, sw). */
    _initResize(handle, dir) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const from = Object.assign({}, this.layout);
        const docked = !!this.docked; // the page sets the width; only the height changes
        const w0 = docked ? null : this.panelEl.offsetWidth;
        const box = this.host.getBoundingClientRect();
        const px = e.clientX;
        const py = e.clientY;
        const left = dir.includes('w');
        const top = dir.includes('n');
        const move = (ev) => {
          // Growth stops at the window's edges, so the edge stays under the pointer.
          let dw = 0;
          let dh = 0;
          if (dir.includes('e')) dw = Math.min(window.innerWidth - box.right, ev.clientX - px);
          if (left) dw = Math.min(box.left, px - ev.clientX);
          if (dir.includes('s')) dh = docked ? ev.clientY - py : Math.min(window.innerHeight - box.bottom, ev.clientY - py);
          if (top) dh = Math.min(box.top, py - ev.clientY);
          this._setLayout(this._resized(from, w0, dw, dh));
          if (left || top) {
            // Dragging the left or top side: the opposite side stays where it was.
            this.pos = {
              x: left ? box.right - this.host.offsetWidth : this.pos.x,
              y: top ? box.bottom - this.host.offsetHeight : this.pos.y,
            };
            this.clamp();
          }
        };
        const up = () => {
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', up);
          this.on.moved(Object.assign({}, this.layout, this.pos));
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      });
    }

    /** The original size. Docked, the floating panel's width is left alone. */
    _resetSize() {
      const size = { fh: S.LAYOUT.FH[1], dh: S.LAYOUT.DH[1] };
      this._setLayout(this.docked ? size : Object.assign(size, { w: null }), true);
    }

    /** Arrow keys on the grip: 24 px wider/narrower, 12 px taller/shorter. Home: the original size. */
    _resizeKey(e) {
      const step = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
      const w0 = this.docked ? null : this.panelEl.offsetWidth;
      if (e.key === 'Home') this._resetSize();
      else if (step) this._setLayout(this._resized(this.layout, w0, step[0], step[1]), true);
      else return;
      e.preventDefault();
    }

    /** Folds the panel down to the bar and the display, or opens it again. */
    _toggleCompact() {
      const before = this.host.offsetHeight;
      const low = !this.docked && this.pos && this.pos.y + before / 2 > window.innerHeight / 2;
      this._setLayout({ compact: !this.layout.compact }, true);
      if (low) {
        // In the lower half of the window the bottom edge stays put (the panel starts at the bottom right).
        this.pos = { x: this.pos.x, y: this.pos.y + before - this.host.offsetHeight };
        this.clamp();
        this.on.moved(this.pos);
      }
    }

    // ---------- dragging ----------

    _initDrag(handle) {
      handle.addEventListener('pointerdown', (e) => {
        if (this.docked || e.button !== 0 || e.target.closest('button, select, input, label')) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const dx = e.clientX - this.pos.x;
        const dy = e.clientY - this.pos.y;
        const move = (ev) => {
          this.pos = { x: ev.clientX - dx, y: ev.clientY - dy };
          this.clamp();
        };
        const up = () => {
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', up);
          this.on.moved(this.pos);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      });
    }
  }

  // Brief on-screen notice (for the A/B shortcut while the panel is closed).
  let toastEl = null;
  let toastTimer = null;
  function toast(text) {
    if (!toastEl) {
      toastEl = h('div', { id: 'yteq-toast' });
      toastEl.style.cssText =
        'position:fixed;left:50%;top:72px;transform:translateX(-50%);z-index:2147483001;' +
        'padding:8px 16px;border-radius:3px;background:linear-gradient(180deg,#02050a,#04070d);' +
        'border:1px solid #3a3b40;box-shadow:inset 0 2px 5px rgba(0,0,0,.85),0 6px 18px rgba(0,0,0,.5);' +
        'color:#3de8ff;text-shadow:0 0 4px rgba(61,232,255,.5);letter-spacing:.08em;' +
        "font:700 14px/1.2 yteq-din,Bahnschrift,'DIN Alternate',sans-serif;" +
        'pointer-events:none;transition:opacity .2s;opacity:0;';
    }
    (document.fullscreenElement || document.body).append(toastEl);
    toastEl.textContent = text;
    requestAnimationFrame(() => (toastEl.style.opacity = '1'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.style.opacity = '0'), 1200);
  }

  YTEQ.Panel = Panel;
  YTEQ.toast = toast;
})(globalThis);
