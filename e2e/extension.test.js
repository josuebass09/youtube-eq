'use strict';
/*
 * E2E: loads the extension in Chrome for Testing and tests the panel end to end.
 * Requests to youtube.com are intercepted and answered with a minimal page containing a <video>
 * that plays a generated tone: no internet needed, and nothing breaks if YouTube changes its HTML.
 *
 * Usage: npm run test:e2e   (the first run downloads Chrome for Testing to ~/.cache/puppeteer)
 * EXTENSION_PATH=dist/unpacked npm run test:e2e   → tests another folder (default: the repo root).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..');
const EXT = path.resolve(process.env.EXTENSION_PATH || ROOT);
const messages = (lang) => require(path.join(ROOT, '_locales', lang, 'messages.json'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const step = (msg) => process.env.E2E_DEBUG && console.log(`  · ${((Date.now() - T0) / 1000).toFixed(1)}s ${msg}`); // E2E_DEBUG=1 to see progress

/** Mono 16-bit WAV: bass (60 Hz) + treble (3 kHz), so the analyser has something to show. */
function toneWav(seconds = 3, rate = 44100) {
  const n = seconds * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const s = 0.4 * Math.sin(2 * Math.PI * 60 * t) + 0.2 * Math.sin(2 * Math.PI * 3000 * t);
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Fake YouTube</title></head>
<body style="margin:0;background:#0f0f0f">
<video class="html5-main-video" src="https://www.youtube.com/__e2e/tone.wav" loop playsinline width="640" height="360"></video>
</body></html>`;

async function launch(lang) {
  step(`launch ${lang}`);
  const browser = await puppeteer.launch({
    headless: true,
    pipe: true, // required for enableExtensions
    enableExtensions: [EXT],
    args: [
      `--lang=${lang}`,
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      ...(process.env.CI ? ['--no-sandbox'] : []),
    ],
    env: { ...process.env, LANGUAGE: lang },
  });
  const errors = [];
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /YouTube EQ/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`);
  });
  await page.setRequestInterception(true);
  const wav = toneWav();
  page.on('request', (req) => {
    const url = req.url();
    if (url.endsWith('/__e2e/tone.wav')) return req.respond({ status: 200, contentType: 'audio/wav', body: wav });
    if (url.startsWith('https://www.youtube.com/')) return req.respond({ status: 200, contentType: 'text/html', body: PAGE });
    if (url.startsWith('chrome-extension://') || url.startsWith('data:')) return req.continue();
    return req.abort(); // no real network access
  });
  step('goto');
  await page.goto('https://www.youtube.com/watch?v=e2e', { waitUntil: 'domcontentloaded' });
  step('service worker');

  const swTarget = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'),
    { timeout: 15000 },
  );
  const worker = await swTarget.worker();
  /**
   * Simulates the icon click / shortcuts (the service worker forwards the message to the tab).
   * Retries while the content script hasn't loaded yet (it runs at document_idle).
   */
  const send = (type) =>
    waitFor(
      () =>
        worker.evaluate(async (type) => {
          const tabs = await chrome.tabs.query({});
          const ok = await Promise.all(
            tabs.map((t) => chrome.tabs.sendMessage(t.id, { type }).then(() => 1, () => 0)),
          );
          return ok.some(Boolean);
        }, type),
      `a tab that receives "${type}"`,
      30000,
    );

  const extId = new URL(swTarget.url()).host;
  return { browser, page, worker, send, errors, extId };
}

/** Reads the panel's visible state (Shadow DOM). */
function panelState(page) {
  return page.evaluate(() => {
    const host = document.querySelector('#yteq-host');
    if (!host) return null;
    const r = host.shadowRoot;
    const sliders = [...r.querySelectorAll('.bands input[type=range]')];
    return {
      shown: host.style.display !== 'none' && getComputedStyle(host).visibility === 'visible',
      lang: r.querySelector('.panel').getAttribute('lang'),
      status: r.querySelector('.status').textContent,
      toggle: r.querySelector('button.toggle').textContent,
      bands: sliders.length,
      gains: sliders.map((s) => Number(s.value)),
      presets: [...r.querySelectorAll('select.preset option')].map((o) => o.textContent),
      pitch: r.querySelector('.pitch-val').textContent,
      footer: r.querySelector('.foot').textContent,
      texts: [...r.querySelectorAll('*')].flatMap((e) => [
        e.children.length ? '' : e.textContent,
        e.getAttribute('title') || '',
        e.getAttribute('placeholder') || '',
        e.getAttribute('aria-label') || '',
      ]),
    };
  });
}

async function waitFor(fn, what, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${what}`);
}

test('e2e [en]: panel, audio, presets, modes, A/B and pitch', { timeout: 60000 }, async () => {
  const { browser, page, worker, send, errors, extId } = await launch('en');
  const en = messages('en');
  try {
    const name = await worker.evaluate(() => chrome.runtime.getManifest().name);
    assert.equal(name, en.extName.message);

    step('open panel');
    await send('toggle-panel');
    let s = await waitFor(async () => {
      const st = await panelState(page);
      return st && st.shown && st;
    }, 'panel visible');
    assert.equal(s.lang, 'en');
    assert.equal(s.bands, 10);
    assert.equal(s.footer, en.footer.message);
    assert.ok(s.presets.includes(en.presetSpeakers.message), 'translated preset names');
    const unresolved = s.texts.filter((t) => /^[a-z]+[A-Z]\w*$/.test(t) || /\$\w+\$/.test(t));
    assert.deepEqual(unresolved, [], 'untranslated strings (keys displayed instead of messages)');

    step('play');
    // Play: with the panel open the audio gets hooked up and the status stays empty (no warnings).
    await page.mouse.click(20, 20); // user gesture (corner of the video, outside the panel)
    await page.evaluate(() => document.querySelector('video').play());
    await waitFor(async () => (await panelState(page)).status === '', 'audio connected (empty status)');

    step('31-band mode and preset');
    // 31-band mode and Subwoofer preset: bass boosted.
    await page.evaluate(() => {
      const r = document.querySelector('#yteq-host').shadowRoot;
      const pick = (sel, v) => {
        const el = r.querySelector(sel);
        el.value = v;
        el.dispatchEvent(new Event('change'));
      };
      pick('select:not(.preset)', '31');
      pick('select.preset', 'b:Subwoofer');
    });
    s = await panelState(page);
    assert.equal(s.bands, 31);
    assert.ok(s.gains[0] > 0, `Subwoofer should boost 20 Hz (gains: ${s.gains.slice(0, 4)})`);

    step('A/B');
    // A/B with the shortcut.
    await send('toggle-bypass');
    await waitFor(async () => (await panelState(page)).toggle === 'OFF', 'bypass OFF');
    await send('toggle-bypass');
    await waitFor(async () => (await panelState(page)).toggle === 'ON', 'bypass ON');

    step('pitch');
    // Pitch +1 semitone.
    await page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.pitch button.step').click());
    await waitFor(async () => (await panelState(page)).pitch === '+1', 'pitch +1');

    step('themes');
    // The options page sets the theme; the open YouTube tab follows, canvas palette included.
    const themeOf = () =>
      page.evaluate(() => {
        const p = document.querySelector('#yteq-host').shadowRoot.querySelector('.panel');
        return { id: p.dataset.theme, shape: getComputedStyle(p).getPropertyValue('--viz-bar-shape').trim() };
      });
    assert.deepEqual(await themeOf(), { id: 'console', shape: 'segments' });
    const options = await browser.newPage();
    await options.goto(`chrome-extension://${extId}/options/options.html`);
    await options.waitForSelector('input[value="holo"]');
    assert.equal(await options.$eval('input[value="console"]', (r) => r.checked), true, 'console is checked by default');
    await options.click('input[value="holo"]');
    await waitFor(async () => (await themeOf()).id === 'holo', 'the panel switches to the 3D theme');
    assert.equal((await themeOf()).shape, 'blocks');
    await options.click('input[value="deck"]');
    await waitFor(async () => (await themeOf()).id === 'deck', 'the panel switches to the cassette deck theme');
    await options.click('input[value="console"]');
    await waitFor(async () => (await themeOf()).id === 'console', 'back to the console theme');
    await options.close();
    await page.bringToFront();
    // The panel's gear: the theme changes at once (in the same click), and the arrows move through themes.
    const inPanel = (fn, arg) => page.evaluate(fn, arg);
    await inPanel(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.gear').click());
    assert.equal(await inPanel(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.menu').hidden), false);
    await inPanel(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.theme-opt[data-id="holo"]').click());
    assert.deepEqual(await themeOf(), { id: 'holo', shape: 'blocks' }, 'the theme applies in the same click');
    await inPanel(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.theme-opt[data-id="holo"]').focus());
    await page.keyboard.press('ArrowRight');
    assert.equal((await themeOf()).id, 'deck', 'ArrowRight moves to the next theme');
    await page.keyboard.press('Escape');
    const afterEsc = await inPanel(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.menu').hidden);
    assert.equal(afterEsc, true, 'Escape closes the theme menu');
    assert.ok((await panelState(page)).shown, 'and leaves the panel open');
    await inPanel(() => {
      const r = document.querySelector('#yteq-host').shadowRoot;
      r.querySelector('.gear').click();
      r.querySelector('.theme-opt[data-id="console"]').click();
      r.querySelector('.gear').click();
    });
    assert.equal((await themeOf()).id, 'console');

    step('accessibility');
    // What a screen reader gets: each fader's frequency, value and orientation; the ON key's state;
    // the pitch read out when it changes.
    const ax = [];
    const walk = (n) => {
      if (!n) return;
      ax.push(n);
      (n.children || []).forEach(walk);
    };
    walk(await page.accessibility.snapshot({ interestingOnly: true }));
    const band = ax.find((n) => n.role === 'slider' && n.name === '1 kHz');
    assert.ok(band, `no slider named "1 kHz" (sliders: ${ax.filter((n) => n.role === 'slider').map((n) => n.name)})`);
    assert.equal(band.orientation, 'vertical');
    // aria-valuetext isn't in the DevTools accessibility tree (not even for ARIA sliders): check the DOM.
    const valuetext = await page.evaluate(
      () => document.querySelector('#yteq-host').shadowRoot.querySelector('input[aria-label="1 kHz"]').getAttribute('aria-valuetext'),
    );
    assert.match(String(valuetext), /^[+-]?\d+(\.\d)? dB$/, `1 kHz value text: ${valuetext}`);
    assert.match(String(band.description), /double-click = 0 dB/, `1 kHz description: ${band.description}`);
    for (const name of [en.preampName.message, en.boostName.message]) {
      assert.ok(ax.find((n) => n.role === 'slider' && n.name === name), `no slider named "${name}"`);
    }
    const on = ax.find((n) => n.role === 'button' && n.name === 'ON');
    assert.equal(on && on.pressed, true, 'the ON key is a pressed toggle');
    const said = await page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('[aria-live]').textContent);
    assert.match(said, /semitone/, `pitch read out: "${said}"`);

    step('escape');
    // Escape inside the name field only cancels the name; Escape anywhere else closes the panel.
    await page.evaluate((title) => {
      const r = document.querySelector('#yteq-host').shadowRoot;
      [...r.querySelectorAll('button')].find((b) => b.title === title).click();
      r.querySelector('input.name').focus();
    }, en.saveTitle.message);
    await page.keyboard.press('Escape');
    const named = await page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('input.name').hidden);
    assert.equal(named, true, 'Escape in the name field cancels the name');
    assert.ok((await panelState(page)).shown, 'and leaves the panel open');
    await page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.bands input').focus());
    await page.keyboard.press('Escape');
    await waitFor(async () => !(await panelState(page)).shown, 'panel closed by Escape');
    await send('toggle-panel');
    await waitFor(async () => (await panelState(page)).shown, 'panel open again');

    step('close panel');
    // Close.
    await send('toggle-panel');
    await waitFor(async () => !(await panelState(page)).shown, 'panel hidden');

    assert.deepEqual(errors, [], 'console errors');
  } finally {
    await browser.close();
  }
});

test('e2e [es]: the UI appears in Spanish', { timeout: 60000 }, async () => {
  const { browser, page, send, errors } = await launch('es');
  const es = messages('es');
  try {
    await send('toggle-panel');
    const s = await waitFor(async () => {
      const st = await panelState(page);
      return st && st.shown && st;
    }, 'panel visible');
    assert.equal(s.lang, 'es');
    assert.equal(s.footer, es.footer.message);
    assert.ok(s.presets.includes(es.presetSpeakers.message));

    step('31-band layout');
    // On a wide window, 31 bands fit next to the Spanish side column (longer labels) without scrolling,
    // and the panel goes back to its base width with fewer bands.
    // A fractional devicePixelRatio (laptop screens at 125 %) once made the meter grow on its own.
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1.25 });
    const layout = async (mode) => {
      await page.evaluate((mode) => {
        const sel = document.querySelector('#yteq-host').shadowRoot.querySelector('select:not(.preset)');
        sel.value = mode;
        sel.dispatchEvent(new Event('change'));
      }, mode);
      await waitFor(async () => (await panelState(page)).bands === Number(mode), `${mode} bands`);
      await sleep(100);
      return page.evaluate(() => {
        const r = document.querySelector('#yteq-host').shadowRoot;
        const bands = r.querySelector('.bands');
        return { panel: r.querySelector('.panel').offsetWidth, overflow: bands.scrollWidth - bands.clientWidth };
      });
    };
    const wide = await layout('31');
    assert.equal(wide.overflow, 0, `31 bands overflow the panel by ${wide.overflow}px`);
    const narrow = await layout('10');
    assert.equal(narrow.panel, 1060, `panel width with 10 bands after 31: ${narrow.panel}px`);

    step('resize from the edges and compact view');
    // With the Spanish labels (the longest), the smallest panel still fits every key of the bar.
    const box = () =>
      page.evaluate(() => {
        const r = document.querySelector('#yteq-host').shadowRoot;
        const p = r.querySelector('.panel').getBoundingClientRect();
        const c = (sel) => {
          const b = r.querySelector(sel).getBoundingClientRect();
          return [b.left + b.width / 2, b.top + b.height / 2];
        };
        const bar = r.querySelector('.bar');
        return {
          left: Math.round(p.left),
          top: Math.round(p.top),
          right: Math.round(p.right),
          bottom: Math.round(p.bottom),
          w: Math.round(p.width),
          h: Math.round(p.height),
          grip: c('.grip'),
          west: c('.edge.w'),
          north: c('.edge.n'),
          barOverflow: bar.scrollWidth - bar.clientWidth,
          body: getComputedStyle(r.querySelector('.body')).display,
        };
      });
    const drag = async (from, dx, dy) => {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(from[0] + dx, from[1] + dy, { steps: 6 });
      await page.mouse.up();
      return box();
    };
    const full = await box();
    // Left side: the right side stays put.
    const west = await drag(full.west, 200, 0);
    assert.equal(west.w, full.w - 200, `width after dragging the left side: ${west.w}px`);
    assert.ok(Math.abs(west.right - full.right) <= 1, `the right side moved: ${full.right} → ${west.right}`);
    // Top side: the bottom stays put.
    const north = await drag(west.north, 0, 50);
    assert.ok(north.h < west.h - 30, `height after dragging the top side: ${west.h}px → ${north.h}px`);
    assert.ok(Math.abs(north.bottom - west.bottom) <= 1, `the bottom moved: ${west.bottom} → ${north.bottom}`);
    // Grip: down to the smallest size, slowly, checking that the width follows the pointer.
    await page.mouse.move(...north.grip);
    await page.mouse.down();
    for (let k = 1; k <= 8; k++) {
      await page.mouse.move(north.grip[0] - 40 * k, north.grip[1] - 8 * k);
      await sleep(60);
      const b = await box();
      assert.equal(b.w, Math.max(460, north.w - 40 * k), `step ${k}: width ${b.w}px`);
    }
    await page.mouse.move(north.grip[0] - 900, north.grip[1] - 300, { steps: 4 });
    await page.mouse.up();
    const small = await box();
    assert.equal(small.w, 460, `smallest panel width: ${small.w}px`);
    assert.equal(small.barOverflow, 0, `the bar overflows by ${small.barOverflow}px`);
    // A fractional devicePixelRatio once made a canvas feed its size back into the layout.
    await sleep(500);
    assert.deepEqual(await box(), small, 'the panel kept changing size after the drag');
    await page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.fold').click());
    const folded = await box();
    assert.equal(folded.body, 'none');
    assert.ok(folded.h < 180, `compact height: ${folded.h}px`);
    await page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.fold').click());
    await page.mouse.click(...(await box()).grip, { count: 2 });
    const reset = await box();
    assert.equal(reset.w, 1060, `width after double-click on the grip: ${reset.w}px`);
    assert.equal(reset.h, full.h, `height after double-click on the grip: ${reset.h}px`);
    // A window too short for the panel: it gets shorter to fit, and grows back.
    await page.setViewport({ width: 1280, height: 300, deviceScaleFactor: 1.25 });
    await waitFor(async () => (await box()).h <= 300, 'the panel to fit a 300 px tall window');
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1.25 });
    await waitFor(async () => (await box()).h === full.h, 'the panel to grow back');

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('e2e: real chrome.storage.sync presets (migration, 40 presets with 31 bands, deletion)', { timeout: 120000 }, async () => {
  const { browser, page, worker, send, errors } = await launch('en');
  const en = messages('en');
  const syncAll = () => worker.evaluate(() => chrome.storage.sync.get(null));
  const presetKeys = (all) => Object.keys(all).filter((k) => k.startsWith('preset:'));
  const clickButton = (title, times = 1) =>
    page.evaluate(
      (title, times) => {
        const r = document.querySelector('#yteq-host').shadowRoot;
        const b = [...r.querySelectorAll('button')].find((el) => el.title === title);
        for (let i = 0; i < times; i++) b.click();
      },
      title,
      times,
    );
  try {
    step('legacy format');
    // What 1.0.0 stored: all presets in a single item ("userPresets").
    const legacy = { name: 'Legacy', points: [[60, 6], [1000, -3]], preampDb: -6 };
    await worker.evaluate((p) => chrome.storage.sync.set({ mode: 31, presetName: 'u:Legacy', userPresets: [p] }), legacy);
    // This page has no slot to dock to, so a docked panel would wait out of sight after a reload.
    await worker.evaluate(() => chrome.storage.local.set({ panel: { open: false, dock: false } }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    const migrated = await waitFor(async () => {
      const all = await syncAll();
      return !('userPresets' in all) && all['preset:Legacy'] ? all : null;
    }, 'migration to one item per preset');
    assert.deepEqual(migrated['preset:Legacy'], legacy);

    step('open panel');
    await send('toggle-panel');
    let s = await waitFor(async () => {
      const st = await panelState(page);
      return st && st.shown && st;
    }, 'panel visible');
    assert.equal(s.bands, 31);
    assert.ok(s.presets.includes('Legacy'), 'the migrated preset appears');

    step('save 40 presets');
    // Curve with non-zero gains in all 31 bands, and long names: as a single list
    // (the old format) this went over the 8 KB per-item limit at about 20 presets.
    await page.evaluate(() => {
      const sel = document.querySelector('#yteq-host').shadowRoot.querySelector('select.preset');
      sel.value = 'b:Loudness';
      sel.dispatchEvent(new Event('change'));
    });
    const names = Array.from({ length: 40 }, (_, i) => `Living room curve number ${String(i).padStart(2, '0')}`);
    for (const name of names) {
      await clickButton(en.saveTitle.message); // switches to "name" mode
      await page.evaluate((name) => {
        document.querySelector('#yteq-host').shadowRoot.querySelector('input.name').value = name;
      }, name);
      await clickButton(en.saveTitle.message); // OK
      const saved = en.presetSaved.message.replace('$NAME$', name);
      await waitFor(async () => (await panelState(page)).status === saved, `"${name}" saved`);
    }
    const all = await syncAll();
    assert.equal(presetKeys(all).length, names.length + 1);
    const oneItem = JSON.stringify(presetKeys(all).map((k) => all[k])).length;
    assert.ok(oneItem > 8192, `a single item would take ${oneItem} bytes (limit: 8192)`);
    s = await panelState(page);
    for (const n of names) assert.ok(s.presets.includes(n), `"${n}" missing from panel`);

    step('reload');
    const last = names.at(-1);
    await waitFor(async () => (await syncAll()).presetName === `u:${last}`, 'selected preset saved');
    await page.reload({ waitUntil: 'domcontentloaded' });
    s = await waitFor(async () => {
      const st = await panelState(page);
      return st && st.shown && st; // the panel remembers it was open
    }, 'panel visible after reload');
    for (const n of ['Legacy', ...names]) assert.ok(s.presets.includes(n), `"${n}" did not survive the reload`);

    step('delete');
    await clickButton(en.deleteTitle.message, 2); // "Delete" + confirm
    const deleted = en.presetDeleted.message.replace('$NAME$', last);
    await waitFor(async () => (await panelState(page)).status === deleted, 'preset deleted');
    const after = await syncAll();
    assert.equal(`preset:${last}` in after, false);
    assert.equal(presetKeys(after).length, names.length);

    assert.deepEqual(errors, [], 'console errors');
  } finally {
    await browser.close();
  }
});

test('e2e: export and import presets with a file', { timeout: 60000 }, async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { browser, page, worker, send, errors } = await launch('en');
  const en = messages('en');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yteq-e2e-'));
  const syncAll = () => worker.evaluate(() => chrome.storage.sync.get(null));
  const status = async () => (await panelState(page)).status;
  // Returns the status right after the click: notices are cleared after 2 s, so a later read can miss them.
  const clickButton = (title) =>
    page.evaluate((title) => {
      const r = document.querySelector('#yteq-host').shadowRoot;
      [...r.querySelectorAll('button')].find((el) => el.title === title).click();
      return r.querySelector('.status').textContent;
    }, title);
  const chooseFile = async (file) => {
    const [chooser] = await Promise.all([page.waitForFileChooser(), clickButton(en.importTitle.message)]);
    await chooser.accept([file]);
  };
  try {
    const a = { name: 'JBL 1000', points: [[20, 0], [50, 6], [1000, 0]], preampDb: 2.5 };
    const b = { name: 'Voz', points: [[2500, 3]], preampDb: -3 };
    await worker.evaluate((a, b) => chrome.storage.sync.set({ 'preset:JBL 1000': a, 'preset:Voz': b }), a, b);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await send('toggle-panel');
    await waitFor(async () => {
      const st = await panelState(page);
      return st && st.shown && st.presets.includes('Voz');
    }, 'panel showing presets');

    step('export');
    const cdp = await browser.target().createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    assert.equal(await clickButton(en.exportTitle.message), en.presetsExported.message.replace('$COUNT$', '2'));
    const exported = await waitFor(
      () => fs.readdirSync(dir).find((f) => /^youtube-eq-presets-\d{4}-\d\d-\d\d\.json$/.test(f)),
      'exported file',
    );
    const file = JSON.parse(fs.readFileSync(path.join(dir, exported), 'utf8'));
    assert.equal(file.format, 'youtube-eq-presets');
    assert.deepEqual(file.presets, [a, b]);

    step('import');
    // Another computer: one preset changed and a new one.
    const changed = { name: 'Voz', points: [[2500, 5]], preampDb: -5 };
    const added = { name: 'Nuevo', points: [[60, 4]], preampDb: -4 };
    const toImport = path.join(dir, 'import.json');
    fs.writeFileSync(toImport, JSON.stringify(Object.assign(file, { presets: [changed, added] })));
    await chooseFile(toImport);
    await waitFor(
      async () => (await status()) === en.presetsImported.message.replace('$COUNT$', '2'),
      'presets imported',
    );
    const all = await syncAll();
    assert.deepEqual(all['preset:Voz'], changed);
    assert.deepEqual(all['preset:Nuevo'], added);
    assert.deepEqual(all['preset:JBL 1000'], a);
    assert.ok((await panelState(page)).presets.includes('Nuevo'));

    step('invalid preset file');
    const junk = path.join(dir, 'junk.json');
    fs.writeFileSync(junk, 'not json at all');
    await chooseFile(junk);
    await waitFor(async () => (await status()) === en.importInvalid.message, 'invalid file warning');

    assert.deepEqual(
      errors.filter((e) => !/invalid presets file/.test(e)),
      [],
      'console errors',
    );
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('e2e: docked, the panel is one more element of the page; floating, it goes over it', { timeout: 90000 }, async () => {
  const { browser, page, worker, send, errors } = await launch('en');
  const en = messages('en');
  /** Where the panel is, and which parts of the page it overlaps. */
  const place = () =>
    page.evaluate(() => {
      const host = document.querySelector('#yteq-host');
      if (!host) return null;
      const r = host.getBoundingClientRect();
      const over = [...document.querySelectorAll('[data-page]')].filter((e) => {
        const q = e.getBoundingClientRect();
        return Math.min(q.right, r.right) - Math.max(q.left, r.left) > 0 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 0;
      });
      const bands = host.shadowRoot.querySelector('.bands');
      return {
        in: host.parentElement.id || host.parentElement.localName,
        shown: r.width > 0 && getComputedStyle(host).visibility === 'visible',
        width: r.width,
        height: r.height,
        over: over.map((e) => e.id),
        bandsScroll: bands.scrollWidth - bands.clientWidth,
        key: host.shadowRoot.querySelector('.key.dock').title,
        off: host.shadowRoot.querySelector('.key.dock').getAttribute('aria-disabled') === 'true',
        status: host.shadowRoot.querySelector('.status').textContent,
      };
    });
  const until = (what, ok) => waitFor(async () => {
    const p = await place();
    return p && ok(p) ? p : null;
  }, what);
  const pressDock = () => page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.key.dock').click());
  try {
    step('a watch page like YouTube\'s');
    await page.setViewport({ width: 1366, height: 650 });
    const build = () =>
      page.evaluate(() => {
        const add = (parent, tag, id, css, inPage) => {
          const e = document.createElement(tag);
          e.id = id;
          e.style.cssText = css;
          if (inPage) e.dataset.page = '';
          parent.append(e);
          return e;
        };
        const flexy = add(document.body, 'ytd-watch-flexy', 'flexy', 'display:flex;gap:24px;margin:0 16px');
        const primary = add(flexy, 'div', 'primary', 'flex:1;min-width:0');
        add(primary, 'div', 'player', 'height:300px', true);
        const below = add(primary, 'div', 'below', '');
        add(below, 'div', 'title', 'height:80px', true);
        const side = add(add(flexy, 'div', 'secondary', 'width:376px'), 'div', 'secondary-inner', '');
        add(side, 'div', 'related', 'height:900px', true);
      });
    await build();
    await send('toggle-panel');
    const side = await until('the panel in the side column', (p) => p.shown && p.in === 'secondary-inner');
    assert.equal(side.width, 376, 'it fills the column');
    assert.deepEqual(side.over, [], 'it covers nothing');
    assert.equal(side.bandsScroll, 0, 'the 10 bands fit');
    assert.equal(side.key, en.floatTitle.message);

    step('YouTube puts the playlist on top of the column (resize, theater mode): the panel goes back above it');
    await page.evaluate(() => {
      const list = document.createElement('ytd-playlist-panel-renderer');
      list.id = 'playlist';
      list.style.cssText = 'display:block;height:120px';
      list.dataset.page = '';
      document.querySelector('#secondary-inner').prepend(list);
    });
    await waitFor(
      () => page.evaluate(() => document.querySelector('#secondary-inner').firstElementChild.id === 'yteq-host'),
      'the panel above the playlist',
    );
    assert.deepEqual((await place()).over, []);

    step('live chat: the panel leaves it the column while it is open');
    const addChat = () =>
      page.evaluate(() => {
        const chat = document.createElement('ytd-live-chat-frame');
        chat.id = 'chat';
        chat.style.cssText = 'display:block;height:400px';
        chat.dataset.page = '';
        document.querySelector('#secondary-inner').prepend(chat);
      });
    await addChat();
    const withChat = await until('the panel under the video, off the chat', (p) => p.shown && p.in === 'below');
    assert.deepEqual(withChat.over, []);
    await page.evaluate(() => document.querySelector('#chat').setAttribute('collapsed', ''));
    await until('the panel back in the column', (p) => p.shown && p.in === 'secondary-inner');
    await page.evaluate(() => document.querySelector('#chat').remove());

    step('narrow window: under the video');
    await page.setViewport({ width: 500, height: 700 });
    await page.evaluate(() => (document.querySelector('#secondary').style.display = 'none'));
    const below = await until('the panel under the video', (p) => p.shown && p.in === 'below');
    assert.equal(below.width, 468);
    assert.deepEqual(below.over, []);
    assert.equal(below.bandsScroll, 0);

    step('the resize grip changes the height only');
    await page.evaluate(() => {
      const grip = document.querySelector('#yteq-host').shadowRoot.querySelector('.grip');
      for (const key of ['ArrowDown', 'ArrowRight']) grip.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    });
    const taller = await until('a taller panel', (p) => p.height > below.height);
    assert.equal(taller.width, 468);

    step('leaving the video: it waits out of sight, and floats if asked for');
    await page.evaluate(() => (document.querySelector('#flexy').style.display = 'none'));
    await until('the panel out of sight', (p) => !p.shown);
    await send('toggle-panel');
    const noVideo = await until('the panel over the page', (p) => p.shown && p.in === 'body');
    assert.equal(noVideo.off, true, 'both modes float here: the dock key has nothing to switch');
    assert.equal(noVideo.key, en.dockNoVideo.message);
    await pressDock();
    await until('the reason in the status line', (p) => p.status === en.dockNoVideo.message);
    await send('toggle-panel');
    await until('the panel out of sight again', (p) => !p.shown);
    await page.evaluate(() => (document.querySelector('#flexy').style.display = 'flex'));
    await page.evaluate(() => document.dispatchEvent(new Event('yt-navigate-finish')));
    const back = await until('the panel back under the video', (p) => p.shown && p.in === 'below');
    assert.equal(back.off, false);
    assert.equal(back.key, en.floatTitle.message, 'the key pressed without a video changed nothing');

    step('the dock key switches modes, and the choice survives a reload');
    await pressDock();
    const floating = await until('the floating panel', (p) => p.shown && p.in === 'body');
    assert.equal(floating.key, en.dockTitle.message);
    await sleep(500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await build();
    await until('the floating panel after the reload', (p) => p.shown && p.in === 'body');
    await pressDock();
    await until('the docked panel', (p) => p.shown && p.in !== 'body');

    step('closing it does not undo the mode chosen in another tab');
    const saved = () => worker.evaluate(async () => (await chrome.storage.local.get('panel')).panel);
    await waitFor(async () => (await saved()).dock === true, 'the saved docked mode');
    await worker.evaluate(async () => {
      const { panel } = await chrome.storage.local.get('panel');
      await chrome.storage.local.set({ panel: { ...panel, dock: false } });
    });
    await send('toggle-panel');
    await until('the closed panel', (p) => !p.shown);
    await waitFor(async () => (await saved()).open === false, 'the saved closed panel');
    assert.equal((await saved()).dock, false);

    step('opened by hand under the video for the first time, the page scrolls to it');
    await worker.evaluate(() => chrome.storage.local.set({ panel: { open: false, dock: true } }));
    await page.setViewport({ width: 1366, height: 450 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await build();
    await addChat();
    await send('toggle-panel');
    await until('the panel under the video again', (p) => p.shown && p.in === 'below');
    await waitFor(
      () =>
        page.evaluate(() => {
          const { top, bottom } = document.querySelector('#yteq-host').getBoundingClientRect();
          return scrollY > 0 && top >= 0 && bottom <= innerHeight + 1;
        }),
      'the whole panel on screen',
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
