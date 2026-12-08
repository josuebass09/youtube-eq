# Releasing

Maintainer checklist for publishing a new version.

## Versioning

[Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.

- **PATCH** — bug fixes, translation fixes.
- **MINOR** — new features, new languages, new presets.
- **MAJOR** — changes that break saved settings or remove features.

The version lives in both `package.json` and `manifest.json`; `npm version` keeps them in sync (`tools/sync-version.js`) and a test fails if they differ.

## Steps

1. Make sure `main` is green in CI and up to date locally:
   ```bash
   git switch main && git pull
   npm ci && npm run verify && npm run test:e2e
   ```
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` on top, and update the compare links at the bottom. Commit: `docs: changelog for X.Y.Z`.
3. Bump the version (updates both files, commits and tags `vX.Y.Z`):
   ```bash
   npm version patch   # or minor / major
   ```
4. Push the commit and the tag:
   ```bash
   git push --follow-tags
   ```
5. The [Release workflow](../.github/workflows/release.yml) checks that the tag matches both files, runs all checks, builds `youtube-eq-X.Y.Z.zip` and creates a GitHub Release with the notes from `CHANGELOG.md`.
6. Upload the zip from the release to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → your item → **Package** → **Upload new package**, then **Submit for review**. See [CHROME_WEB_STORE.md](CHROME_WEB_STORE.md).

## If something goes wrong

- **Tag doesn't match the version:** delete the tag (`git push --delete origin vX.Y.Z && git tag -d vX.Y.Z`), fix the versions, and tag again.
- **Release notes missing:** the workflow fails if `CHANGELOG.md` has no `## [X.Y.Z]` section — add it and re-run.
- **Web Store rejection:** read the email carefully; most rejections are about the listing (description, screenshots, permission justifications), not the code. Fix and resubmit; no new version is needed unless the package changes.
