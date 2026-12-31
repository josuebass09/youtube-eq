# Architecture

This document explains how the extension is put together, so you can find your way around before changing things. For setup and rules, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Big picture

```mermaid
flowchart LR
  subgraph Browser
    SW["background.js<br/>(service worker)"]
    subgraph Tab["youtube.com tab"]
      CS["content.js<br/>(boot & wiring)"]
      Panel["panel.js<br/>(Shadow DOM UI)"]
      Viz["visualizer.js<br/>(canvas, animation loop)"]
      Engine["audio-engine.js<br/>(Web Audio graph)"]
      Worklet["pitch-worklet.js<br/>(AudioWorklet)"]
      Video[("&lt;video&gt;")]
    end
    Store[("chrome.storage<br/>sync + local")]
  end
  SW -- "toggle-panel / toggle-bypass" --> CS
  CS --> Panel
  CS --> Viz
  CS --> Engine
  Engine --> Worklet
  Video --> Engine
  CS <--> Store
```

- **No build step.** Chrome loads the files in the repository as they are.
- **Classic content scripts**, injected in the order listed in `manifest.json`. Each file is an IIFE that adds its exports to the shared namespace `globalThis.YTEQ` (`YTEQ.bands`, `YTEQ.presets`, `YTEQ.storage`, `YTEQ.AudioEngine`, `YTEQ.Visualizer`, `YTEQ.Panel`, `YTEQ.t`…). `content.js` runs last and starts everything.
- **The service worker is tiny**: it only forwards the toolbar click and keyboard shortcuts to the active tab as messages.

## Modules

| File | Responsibility | Depends on Chrome? |
|---|---|---|
| `src/i18n.js` | `t(key, subs)` over `chrome.i18n.getMessage`, falls back to the key | Optional |
| `src/bands.js` | Band modes, Q from octave spacing, clamping, curve remapping between modes, biquad magnitude response, pitch description | No (unit-tested) |
| `src/presets.js` | Built-in presets as `[frequency, dB]` control points, converted to any band mode | No (unit-tested) |
| `src/storage.js` | Load/sanitize/save settings and presets (one item per preset, migration from the old format), debounce writes, cross-tab sync | Yes, against a fake `storage.sync` with Chrome's quotas |
| `src/audio-engine.js` | Builds and rewires the Web Audio graph, click-free | Web Audio only |
| `src/pitch-worklet.js` | Pitch shifter DSP; registered as AudioWorklet processor `yteq-pitch` | No (unit-tested in Node) |
| `src/visualizer.js` | Draws the segment spectrum (from the `AnalyserNode`) and the glowing response curve; runs the panel's single animation loop (spectrum, curve glide, bass pulse) | DOM |
| `src/panel.js` | Builds the panel with `h()` inside a Shadow DOM (drawn faders over transparent range inputs), loads the bundled fonts and the theme stylesheets, applies the theme (`data-theme`) and has the ⚙ theme menu, emits user actions | DOM |
| `styles/panel.css`, `styles/theme-*.css` | The console's styles, then each theme's overrides (see [MASTER.md → Themes](../MASTER.md#themes)) | — |
| `options/` | Options page: the theme choice, with miniature previews built from the panel's own stylesheets | Yes (E2E) |
| `src/dock.js` | Finds the docked panel's slot in YouTube's page (`#secondary-inner`; `#below` when that column is missing, too narrow or has a live chat open) and moves the panel there | DOM |
| `src/content.js` | Finds the video, owns the state, maps panel actions to engine + storage, handles SPA navigation and fullscreen | Yes |
| `background.js` | Toolbar click / shortcuts → `chrome.tabs.sendMessage` | Yes |

## The audio graph

```
source → input → [pitch] → eqIn ─┬─ preamp → [N bands] → wet ─┐
                                 └──────────── dry ───────────┴→ mix → boost → limiter → master → analyser → destination
                                                                                                └→ splitter → level L / level R
```

- `source` is a `MediaElementAudioSourceNode` created from YouTube's `<video>`. `createMediaElementSource` can only be called once per element, so the engine caches one source per element (`WeakMap`) and switches between them when YouTube swaps the element.
- **Bands** are `BiquadFilterNode`s: `peaking` filters, except the lowest band in 8/10/15-band modes, which is a `lowshelf` reaching down to 20 Hz. Q is derived from the spacing between bands (`octaves` in `MODES`).
- **A/B bypass** is a crossfade between `wet` and `dry`. Gain (`boost`) and the limiter sit *after* the mix, so A/B compares only the EQ.
- **Limiter**: a `DynamicsCompressorNode` (threshold −1 dB, ratio 20, knee 0, 3 ms attack, 250 ms release).
- **Analyser**: `fftSize` 8192, feeds the visualizer.

## Look and motion

The panel's design system (colours, type, spacing, motion timings, physics constants) lives in [MASTER.md](../MASTER.md). Every value in `styles/panel.css`, `styles/theme-*.css` and `src/visualizer.js` comes from there. Themes override the console's tokens and materials on `.panel[data-theme]`; the spectrum takes its palette from the theme's `--viz-*` properties (`readPalette`).
- **Structural changes** (switching band mode, limiter on/off, pitch on/off) are done with short fades (`wet`, `master`, `eqIn`) so they don't click.

### Starting audio

Chrome keeps an `AudioContext` suspended until the user interacts with the page. The engine is only attached when it's needed (EQ on, pitch ≠ 0, or panel open). Until the first click or key press, the video plays untouched and the panel says "Click the page to enable audio".

### Pitch shifting

`pitch-worklet.js` transposes without changing speed, per channel, in two steps:

1. **Time-stretch ×r** with a phase vocoder (Hann windows of N samples, analysis hop N/4, synthesis hop = analysis hop · r) with peak phase locking (Laroche & Dolson, 1999), so partials keep their shape without phasiness or level loss.
2. **Resample at rate r** with a windowed-sinc interpolator (low-passed when shifting up to avoid aliasing), restoring the original duration at the new pitch.

The node is inserted only when pitch ≠ 0 (it adds latency) and the module is loaded the first time pitch is changed. The same file runs in Node for the DSP tests (`tests/pitch.test.js`).

## State and storage

`content.js` owns three pieces of state:

| State | Stored in | Notes |
|---|---|---|
| `state`: enabled, mode, gains, preamp, limiter, selected preset, theme | `chrome.storage.sync` | Follows the user across computers. Writes are debounced (600 ms) because `storage.sync` limits writes per minute. |
| `state.userPresets` | `chrome.storage.sync`, one item per preset (`preset:<name>`) | `storage.sync` allows 8 KB per item and 100 KB in total, so a single list filled up at ~20 presets. Saved and deleted right away (no debounce); up to `MAX_PRESETS` (100). |
| `device`: output gain | `chrome.storage.local` | Per computer, on purpose. |
| `panelLocal`: open, position, size (`w`, `fh`, `dh`), compact view, docked or floating (`dock`) | `chrome.storage.local` | Per computer. Size validated by `storage.sanitizeLayout`; defaults in `storage.panelSettings`. `storage.savePanel` writes only what changed, so a tab with older settings doesn't undo a choice made in another one. |
| `pitch` | not stored | Per tab; reset on reload. |

- Everything read from storage goes through `storage.sanitize()` / `sanitizePreset()`: data may come from an older version or be corrupted.
- Up to 1.0.0 all user presets lived in one `userPresets` item. `storage.load()` moves them to one item per preset and removes the old key; if a preset already has its own item (migrated on another computer), the item wins.
- Saving or deleting a preset updates the panel right away and reverts it if Chrome rejects the write, so the list never shows a preset that isn't stored.
- Changes made in one tab reach the others through `chrome.storage.onChanged`. Each tab tags its writes with a random writer id so it ignores its own echoes.
- Preset ids are stored as `b:<name>` (built-in) or `u:<name>` (user). The built-in `name` is a stable id, while the label shown to the user comes from `_locales` (`msg` field).

## The panel

- Lives in a **Shadow DOM** attached to a host element with a huge `z-index`, so YouTube's CSS can't break it and its CSS can't leak.
- **Trusted Types**: YouTube blocks string-to-HTML sinks, so everything is created with `document.createElement` through the `h(tag, props, children)` helper. Never use `innerHTML`.
- Keyboard, mouse and wheel events are stopped at the host so YouTube's own shortcuts (e.g. arrows to seek) don't fire while you use the panel.
- In fullscreen, a floating panel is moved inside `document.fullscreenElement` so it stays visible.
- A docked panel sits in the page's normal flow (`position: relative`), so YouTube's layout makes room for it. `placePanel()` checks its slot again on SPA navigation, DOM changes, resizes and fullscreen; with no slot it is hidden (`parked`) unless opened by hand, and then it floats.

## YouTube integration

- YouTube is a single-page app. The content script listens to `yt-navigate-finish` and also runs a throttled `MutationObserver` to notice when the `<video>` element changes.
- The video is found with `video.html5-main-video`, falling back to the first `<video>`.

## Internationalization

- Strings live in `_locales/<lang>/messages.json`; `default_locale` is `en`.
- Code calls `t('key', [substitutions])`. Pure modules receive `t` as an argument (e.g. `bands.describePitch(st, t)`) so they stay testable without Chrome.
- `tests/i18n.test.js` fails if a key used in code is missing, if a key is unused, or if any locale is missing keys or placeholders.

## Testing strategy

| Layer | Where | How |
|---|---|---|
| Pure logic and DSP | `tests/bands.test.js`, `tests/pitch.test.js` | `node --test`, files loaded in a `vm` context like content scripts |
| Storage | `tests/storage.test.js` | Same, with an in-memory `chrome.storage.sync` that enforces the real quotas (8 KB per item, 100 KB total, 512 items) |
| Translations and manifest/store rules | `tests/i18n.test.js`, `tests/manifest.test.js` | Static checks |
| Chrome Web Store publishing | `tests/cws-publish.test.js` | `tools/cws-publish.js` against a fake API: token, upload and polling, publish, error handling |
| Whole extension | `e2e/extension.test.js` | Puppeteer loads the extension into Chrome for Testing; requests to youtube.com are intercepted and answered with a minimal page whose `<video>` plays a generated tone, so the test is offline and independent of YouTube's markup |
