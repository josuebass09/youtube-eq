// Puppeteer solo se usa en los tests E2E: no descargar Chrome en cada `npm install`.
// `npm run test:e2e` lo descarga la primera vez (pretest:e2e).
module.exports = { skipDownload: true };
