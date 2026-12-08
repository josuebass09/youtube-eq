# Getting help

- **Questions, "how do I…", sharing presets:** [GitHub Discussions](https://github.com/josuebass09/youtube-eq/discussions).
- **Something is broken:** [open a bug report](https://github.com/josuebass09/youtube-eq/issues/new?template=bug_report.yml).
- **Security problem:** report it privately as described in [SECURITY.md](SECURITY.md).

Spanish and English are both fine. *Puedes escribir en español.*

## Troubleshooting

**The panel doesn't open.**
Reload the YouTube tab. Tabs that were open before installing or updating the extension don't have it yet.

**"Click the page to enable audio".**
Chrome only lets a page start audio processing after you interact with it. Click anywhere on the page or press a key; until then the video plays normally, without EQ.

**The sound didn't change.**
Check that the button in the panel says **ON**, and that the curve isn't flat. Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> to compare.

**It distorts or crackles.**
Turn on the **Limiter** and press **Auto** to lower the preamp. Large boosts on several neighbouring bands add up (see the orange curve). Using **Gain** without the limiter can clip.

**Audio is slightly delayed.**
That's the pitch shifter (~85 ms). Set pitch back to 0 (double-click the number) and the processing is removed completely.

**The keyboard shortcuts don't work.**
Another extension may be using them. Change them at `chrome://extensions/shortcuts`.

**My presets disappeared on another computer.**
User presets sync through Chrome Sync; check that extension sync is enabled in Chrome's settings. Output gain and panel position are intentionally per computer.

**Can't save more presets.**
You can keep up to 100 presets. If the panel says Chrome Sync's storage is full, delete presets you don't use. Versions up to 1.0.0 stopped at about 20 presets; update the extension.
