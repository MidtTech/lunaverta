// A static check of the site's own code, run before the tests (npm run lint, and on every pull request).
// It is there to catch what a test only meets by chance: a name that is used but never defined, a variable
// that is left over, a key written twice. The style of the code is not its business.
import js from '@eslint/js';
import globals from 'globals';

// the libraries in docs/vendor, each fetched when a tool first needs it
const libraries = ['PDFLib', 'pdfjsLib', 'XLSX', 'JSZip', 'mammoth', 'marked', 'TurndownService', 'docx', 'html2canvas', 'qrcode', 'libheif', 'lamejs', 'MP4Box', 'DataStream', 'Mp4Muxer'];
const rules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  // deliberate in this code: an empty catch where a failure is fine, assignments in conditions, regular expressions with control characters
  'no-empty': 'off', 'no-cond-assign': 'off', 'no-control-regex': 'off', 'no-useless-escape': 'off', 'no-misleading-character-class': 'off', 'no-irregular-whitespace': 'off', 'no-prototype-builtins': 'off'
};
export default [
  { ignores: ['docs/vendor/**', 'docs/**/*.min.js', 'node_modules/**'] },
  // the site: plain scripts that run in the browser
  { files: ['docs/assets/*.js', 'src/static/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.browser, ...globals.serviceworker, ...Object.fromEntries(libraries.map(n => [n, 'readonly'])) } }, rules },
  // the build scripts and the tests: Node, with pieces of code that are handed to the browser
  { files: ['scripts/*.mjs', 'tests/*.mjs', '*.mjs'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node, ...globals.browser } }, rules }
];
