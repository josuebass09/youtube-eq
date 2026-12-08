'use strict';
// Uploads a zip to an existing Chrome Web Store item and submits it for review (Chrome Web Store API v2).
// Used by the opt-in "chrome-web-store" job in .github/workflows/release.yml. Setup: docs/RELEASING.md.
// Usage: node tools/cws-publish.js dist/youtube-eq-X.Y.Z.zip
// Environment: CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN, CWS_PUBLISHER_ID, CWS_EXTENSION_ID and,
// optionally, CWS_PUBLISH_TYPE (DEFAULT_PUBLISH: publish when approved; STAGED_PUBLISH: wait for a manual publish).
const fs = require('node:fs');

const API = 'https://chromewebstore.googleapis.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REQUIRED = ['CWS_CLIENT_ID', 'CWS_CLIENT_SECRET', 'CWS_REFRESH_TOKEN', 'CWS_PUBLISHER_ID', 'CWS_EXTENSION_ID'];
const PUBLISH_TYPES = ['DEFAULT_PUBLISH', 'STAGED_PUBLISH'];
const SUBMITTED_STATES = ['PENDING_REVIEW', 'STAGED', 'PUBLISHED', 'PUBLISHED_TO_TESTERS'];

/** fetch() that throws on HTTP errors and returns the parsed JSON body. Never includes request headers. */
async function call(fetch, url, init = {}) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${url} → HTTP ${res.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}

/**
 * Returns the item's new state (e.g. "PENDING_REVIEW"). `deps` lets tests replace fetch, sleep and log.
 * The access token is masked in GitHub Actions logs and never printed.
 */
async function publish(zipPath, env = process.env, deps = {}) {
  const {
    fetch = globalThis.fetch,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    log = console.log,
    pollMs = 5000,
    maxPolls = 60,
  } = deps;

  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`missing environment variables: ${missing.join(', ')}`);
  const publishType = env.CWS_PUBLISH_TYPE || 'DEFAULT_PUBLISH';
  if (!PUBLISH_TYPES.includes(publishType)) {
    throw new Error(`CWS_PUBLISH_TYPE must be ${PUBLISH_TYPES.join(' or ')}, got "${publishType}"`);
  }
  const zip = fs.readFileSync(zipPath);

  const { access_token: token } = await call(fetch, TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.CWS_CLIENT_ID,
      client_secret: env.CWS_CLIENT_SECRET,
      refresh_token: env.CWS_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }).toString(),
  });
  if (!token) throw new Error('the OAuth token response has no access_token');
  if (env.GITHUB_ACTIONS) log(`::add-mask::${token}`);
  const auth = { Authorization: `Bearer ${token}` };
  const item = `publishers/${encodeURIComponent(env.CWS_PUBLISHER_ID)}/items/${encodeURIComponent(env.CWS_EXTENSION_ID)}`;

  const upload = await call(fetch, `${API}/upload/v2/${item}:upload`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/zip' },
    body: zip,
  });
  let state = upload.uploadState;
  // Large packages are processed asynchronously: poll until the upload finishes.
  for (let i = 0; state === 'IN_PROGRESS' && i < maxPolls; i++) {
    await sleep(pollMs);
    state = (await call(fetch, `${API}/v2/${item}:fetchStatus`, { headers: auth })).lastAsyncUploadState;
  }
  if (state === 'IN_PROGRESS') throw new Error('the upload is still being processed; check the Developer Dashboard');
  if (state !== 'SUCCEEDED') throw new Error(`upload failed (uploadState: ${state}): ${JSON.stringify(upload)}`);
  log(`Uploaded ${zipPath}${upload.crxVersion ? ` (version ${upload.crxVersion})` : ''}.`);

  const result = await call(fetch, `${API}/v2/${item}:publish`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishType }),
  });
  if (!SUBMITTED_STATES.includes(result.state)) {
    throw new Error(`publish failed (state: ${result.state}): ${JSON.stringify(result)}`);
  }
  log(`Submitted with ${publishType}. Item state: ${result.state}.`);
  return result.state;
}

if (require.main === module) {
  const zip = process.argv[2];
  if (!zip) {
    console.error('Usage: node tools/cws-publish.js <zip>');
    process.exit(1);
  }
  publish(zip).catch((e) => {
    console.error(`::error::Chrome Web Store: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { publish };
