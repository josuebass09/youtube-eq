# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A loudness meter over the master section. The needle shows the loudness in LUFS (the standard behind YouTube's volume normalization), with a mark at −14 LUFS, the level YouTube plays music at. Beside it, a readout shows the last 3 seconds, a row of GR lights shows how many dB the limiter is cutting, and PEAK lights up when the signal hits full scale.
- The panel can be resized: drag the grip in its bottom-right corner (or focus it and use the arrow keys). Double-click it to get the original size back.
- A compact view (the key next to ×) folds the panel down to the spectrum and the meter.
- The panel remembers its size and view on each computer.

### Changed

- The panel has a new look, inspired by a hybrid studio console. The faceplate is dark brushed aluminium with walnut sides, the legends are engraved in DIN, and the digital parts glow in cold neon:
  - The fader slots light up from 0 dB to the cap: violet when boosting, blue when cutting.
  - The response curve glows over a segment spectrum with peak caps.
  - Faders and curve glide to their new position when you pick a preset, Flat or Auto.
  - The light pulses with the bass while the video plays.
  - The panel follows the system's *reduce motion* setting.
- The fonts (D-DIN and DSEG14, both under the SIL Open Font License) are bundled with the extension, so the zip is now about 115 KB.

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

[Unreleased]: https://github.com/josuebass09/youtube-eq/compare/v1.0.3...HEAD
[1.0.3]: https://github.com/josuebass09/youtube-eq/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/josuebass09/youtube-eq/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/josuebass09/youtube-eq/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/josuebass09/youtube-eq/releases/tag/v1.0.0
