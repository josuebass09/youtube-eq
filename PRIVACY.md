# Privacy Policy

*Effective date: December 7, 2026*

**Equalizer for YouTube™** ("the extension") is an open-source browser extension that equalizes, pitch-shifts and limits the audio of YouTube and YouTube Music in your browser.

## The short version

The extension **does not collect, transmit, sell or share any personal data**. It makes no network requests, contains no analytics or advertising, and never reads which videos you watch.

## What the extension stores

Settings are saved with the browser's own extension storage so they are remembered between sessions:

| Data | Where | Why |
|---|---|---|
| EQ on/off, band mode, band gains, preamp, limiter on/off, selected preset, presets you create | `chrome.storage.sync` | So your settings follow you. If you use Chrome Sync, your browser syncs this data through your Google account under Google's privacy policy; the extension's developer never receives it. |
| Output gain, panel position and whether the panel is open | `chrome.storage.local` | Stays on this computer only. |

Pitch shift is not stored at all. You can delete everything by removing the extension.

## What the extension accesses

- **Permissions:** only `storage`.
- **Sites:** the extension's scripts run only on `https://www.youtube.com/*` and `https://music.youtube.com/*`. There they read the audio of the page's video element to process it locally with the Web Audio API, and add the equalizer panel to the page.
- Audio is processed in real time on your device and is never recorded, saved or sent anywhere.

## Third parties

None. The extension contains no third-party code, trackers or remote resources.

## Children

The extension does not collect data from anyone, including children.

## Changes

Changes to this policy are published in this file, with the history available in the [repository](https://github.com/josuebass09/youtube-eq/commits/main/PRIVACY.md). The effective date above is updated when it changes.

## Contact

Questions: open an issue or a discussion at <https://github.com/josuebass09/youtube-eq>.

---

<sub>YouTube is a trademark of Google LLC. This project is not affiliated with, endorsed by or sponsored by Google or YouTube.</sub>
