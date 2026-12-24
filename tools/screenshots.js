'use strict';
/*
 * Generates the Chrome Web Store screenshots (1280×800) in docs/images/store/<lang>/.
 *
 * The extension runs in Chrome for Testing, like the E2E tests: requests to youtube.com are intercepted
 * and answered with a local stand-in page whose <video> plays synthesized music. No network access,
 * no third-party video and no YouTube branding in the images; the panel is the real extension UI.
 *
 * Usage: npm run screenshots   (the first run downloads Chrome for Testing to ~/.cache/puppeteer)
 *        SCREENSHOT_LANGS=es npm run screenshots   → only one language
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'images', 'store');
const W = 1280;
const H = 800;
const RATE = 44100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const THEMES = ['console', 'holo', 'deck']; // storage.THEMES; the first one is the default

const CAPTIONS = {
  en: {
    eq15: ['A real equalizer for YouTube', '15 bands, presets like Subwoofer and a live spectrum analyzer'],
    eq31: ['Up to 31 bands', 'Draw your own curve and see the response you actually hear'],
    pitch: ['Change the pitch, keep the speed', 'From −12 to +12 semitones: practise your instrument in any key'],
    loud: ['Loud, without distortion', 'Auto preamp, limiter and extra gain for quiet laptop speakers'],
  },
  es: {
    eq15: ['Un ecualizador de verdad para YouTube', '15 bandas, presets como Subwoofer y analizador de espectro en vivo'],
    eq31: ['Hasta 31 bandas', 'Dibuja tu propia curva y mira la respuesta que realmente suena'],
    pitch: ['Cambia el tono, no la velocidad', 'De −12 a +12 semitonos: practica tu instrumento en cualquier tonalidad'],
    loud: ['Fuerte y sin distorsión', 'Preamp automático, limitador y ganancia extra para laptops con poco volumen'],
  },
};

/** Band center frequencies, from src/bands.js (a classic script: run it in a sandbox). */
function bandFreqs(count) {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'bands.js'), 'utf8'), ctx);
  return ctx.YTEQ.bands.getMode(count).freqs;
}

/** "Smile" curve for the custom-curve shot (dB, rounded to the slider step). */
function customCurve(freqs) {
  return freqs.map((f) => {
    const x = Math.log10(f);
    const bump = (center, width, db) => db * Math.exp(-(((x - center) / width) ** 2));
    const g = bump(1.7, 0.35, 6) + bump(2.7, 0.35, -2.5) + bump(3.95, 0.3, 4.5);
    return Math.round(g * 2) / 2;
  });
}

const SHOTS = [
  { file: '1-equalizer.png', readme: true, caption: 'eq15', mode: '15', preset: 'b:Subwoofer' },
  { file: '2-31-bands.png', caption: 'eq31', mode: '31', curve: true },
  { file: '3-pitch.png', caption: 'pitch', mode: '10', preset: 'b:Bass Boost', pitch: 2 },
  { file: '4-loudness.png', caption: 'loud', mode: '10', preset: 'b:Loudness', auto: true },
];

/** 8 s loop at 120 bpm (Am–F–C–G): kick, bass, pad, arpeggio and hi-hats, so the analyser has a full spectrum. */
function musicWav(seconds = 8) {
  const n = seconds * RATE;
  const s = new Float64Array(n);
  const beat = 0.5;
  const midi = (m) => 440 * 2 ** ((m - 69) / 12);
  const chords = [
    [57, 60, 64],
    [53, 57, 60],
    [48, 52, 55],
    [55, 59, 62],
  ];
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let hp = 0;
  let prevNoise = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const bar = Math.floor(t / (4 * beat)) % 4;
    const tb = t % beat;
    const chord = chords[bar];
    // kick: falling sine on every beat
    const kf = 45 + 75 * Math.exp(-tb * 30);
    let v = 0.55 * Math.sin(2 * Math.PI * kf * tb) * Math.exp(-tb * 9);
    // bass: chord root, a few harmonics, plucked
    const bf = midi(chord[0] - 24);
    for (let h = 1; h <= 5; h++) v += (0.22 / h) * Math.sin(2 * Math.PI * bf * h * t) * Math.exp(-tb * 4);
    // pad: sustained triad
    for (const m of chord) for (let h = 1; h <= 3; h++) v += (0.035 / h) * Math.sin(2 * Math.PI * midi(m) * h * t);
    // arpeggio: 16th notes an octave up
    const t16 = t % (beat / 4);
    const note = chord[Math.floor(t / (beat / 4)) % 3] + 12;
    v += 0.09 * Math.sin(2 * Math.PI * midi(note) * t) * Math.exp(-t16 * 18);
    // hi-hats: high-passed noise on 8th notes
    const noise = rand();
    hp = 0.6 * (hp + noise - prevNoise);
    prevNoise = noise;
    v += 0.12 * hp * Math.exp(-(t % (beat / 2)) * 40);
    s[i] = v;
  }
  const peak = s.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round((s[i] / peak) * 0.85 * 32767), 44 + i * 2);
  return buf;
}

/** Stand-in page: abstract stage-light artwork drawn on a canvas over the <video>, plus the caption. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Equalizer</title>
<style>
  html, body { margin: 0; height: 100%; background: #0b0b12; overflow: hidden; }
  video { position: fixed; inset: 0; width: 100%; height: 100%; }
  canvas { position: fixed; inset: 0; pointer-events: none; }
  .cap { position: fixed; left: 56px; top: 44px; right: 56px; color: #fff; font-family: Ubuntu, 'DejaVu Sans', sans-serif;
         text-shadow: 0 2px 12px rgba(0,0,0,.6); pointer-events: none; }
  .cap h1 { margin: 0 0 10px; font-size: 46px; font-weight: 700; letter-spacing: -0.5px; }
  .cap p { margin: 0; font-size: 22px; color: rgba(255,255,255,.82); }
</style></head>
<body>
<video class="html5-main-video" src="https://www.youtube.com/__shots/music.wav" loop playsinline></video>
<canvas id="art" width="${W}" height="${H}"></canvas>
<div class="cap"><h1 id="title"></h1><p id="sub"></p></div>
<script>
  const c = document.getElementById('art').getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bg = c.createLinearGradient(0, 0, 0, ${H});
  bg.addColorStop(0, '#120a2a');
  bg.addColorStop(0.6, '#1b0f3d');
  bg.addColorStop(1, '#07060f');
  c.fillStyle = bg;
  c.fillRect(0, 0, ${W}, ${H});
  c.globalCompositeOperation = 'lighter';
  const beams = [['#3ea6ff', 180], ['#b45cff', 420], ['#ff5c8a', 700], ['#3ea6ff', 960], ['#f6ad55', 1140]];
  for (const [col, x] of beams) {
    const g = c.createLinearGradient(x, 0, x, ${H});
    g.addColorStop(0, col + '55');
    g.addColorStop(1, col + '00');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x - 14, -10);
    c.lineTo(x + 14, -10);
    c.lineTo(x + 170 + rnd() * 120, ${H});
    c.lineTo(x - 170 - rnd() * 120, ${H});
    c.fill();
  }
  const cols = ['62,166,255', '180,92,255', '255,92,138', '246,173,85'];
  for (let i = 0; i < 70; i++) {
    const x = rnd() * ${W}, y = 120 + rnd() * ${H - 160}, r = 8 + rnd() * 46;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const col = cols[i % cols.length];
    g.addColorStop(0, 'rgba(' + col + ',' + (0.10 + rnd() * 0.18) + ')');
    g.addColorStop(1, 'rgba(' + col + ',0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  c.globalCompositeOperation = 'source-over';
  const shade = c.createLinearGradient(0, 0, 0, 220);
  shade.addColorStop(0, 'rgba(0,0,0,.55)');
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = shade;
  c.fillRect(0, 0, ${W}, 220);
</script>
</body></html>`;

async function waitFor(fn, what, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`timeout waiting for: ${what}`);
}

/** Clicks the index-th element matching selector inside the panel's Shadow DOM. */
function clickInPanel(page, selector, index = 0) {
  return page.evaluate(
    (selector, index) => document.querySelector('#yteq-host').shadowRoot.querySelectorAll(selector)[index].click(),
    selector,
    index,
  );
}

async function shoot(lang) {
  const dir = path.join(OUT, lang);
  fs.mkdirSync(dir, { recursive: true });
  const browser = await puppeteer.launch({
    headless: true,
    pipe: true, // required for enableExtensions
    enableExtensions: [ROOT],
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
    args: [
      `--lang=${lang}`,
      `--window-size=${W},${H}`,
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      '--hide-scrollbars',
      ...(process.env.CI ? ['--no-sandbox'] : []),
    ],
    env: { ...process.env, LANGUAGE: lang },
  });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    const wav = musicWav();
    page.on('request', (req) => {
      const url = req.url();
      if (url.endsWith('/__shots/music.wav')) return req.respond({ status: 200, contentType: 'audio/wav', body: wav });
      if (url.startsWith('https://www.youtube.com/')) return req.respond({ status: 200, contentType: 'text/html', body: PAGE });
      if (url.startsWith('chrome-extension://') || url.startsWith('data:')) return req.continue();
      return req.abort(); // no real network access
    });
    await page.goto('https://www.youtube.com/watch?v=screenshots', { waitUntil: 'domcontentloaded' });

    const swTarget = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'),
      { timeout: 15000 },
    );
    const worker = await swTarget.worker();
    // Open the panel the way the toolbar icon does (retry until the content script has loaded).
    await waitFor(
      () =>
        worker.evaluate(async () => {
          const tabs = await chrome.tabs.query({});
          const ok = await Promise.all(
            tabs.map((t) => chrome.tabs.sendMessage(t.id, { type: 'toggle-panel' }).then(() => 1, () => 0)),
          );
          return ok.some(Boolean);
        }),
      'the panel to open',
    );
    await waitFor(
      () =>
        page.evaluate(() => {
          const host = document.querySelector('#yteq-host');
          return !!host && getComputedStyle(host).visibility === 'visible';
        }),
      'the panel to be visible',
    );
    await page.mouse.click(W / 2, 300); // user gesture outside the panel
    await page.evaluate(() => document.querySelector('video').play());
    await waitFor(
      () => page.evaluate(() => document.querySelector('#yteq-host').shadowRoot.querySelector('.status').textContent === ''),
      'the audio to be hooked up',
    );

    for (const shot of SHOTS) {
      const [title, sub] = CAPTIONS[lang][shot.caption];
      await page.evaluate(
        (shot, title, sub, curve) => {
          document.getElementById('title').textContent = title;
          document.getElementById('sub').textContent = sub;
          const r = document.querySelector('#yteq-host').shadowRoot;
          const pick = (sel, v) => {
            const el = r.querySelector(sel);
            el.value = v;
            el.dispatchEvent(new Event('change'));
          };
          pick('select:not(.preset)', shot.mode);
          if (shot.preset) pick('select.preset', shot.preset);
          if (shot.curve) {
            [...r.querySelectorAll('.bands input[type=range]')].forEach((s, i) => {
              s.value = curve[i];
              s.dispatchEvent(new Event('input'));
              s.dispatchEvent(new Event('change'));
            });
          }
        },
        shot,
        title,
        sub,
        shot.curve ? customCurve(bandFreqs(Number(shot.mode))) : null,
      );
      // Auto preamp is the first button in the side column; pitch ▲ is the first step button.
      if (shot.auto) await clickInPanel(page, '.side-ctrls button');
      for (let i = 0; i < (shot.pitch || 0); i++) await clickInPanel(page, '.pitch button.step');
      await sleep(2500); // let the spectrum settle
      if (shot.pitch) {
        // The toast that reminds the user of the pitch when the next video starts.
        await page.evaluate(() => document.dispatchEvent(new Event('yt-navigate-finish')));
        await sleep(400);
      }
      // Panel at the bottom center, clear of the caption; the toast (normally near the top) just above it.
      await page.evaluate((W, H) => {
        const host = document.querySelector('#yteq-host');
        const top = H - host.offsetHeight - 48;
        host.style.left = Math.round((W - host.offsetWidth) / 2) + 'px';
        host.style.top = top + 'px';
        const toast = document.querySelector('#yteq-toast');
        if (toast) toast.style.top = top - 56 + 'px';
      }, W, H);
      await sleep(100);
      const file = path.join(dir, shot.file);
      await page.screenshot({ path: file, clip: { x: 0, y: 0, width: W, height: H } });
      console.log(path.relative(ROOT, file));
      if (shot.readme) {
        // The README's panel shot: the same frame, cropped to the panel with a small margin.
        const r = await page.evaluate(() => {
          const b = document.querySelector('#yteq-host').getBoundingClientRect();
          return { x: b.x, y: b.y, width: b.width, height: b.height };
        });
        const m = 12;
        const readme = path.join(ROOT, 'docs', 'images', `panel-${lang}.png`);
        await page.screenshot({
          path: readme,
          clip: { x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m },
        });
        console.log(path.relative(ROOT, readme));
        if (lang === 'en') {
          // The README's theme shots: the same frame in each of the other themes (set like the options page does).
          for (const theme of THEMES.slice(1)) {
            await worker.evaluate((theme) => chrome.storage.sync.set({ theme }), theme);
            await sleep(2500);
            const out = path.join(ROOT, 'docs', 'images', `theme-${theme}.png`);
            await page.screenshot({
              path: out,
              clip: { x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m },
            });
            console.log(path.relative(ROOT, out));
          }
          await worker.evaluate((theme) => chrome.storage.sync.set({ theme }), THEMES[0]);
          await sleep(1000);
        }
      }
      if (shot.pitch) {
        for (let i = 0; i < shot.pitch; i++) await clickInPanel(page, '.pitch button.step', 1); // ▼
        await sleep(3500); // let the toast fade out
      }
    }
    if (errors.length) throw new Error(`errors on the page:\n${errors.join('\n')}`);
  } finally {
    await browser.close();
  }
}

(async () => {
  const langs = (process.env.SCREENSHOT_LANGS || 'en,es').split(',');
  for (const lang of langs) await shoot(lang.trim());
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
