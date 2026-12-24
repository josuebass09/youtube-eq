'use strict';
// ESLint (flat config). Usage: npm run lint
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  {
    // Extension code: classic scripts (no modules, no build step) that share globalThis.YTEQ.
    files: ['background.js', 'src/**/*.js', 'options/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.webextensions },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'YouTube aplica Trusted Types: construye el DOM con h().' },
        { property: 'outerHTML', message: 'YouTube aplica Trusted Types: construye el DOM con h().' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: 'Prohibido por Trusted Types.' },
      ],
    },
  },
  {
    // The AudioWorklet runs in its own global scope.
    files: ['src/pitch-worklet.js'],
    languageOptions: {
      globals: { ...globals.audioWorklet },
    },
  },
  {
    files: ['tools/**/*.js', 'tests/**/*.js', 'e2e/**/*.js', 'eslint.config.js', '.puppeteerrc.cjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    // The E2E tests and the screenshot and promo tools pass functions to page.evaluate()/worker.evaluate(), which run in the browser.
    files: ['e2e/**/*.js', 'tools/screenshots.js', 'tools/promo.js'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.webextensions },
    },
  },
];
