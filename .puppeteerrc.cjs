// Puppeteer is only used by the E2E tests: don't download Chrome on every `npm install`.
// `npm run test:e2e` downloads it the first time (pretest:e2e).
module.exports = { skipDownload: true };
