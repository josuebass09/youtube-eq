'use strict';
// Tests for tools/cws-publish.js against a fake Chrome Web Store API (no network).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { publish } = require('../tools/cws-publish');

const ENV = {
  CWS_CLIENT_ID: 'client-id',
  CWS_CLIENT_SECRET: 'client-secret',
  CWS_REFRESH_TOKEN: 'refresh-token',
  CWS_PUBLISHER_ID: 'pub-1',
  CWS_EXTENSION_ID: 'ext-1',
};
const ITEM = 'https://chromewebstore.googleapis.com/v2/publishers/pub-1/items/ext-1';
const UPLOAD = 'https://chromewebstore.googleapis.com/upload/v2/publishers/pub-1/items/ext-1:upload';

const zipPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cws-')), 'youtube-eq-9.9.9.zip');
fs.writeFileSync(zipPath, 'PK fake zip');

/** Fake API: `routes` maps "METHOD url" to a list of responses, returned in order. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const key = `${init.method || 'GET'} ${url}`;
    calls.push({ key, init });
    const queue = routes[key];
    if (!queue || !queue.length) throw new Error(`unexpected request: ${key}`);
    const [status, body] = queue.length > 1 ? queue.shift() : queue[0];
    return { ok: status < 300, status, text: async () => JSON.stringify(body) };
  };
  return { fetch, calls, keys: () => calls.map((c) => c.key) };
}

const token = { 'POST https://oauth2.googleapis.com/token': [[200, { access_token: 'secret-access-token' }]] };
const quiet = { sleep: async () => {}, log: () => {} };

test('cws-publish: uploads, then submits for review with DEFAULT_PUBLISH', async () => {
  const api = fakeApi({
    ...token,
    [`POST ${UPLOAD}`]: [[200, { uploadState: 'SUCCEEDED', crxVersion: '9.9.9' }]],
    [`POST ${ITEM}:publish`]: [[200, { state: 'PENDING_REVIEW' }]],
  });
  const logs = [];
  const state = await publish(zipPath, ENV, { ...quiet, fetch: api.fetch, log: (m) => logs.push(m) });

  assert.equal(state, 'PENDING_REVIEW');
  assert.deepEqual(api.keys(), ['POST https://oauth2.googleapis.com/token', `POST ${UPLOAD}`, `POST ${ITEM}:publish`]);
  const form = new URLSearchParams(api.calls[0].init.body);
  assert.equal(form.get('grant_type'), 'refresh_token');
  assert.equal(form.get('refresh_token'), 'refresh-token');
  assert.equal(api.calls[1].init.headers.Authorization, 'Bearer secret-access-token');
  assert.equal(String(api.calls[1].init.body), 'PK fake zip');
  assert.deepEqual(JSON.parse(api.calls[2].init.body), { publishType: 'DEFAULT_PUBLISH' });
  assert.ok(!logs.join('\n').includes('secret-access-token'), 'the token must not be logged outside Actions');
});

test('cws-publish: masks the token in GitHub Actions and honors STAGED_PUBLISH', async () => {
  const api = fakeApi({
    ...token,
    [`POST ${UPLOAD}`]: [[200, { uploadState: 'SUCCEEDED' }]],
    [`POST ${ITEM}:publish`]: [[200, { state: 'PENDING_REVIEW' }]],
  });
  const logs = [];
  const env = { ...ENV, GITHUB_ACTIONS: 'true', CWS_PUBLISH_TYPE: 'STAGED_PUBLISH' };
  await publish(zipPath, env, { ...quiet, fetch: api.fetch, log: (m) => logs.push(m) });

  assert.equal(logs[0], '::add-mask::secret-access-token');
  assert.equal(logs.filter((l) => l.includes('secret-access-token')).length, 1);
  assert.deepEqual(JSON.parse(api.calls[2].init.body), { publishType: 'STAGED_PUBLISH' });
});

test('cws-publish: polls fetchStatus while the upload is IN_PROGRESS', async () => {
  const api = fakeApi({
    ...token,
    [`POST ${UPLOAD}`]: [[200, { uploadState: 'IN_PROGRESS' }]],
    [`GET ${ITEM}:fetchStatus`]: [
      [200, { lastAsyncUploadState: 'IN_PROGRESS' }],
      [200, { lastAsyncUploadState: 'SUCCEEDED' }],
    ],
    [`POST ${ITEM}:publish`]: [[200, { state: 'PENDING_REVIEW' }]],
  });
  await publish(zipPath, ENV, { ...quiet, fetch: api.fetch });
  assert.equal(api.keys().filter((k) => k.endsWith(':fetchStatus')).length, 2);
});

test('cws-publish: gives up if the upload never finishes', async () => {
  const api = fakeApi({
    ...token,
    [`POST ${UPLOAD}`]: [[200, { uploadState: 'IN_PROGRESS' }]],
    [`GET ${ITEM}:fetchStatus`]: [[200, { lastAsyncUploadState: 'IN_PROGRESS' }]],
  });
  await assert.rejects(publish(zipPath, ENV, { ...quiet, fetch: api.fetch, maxPolls: 3 }), /still being processed/);
  assert.ok(!api.keys().some((k) => k.endsWith(':publish')));
});

test('cws-publish: a failed upload is not submitted', async () => {
  const api = fakeApi({ ...token, [`POST ${UPLOAD}`]: [[200, { uploadState: 'FAILED', itemError: [] }]] });
  await assert.rejects(publish(zipPath, ENV, { ...quiet, fetch: api.fetch }), /uploadState: FAILED/);
  assert.ok(!api.keys().some((k) => k.endsWith(':publish')));
});

test('cws-publish: HTTP errors and rejected submissions fail the job', async () => {
  const badToken = fakeApi({ 'POST https://oauth2.googleapis.com/token': [[400, { error: 'invalid_grant' }]] });
  await assert.rejects(publish(zipPath, ENV, { ...quiet, fetch: badToken.fetch }), /HTTP 400.*invalid_grant/);

  const rejected = fakeApi({
    ...token,
    [`POST ${UPLOAD}`]: [[200, { uploadState: 'SUCCEEDED' }]],
    [`POST ${ITEM}:publish`]: [[200, { state: 'REJECTED' }]],
  });
  await assert.rejects(publish(zipPath, ENV, { ...quiet, fetch: rejected.fetch }), /state: REJECTED/);
});

test('cws-publish: checks the configuration before calling the API', async () => {
  const api = fakeApi({});
  const env = { ...ENV, CWS_REFRESH_TOKEN: '', CWS_EXTENSION_ID: undefined };
  await assert.rejects(publish(zipPath, env, { ...quiet, fetch: api.fetch }), {
    message: 'missing environment variables: CWS_REFRESH_TOKEN, CWS_EXTENSION_ID',
  });
  await assert.rejects(
    publish(zipPath, { ...ENV, CWS_PUBLISH_TYPE: 'NOW' }, { ...quiet, fetch: api.fetch }),
    /CWS_PUBLISH_TYPE must be DEFAULT_PUBLISH or STAGED_PUBLISH/,
  );
  assert.equal(api.calls.length, 0);
});
