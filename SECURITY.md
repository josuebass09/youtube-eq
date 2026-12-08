# Security Policy

## Supported versions

Only the latest release receives security fixes. The Chrome Web Store updates installed copies automatically; if you installed from a zip, update to the [latest release](https://github.com/josuebass09/youtube-eq/releases/latest).

| Version | Supported |
|---|---|
| Latest 1.x | ✅ |
| Older | ❌ |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Report privately through GitHub: go to the [Security tab → Report a vulnerability](https://github.com/josuebass09/youtube-eq/security/advisories/new). Include:

- what an attacker could do and under which conditions,
- steps or a proof of concept to reproduce it,
- the extension and browser versions you tested.

What to expect:

- an acknowledgement within **5 days**,
- an assessment and a plan (or questions) within **14 days**,
- a fix released as soon as practical, and credit in the release notes and the advisory if you want it.

## Scope

In scope, for example:

- a web page (YouTube or any other site) being able to execute code in the extension's context, read its storage, or abuse its messaging;
- DOM injection through preset names or other user-controlled values;
- anything that makes the extension send data over the network;
- supply-chain issues in this repository's build or release workflow.

Out of scope: vulnerabilities in Chrome, YouTube or the operating system themselves, and issues that require an attacker who already controls the user's browser profile or machine.

## Security model

- Permissions: only `storage`. Content scripts run only on `https://www.youtube.com/*` and `https://music.youtube.com/*`.
- No network requests, no remote code, no `eval`; the default Manifest V3 Content Security Policy is used.
- The UI is built with DOM APIs inside a Shadow DOM (`textContent`, never `innerHTML`), which also satisfies YouTube's Trusted Types policy.
- Data stored: EQ settings and user presets (`chrome.storage.sync`), output gain and panel position (`chrome.storage.local`). See [PRIVACY.md](PRIVACY.md).
- Automated tests enforce the rules above (`tests/manifest.test.js`), and CodeQL scans every pull request.
