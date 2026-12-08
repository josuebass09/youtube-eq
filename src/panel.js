/*
 * Floating panel in a Shadow DOM.
 * YouTube enforces Trusted Types: NEVER use innerHTML. Everything is built with h().
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});
  const B = YTEQ.bands;
  const P = YTEQ.presets;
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

  class Panel {
    /**
     * handlers: gain(i, db), mode(n), preset(id), savePreset(name), deletePreset(id),
     * preamp(db), autoPreamp(), boost(db), limiter(on), enabled(on), pitch(st), reset(),
     * close(), moved(pos), interact()
     */
    constructor(handlers) {
      this.on = handlers;
      this.host = null;
      this.open = false;
      this.pos = null;
      this.state = null;
      this.pitch = 0;
      this.count = 0;
      this.bandEls = [];
      this.saving = false;
      this.cssReady = false;
      this._presetKey = null;
      this._confirmDel = null;
    }

    mount(parent) {
      if (this.host) return;
      const host = (this.host = h('div', { id: 'yteq-host' }));
      host.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483000;display:none;visibility:hidden;';
      for (const t of STOP_EVENTS) host.addEventListener(t, (e) => e.stopPropagation());

      this.root = host.attachShadow({ mode: 'open' });
      const css = h('link', { rel: 'stylesheet', href: chrome.runtime.getURL('styles/panel.css') });
      css.addEventListener('load', () => {
        this.cssReady = true;
        host.style.visibility = 'visible';
        this.clamp();
      });
      this.root.addEventListener('pointerdown', () => this.on.interact());
      this.root.append(css, this._build());
      (parent || document.body).append(host);
    }

    reparent(parent) {
      if (this.host && this.host.parentNode !== parent) {
        parent.append(this.host);
        this.clamp();
      }
    }

    show() {
      this.open = true;
      this.host.style.display = 'block';
      this.clamp();
    }

    hide() {
      this.open = false;
      this._cancelSave();
      if (this.host) this.host.style.display = 'none';
    }

    setStatus(text, kind) {
      if (!this.statusEl) return;
      this.statusEl.textContent = text || '';
      this.statusEl.className = 'status' + (kind ? ' ' + kind : '');
      this.statusEl.title = text || '';
    }

    /** mode = { count, freqs, types } (see bands.getMode); device = { boostDb }; pitch in semitones */
    render(state, mode, device, pitch) {
      this.state = state;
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
      this.enabledBtn.textContent = state.enabled ? 'ON' : 'OFF';
      this.enabledBtn.classList.toggle('on', state.enabled);
      this.panelEl.classList.toggle('bypassed', !state.enabled);
      this.modeSel.value = String(state.mode);
      this._renderPresets(state);
    }

    /** Keeps the panel inside the window; with no saved position it goes to the bottom right. */
    clamp() {
      if (!this.host || !this.open || !this.cssReady) return;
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
      this.enabledBtn = h('button', {
        class: 'toggle',
        title: t('toggleTitle'),
        onclick: () => this.on.enabled(!this.state.enabled),
      });
      this.modeSel = h(
        'select',
        { title: t('modeTitle'), onchange: (e) => this.on.mode(Number(e.target.value)) },
        B.MODE_LIST.map((n) => h('option', { value: n, text: t('modeOption', [n]) })),
      );
      this.presetSel = h('select', {
        class: 'preset',
        title: t('presetsTitle'),
        onchange: (e) => e.target.value && this.on.preset(e.target.value),
      });
      this.nameInput = h('input', {
        class: 'name',
        type: 'text',
        placeholder: t('presetNamePlaceholder'),
        maxlength: 40,
        hidden: true,
        onkeydown: (e) => {
          if (e.key === 'Enter') this._commitSave();
          else if (e.key === 'Escape') this._cancelSave();
        },
      });
      this.saveBtn = h('button', {
        text: t('save'),
        title: t('saveTitle'),
        onclick: () => (this.saving ? this._commitSave() : this._startSave()),
      });
      this.delBtn = h('button', {
        text: t('delete'),
        title: t('deleteTitle'),
        onclick: () => this._deleteClick(),
      });
      this.statusEl = h('span', { class: 'status' });

      const header = h('div', { class: 'bar' }, [
        h('span', { class: 'title', text: 'EQ' }),
        this.enabledBtn,
        this.modeSel,
        this.presetSel,
        this.nameInput,
        this.saveBtn,
        this.delBtn,
        h('span', { class: 'spacer' }),
        this.statusEl,
        h('button', { class: 'close', title: t('closeTitle'), text: '×', onclick: () => this.on.close() }),
      ]);
      this._initDrag(header);

      this.canvas = h('canvas', { class: 'viz' });
      this.bandsEl = h('div', { class: 'bands' });

      const preampInput = h('input', {
        type: 'range',
        class: 'vslider',
        min: B.PREAMP_MIN,
        max: B.PREAMP_MAX,
        step: B.GAIN_STEP,
        title: t('preampTitle'),
        oninput: (e) => this.on.preamp(Number(e.target.value)),
        ondblclick: () => this.on.preamp(0),
      });
      this.preampEl = { input: preampInput, val: h('span', { class: 'val' }) };
      const boostInput = h('input', {
        type: 'range',
        class: 'vslider',
        min: B.BOOST_MIN,
        max: B.BOOST_MAX,
        step: B.GAIN_STEP,
        title: t('boostTitle'),
        oninput: (e) => this.on.boost(Number(e.target.value)),
        ondblclick: () => this.on.boost(0),
      });
      this.boostEl = { input: boostInput, val: h('span', { class: 'val' }) };
      this.limiterChk = h('input', { type: 'checkbox', onchange: (e) => this.on.limiter(e.target.checked) });

      this.pitchUp = h('button', {
        class: 'step',
        text: '▲',
        title: t('pitchUpTitle'),
        'aria-label': t('pitchUpTitle'),
        onclick: () => this.on.pitch(this.pitch + 1),
      });
      this.pitchDown = h('button', {
        class: 'step',
        text: '▼',
        title: t('pitchDownTitle'),
        'aria-label': t('pitchDownTitle'),
        onclick: () => this.on.pitch(this.pitch - 1),
      });
      this.pitchVal = h('span', { class: 'pitch-val', ondblclick: () => this.on.pitch(0) });

      const side = h('div', { class: 'side' }, [
        h('div', { class: 'band preamp' }, [
          this.preampEl.val,
          preampInput,
          h('span', { class: 'freq', text: t('labelPreamp') }),
        ]),
        h('div', { class: 'band boost' }, [this.boostEl.val, boostInput, h('span', { class: 'freq', text: t('labelBoost') })]),
        h('div', { class: 'band pitch' }, [
          h('div', { class: 'pitch-ctrl' }, [this.pitchUp, this.pitchVal, this.pitchDown]),
          h('span', { class: 'freq', text: t('labelPitch') }),
        ]),
        h('div', { class: 'side-ctrls' }, [
          h('button', {
            text: t('auto'),
            title: t('autoTitle'),
            onclick: () => this.on.autoPreamp(),
          }),
          h('label', { class: 'chk', title: t('limiterTitle') }, [this.limiterChk, t('limiter')]),
          h('button', { text: t('flat'), title: t('flatTitle'), onclick: () => this.on.reset() }),
        ]),
      ]);

      this.panelEl = h('div', { class: 'panel', lang: t('langCode') }, [
        header,
        this.canvas,
        h('div', { class: 'body' }, [this.bandsEl, side]),
        h('div', { class: 'foot', text: t('footer') }),
      ]);
      return this.panelEl;
    }

    _buildBands(freqs, types) {
      this.bandEls = freqs.map((f, i) => {
        const label = B.formatFreq(f);
        const shelf = types && types[i] === 'lowshelf';
        const input = h('input', {
          type: 'range',
          class: 'vslider',
          min: B.GAIN_MIN,
          max: B.GAIN_MAX,
          step: B.GAIN_STEP,
          title: t(shelf ? 'bandShelfTitle' : 'bandTitle', [label]),
          oninput: (e) => this.on.gain(i, Number(e.target.value)),
          ondblclick: () => this.on.gain(i, 0),
        });
        const val = h('span', { class: 'val' });
        const freqEl = h('span', { class: shelf ? 'freq shelf' : 'freq', text: shelf ? '↓' + label : label });
        return { input, val, col: h('div', { class: 'band' }, [val, input, freqEl]) };
      });
      this.bandsEl.replaceChildren(...this.bandEls.map((b) => b.col));
    }

    _setSlider(b, db) {
      b.input.value = String(db);
      b.val.textContent = B.formatDb(db);
      b.val.classList.toggle('pos', db > 0);
      b.val.classList.toggle('neg', db < 0);
    }

    _renderPitch(st) {
      this.pitch = st;
      this.pitchVal.textContent = B.formatDb(st);
      this.pitchVal.classList.toggle('pos', st > 0);
      this.pitchVal.classList.toggle('neg', st < 0);
      this.pitchVal.title = t('pitchValueTitle', [B.describePitch(st, t)]);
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

    // ---------- dragging ----------

    _initDrag(handle) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button, select, input, label')) return;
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
        'padding:8px 16px;border-radius:8px;background:rgba(20,20,24,.92);color:#fff;' +
        'font:600 14px/1.2 system-ui,sans-serif;pointer-events:none;transition:opacity .2s;opacity:0;';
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
