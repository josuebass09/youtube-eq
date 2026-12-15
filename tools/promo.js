'use strict';
/*
 * Generates the Chrome Web Store promo images in docs/images/store/<lang>/:
 *   promo-440x280.png    small promo tile
 *   promo-1400x560.png   marquee
 *
 * Both look like the panel's display: dark glass with the spectrum and a glowing EQ curve, walnut
 * cheeks and the name in D-DIN, the panel's legend font. The marquee also shows the real panel, taken
 * from docs/images/panel-<lang>.png (run `npm run screenshots` first if the panel changed).
 * No YouTube logo or video thumbnails, as the store's trademark rules ask.
 *
 * Usage: npm run promo   (uses the Chrome for Testing that `npm run screenshots` downloads)
 */
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'images', 'store');

const TEXT = {
  en: { name: 'Equalizer', rest: 'for YouTube™', line: 'Up to 31 bands, pitch shift and a limiter, right on the video.' },
  es: { name: 'Ecualizador', rest: 'para YouTube™', line: 'Hasta 31 bandas, cambio de tono y limitador, sobre el mismo video.' },
};

const dataUrl = (file, type) => `data:${type};base64,${fs.readFileSync(path.join(ROOT, file)).toString('base64')}`;

/** Same "smile" shape as the icon: a bass bump, a scooped mid and a high shelf. x in [0, 1], result in [-1, 1]. */
function eqCurve(x) {
  const bell = (m, w) => Math.exp(-(((x - m) / w) ** 2));
  const shelf = (m, w) => 1 / (1 + Math.exp(-(x - m) / w));
  return 1.0 * bell(0.12, 0.16) - 0.8 * bell(0.5, 0.17) + 0.75 * shelf(0.86, 0.07);
}

/** SVG path of the curve across [x0, x1], centered on y with the given amplitude in px. */
function curvePath(x0, x1, y, amp) {
  const pts = [];
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    pts.push(`${(x0 + (x1 - x0) * t).toFixed(1)},${(y - amp * eqCurve(t)).toFixed(1)}`);
  }
  return 'M' + pts.join(' L');
}

/** Spectrum bars along the bottom: a smooth music-like envelope with a little deterministic jitter. */
function bars(x0, x1, bottom, maxH, count) {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const w = (x1 - x0) / count;
  let out = '';
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const env = 0.85 * Math.exp(-(((t - 0.18) / 0.3) ** 2)) + 0.45 * Math.exp(-(((t - 0.62) / 0.25) ** 2)) + 0.12;
    const h = maxH * Math.min(1, env * (0.75 + rnd() * 0.4));
    out += `<rect x="${(x0 + i * w + w * 0.18).toFixed(1)}" y="${(bottom - h).toFixed(1)}" width="${(w * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="1"/>`;
  }
  return out;
}

/** The glass, graticule, spectrum and curve, as one SVG the size of the image. */
function display(W, H, { cheek, curveY, amp, barsH, barCount, stroke }) {
  const x0 = cheek;
  const x1 = W - cheek;
  const d = curvePath(x0, x1, curveY, amp);
  let grid = '';
  for (let y = H * 0.18; y < H; y += H * 0.16) grid += `<line x1="${x0}" x2="${x1}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
  return `<svg class="display" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="glass" cx="62%" cy="45%" r="75%">
      <stop offset="0" stop-color="#0d1a36"/><stop offset=".55" stop-color="#060b18"/><stop offset="1" stop-color="#02050a"/>
    </radialGradient>
    <linearGradient id="spec" x1="0" x2="0" y1="1" y2="0">
      <stop offset="0" stop-color="#3f6dff" stop-opacity=".55"/><stop offset=".6" stop-color="#a35cff" stop-opacity=".35"/>
      <stop offset="1" stop-color="#3de8ff" stop-opacity=".2"/>
    </linearGradient>
    <filter id="glow" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="${stroke * 2.6}"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#glass)"/>
  <g stroke="#3de8ff" stroke-opacity=".07" stroke-width="1">${grid}</g>
  <g fill="url(#spec)">${bars(x0 + 8, x1 - 8, H, barsH, barCount)}</g>
  <path d="${d}" fill="none" stroke="#3de8ff" stroke-width="${stroke * 3}" stroke-opacity=".55" filter="url(#glow)"/>
  <path d="${d}" fill="none" stroke="#3de8ff" stroke-width="${stroke}" stroke-linecap="round"/>
  <path d="${d}" fill="none" stroke="#c9f8ff" stroke-width="${Math.max(1, stroke * 0.4)}" stroke-linecap="round"/>
</svg>`;
}

const FONTS = `
  @font-face { font-family: din; src: url(${dataUrl('fonts/D-DIN.ttf', 'font/ttf')}); }
  @font-face { font-family: din; font-weight: 700; src: url(${dataUrl('fonts/D-DIN-Bold.ttf', 'font/ttf')}); }`;

/** Walnut end cheeks, like the panel's side pieces. */
const CHEEK = `
  .cheek { position: absolute; top: 0; bottom: 0; background:
      linear-gradient(90deg, rgba(0,0,0,.45), rgba(255,255,255,.06) 45%, rgba(0,0,0,.35)),
      repeating-linear-gradient(90deg, #5b3a22 0 3px, #6b4529 3px 5px, #4f321d 5px 7px, #63402a 7px 11px);
  }
  .cheek.l { left: 0; box-shadow: inset -2px 0 0 #111112; }
  .cheek.r { right: 0; box-shadow: inset 2px 0 0 #111112; }`;

function page(W, H, body, css) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS}
  html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #02050a; }
  body { position: relative; font-family: din, sans-serif; color: #d9d2c3; }
  .display { position: absolute; inset: 0; }
  ${CHEEK}
  ${css}
</style></head><body>${body}</body></html>`;
}

function smallTile(t) {
  const W = 440;
  const H = 280;
  const cheek = 22;
  return page(
    W,
    H,
    `${display(W, H, { cheek, curveY: 200, amp: 34, barsH: 70, barCount: 28, stroke: 3 })}
    <div class="cheek l" style="width:${cheek}px"></div><div class="cheek r" style="width:${cheek}px"></div>
    <div class="name"><b>${t.name}</b><span>${t.rest}</span></div>`,
    `.name { position: absolute; left: 46px; top: 34px; line-height: 1; }
     .name b { display: block; font-weight: 700; font-size: 60px; letter-spacing: -0.5px; }
     .name span { display: block; margin-top: 6px; font-size: 27px; color: #a39d90; }`,
  );
}

function marquee(t, lang) {
  const W = 1400;
  const H = 560;
  const cheek = 40;
  const panel = dataUrl(`docs/images/panel-${lang}.png`, 'image/png');
  // panel-<lang>.png is 1084x402 with a 12 px margin of background around the 1060x378 panel.
  const scale = 0.62;
  return page(
    W,
    H,
    `${display(W, H, { cheek, curveY: 474, amp: 52, barsH: 140, barCount: 72, stroke: 5 })}
    <div class="cheek l" style="width:${cheek}px"></div><div class="cheek r" style="width:${cheek}px"></div>
    <div class="copy"><div class="name"><b>${t.name}</b><span>${t.rest}</span></div><p>${t.line}</p></div>
    <div class="panel" style="background-image:url(${panel})"></div>`,
    `.copy { position: absolute; left: 96px; top: 92px; width: 500px; }
     .name { line-height: 1; }
     .name b { display: block; font-weight: 700; font-size: 96px; letter-spacing: -1px; }
     .name span { display: block; margin-top: 10px; font-size: 44px; color: #a39d90; }
     .copy p { margin: 30px 0 0; font-size: 27px; line-height: 1.35; color: #c4bdae; max-width: 30ch; }
     .panel { position: absolute; right: 74px; top: ${Math.round((H - 378 * scale) / 2) - 40}px; width: 1060px; height: 378px;
              background-position: -12px -12px; border-radius: 4px; transform: scale(${scale}); transform-origin: top right;
              box-shadow: 0 30px 60px rgba(0,0,0,.65), 0 0 0 1px rgba(255,255,255,.06); }`,
  );
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: process.env.CI ? ['--no-sandbox'] : [] });
  try {
    const tab = await browser.newPage();
    for (const lang of Object.keys(TEXT)) {
      const dir = path.join(OUT, lang);
      fs.mkdirSync(dir, { recursive: true });
      for (const [file, W, H, html] of [
        ['promo-440x280.png', 440, 280, smallTile(TEXT[lang])],
        ['promo-1400x560.png', 1400, 560, marquee(TEXT[lang], lang)],
      ]) {
        await tab.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
        await tab.setContent(html, { waitUntil: 'load' });
        await tab.evaluate(() => document.fonts.ready);
        const out = path.join(dir, file);
        await tab.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H } });
        console.log(path.relative(ROOT, out));
      }
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
