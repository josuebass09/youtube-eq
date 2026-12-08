'use strict';
// ESLint (flat config). Uso: npm run lint
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  {
    // Código de la extensión: scripts clásicos (sin módulos ni build) que comparten globalThis.YTEQ.
    files: ['background.js', 'src/**/*.js'],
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
    // El AudioWorklet corre en su propio scope global.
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
    // Los tests E2E pasan funciones a page.evaluate()/worker.evaluate(), que corren en el navegador.
    files: ['e2e/**/*.js'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.webextensions },
    },
  },
];
