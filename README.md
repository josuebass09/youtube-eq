<div align="center">

<img src="icons/128.png" width="128" height="128" alt="">

# Equalizer for YouTube™

**A real parametric equalizer, pitch shifter and limiter for YouTube and YouTube Music.**
Up to 31 bands, honest frequency-response curve, no tracking, no network requests, no build step.

[![CI](https://github.com/josuebass09/youtube-eq/actions/workflows/ci.yml/badge.svg)](https://github.com/josuebass09/youtube-eq/actions/workflows/ci.yml)
[![CodeQL](https://github.com/josuebass09/youtube-eq/actions/workflows/codeql.yml/badge.svg)](https://github.com/josuebass09/youtube-eq/actions/workflows/codeql.yml)
[![Latest release](https://img.shields.io/github/v/release/josuebass09/youtube-eq?sort=semver)](https://github.com/josuebass09/youtube-eq/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-v3-4285F4?logo=googlechrome&logoColor=white)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Install](#install) · [Features](#features) · [Usage](#usage) · [Contributing](#contributing) · [Roadmap](ROADMAP.md) · [Español](README.es.md)

<img src="docs/images/panel-en.png" alt="The equalizer panel over a YouTube video: a studio-console panel with 15 lit faders on the Subwoofer preset, the glowing frequency-response curve over the spectrum, preamp, gain, pitch and limiter controls" width="860">

</div>

## Features

- **8, 10, 15 or 31 bands** (ISO center frequencies). Switching modes keeps the shape of your curve.
- **Deep bass down to 20 Hz.** In 8/10/15-band modes the lowest band is a low-shelf (marked `↓`) that lifts everything below it; 31-band mode has an exact 20 Hz band for subwoofers.
- **What you see is what you hear.** The glowing curve is the combined response of all filters (neighbouring bands add up), drawn over a live spectrum analyzer.
- **A studio-console panel:** faders that light up (violet when boosting, blue when cutting), segment displays and a spectrum that pulses with the bass. Resize it from any side or corner, or fold it down to the spectrum. It follows your system's *reduce motion* setting.
- **Three themes:** studio console, Holo 3D and 80s cassette deck. Pick one with the ⚙ key in the panel; it changes at once and follows you to your other computers (also in the extension's *Options*).
- **Presets:** Flat, Speakers, Subwoofer, Bass Boost, Voice, Loudness, Treble — plus your own, synced across your computers with Chrome Sync. Export them to a `.json` file and import them anywhere else.
- **Preamp with Auto** (lowers it just enough so the curve never goes above 0 dB) and a **limiter** to prevent clipping.
- **Gain** (0 to +12 dB) for laptops that are too quiet. It sits before the limiter and is stored per computer.
- **Pitch shift** in semitones (−12 to +12) without changing speed — a phase vocoder with peak phase locking running in an `AudioWorklet`. Great for practising an instrument in another key.
- **A/B bypass** to compare with and without EQ, with click-free crossfades.
- Works on **youtube.com** and **music.youtube.com**, in fullscreen, and across YouTube's in-page navigation.
- **English, Spanish, French and Brazilian Portuguese** UI (more languages welcome — [it's a great first contribution](CONTRIBUTING.md#translations)).

<p align="center">
  <img src="docs/images/theme-holo.png" alt="The Holo 3D theme: a graphite console with raised keys, block fader caps and a spectrum of glass prisms in perspective" width="420">
  <img src="docs/images/theme-deck.png" alt="The cassette deck theme: matte black with an aluminium top strip, a blue-green fluorescent display and a green LED spectrum" width="420">
</p>

### Privacy

The extension only asks for the `storage` permission and only runs on YouTube. It makes **no network requests**, has no analytics and never reads what you watch. Details in [PRIVACY.md](PRIVACY.md).

## Install

**Chrome Web Store:** coming soon.

**From a release (recommended for now):**

1. Download `youtube-eq-<version>.zip` from the [latest release](https://github.com/josuebass09/youtube-eq/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.
4. Reload any YouTube tabs that were already open.

**From source:** clone the repo and load the repository folder the same way. Works in Chrome 124+ and Chromium-based browsers (Edge, Brave, Opera, Vivaldi).

## Usage

| Action | How |
|---|---|
| Open / close the panel | Click the toolbar icon, or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> |
| EQ on/off (A/B compare) | ON/OFF button, or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> |
| Reset a band to 0 dB | Double-click its slider |
| Shift the pitch | ▲ / ▼ under "Pitch" (one semitone per click) |
| Back to the original pitch | Double-click the pitch number |
| Dock the panel to the page, or float it | The page icon in the top bar, next to ⚙ |
| Move the panel (floating) | Drag the top bar |

Shortcuts can be changed at `chrome://extensions/shortcuts`.

**About the curve:** neighbouring bands add up — all bands at +6 dB give a real peak of about +9–10 dB. The curve shows the real result, and **Auto** lowers the preamp just enough to avoid clipping.

**About pitch:** it's per tab and is not saved (reloading resets it). It stays on when you move to another video, with a short reminder. At 0 nothing is processed; any other value adds ~85 ms of audio latency (barely noticeable in music, a bit in talking-head videos).

## How it works

Plain JavaScript content scripts, no framework and no bundler. The audio from YouTube's `<video>` element is routed through a Web Audio graph:

```
video → [pitch shifter] ─┬─ preamp → N × BiquadFilter → wet ─┐
                         └────────────── dry ──────────────────┴→ mix → gain → limiter → analyser → speakers
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map, the audio graph, state and storage, and the pitch-shifting DSP.

## Development

Requirements: Node.js 22+ and Chrome.

```bash
git clone https://github.com/josuebass09/youtube-eq.git
cd youtube-eq
npm install
npm run verify     # check + lint + unit tests + build
```

| Command | What it does |
|---|---|
| `npm test` | Unit tests (`node --test`): filters, presets, storage, pitch DSP, i18n, manifest rules |
| `npm run test:e2e` | Loads the extension in Chrome for Testing and drives the real panel (offline, against a fake YouTube page) |
| `npm run lint` | ESLint |
| `npm run check` | Syntax of every JS file and valid JSON |
| `npm run build` | Creates `dist/youtube-eq-<version>.zip` for the Chrome Web Store |
| `npm run icons` | Regenerates `icons/*.png` |
| `npm run screenshots` | Regenerates the Chrome Web Store screenshots in `docs/images/store/` |
| `npm run promo` | Regenerates the Chrome Web Store promo images (440×280 and 1400×560) in `docs/images/store/` |

After editing code, click ⟳ on the extension in `chrome://extensions` and reload the YouTube tab.

## Contributing

Contributions of all sizes are welcome: bug reports, presets that sound great, translations, docs, DSP improvements.

- Start with [CONTRIBUTING.md](CONTRIBUTING.md).
- Look for [`good first issue`](https://github.com/josuebass09/youtube-eq/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and [`help wanted`](https://github.com/josuebass09/youtube-eq/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
- Questions and preset sharing go to [Discussions](https://github.com/josuebass09/youtube-eq/discussions).
- See where the project is heading in [ROADMAP.md](ROADMAP.md).

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security issues: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © josuebass09 and contributors.

Bundled fonts, under the SIL Open Font License 1.1: [D-DIN](https://www.datto.com/fonts/d-din) by Datto and [DSEG](https://www.keshikan.net/fonts-e.html) by keshikan. Their licenses are in [fonts/](fonts/).

---

<sub>YouTube is a trademark of Google LLC. This project is not affiliated with, endorsed by or sponsored by Google or YouTube.</sub>
