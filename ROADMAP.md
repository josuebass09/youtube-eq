# Roadmap

Where the project is heading. Nothing here is a promise or has a date; it's a map for contributors. Each item links to an issue when one exists — comment there before starting so we can agree on the approach.

Want to propose something? Open a [Discussion](https://github.com/josuebass09/youtube-eq/discussions) or a [feature request](https://github.com/josuebass09/youtube-eq/issues/new?template=feature_request.yml).

## Next

- **Publish on the Chrome Web Store** (maintainer) — listing copy and checklist in [docs/CHROME_WEB_STORE.md](docs/CHROME_WEB_STORE.md).
- **More languages** — Portuguese, French, German, Italian… ([how to translate](CONTRIBUTING.md#translations)). `good first issue`
- **Store user presets without hitting Chrome Sync's 8 KB-per-item limit** — e.g. one storage key per preset, with migration from the current format. `help wanted`
- **Export / import presets as JSON** so people can share curves in Discussions. `help wanted`
- **Keyboard and screen-reader accessibility** for the panel: arrow-key fine-tuning on sliders, focus order, ARIA labels for every control. `help wanted`

## Later

- **Per-channel or per-device presets** (e.g. "Speakers" automatically on one computer, "Subwoofer" on another).
- **Automated Chrome Web Store publishing** from the release workflow (opt-in, using repository secrets).
- **Firefox and Safari ports** — the audio code is standard Web Audio; the work is mostly packaging and API differences.
- **Parametric mode** with draggable points on the curve (frequency, gain and Q per point).
- **Translate code comments to English** to make the codebase friendlier to more contributors. `good first issue`

## Out of scope

- Sites other than YouTube and YouTube Music in the main extension (it would require broad host permissions). A separate, opt-in build could be discussed.
- Anything that needs network access, accounts or analytics.
