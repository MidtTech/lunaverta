// Copies the browser builds of every helper library and font into docs/,
// so the live site never loads anything from a third-party server.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const nm = (...p) => join('node_modules', ...p);
const VENDOR = {
  // The "legacy" build is the same PDF.js for a wider range of browsers. These are modules, but named .js:
  // some web servers don't know .mjs, and the browser then refuses the file.
  'pdfjs.min.js': nm('pdfjs-dist/legacy/build/pdf.min.mjs'),
  'pdfjs.worker.min.js': nm('pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
  'pdfjs-wasm/jbig2.wasm': nm('pdfjs-dist/wasm/jbig2.wasm'),
  'pdfjs-wasm/jbig2_nowasm_fallback.js': nm('pdfjs-dist/wasm/jbig2_nowasm_fallback.js'),
  'pdfjs-wasm/openjpeg.wasm': nm('pdfjs-dist/wasm/openjpeg.wasm'),
  'pdfjs-wasm/openjpeg_nowasm_fallback.js': nm('pdfjs-dist/wasm/openjpeg_nowasm_fallback.js'),
  'pdfjs-wasm/qcms_bg.wasm': nm('pdfjs-dist/wasm/qcms_bg.wasm'),
  'jspdf.umd.min.js': nm('jspdf/dist/jspdf.umd.min.js'),
  'jszip.min.js': nm('jszip/dist/jszip.min.js'),
  'xlsx.full.min.js': nm('xlsx/dist/xlsx.full.min.js'),
  'mammoth.browser.min.js': nm('mammoth/mammoth.browser.min.js'),
  'marked.min.js': nm('marked/marked.min.js'),
  'lame.min.js': nm('lamejs/lame.min.js'),
  'turndown.js': nm('turndown/dist/turndown.js'),
  'libheif.js': nm('libheif-js/libheif-wasm/libheif.js'),
  'libheif.wasm': nm('libheif-js/libheif-wasm/libheif.wasm'),
  'docx-preview.min.js': nm('docx-preview/dist/docx-preview.min.js'),
  'html2canvas.min.js': nm('html2canvas/dist/html2canvas.min.js'),
  'pdf-lib.min.js': nm('pdf-lib/dist/pdf-lib.min.js'),
  'qpdf.js': nm('@neslinesli93/qpdf-wasm/dist/qpdf.js'),
  'qpdf.wasm': nm('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
  // video compression: reading (MP4Box) and writing (mp4-muxer) MP4 files; the browser's own video encoder does the work
  'mp4box.all.min.js': nm('mp4box/dist/mp4box.all.min.js'),
  'mp4-muxer.js': nm('mp4-muxer/build/mp4-muxer.js'),
  // QR codes
  'qrcode.js': nm('qrcode-generator/qrcode.js'),
  // OCR (text recognition): tesseract.js, its engine and language data (Danish, English, Swedish, Norwegian, German)
  'tesseract/tesseract.min.js': nm('tesseract.js/dist/tesseract.min.js'),
  'tesseract/worker.min.js': nm('tesseract.js/dist/worker.min.js'),
  'tesseract/tesseract-core-lstm.wasm.js': nm('tesseract.js-core/tesseract-core-lstm.wasm.js'),
  'tesseract/tesseract-core-simd-lstm.wasm.js': nm('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'),
  'tesseract/tesseract-core-relaxedsimd-lstm.wasm.js': nm('tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js'),
  'tesseract/lang/dan.traineddata.gz': nm('@tesseract.js-data/dan/4.0.0_best_int/dan.traineddata.gz'),
  'tesseract/lang/eng.traineddata.gz': nm('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
  'tesseract/lang/swe.traineddata.gz': nm('@tesseract.js-data/swe/4.0.0_best_int/swe.traineddata.gz'),
  'tesseract/lang/nor.traineddata.gz': nm('@tesseract.js-data/nor/4.0.0_best_int/nor.traineddata.gz'),
  'tesseract/lang/deu.traineddata.gz': nm('@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz'),
  'tesseract/lang/spa.traineddata.gz': nm('@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz'),
  'tesseract/lang/fra.traineddata.gz': nm('@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz')
};
// One variable font for everything. Latin covers all the site's languages; Latin Extended is only fetched for names that need it.
const FONTS = ['albert-sans-latin-wght-normal.woff2', 'albert-sans-latin-ext-wght-normal.woff2'];

mkdirSync('docs/vendor/tesseract/lang', { recursive: true });
mkdirSync('docs/vendor/pdfjs-wasm', { recursive: true });
mkdirSync('docs/fonts', { recursive: true });
for (const [out, src] of Object.entries(VENDOR)) copyFileSync(src, join('docs/vendor', out));
for (const f of FONTS) copyFileSync(nm('@fontsource-variable/albert-sans/files', f), join('docs/fonts', f));
console.log('Copied', Object.keys(VENDOR).length, 'libraries and fonts into docs/');

// The version numbers on the licenses page and in THIRD_PARTY_NOTICES.md follow what is installed.
const NAMES = { 'pdfjs-dist': 'PDF.js', jspdf: 'jsPDF', jszip: 'JSZip', xlsx: 'SheetJS Community Edition', mammoth: 'Mammoth', marked: 'Marked', 'pdf-lib': 'pdf-lib', 'docx-preview': 'docx-preview', html2canvas: 'html2canvas', turndown: 'Turndown', lamejs: 'lamejs', mp4box: 'MP4Box.js', 'mp4-muxer': 'mp4-muxer', 'libheif-js': 'libheif-js' };
const esc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
let page = readFileSync('src/static/licenses.html', 'utf8'), notices = readFileSync('THIRD_PARTY_NOTICES.md', 'utf8');
const PLAIN = { '@neslinesli93/qpdf-wasm': 'qpdf-wasm ', 'tesseract.js': '<b>Tesseract.js</b> ', 'tesseract.js-core': 'tesseract.js-core ', 'qrcode-generator': '(qrcode-generator) ', '@fontsource-variable/albert-sans': '<b>Albert Sans</b> ' }; // named another way in the text
for (const [pkg, text] of [...Object.entries(NAMES).map(([pkg, name]) => [pkg, `<b>${name}</b> `]), ...Object.entries(PLAIN)]) {
  const { version } = JSON.parse(readFileSync(nm(pkg, 'package.json'), 'utf8'));
  page = page.replace(new RegExp(`(${esc(text)})\\d[\\w.-]*\\w`), `$1${version}`);
  notices = notices.replace(new RegExp(`(^## ${esc(pkg)} )\\d\\S*`, 'm'), `$1${version}`);
}
writeFileSync('src/static/licenses.html', page); writeFileSync('THIRD_PARTY_NOTICES.md', notices);
