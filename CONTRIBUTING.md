# Contributing to Equalizer for YouTube™

Thanks for helping! This guide gets you from zero to a merged pull request. Issues and PRs can be written in **English or Spanish** (*se aceptan issues y PRs en español*).

- [Ways to contribute](#ways-to-contribute)
- [Development setup](#development-setup)
- [Project layout](#project-layout)
- [Ground rules](#ground-rules)
- [Translations](#translations)
- [Tests](#tests)
- [Commits and pull requests](#commits-and-pull-requests)
- [Reporting bugs](#reporting-bugs)

## Ways to contribute

- **Report a bug** or something that sounds wrong — [open an issue](https://github.com/josuebass09/youtube-eq/issues/new/choose).
- **Translate** the UI into your language — about 70 short strings, no coding needed. See [Translations](#translations).
- **Tune the built-in presets.** They are starting points (`src/presets.js`); if you have good ears or measurement gear, improvements are very welcome.
- **Pick an issue** labelled [`good first issue`](https://github.com/josuebass09/youtube-eq/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or [`help wanted`](https://github.com/josuebass09/youtube-eq/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22). Comment on it so nobody else duplicates the work.
- **Improve the docs** — if something confused you, it will confuse others.
- **Bigger ideas** (new features, DSP changes, new sites): open a [Discussion](https://github.com/josuebass09/youtube-eq/discussions) or a feature request first so we can agree on the approach before you invest time.

## Development setup

You need [Node.js](https://nodejs.org/) 22 or newer and Chrome (or another Chromium browser).

```bash
git clone https://github.com/<your-user>/youtube-eq.git   # your fork
cd youtube-eq
npm install
npm run verify      # check + lint + unit tests + build: should be green before you start
```

Load the extension:

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** → select the repository folder.
3. Open a YouTube video and press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>.

After each change: click ⟳ on the extension card, then reload the YouTube tab. Content-script logs appear in the tab's DevTools console prefixed with `[YouTube EQ]`; service-worker logs via **Inspect views: service worker** on the extension card.

There is **no build step**: the files in the repo are exactly what Chrome runs. `npm run build` only zips them for the Chrome Web Store.

## Project layout

```
manifest.json          Extension manifest (MV3). Texts come from _locales/.
background.js          Service worker: toolbar click and keyboard shortcuts → message to the tab.
src/
  i18n.js              t('key', [subs]) wrapper over chrome.i18n.
  bands.js             Pure logic: band modes, Q, curve remapping, filter response math.
  presets.js           Built-in presets as [frequency, dB] control points.
  storage.js           chrome.storage (sync + local) with debouncing and cross-tab updates.
  audio-engine.js      Web Audio graph (filters, preamp, crossfade A/B, gain, limiter, analyser).
  pitch-worklet.js     Pitch shifter (phase vocoder + resampler) running in an AudioWorklet.
  visualizer.js        Canvas: spectrum + response curve.
  panel.js             Floating UI inside a Shadow DOM.
  content.js           Boot: finds the <video>, wires everything, handles YouTube's SPA navigation.
styles/panel.css       Panel styles (loaded inside the Shadow DOM).
_locales/<lang>/       Translations.
tests/                 Unit tests (node --test, no browser).
e2e/                   End-to-end tests (Puppeteer + Chrome for Testing).
tools/                 Build, checks, icon generator, release helpers.
docs/                  Architecture, releasing, Chrome Web Store notes.
```

Content scripts are classic scripts (no ES modules) loaded in the order listed in `manifest.json`. They share one namespace, `globalThis.YTEQ`. A deeper explanation is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Ground rules

These keep the extension safe, fast and easy to approve in the Chrome Web Store. CI enforces most of them.

1. **No `innerHTML` / `outerHTML` / `insertAdjacentHTML`.** YouTube enforces Trusted Types; build DOM with the `h()` helper in `panel.js`.
2. **No remote code and no network requests.** Everything ships inside the extension (Manifest V3 policy, and a privacy promise to users).
3. **No new permissions** without discussing it in an issue first. Today the extension only needs `storage`.
4. **Every user-facing string goes through `t()`** and must exist in every `_locales/*/messages.json`.
5. **Keep pure logic pure.** Math and data transformations belong in `bands.js` / `presets.js` / `storage.sanitize` so they can be unit-tested in Node without Chrome.
6. **Don't break saved settings.** Stored data (`chrome.storage`) may come from older versions: sanitize it, never assume its shape. Built-in preset ids (`b:<name>`) are stored, so don't rename the `name` field; change the translated label instead.
7. **Audio changes must be click-free.** Structural changes to the graph use short fades (see the comments at the top of `audio-engine.js`).
8. **No dependencies at runtime.** Dev dependencies (ESLint, Puppeteer) are fine.

Code style: 2-space indentation, single quotes, semicolons, ≤ 120 columns (see `.editorconfig`; `npm run lint` catches the rest). Many existing comments are in Spanish; new comments may be in English or Spanish.

## Translations

Translations live in `_locales/<code>/messages.json`, using [Chrome's i18n format](https://developer.chrome.com/docs/extensions/reference/api/i18n). The English file has a `description` for every string explaining where it appears.

**Add a language:**

1. Copy `_locales/en/` to `_locales/<code>/` using a [locale code Chrome supports](https://developer.chrome.com/docs/extensions/reference/api/i18n#locales) (e.g. `pt_BR`, `fr`, `de`).
2. Translate every `message`. Keep placeholders such as `$COUNT$` or `$NAME$` exactly as they are; you may move them inside the sentence.
3. Set `langCode` to your code with a hyphen (`pt-BR`, `fr`).
4. Keep column labels short (`labelPreamp`, `labelBoost`, `labelPitch`: 3–5 characters).
5. `extName` must keep **"YouTube™"** and must not start with "YouTube" (trademark policy); `extDescription` must be ≤ 132 characters.
6. Run `npm test` — the i18n tests check that no key or placeholder is missing.
7. Test it: start Chrome with your language, e.g. `google-chrome --lang=fr`, and check that nothing overflows in the panel.

You can delete the `description` fields in your copy; only the English file needs them.

## Tests

| Command | When |
|---|---|
| `npm test` | Always. Fast unit tests for filters, presets, storage, pitch DSP, i18n and manifest rules. |
| `npm run test:e2e` | When you touch the UI, `content.js`, the audio engine or the manifest. Downloads Chrome for Testing on first run. Runs offline against a fake YouTube page. Set `E2E_DEBUG=1` to print each step. |
| `npm run verify` | Before pushing: check + lint + unit tests + build. |

Bug fixes should come with a test that fails without the fix whenever that's practical. For audio changes that tests can't judge, describe how you listened (video, mode, preset, headphones/speakers) in the PR.

## Commits and pull requests

1. Fork, then branch from `main`: `git checkout -b fix/limiter-pumping`.
2. Keep PRs focused: one fix or feature per PR. Small PRs get reviewed faster.
3. Use [Conventional Commits](https://www.conventionalcommits.org/): `feat: …`, `fix: …`, `docs: …`, `i18n: …`, `test: …`, `refactor: …`, `chore: …`, `ci: …`.
4. If users will notice the change, add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
5. Open the PR and fill in the template. CI must be green (lint, unit tests on Node 22/24/26, E2E in Chrome, CodeQL).
6. A maintainer will review, usually within a few days. Reviews are a conversation; pushing follow-up commits to the same branch is fine (we squash on merge).

By contributing you agree that your work is released under the project's [MIT License](LICENSE).

## Reporting bugs

Use the [bug report form](https://github.com/josuebass09/youtube-eq/issues/new?template=bug_report.yml) and include the extension version, browser version, OS, steps to reproduce and any console output filtered by `YouTube EQ`. **Security issues must not be reported publicly** — see [SECURITY.md](SECURITY.md).

Everyone taking part in this project is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
