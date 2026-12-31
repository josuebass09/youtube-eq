# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] - 2026-12-31

### Changed

- With a live chat open beside the video, the docked panel goes under the video instead of on top of the chat, which it pushed almost off the screen on laptops. Closing the chat brings the panel back to the column.

### Fixed

- The first time you open the docked panel under the video, the page scrolls to show it.

## [1.1.2] - 2026-12-31

### Fixed

- The docked panel stays above the playlist ("Next: …"). After resizing the window or switching theater mode, YouTube put the playlist on top and the panel ended up below it.

## [1.1.1] - 2026-12-30

### Fixed

- The key that docks or floats the panel did nothing visible on pages without a video (home, search, Shorts) and in full screen, where the panel always floats. There it is now dimmed, and it says that docking works on video pages.

## [1.1.0] - 2026-12-30

### Added

- **Docked mode:** the panel can be one more element of YouTube's page, at the top of the column beside the video (or right under the video when that column is missing or too narrow), so it covers nothing. A new key in the bar switches between docked and floating, and the choice is remembered on each computer. New installs start docked; if you already used the panel, it stays floating until you press the key.
- Docked, on pages without a video (home, Shorts) and in full screen, the panel waits out of sight; the icon or the shortcut shows it floating there. On YouTube Music it always floats.

### Changed

- Narrow panels (under 730 px) no longer scroll sideways to reach the 10 bands: pitch, Auto, Limiter and Flat move to a row below the faders.
- The spectrum stops drawing while the panel is scrolled out of view.

## [1.0.9] - 2026-12-30

### Added

- French and Brazilian Portuguese translations of the interface, following the browser language.

## [1.0.8] - 2026-12-23

### Added

- Themes: besides the studio console, **Holo 3D** (a graphite console with depth: raised keys that sink, block fader caps, and a spectrum of glass prisms in perspective with a ribbon curve) and an **80s cassette deck** (matte black and aluminium, a fluorescent display, an LED-ladder spectrum, piano keys). Each one changes colours, materials and the spectrum; the layout stays the same.
- A ⚙ key in the panel opens the theme menu, with a swatch of each theme: the panel changes at once, and the choice syncs across your computers. The same choice is on the extension's options page (right-click the toolbar icon → Options).

## [1.0.7] - 2026-12-23

### Added

- Export and import your presets: the two keys next to Delete save them to a `.json` file and load them back, for example in Chrome on another computer or another operating system. Chrome Sync doesn't carry presets to a copy of the extension loaded from another folder. Importing replaces a preset with the same name and keeps the rest.

## [1.0.6] - 2026-12-14

### Changed

- New icon: a small version of the panel, with walnut cheeks, faders set to an EQ curve and the curve glowing behind them. The 16 and 32 px sizes use fewer faders and a lighter face, so they stay readable on both light and dark toolbars.

## [1.0.5] - 2026-12-12

### Added

- Better screen reader support: each fader is announced by its name and value (for example "1 kHz, +3 dB" or "Output gain, 0 dB"), the ON key says whether it's pressed, and the status messages and the new pitch are read out.
- Escape closes the panel and gives the focus back to the page. In the preset name field it only cancels the name.

### Changed

- Band tooltips show the frequency with its unit ("1 kHz" instead of "1k Hz").

## [1.0.4] - 2026-12-12

### Added

- The panel can be resized from any side or corner, down to 460 px wide; the bottom-right grip also takes the arrow keys, and double-clicking it restores the original size. The layout adapts as it gets smaller (the bar wraps, the master section narrows), and the panel gets shorter by itself when the browser window is too short for it.
- A compact view (the ▲ key next to ×) folds the panel down to the spectrum; ▼ brings the faders back.
- The panel remembers its size and view on each computer.

### Changed

- The panel has a new look, inspired by a hybrid studio console. The faceplate is dark brushed aluminium with walnut sides, the legends are engraved in DIN, and the digital parts glow in cold neon:
  - The fader slots light up from 0 dB to the cap: violet when boosting, blue when cutting.
  - The response curve glows over a segment spectrum with peak caps, now across the whole panel.
  - Faders and curve glide to their new position when you pick a preset, Flat or Auto.
  - The light pulses with the bass while the video plays.
  - The panel follows the system's *reduce motion* setting.
- The fonts (D-DIN and DSEG14, both under the SIL Open Font License) are bundled with the extension, so the zip is now about 109 KB.

### Fixed

- Saving two presets a moment apart could erase the second "saved" notice right away.

## [1.0.3] - 2026-12-08

### Fixed

- In 31-band mode, the last band (20 kHz) was cut off behind a horizontal scrollbar: by 19 px in Spanish, whose side-column labels are longer, and by 4 px in English. The panel now widens to fit all 31 bands when the window is wide enough, and goes back to its usual width with fewer bands.

## [1.0.2] - 2026-12-08

### Added

- Optional automated publishing to the Chrome Web Store from the release workflow (Chrome Web Store API v2). See docs/RELEASING.md.

### Changed

- Short name is now "EQ" instead of "YT EQ", so the extension doesn't use YouTube trademarks outside the "… for YouTube™" name.
- The 128×128 icon now has 16 px of transparent padding per side (96×96 artwork), as the Chrome Web Store recommends. The toolbar icons are unchanged.
- Code comments are now in English (thanks @wynx1123 and @chenxiaokeng666-prog).

## [1.0.1] - 2026-12-08

### Changed

- Up to 100 user presets, with a clear message when the limit (or Chrome Sync's storage) is full.

### Fixed

- Saving user presets no longer fails after about 20 presets. Each preset is now stored in its own Chrome Sync item instead of one shared list, which hit the 8 KB per-item limit ([#3](https://github.com/josuebass09/youtube-eq/issues/3)). Existing presets are migrated automatically the first time the new version loads.
- When Chrome can't save a preset, the panel now says so and no longer shows the preset as saved until the next reload.

## [1.0.0] - 2026-12-07

First public release.

### Added

- Equalizer with 8, 10, 15 and 31 bands (ISO frequencies); switching modes remaps the curve. The lowest band is a low-shelf down to 20 Hz in 8/10/15-band modes; 31-band mode has an exact 20 Hz band.
- Built-in presets (Flat, Speakers, Subwoofer, Bass Boost, Voice, Loudness, Treble) and user presets synced with Chrome Sync.
- Spectrum analyzer with the real combined frequency-response curve.
- Preamp with **Auto**, limiter, and output **Gain** (0 to +12 dB, stored per computer).
- **Pitch shift** from −12 to +12 semitones without changing speed (phase vocoder with peak phase locking in an `AudioWorklet`), per tab.
- A/B bypass with click-free crossfade; keyboard shortcuts <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> (panel) and <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> (bypass).
- Support for youtube.com and music.youtube.com, fullscreen and in-page navigation.
- English and Spanish user interface (`_locales/`), following the browser language.
- 32 px icon.
- Unit tests for filters, presets, storage, pitch DSP, translations and manifest rules; E2E tests in Chrome for Testing.
- Reproducible `npm run build` that produces the Chrome Web Store zip; CI, CodeQL and automated GitHub Releases.
- Open-source project files: license, contributing guide, code of conduct, security and privacy policies.

### Changed

- The extension is now named **Equalizer for YouTube™** / **Ecualizador para YouTube™** to comply with the Chrome Web Store trademark policy (previously "YouTube EQ").

[Unreleased]: https://github.com/josuebass09/youtube-eq/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/josuebass09/youtube-eq/compare/v1.1.2...v1.2.0
[1.1.2]: https://github.com/josuebass09/youtube-eq/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/josuebass09/youtube-eq/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/josuebass09/youtube-eq/compare/v1.0.9...v1.1.0
[1.0.9]: https://github.com/josuebass09/youtube-eq/compare/v1.0.8...v1.0.9
[1.0.8]: https://github.com/josuebass09/youtube-eq/compare/v1.0.7...v1.0.8
[1.0.7]: https://github.com/josuebass09/youtube-eq/compare/v1.0.6...v1.0.7
[1.0.6]: https://github.com/josuebass09/youtube-eq/compare/v1.0.5...v1.0.6
[1.0.5]: https://github.com/josuebass09/youtube-eq/compare/v1.0.4...v1.0.5
[1.0.4]: https://github.com/josuebass09/youtube-eq/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/josuebass09/youtube-eq/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/josuebass09/youtube-eq/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/josuebass09/youtube-eq/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/josuebass09/youtube-eq/releases/tag/v1.0.0
