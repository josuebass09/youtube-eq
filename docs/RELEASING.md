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
6. If [automated publishing](#automated-chrome-web-store-publishing-optional) is on, the workflow also uploads the zip and submits it for review. Otherwise, upload the zip from the release to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → your item → **Package** → **Upload new package**, then **Submit for review**. See [CHROME_WEB_STORE.md](CHROME_WEB_STORE.md).

## Automated Chrome Web Store publishing (optional)

The `chrome-web-store` job in the [Release workflow](../.github/workflows/release.yml) uploads the release zip with the [Chrome Web Store API v2](https://developer.chrome.com/docs/webstore/api) (`tools/cws-publish.js`) and submits it for review. It is **off** until you set it up, and forks skip it.

1. **Publish the first version by hand.** The API can't create items, only update them.
2. **Get API credentials.** Follow [Use the Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api): enable the API in a Google Cloud project, create an OAuth client and get a refresh token for the `https://www.googleapis.com/auth/chromewebstore` scope. Set the OAuth consent screen's publishing status to **In production**: while it's in *Testing*, refresh tokens expire after 7 days.
3. **Add repository secrets** (Settings → Secrets and variables → Actions → Secrets):

   | Secret | Value |
   |---|---|
   | `CWS_CLIENT_ID` | OAuth client ID |
   | `CWS_CLIENT_SECRET` | OAuth client secret |
   | `CWS_REFRESH_TOKEN` | Refresh token |
   | `CWS_PUBLISHER_ID` | Publisher ID, shown in the Developer Dashboard (see the API guide above) |
   | `CWS_EXTENSION_ID` | The item's ID (in its store URL) |

4. **Turn it on** with repository variables (same page → Variables):
   - `CWS_PUBLISH` = `true`
   - Optional: `CWS_PUBLISH_TYPE` = `STAGED_PUBLISH`. After approval, the new version waits until you click **Publish** in the dashboard. The default, `DEFAULT_PUBLISH`, publishes as soon as it's approved.
5. **Optional: require approval.** The job runs in the `chrome-web-store` environment, which GitHub creates on the first run. In Settings → Environments → `chrome-web-store`, add yourself as a required reviewer so each upload waits for your OK.

The job fails, and nothing is submitted, if a secret is missing, the token request fails or the upload doesn't succeed. The access token is masked in the logs. If the job fails after the GitHub Release was created, fix the problem and re-run only the failed job.

## If something goes wrong

- **Tag doesn't match the version:** delete the tag (`git push --delete origin vX.Y.Z && git tag -d vX.Y.Z`), fix the versions, and tag again.
- **Release notes missing:** the workflow fails if `CHANGELOG.md` has no `## [X.Y.Z]` section — add it and re-run.
- **Web Store rejection:** read the email carefully; most rejections are about the listing (description, screenshots, permission justifications), not the code. Fix and resubmit; no new version is needed unless the package changes.
