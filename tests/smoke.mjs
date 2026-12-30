// End-to-end smoke tests: builds nothing, just serves docs/ and drives a real browser.
// Run with:  npm test        (needs: npm install, then npx playwright install chromium)
// Another engine:  BROWSER=webkit npm test   or   BROWSER=firefox npm test   (after npx playwright install webkit firefox)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium, webkit, firefox } = require('playwright');
// BROWSER=webkit npm test  (or firefox) runs the same tests in another browser engine; some need Chromium and fail there
const engine = { webkit, firefox }[process.env.BROWSER] || chromium;
const { PDFDocument, StandardFonts, PDFName } = require('pdf-lib');
const JSZip = require('jszip');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain', '.vtt': 'text/vtt', '.mp4': 'video/mp4' };

// Safari's engine obeys "upgrade-insecure-requests" on 127.0.0.1 too: over this plain-http test server it would ask for every
// script and style on https and get none. Chrome and Firefox leave loopback alone. The live site is https, where the line changes
// nothing, so for WebKit only the test server leaves it out of the pages it hands over.
const served = (b, f) => engine === webkit && extname(f) === '.html' ? Buffer.from(b.toString('utf8').replace(/;\s*upgrade-insecure-requests/, '')) : b;

// ---------- a tiny static server for docs/ ----------
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  let f = join(ROOT, p);
  try { if ((await stat(f)).isDirectory()) f = join(f, 'index.html'); const b = served(await readFile(f), f); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404, { 'content-type': 'text/html' }); res.end(await readFile(join(ROOT, '404.html')).then(b => served(b, '404.html')).catch(() => 'not found')); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---------- test PDFs made on the fly ----------
async function makePdf(pages) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const lines of pages) {
    const pg = doc.addPage([595, 842]); let y = 780;
    lines.forEach((l, i) => { pg.drawText(l, { x: 60, y, size: i === 0 ? 22 : 12, font: i === 0 ? bold : font }); y -= i === 0 ? 40 : 20; });
  }
  return Buffer.from(await doc.save());
}
const OLD = await makePdf([['Service agreement', 'The price is 12.000 kr. per month.', 'Payment is due within 30 days.', 'Signed in Aarhus.'], ['Page two', 'Nothing changes here.']]);
const NEW = await makePdf([['Service agreement', 'The price is 14.500 kr. per month.', 'Payment is due within 30 days.', 'A new clause about support.'], ['Page two', 'Nothing changes here.']]);
const file = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });

// A short PDF opens in the editor on its first page; the tools for whole pages are in the overview, one button away.
const allPages = async p => { await p.waitForSelector('#edBack', { timeout: 30000 }); await p.click('#edBack'); await p.waitForSelector('#edReverse'); };

import { FAMILIES, vary, checkQuote } from './quotes.mjs';

// ---------- runner ----------
const results = [];
async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return; // ONLY=preview npm test runs just the matching tests
  const t0 = Date.now();
  try { await fn(); results.push([true, name]); console.log(`  ok  ${name} (${Date.now() - t0} ms)`); }
  catch (e) { results.push([false, name]); console.log(`  FAIL ${name}\n       ${String(e && e.message || e).split('\n')[0]}`); }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };

const browser = await engine.launch();
async function page(path, opts = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: opts.viewport || { width: 1280, height: 900 }, locale: 'en-GB', ...(opts.serviceWorkers ? { serviceWorkers: opts.serviceWorkers } : {}) });
  // skip the first-visit niceties and use plain downloads instead of the Save as window
  // (OCR_LANG=dan npm test forces one OCR language, to check that the OCR tests would catch a wrong one)
  await ctx.addInitScript(force => { try { localStorage.setItem('lunaverta-ask-where', '0'); localStorage.setItem('lunaverta-welcome', '1'); localStorage.setItem('lunaverta-prep-seen', '1'); localStorage.setItem('lunaverta-tour', '1'); if (force) localStorage.setItem('lunaverta-opts', JSON.stringify({ optOcr: force })); } catch (e) {} }, process.env.OCR_LANG || '');
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  await p.goto(BASE + path);
  return p;
}
const done = async p => { const errs = p.errors; await p.context().close(); assert(!errs.length, 'page errors: ' + errs.join(' | ')); };

console.log(`LunaVerta smoke tests on ${BASE}`);

await test('every page in the sitemap loads with a heading and no errors', async () => {
  const xml = await readFile(join(ROOT, 'sitemap.xml'), 'utf8');
  const urls = [...xml.matchAll(/<loc>https?:\/\/[^/]+([^<]*)<\/loc>/g)].map(m => m[1] || '/');
  assert(urls.length > 20, 'sitemap looks empty');
  const p = await page('/');
  for (const u of urls) {
    const r = await p.goto(BASE + u); assert(r.ok(), `${u} gave ${r.status()}`);
    assert(await p.locator('h1').count(), `${u} has no h1`);
  }
  await done(p);
});

await test('"Report a problem" builds an e-mail with the page address', async () => {
  const p = await page('/privacy.html');
  const a = p.locator('[data-report]').first();
  await a.evaluate(el => el.addEventListener('click', e => e.preventDefault()));
  await a.click();
  const href = await a.getAttribute('href');
  assert(href.startsWith('mailto:') && decodeURIComponent(href).includes('/privacy.html'), 'mailto missing page: ' + href);
  await done(p);
});

await test('PDF to Word gives a .docx with the text in it', async () => {
  const p = await page('/pdf-to-word/');
  await p.setInputFiles('#fileInput', file('agreement.pdf', OLD));
  const save = p.locator('.row.done .save').first(); await save.waitFor({ timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), save.click()]);
  assert(dl.suggestedFilename().endsWith('.docx'), 'not a docx: ' + dl.suggestedFilename());
  const zip = await JSZip.loadAsync(await readFile(await dl.path()));
  const xml = await zip.file('word/document.xml').async('string');
  assert(xml.includes('Service agreement') && xml.includes('Nothing changes here.'), 'text missing in document.xml');
  assert(zip.file('[Content_Types].xml'), 'no [Content_Types].xml');
  await done(p);
});

await test('Compare shows the changed, added and removed lines', async () => {
  const p = await page('/compare-pdf/');
  await p.setInputFiles('#fileInput', [file('old.pdf', OLD), file('new.pdf', NEW)]);
  const box = p.locator('.cmp'); await box.waitFor({ timeout: 30000 });
  await p.waitForFunction(() => /\d/.test(document.querySelector('.cmp')?.textContent || '') && document.querySelectorAll('.cmp .chg, .cmp .add, .cmp .del').length > 0, null, { timeout: 30000 });
  const txt = await box.innerText();
  assert(txt.includes('14.500') && txt.includes('12.000'), 'changed price not shown');
  assert(txt.includes('A new clause about support.'), 'added line not shown');
  await done(p);
});

await test('Many files at once can be saved as one .zip', async () => {
  const p = await page('/pdf-to-text/');
  await p.setInputFiles('#fileInput', [file('a.pdf', OLD), file('b.pdf', NEW)]);
  await p.waitForFunction(() => document.querySelectorAll('.row.done .save').length === 2, null, { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#saveAll')]);
  assert(dl.suggestedFilename().endsWith('.zip'), 'not a zip');
  const zip = await JSZip.loadAsync(await readFile(await dl.path()));
  assert(Object.keys(zip.files).length === 2, 'zip should hold 2 files, has ' + Object.keys(zip.files).length);
  await done(p);
});

await test('A signature can be put on every page at once', async () => {
  const p = await page('/sign-pdf/');
  await p.setInputFiles('#fileInput', file('agreement.pdf', OLD));
  const pad = p.locator('.sig-pad'); await pad.waitFor({ timeout: 30000 });
  const b = await pad.boundingBox();
  await p.mouse.move(b.x + 40, b.y + 120); await p.mouse.down();
  for (let i = 1; i <= 20; i++) await p.mouse.move(b.x + 40 + i * 15, b.y + 120 - Math.sin(i / 2) * 40);
  await p.mouse.up();
  await p.check('.sig-dialog input[name="all"]');
  await p.click('.sig-dialog button[type="submit"]');
  const layer = p.locator('.ed-layer').first(); await layer.waitFor();
  const lb = await layer.boundingBox(); await layer.click({ position: { x: lb.width * .6, y: Math.min(lb.height * .5, 300) } });
  await p.waitForFunction(() => document.querySelectorAll('.ed-layer img, .ed-layer .ed-sig').length > 0, null, { timeout: 5000 }).catch(() => {});
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('#edSave')]);
  const doc = await PDFDocument.load(await readFile(await dl.path()));
  for (const [i, pg] of doc.getPages().entries()) {
    const xo = pg.node.Resources() && pg.node.Resources().lookup(PDFName.of('XObject'));
    assert(xo && xo.keys().length, `no signature on page ${i + 1}`);
  }
  await done(p);
});

await test('every language has its own texts and a menu with all languages', async () => {
  const p = await page('/');
  for (const [L, word] of [['da', 'Vælg filer'], ['sv', 'Välj filer'], ['no', 'Velg filer'], ['de', 'Dateien wählen'], ['es', 'Elegir archivos'], ['fr', 'Choisir des fichiers']]) {
    await p.goto(`${BASE}/${L}/`);
    assert((await p.locator('#btnChoose, [data-i18n="btn.choose"]').first().innerText()).trim() === word, `${L}: choose button not translated`);
    assert(await p.locator('.lang-menu a').count() === 7, `${L}: language menu should have 7 languages`);
    assert(await p.evaluate(l => !!(window.LV_STR && window.LV_STR[l]), L), `${L}: texts not loaded`);
  }
  await done(p);
});

await test('a page fetches the texts of its own language only', async () => {
  for (const [path, want] of [['/', 'en'], ['/da/', 'da'], ['/de/', 'de'], ['/edit-pdf/', 'en'], ['/da/rediger-pdf/', 'da'], ['/da/guide/', 'da'], ['/fr/', 'fr']]) {
    const p = await page('/'); const got = []; p.on('request', r => { const m = /assets\/strings(?:-([a-z]{2}))?(?:\.min)?\.js/.exec(r.url()); if (m) got.push(m[1] || 'en'); });
    await p.goto(BASE + path); await p.waitForTimeout(300);
    assert(got.sort().join() === want, `${path} fetched the texts of: ${got.join()}`);
    assert((await p.evaluate(() => Object.keys(window.LV_STR).sort().join())) === want, `${path} holds: ` + await p.evaluate(() => Object.keys(window.LV_STR).join()));
    // nothing on the page is left as a key or in the wrong language
    const word = { en: 'Choose files', da: 'Vælg filer', de: 'Dateien wählen', fr: 'Choisir des fichiers' }[want];
    if (await p.locator('#btnChoose').count()) assert((await p.locator('#btnChoose').innerText()).trim() === word, `${path}: choose button says ` + await p.locator('#btnChoose').innerText());
    await done(p);
  }
  // privacy changes language in place, so it holds them all
  const p = await page('/privacy.html');
  assert((await p.evaluate(() => Object.keys(window.LV_STR).length)) === 7, 'privacy.html should hold all seven languages');
  await done(p);
});

// OCR in each language: a "scan" (a picture of text, no text layer) is read back with the right letters.
const SCANS = [
  ['sv', '/sv/gor-pdf-sokbar/', 'Kära kund, fakturan för måndag är betald. Tack för köpet och välkommen åter.', ['Kära', 'måndag', 'köpet', 'välkommen']],
  ['no', '/no/gjor-pdf-sokbar/', 'Kjære kunde, fødselsnummeret må ikke deles. Vi ønsker deg en fin søndag på kontoret.', ['Kjære', 'fødselsnummeret', 'ønsker', 'søndag']],
  ['de', '/de/pdf-durchsuchbar-machen/', 'Sehr geehrte Damen und Herren, die Größe der Lieferung für Grüße aus Köln ist gemäß Übersicht.', ['Größe', 'Grüße', 'Köln', 'Übersicht']],
  ['es', '/es/ocr-pdf/', 'Estimado señor, la factura del miércoles está pagada. Gracias por su atención y feliz año.', ['señor', 'miércoles', 'atención', 'año']],
  ['fr', '/fr/ocr-pdf/', 'Cher client, la facture de février est réglée. Nous vous remercions pour votre fidélité, à bientôt.', ['février', 'réglée', 'fidélité', 'bientôt']]
];
async function scanPdf(text) {
  const p = await browser.newPage({ viewport: { width: 1240, height: 400 } });
  await p.setContent(`<body style="margin:0;background:#fff"><p style="font:34px/1.5 Georgia,serif;margin:60px;width:1100px">${text}</p></body>`);
  const png = await p.screenshot(); await p.close();
  const doc = await PDFDocument.create(), img = await doc.embedPng(png), pg = doc.addPage([595, 192]);
  pg.drawImage(img, { x: 0, y: 0, width: 595, height: 192 });
  return Buffer.from(await doc.save());
}
async function pdfText(buf) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), fontExtraProperties: true, verbosity: 0 }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) out += (await (await doc.getPage(i)).getTextContent()).items.map(it => it.str).join(' ') + '\n';
  return out;
}
for (const [L, path, text, words] of SCANS) {
  await test(`OCR reads ${L} text with its own letters`, async () => {
    const p = await page(path);
    await p.setInputFiles('#fileInput', file('scan.pdf', await scanPdf(text)));
    const save = p.locator('.row.done .save').first(); await save.waitFor({ timeout: 120000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), save.click()]);
    const got = await pdfText(await readFile(await dl.path()));
    const missing = words.filter(w => !got.includes(w));
    assert(!missing.length, `missing ${missing.join(', ')} in: ${got.trim().slice(0, 160)}`);
    await done(p);
  });
}

// a "photo" made in the browser: a gradient with a circle, as a JPEG
async function photo(w = 1600, h = 1200) {
  const g = await browser.newPage({ viewport: { width: w, height: h } });
  await g.setContent(`<body style="margin:0"><div style="width:${w}px;height:${h}px;background:linear-gradient(135deg,#f6d365,#fda085 40%,#5ee7df 70%,#2b5876)"></div></body>`);
  const b = await g.screenshot({ type: 'jpeg', quality: 92 }); await g.close(); return b;
}
const jpg = (name, buffer) => ({ name, mimeType: 'image/jpeg', buffer });
async function imageSize(p, buf, type = 'image/png') {
  return p.evaluate(async ([b64, t]) => { const i = new Image(); i.src = `data:${t};base64,${b64}`; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, [buf.toString('base64'), type]);
}
async function saveFirst(p) {
  const s = p.locator('.row.done .save').first(); await s.waitFor({ timeout: 120000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), s.click()]);
  return { name: dl.suggestedFilename(), buf: await readFile(await dl.path()) };
}

// PDF to Excel: waits for the window with the page and the sheet, does something in it, and saves from it.
async function saveSheet(p, act) {
  await p.waitForSelector('.xl[open] .xl-paper canvas', { timeout: 120000 }); if (act) await act();
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.xl [data-a="save"]')]);
  return { name: dl.suggestedFilename(), buf: await readFile(await dl.path()) };
}
const same = (got, want, what = '') => assert(JSON.stringify(got) === JSON.stringify(want), `${what} ${JSON.stringify(got)} should be ${JSON.stringify(want)}`);

await test('the scripts have no two functions with the same name', async () => {
  for (const f of ['assets/app.js', 'assets/editor.js', 'assets/i18n.js']) {
    const src = await readFile(join(ROOT, f), 'utf8'), seen = new Set();
    for (const m of src.matchAll(/^(?:async )?function ([\w$]+)|^(?:const|let|var) ([\w$]+)/gm)) { const n = m[1] || m[2]; assert(!seen.has(n), `${f}: ${n} is defined twice`); seen.add(n); }
  }
});

await test('a picture converts (PNG to JPG) at its full size', async () => {
  const p = await page('/png-to-jpg/');
  const pg = await browser.newPage({ viewport: { width: 640, height: 480 } }); await pg.setContent('<body style="margin:0;background:#3a7"></body>'); const png = await pg.screenshot(); await pg.close();
  await p.setInputFiles('#fileInput', { name: 'green.png', mimeType: 'image/png', buffer: png });
  const { name, buf } = await saveFirst(p);
  assert(name === 'green.jpg', 'name ' + name);
  const [w, h] = await imageSize(p, buf, 'image/jpeg'); assert(w === 640 && h === 480, `size ${w}x${h}`);
  await done(p);
});

await test('Extract pages keeps only the pages asked for, in that order', async () => {
  const p = await page('/extract-pdf-pages/');
  const four = await makePdf([['Page one'], ['Page two'], ['Page three'], ['Page four']]);
  await p.setInputFiles('#fileInput', file('four.pdf', four));
  await p.fill('dialog input[name="pages"]', '4, 1-2'); await p.click('dialog [value="ok"]');
  const { buf } = await saveFirst(p);
  const text = await pdfText(buf);
  assert(/Page four[\s\S]*Page one[\s\S]*Page two/.test(text) && !text.includes('Page three'), 'wrong pages: ' + text.replace(/\s+/g, ' '));
  await done(p);
});

await test('Resize image halves a picture and keeps its shape', async () => {
  const p = await page('/resize-image/');
  await p.setInputFiles('#fileInput', jpg('photo.jpg', await photo()));
  await p.waitForSelector('.img-dialog'); await p.click('.img-dialog [value="ok"]');
  const { name, buf } = await saveFirst(p);
  assert(name === 'photo-resized.jpg', 'name ' + name);
  const [w, h] = await imageSize(p, buf, 'image/jpeg'); assert(w === 800 && h === 600, `size ${w}x${h}`);
  await done(p);
});

await test('Crop image makes a square', async () => {
  const p = await page('/crop-image/');
  await p.setInputFiles('#fileInput', jpg('photo.jpg', await photo()));
  await p.waitForSelector('.img-dialog'); await p.click('.img-dialog [data-a="1"]'); await p.click('.img-dialog [value="ok"]');
  const { buf } = await saveFirst(p);
  const [w, h] = await imageSize(p, buf, 'image/jpeg'); assert(w === h && w === 1200, `size ${w}x${h}`);
  await done(p);
});

await test('Compare marks the changes on the pages', async () => {
  const p = await page('/compare-pdf/');
  await p.setInputFiles('#fileInput', [file('old.pdf', OLD), file('new.pdf', NEW)]);
  await p.waitForSelector('.cmp [data-v="pages"]'); await p.waitForFunction(() => /\d/.test(document.querySelector('.cmp-sum').textContent));
  await p.click('.cmp [data-v="pages"]');
  await p.waitForFunction(() => document.querySelectorAll('.cmp-page canvas').length >= 2 && document.querySelectorAll('.cmp-mark.del').length && document.querySelectorAll('.cmp-mark.add').length, null, { timeout: 30000 });
  await done(p);
});

await test('Scan to PDF straightens a photo of paper and reads its text', async () => {
  const g = await browser.newPage({ viewport: { width: 1000, height: 1300 } });
  await g.setContent(`<body style="margin:0;background:#4a3526;width:1000px;height:1300px;overflow:hidden;perspective:1200px"><div style="position:absolute;left:170px;top:190px;width:660px;height:930px;background:#fff;transform:rotateX(12deg) rotateZ(-5deg);padding:60px;box-sizing:border-box;font:34px Georgia"><h1 style="margin:0 0 24px">Receipt</h1><p>Bakery in Aarhus</p><p>Total 68.00</p></div></body>`);
  const shot = await g.screenshot({ type: 'jpeg', quality: 90 }); await g.close();
  const p = await page('/scan-to-pdf/');
  await p.setInputFiles('#fileInput', jpg('receipt.jpg', shot));
  await p.waitForSelector('.scan .sc-res', { timeout: 20000 });
  await p.check('.sc-ocr input'); await p.click('.sc-make');
  const { name, buf } = await saveFirst(p);
  assert(name === 'scan.pdf', 'name ' + name);
  const doc = await PDFDocument.load(buf), { width, height } = doc.getPage(0).getSize();
  assert(height > width * 1.2, `page is not upright paper: ${width}x${height}`);
  const text = await pdfText(buf); assert(/Receipt/.test(text) && /Aarhus/.test(text), 'OCR text: ' + text.trim().slice(0, 120));
  await done(p);
});

await test('Move text turns a paragraph into a box that can be rewritten and moved to another page', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  const p1 = d.addPage([595, 842]);
  ['The first paragraph explains what the project is about and', 'why it matters to the people who will use it.'].forEach((t, i) => p1.drawText(t, { x: 60, y: 730 - i * 16, size: 12, font: f }));
  d.addPage([595, 842]).drawText('Appendix', { x: 60, y: 780, size: 22, font: f });
  const p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('report.pdf', Buffer.from(await d.save())));
  await p.waitForTimeout(1000);
  if (!(await p.$('#edParas'))) { await p.locator('#edBody button').first().click(); await p.waitForSelector('#edParas'); }
  await p.click('#edParas'); await p.locator('.ed-stage-wrap').first().locator('.ed-para').first().click();
  await p.locator('.ed-block').first().focus(); await p.click('.ed-block [data-b="rewrite"]');
  const ta = p.locator('.ed-block textarea').first(); await ta.waitFor();
  assert((await ta.inputValue()).startsWith('The first paragraph explains what the project is about and why'), 'paragraph text: ' + await ta.inputValue());
  await ta.fill('A rewritten paragraph.');
  const sel = p.locator('.ed-block select').first(); const opts = await sel.locator('option').evaluateAll(o => o.map(x => x.value)); await sel.selectOption(opts[1]);
  await p.waitForTimeout(500);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const out = await readFile(await dl.path());
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await pdfjs.getDocument({ data: new Uint8Array(out), fontExtraProperties: true, verbosity: 0 }).promise;
  const pageText = async n => (await (await doc.getPage(n)).getTextContent()).items.map(i => i.str).join(' ');
  const t1 = await pageText(1), t2 = await pageText(2);
  assert(!t1.includes('first paragraph'), 'old text still on page 1: ' + t1);
  assert(t2.includes('A rewritten paragraph.'), 'new text not on page 2: ' + t2);
  await done(p);
});

await test('Moving text without rewriting it keeps its own font and size', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.TimesRomanItalic);
  d.addPage([595, 842]).drawText('A line in Times Italic at 17 points.', { x: 60, y: 730, size: 17, font: f });
  d.addPage([595, 842]);
  const p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('times.pdf', Buffer.from(await d.save())));
  await p.waitForTimeout(1000);
  if (!(await p.$('#edParas'))) { await p.locator('#edBody button').first().click(); await p.waitForSelector('#edParas'); }
  await p.click('#edParas'); await p.locator('.ed-stage-wrap').first().locator('.ed-para').first().click();
  await p.waitForSelector('.ed-block-img');
  await p.locator('.ed-block').first().focus();
  const sel = p.locator('.ed-block select').first(); const opts = await sel.locator('option').evaluateAll(o => o.map(x => x.value)); await sel.selectOption(opts[1]);
  await p.waitForTimeout(400);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await pdfjs.getDocument({ data: new Uint8Array(await readFile(await dl.path())), fontExtraProperties: true, verbosity: 0 }).promise;
  const items = n => doc.getPage(n).then(pg => pg.getTextContent()).then(t => t.items.filter(i => i.str.trim()));
  const one = await items(1), two = await items(2);
  assert(!one.length, 'text left on page 1: ' + one.map(i => i.str).join(' '));
  const it = two.find(i => i.str.includes('Times Italic'));
  assert(it, 'moved text not on page 2');
  assert(Math.abs(Math.abs(it.transform[3]) - 17) < 0.5, 'size changed to ' + it.transform[3]);
  const pg2 = await doc.getPage(2); await pg2.getOperatorList();
  const fobj = pg2.commonObjs.get(it.fontName), fname = (fobj && (fobj.name || fobj.loadedName)) || '';
  assert(/Times.*Italic/i.test(fname), 'font changed to ' + fname);
  await done(p);
});

await test('Rewritten text keeps the PDF\'s own font and size', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.TimesRomanItalic);
  d.addPage([595, 842]).drawText('An old line in Times Italic.', { x: 60, y: 730, size: 15, font: f });
  const p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('times.pdf', Buffer.from(await d.save())));
  await p.waitForTimeout(1000);
  if (!(await p.$('#edParas'))) { await p.locator('#edBody button').first().click(); await p.waitForSelector('#edParas'); }
  await p.click('#edParas'); await p.locator('.ed-para').first().click();
  await p.locator('.ed-block').first().focus(); await p.click('.ed-block [data-b="rewrite"]');
  await p.locator('.ed-block textarea').first().fill('A new sentence, still in Times Italic.');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await pdfjs.getDocument({ data: new Uint8Array(await readFile(await dl.path())), fontExtraProperties: true, verbosity: 0 }).promise;
  const pg = await doc.getPage(1), tc = await pg.getTextContent(); await pg.getOperatorList();
  const it = tc.items.find(i => i.str.includes('new sentence'));
  assert(it, 'new text missing: ' + tc.items.map(i => i.str).join('|'));
  assert(!tc.items.some(i => i.str.includes('old line')), 'old text still there');
  const fo = pg.commonObjs.get(it.fontName), name = (fo && (fo.name || fo.loadedName)) || '';
  assert(/Times.*Italic/i.test(name), 'font is ' + name);
  assert(Math.abs(Math.abs(it.transform[3]) - 15) < .5, 'size is ' + it.transform[3]);
  await done(p);
});

await test('the PDF editor is fetched only when needed, and still opens from the home page', async () => {
  const p = await page('/'); const got = []; p.on('request', r => { if (/assets\/(editor|pdf-text)(\.min)?\.js/.test(r.url())) got.push(r.url()); });
  await p.waitForTimeout(1500); assert(!got.length, 'editor loaded on the home page: ' + got.join(', '));
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); d.addPage([595, 842]).drawText('Hello', { x: 60, y: 780, size: 20, font: f });
  await p.setInputFiles('#fileInput', file('hello.pdf', Buffer.from(await d.save()))); await p.click('#targetRow .tgt:has-text("Edit")');
  await p.waitForSelector('#edEditText', { timeout: 20000 }); assert(got.length === 2, 'editor files fetched: ' + got.length);
  await done(p);
});

await test('Add % to prices is a file of its own: fetched when the tool is opened, not when a PDF is just corrected', async () => {
  const p = await page('/da/rediger-pdf/'); const got = []; p.on('request', r => { if (/assets\/pdf-prices(\.min)?\.js/.test(r.url())) got.push(r.url()); });
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf'));
  await p.waitForSelector('#edEditText', { timeout: 30000 }); await p.waitForTimeout(600);
  // an ordinary correction of a line of text does not need it
  await p.click('#edEditText'); await p.waitForSelector('.ed-run'); await p.locator('.ed-run').first().click(); await p.locator('.ed-edit').fill('Nordlys Byg'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  assert(!got.length, 'fetched before the tool was opened: ' + got.join(', '));
  await p.click('#edMarkup'); await p.waitForSelector('.mk-review #mkRvYes', { timeout: 30000 });
  assert(got.length === 1, 'fetched ' + got.length + ' times');
  await done(p);
});

await test('an error offers a report to copy or email, and sends nothing by itself', async () => {
  const p = await page('/'); const out = []; p.on('request', r => { if (!r.url().startsWith(BASE)) out.push(r.url()); });
  await p.evaluate(() => setTimeout(() => { throw new Error('Smoke test error'); }, 0)); await p.waitForSelector('#errPill.show');
  p.errors = []; await p.click('#errPill'); await p.waitForSelector('.err-dialog textarea');
  const txt = await p.inputValue('.err-dialog textarea'); assert(txt.includes('Smoke test error') && txt.includes('Page: /'), 'report text: ' + txt.slice(0, 120));
  const href = await p.getAttribute('.err-dialog [data-a="mail"]', 'href'); assert(href.startsWith('mailto:') && href.includes('Smoke%20test%20error'), 'mail link: ' + href.slice(0, 80));
  assert(!out.length, 'requests to other hosts: ' + out.join(', '));
  await done(p);
});

await test('a 200-page PDF with thousands of amounts is searched without freezing the page', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 200; i++) { const pg = d.addPage([595, 842]); for (let k = 0; k < 40; k++) pg.drawText(`Line ${k + 1}: Invoice 12.345,00 kr. CPR 010190-1234`, { x: 40, y: 800 - k * 18, size: 9, font: f }); }
  const p = await page('/remove-prices-from-pdf/');
  await p.evaluate(() => { window.__lt = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt = Math.max(window.__lt, e.duration); }).observe({ type: 'longtask' }); });
  await p.setInputFiles('#fileInput', file('long.pdf', Buffer.from(await d.save())));
  await p.waitForSelector('#edFindSave:not([disabled])', { timeout: 60000 }); await p.waitForTimeout(1500);
  const lt = await p.evaluate(() => window.__lt); assert(lt < 1500, `page froze for ${Math.round(lt)} ms`);
  const cpr = await p.$eval('.ed-cat[data-k="cpr"] .ed-cat-n', e => e.textContent); assert(cpr === '8000', 'CPR hits: ' + cpr);
  await done(p);
});

await test('Excel to PDF lays the sheet out as a table with real text, and PDF to Excel brings it back as numbers', async () => {
  const XLSX = (await import('xlsx')).default;
  const rows = [['Dato', 'Kunde', 'Antal', 'Beløb']]; for (let i = 1; i <= 60; i++) rows.push([`0${(i % 9) + 1}.11.2026`, 'Ærø Køkken ApS', i, 100 + i / 2]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Salg');
  let p = await page('/excel-to-pdf/');
  await p.setInputFiles('#fileInput', file('salg.xlsx', Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))));
  const pdf = await saveFirst(p); assert(pdf.name === 'salg.pdf', 'name ' + pdf.name);
  const text = await pdfText(pdf.buf); assert(/Ærø Køkken ApS/.test(text) && /Beløb/.test(text), 'PDF text: ' + text.slice(0, 120));
  await done(p);
  p = await page('/pdf-to-excel/');
  await p.setInputFiles('#fileInput', file('salg.pdf', pdf.buf));
  const xl = await saveSheet(p); assert(xl.name === 'salg.xlsx', 'name ' + xl.name);
  const back = XLSX.utils.sheet_to_json(XLSX.read(xl.buf).Sheets.PDF, { header: 1, raw: true });
  const head = back.findIndex(r => r.includes('Dato')); assert(head >= 0, 'no heading row: ' + JSON.stringify(back.slice(0, 3)));
  const first = back[head + 1]; assert(first[0] === '02.11.2026' && first[1] === 'Ærø Køkken ApS' && first[2] === 1 && first[3] === 100.5, 'first row: ' + JSON.stringify(first));
  await done(p);
});

await test('PDF to Excel joins wrapped texts, keeps columns across pages, and lets you choose how much to split', async () => {
  const XLSX = (await import('xlsx')).default;
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (const pg of [0, 1]) {
    const page = d.addPage([595, 842]), at = (s, x, y) => page.drawText(s, { x, y, size: 10, font: f }), end = (s, x, y) => at(s, x - f.widthOfTextAtSize(s, 10), y);
    if (!pg) { at('Reference 4711', 330, 790); }
    at('Item', 50, 740); at('Description', 110, 740); end('Qty', 400, 740); end('Amount', 520, 740);
    let y = 720;
    for (let i = 1; i <= 6; i++) {
      at(String(1000 + pg * 10 + i), 50, y); end(String(i), 400, y); end(`${i}.250,50`, 520, y);
      if (i === 2) { at('Planed timber, spruce, pressure', 110, y); y -= 13; at('treated for outdoor use', 110, y); }
      else if (i === 3) { at('Screws', 110, y); at('TX25', 110 + f.widthOfTextAtSize('Screws', 10) + 7, y); } // wide spacing, not a column
      else at('Plywood ' + i, 110, y);
      y -= 20;
    }
  }
  const pdf = Buffer.from(await d.save());
  const run = async mode => {
    const p = await page('/pdf-to-excel/');
    await p.setInputFiles('#fileInput', file('order.pdf', pdf));
    const xl = await saveSheet(p, async () => { assert(/all pages/.test(await p.innerText('.xl-for')), 'the two pages should share their lines'); await p.check(`.xl input[value="${mode}"]`); }); await done(p);
    return XLSX.utils.sheet_to_json(XLSX.read(xl.buf).Sheets.PDF, { header: 1, raw: true, defval: '', blankrows: false });
  };
  for (const mode of ['auto', 'few']) {
    const rows = await run(mode), show = ' in ' + mode + ': ' + JSON.stringify(rows), has = r => rows.some(x => JSON.stringify(x) === JSON.stringify(r));
    assert(rows.every(r => r.length === 4), 'not 4 columns' + show);
    assert(rows.length === 15, 'not 15 rows' + show);
    assert(has([1002, 'Planed timber, spruce, pressure treated for outdoor use', 2, 2250.5]) && has([1012, 'Planed timber, spruce, pressure treated for outdoor use', 2, 2250.5]), 'wrapped text' + show);
    assert(has([1003, 'Screws TX25', 3, 3250.5]), 'wide spacing' + show);
  }
  const many = await run('many');
  assert(many.length === 17 && many.some(r => r.includes('Screws') && r.includes('TX25')), 'many: ' + JSON.stringify(many));
});

await test('PDF to Excel reads whole thousands the way the rest of the PDF writes amounts', async () => {
  const XLSX = (await import('xlsx')).default;
  const run = async rows => {
    const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage([595, 842]);
    rows.forEach(([a, b], i) => { pg.drawText(a, { x: 60, y: 780 - i * 20, size: 11, font: f }); pg.drawText(b, { x: 300, y: 780 - i * 20, size: 11, font: f }); });
    const p = await page('/pdf-to-excel/');
    await p.setInputFiles('#fileInput', file('n.pdf', Buffer.from(await d.save())));
    const xl = await saveSheet(p); await done(p);
    return XLSX.utils.sheet_to_json(XLSX.read(xl.buf).Sheets.PDF, { header: 1, raw: true }).map(r => r[1]);
  };
  same(await run([['Danish', '12.000'], ['b', '1.250'], ['c', '24,95'], ['d', '1.250,00'], ['e', '1.250.000'], ['f', '120,000'], ['g', '1.234,50-'], ['h', '0450']]), [12000, 1250, 24.95, 1250, 1250000, 120, -1234.5, '0450']);
  same(await run([['English', '12,000'], ['b', '1.250'], ['c', '24.95'], ['d', '1,250.00']]), [12000, 1.25, 24.95, 1250]);
  same(await run([['Kroner only', '12.000 kr.'], ['b', '1.250']]), [12000, 1250]);
  same(await run([['No clue', '12.000'], ['b', '7']]), ['12.000', 7]);
  same(await run([['Bar code', '5701234567890'], ['b', '1204587']]), ['5701234567890', 1204587]);
});

await test('PDF to Excel: lines are added, moved, removed and undone, rows joined and separated, and the file is what the window shows', async () => {
  const XLSX = (await import('xlsx')).default, p = await page('/da/pdf-til-excel/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf')); await p.waitForSelector('.xl[open] .xl-paper canvas', { timeout: 60000 });
  const cells = () => p.$$eval('.xl-table tbody tr', rs => rs.map(r => [...r.querySelectorAll('td')].map(c => c.textContent)));
  const row = async text => (await cells()).find(r => r.some(c => c.startsWith(text)));
  const five = ['101-204', 'Konstruktionslægte 45 x 95 mm', '24 stk', '89,00', '2.136,00'];
  same(await row('101-204'), five, 'to begin with');
  same((await cells()).find(r => r.includes('9.373,75')), ['', '', '', 'TOTAL INKL. MOMS', '9.373,75'], 'the total');
  const box = await p.locator('.xl-paper').boundingBox();
  await p.mouse.click(box.x + box.width * .593, box.y + 300); // between "24" and "stk"
  same(await row('101-204'), ['101-204', 'Konstruktionslægte 45 x 95 mm', '24', 'stk', '89,00', '2.136,00'], 'a line added');
  await p.click('[data-a="undo"]'); same(await row('101-204'), five, 'undone');
  await p.focus('.xl-line'); await p.keyboard.press('Delete');
  same(await row('101-204'), ['101-204 Konstruktionslægte 45 x 95 mm', '24 stk', '89,00', '2.136,00'], 'a line removed');
  await p.keyboard.press('Control+z'); same(await row('101-204'), five, 'undone with the keyboard');
  const l = await p.locator('.xl-line').first().boundingBox(), x = l.x + l.width / 2;
  await p.mouse.move(x, box.y + 200); await p.mouse.down(); await p.mouse.move(x + 60, box.y + 200, { steps: 4 }); await p.mouse.move(box.x + box.width * .378, box.y + 200, { steps: 4 }); await p.mouse.up();
  same(await row('101-204'), ['101-204 Konstruktionslægte', '45 x 95 mm', '24 stk', '89,00', '2.136,00'], 'a line moved');
  await p.click('[data-a="undo"]');
  const n = (await cells()).length, i = (await cells()).findIndex(r => r.includes('E-mail: martin@eksempel.invalid'));
  await p.hover(`tr[data-r="${i}"]`); await p.click(`tr[data-r="${i}"] [data-row="up"]`);
  same([(await cells()).length, (await cells())[i - 1][0]], [n - 1, 'Demovej 12, 8000 Aarhus C E-mail: martin@eksempel.invalid'], 'rows joined');
  await p.click(`tr[data-r="${i - 1}"] [data-row="own"]`); same((await cells()).length, n, 'rows separated');
  await p.click(`tr[data-r="${i}"] [data-row="up"]`);
  const shown = await cells(), xl = await saveSheet(p);
  const ws = XLSX.read(xl.buf, { cellNF: true }).Sheets.PDF, saved = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
  same(saved.map(r => r.map(v => (typeof v === 'number' ? '#' : v))), shown.map(r => r.map(v => (/^-?[\d.]+,\d\d$/.test(v) ? '#' : v))), 'the file');
  const amount = Object.values(ws).find(c => c && c.v === 2136); assert(amount && amount.z === '#,##0.00', 'the amount should be shown with two decimals: ' + JSON.stringify(amount));
  await p.waitForSelector('.xl', { state: 'detached' });
  // the window opens again with the changes
  await p.click('.row.done .adjust'); await p.waitForSelector('.xl[open] .xl-table tbody tr'); same((await cells()).length, n - 1, 'opened again');
  await p.click('[data-a="close"]');
  await done(p);
});

await test('several PDFs to Excel are asked about once, and each can be adjusted afterwards', async () => {
  const p = await page('/pdf-to-excel/');
  await p.setInputFiles('#fileInput', [file('a.pdf', OLD), file('b.pdf', NEW)]);
  await p.click('.opt-dialog [value="ok"]');
  await p.waitForFunction(() => document.querySelectorAll('.row.done .adjust').length === 2, null, { timeout: 30000 });
  assert(!(await p.$('.xl')), 'the window should not open by itself');
  await p.locator('.row.done .adjust').first().click(); await p.waitForSelector('.xl[open] .xl-paper canvas'); await p.keyboard.press('Escape'); await p.waitForSelector('.xl', { state: 'detached' });
  await done(p);
});

await test('PDF to Excel reads a scanned table that lies a little crooked', async () => {
  const XLSX = (await import('xlsx')).default, s = await browser.newPage({ viewport: { width: 1240, height: 700 } });
  const rows = [['Varenr.', 'Beskrivelse', 'Antal', 'Beløb'], ['A-204', 'Konstruktionslægte 45 x 95 mm', '24', '2.136,00'], ['B-118', 'Gipsplade 13 mm', '10', '1.895,50'], ['C-410', 'Montageskruer', '4', '676,00'], ['D-077', 'Isolering 95 mm', '8', '12.000,00']];
  await s.setContent(`<body style="margin:0;background:#fff"><table style="font:26px Arial;margin:70px;width:1080px;transform:rotate(.8deg)">${rows.map(r => `<tr>${r.map((c, i) => `<td style="padding:12px 8px;text-align:${i > 1 ? 'right' : 'left'}">${c}</td>`).join('')}</tr>`).join('')}</table></body>`);
  const png = await s.screenshot(); await s.close();
  const d = await PDFDocument.create(), pg = d.addPage([595, 336]); pg.drawImage(await d.embedPng(png), { x: 0, y: 0, width: 595, height: 336 });
  const p = await page('/da/pdf-til-excel/'); await p.setInputFiles('#fileInput', file('scan.pdf', Buffer.from(await d.save())));
  const xl = await saveSheet(p), got = XLSX.utils.sheet_to_json(XLSX.read(xl.buf).Sheets.PDF, { header: 1, raw: true });
  same(got, [rows[0], ['A-204', 'Konstruktionslægte 45 x 95 mm', 24, 2136], ['B-118', 'Gipsplade 13 mm', 10, 1895.5], ['C-410', 'Montageskruer', 4, 676], ['D-077', 'Isolering 95 mm', 8, 12000]]);
  assert(/OCR/.test(await p.innerText('.row.done')), 'the result should say that it was read with OCR');
  await done(p);
});

await test('a browser too old for the PDF reader gets a clear message', async () => {
  // Without the page's offline helper: once it has taken over (a few hundred ms after the page opens), it fetches the
  // library itself, and in Safari's engine the test cannot replace a file fetched that way. The test then got the real
  // library and passed or failed by how fast the machine was.
  const p = await page('/pdf-to-text/', { serviceWorkers: 'block' });
  await p.route('**/vendor/pdfjs.min.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'class A { static { ' })); // unreadable code, as it is to an old browser
  await p.setInputFiles('#fileInput', file('a.pdf', OLD));
  await p.waitForSelector('.row.err .msg', { timeout: 20000 });
  const msg = await p.innerText('.row.err .msg'); assert(/newer browser/.test(msg), 'message: ' + msg);
  await p.context().close(); // the unreadable code is an error on the page by design, so not done(p)
});

await test('a JPEG 2000 picture in a PDF is drawn (scanners use it)', async () => {
  const p = await page('/pdf-to-png/');
  await p.setInputFiles('#fileInput', join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'jpeg2000.pdf'));
  const out = await saveFirst(p);
  const px = await p.evaluate(async b64 => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(i.width >> 1, i.height >> 1, 1, 1).data]; }, out.buf.toString('base64'));
  assert(px[0] > 180 && px[1] < 60, 'not red: ' + px);
  await done(p);
});

await test('recipes: photos become one PDF, and documents of mixed kinds become one PDF in order', async () => {
  const p = await page('/');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-recipe="photos-pdf"]')]);
  await fc.setFiles([jpg('a.jpg', await photo()), jpg('b.jpg', await photo())]);
  const one = await saveFirst(p); assert(one.name === 'photos.pdf', 'name ' + one.name);
  assert((await PDFDocument.load(one.buf)).getPageCount() === 2, 'pages');
  await p.click('#clearOut').catch(() => {});
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); d.addPage([595, 842]).drawText('First document', { x: 60, y: 780, size: 20, font: f });
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-recipe="docs-one-pdf"]')]);
  await fc2.setFiles([file('first.pdf', Buffer.from(await d.save())), jpg('pic.jpg', await photo())]);
  await p.waitForFunction(() => [...document.querySelectorAll('.row.done')].some(j => /combined\.pdf/.test(j.textContent)), null, { timeout: 30000 });
  await done(p);
});

await test('Compress video makes an MP4 smaller and keeps its turn (skipped without ffmpeg)', async () => {
  const { execFileSync } = await import('node:child_process'); const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'lv-')), src = join(dir, 'clip.mp4');
  // VP9 in MP4: the test browser (open-source Chromium) has no H.264; real Chrome and Safari use H.264 for both
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '5', '-c:v', 'libvpx-vp9', '-b:v', '8M', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-f', 'mp4', join(dir, 'flat.mp4')]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-display_rotation', '90', '-i', join(dir, 'flat.mp4'), '-c', 'copy', src]); // a portrait phone video: turned by a note in the file
  }
  catch (e) { console.log('     (no ffmpeg, skipped)'); return; }
  const p = await page('/compress-video/');
  await p.setInputFiles('#fileInput', src);
  await p.click('dialog[open] input[value="small"]'); await p.click('dialog[open] [value="ok"]');
  const out = await saveFirst(p); assert(out.name === 'clip-small.mp4', 'name ' + out.name);
  assert(out.buf.length < (await readFile(src)).length * .6, `not much smaller: ${out.buf.length}`);
  const { writeFileSync } = await import('node:fs'); writeFileSync(join(dir, 'out.mp4'), out.buf);
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:stream_side_data=rotation', '-of', 'compact', join(dir, 'out.mp4')]).toString();
  assert(/width=1280\|height=720/.test(probe) && /codec_type=audio/.test(probe) && /rotation=90/.test(probe), 'probe: ' + probe);
  await done(p);
});

await test('PowerPoint to PDF draws each slide with real text, bullets and the table', async () => {
  const p = await page('/powerpoint-to-pdf/');
  await p.setInputFiles('#fileInput', join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'slides.pptx'));
  const out = await saveFirst(p); assert(out.name === 'slides.pdf', 'name ' + out.name);
  assert((await PDFDocument.load(out.buf)).getPageCount() === 3, 'pages');
  const text = await pdfText(out.buf);
  assert(/Årsrapport 2026/.test(text) && /Ny butik i Aarhus/.test(text) && /150\.000/.test(text), 'text: ' + text.replace(/\s+/g, ' ').slice(0, 160));
  await done(p);
});

await test('Make a fillable PDF adds real text and tick-box fields where they are drawn', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); d.addPage([595, 842]).drawText('Name:', { x: 60, y: 780, size: 14, font: f });
  const p = await page('/make-fillable-pdf/');
  await p.setInputFiles('#fileInput', file('blank.pdf', Buffer.from(await d.save())));
  await p.waitForSelector('#edFields[aria-pressed="true"]', { timeout: 20000 }); await p.waitForTimeout(1000);
  const L = await p.locator('.ed-stage-wrap').first().locator('.ed-layer').boundingBox();
  await p.mouse.move(L.x + 150, L.y + 60); await p.mouse.down(); await p.mouse.move(L.x + 400, L.y + 85, { steps: 5 }); await p.mouse.up();
  await p.selectOption('#edFieldKind', 'check'); await p.mouse.click(L.x + 150, L.y + 120);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const form = (await PDFDocument.load(await readFile(await dl.path()))).getForm();
  const kinds = form.getFields().map(x => x.constructor.name).sort().join(',');
  assert(kinds === 'PDFCheckBox,PDFTextField', 'fields: ' + kinds);
  await done(p);
});

await test('QR code generator makes a code for a link and for Wi-Fi', async () => {
  const p = await page('/qr-code-generator/');
  await p.waitForSelector('#qrText'); await p.fill('#qrText', 'https://lunaverta.com/');
  let [dl] = await Promise.all([p.waitForEvent('download'), p.click('#qrPng')]);
  assert(dl.suggestedFilename() === 'qr-code.png' && (await readFile(await dl.path())).length > 1000, 'png');
  await p.click('label:has(input[value="wifi"])'); await p.fill('#qrSsid', 'Home'); await p.fill('#qrPass', 'secret');
  [dl] = await Promise.all([p.waitForEvent('download'), p.click('#qrSvg')]);
  const svg = (await readFile(await dl.path())).toString(); assert(dl.suggestedFilename() === 'qr-wifi.svg' && /<path d="M/.test(svg), 'svg');
  // a company logo in the middle: shown, embedded in the SVG, and removable
  await p.setInputFiles('#qrLogoFile', join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'logo.png'));
  await p.waitForSelector('#qrLogoDel:not([hidden])');
  [dl] = await Promise.all([p.waitForEvent('download'), p.click('#qrSvg')]);
  assert(/<image href="data:image\/png;base64,/.test((await readFile(await dl.path())).toString()), 'logo not in SVG');
  await p.click('#qrLogoDel'); assert(await p.isHidden('#qrLogoPrev'), 'logo not removed');
  await done(p);
});

await test('more PDF tools: alternate merge, blank pages, flatten, booklet order, header and footer', async () => {
  const mk = async labels => { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); for (const l of labels) { const pg = d.addPage([595, 842]); if (l) pg.drawText(l, { x: 200, y: 600, size: 30, font: f }); } return Buffer.from(await d.save()); };
  const run = async (url, files, before) => { const p = await page(url); await p.setInputFiles('#fileInput', files); if (before) { await p.waitForSelector('dialog[open]'); await before(p); await p.click('dialog[open] [value="ok"]'); } const out = await saveFirst(p); await done(p); return out; };
  let o = await run('/alternate-merge-pdf/', [file('f.pdf', await mk(['F1', 'F2'])), file('b.pdf', await mk(['B2', 'B1']))], async () => {});
  assert((await pdfText(o.buf)).replace(/\s+/g, '') === 'F1B1F2B2', 'order: ' + (await pdfText(o.buf)).replace(/\s+/g, ' '));
  o = await run('/remove-blank-pages-from-pdf/', [file('x.pdf', await mk(['A', '', 'B', '']))]);
  assert((await PDFDocument.load(o.buf)).getPageCount() === 2, 'blank pages left');
  const fd = await PDFDocument.create(); fd.addPage([595, 842]); const tf = fd.getForm().createTextField('n'); tf.setText('Hello'); tf.addToPage(fd.getPage(0), { x: 50, y: 700, width: 200, height: 24 });
  o = await run('/flatten-pdf/', [file('form.pdf', Buffer.from(await fd.save()))]);
  assert((await PDFDocument.load(o.buf)).getForm().getFields().length === 0 && /Hello/.test(await pdfText(o.buf)), 'not flattened');
  o = await run('/pdf-booklet/', [file('e.pdf', await mk(['P1', 'P2', 'P3', 'P4']))], async () => {});
  assert((await pdfText(o.buf)).replace(/\s+/g, '').startsWith('P4P1P2P3'), 'booklet order: ' + (await pdfText(o.buf)).replace(/\s+/g, ' '));
  o = await run('/split-pdf/', [file('s.pdf', await mk(['1', '2', '3', '4', '5']))], async p => { await p.check('dialog[open] input[value="n"]'); await p.fill('dialog[open] input[name="n"]', '2'); });
  const JSZip = createRequire(import.meta.url)('jszip'), zip = await JSZip.loadAsync(o.buf), parts = Object.keys(zip.files).filter(n => n.endsWith('.pdf'));
  assert(parts.length === 3, 'split every 2 pages: ' + parts.join(', '));
  o = await run('/add-header-footer-to-pdf/', [file('h.pdf', await mk(['Body', 'Body']))], async p => { await p.fill('dialog[open] input[name="header"]', 'Confidential'); });
  assert(/Confidential/.test(await pdfText(o.buf)) && /page 2 of 2/.test(await pdfText(o.buf)), 'header/footer: ' + (await pdfText(o.buf)).replace(/\s+/g, ' ').slice(0, 120));
});

await test('Remove sensitive finds international phone numbers and ID numbers', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage([595, 842]);
  ['Phone: +44 20 7946 0000', 'Mobile 07700 900123', 'NI number: AB 12 34 56 C', 'SSN 123-45-6789', 'Total $1,257.84 for 24 pcs'].forEach((l, i) => pg.drawText(l, { x: 60, y: 760 - i * 30, size: 14, font: f }));
  const p = await page('/redact-pdf/');
  await p.setInputFiles('#fileInput', file('people.pdf', Buffer.from(await d.save())));
  await p.waitForSelector('#edFindCats button', { timeout: 20000 }); await p.waitForTimeout(2500);
  const counts = await p.evaluate(() => [...document.querySelectorAll('#edFindCats button')].map(b => b.textContent.replace(/\s+/g, ' ')));
  const n = re => +((counts.find(c => re.test(c)) || '').match(/(\d+)/) || [0, 0])[1];
  assert(n(/Phone/) === 2, 'phones: ' + counts.join(' | '));
  assert(n(/ID numbers/) === 2, 'ID numbers: ' + counts.join(' | '));
  await done(p);
});

await test('"Try it with a sample file" opens a made-up PDF in the tool', async () => {
  const p = await page('/da/anonymiser-pdf/');
  await p.click('[data-sample]');
  await p.waitForSelector('#edFindCats button', { timeout: 20000 });
  await done(p);
});

await test('Remove sensitive: go through the finds one at a time, and after saving it checks that the text is gone', async () => {
  const p = await page('/da/anonymiser-pdf/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'loenseddel.pdf'));
  await p.waitForSelector('#edFindCats button[data-k="cpr"]:not([disabled])', { timeout: 20000 });
  await p.click('#edFindCats button[data-k="cpr"]'); await p.click('#edFindCats button[data-k="accounts"]');
  await p.waitForSelector('#edFindReview'); await p.click('#edFindReview');
  await p.waitForSelector('#edReview mark');
  const first = await p.innerText('#edReview mark');
  assert(/010203-4567/.test(first) || /\d/.test(first), 'review shows: ' + first);
  let guard = 0;
  while (await p.$('#edRvYes') && guard++ < 20) await p.click('#edRvYes');
  assert(/bliver fjernet/.test(await p.innerText('#edReview')), 'no summary: ' + await p.innerText('#edReview'));
  await p.click('#edRvBack');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edFindSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  assert(!txt.includes('010203-4567'), 'CPR still in the file');
  await p.waitForFunction(() => /Tjekket/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 15000 });
  assert(/tjekket/.test(await p.innerText('.row.done')), 'result row has no check note: ' + await p.innerText('.row.done'));
  await done(p);
});

await test('a long job shows Stop, and stopping it removes it without an error', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 80; i++) d.addPage([595, 842]).drawText('Page ' + (i + 1), { x: 60, y: 760, size: 40, font: f });
  const p = await page('/pdf-to-jpg/');
  await p.setInputFiles('#fileInput', file('long.pdf', Buffer.from(await d.save())));
  await p.waitForSelector('.row.working .stop', { timeout: 20000 });
  await p.click('.row.working .stop');
  await p.waitForFunction(() => !document.querySelector('.row'), null, { timeout: 5000 });
  await p.waitForTimeout(2500);
  assert(!(await p.$('.row')), 'a row came back after Stop');
  await done(p);
});

await test('the tool search finds tools by other words, and "Show all" opens long groups on a phone', async () => {
  const p = await page('/da/', { viewport: { width: 390, height: 844 } });
  const visible = () => p.evaluate(() => [...document.querySelectorAll('.tool-grid li')].filter(li => li.offsetParent).map(li => li.textContent.trim()));
  assert((await visible()).length < 40, 'long groups are not folded');
  for (const b of await p.$$('.tg-more')) await b.click();
  assert((await visible()).length === 55, 'Show all did not open the group');
  await p.fill('#toolFind', 'signature');
  assert((await visible()).join('|') === 'Underskriv PDF', 'search: ' + (await visible()).join('|'));
  await p.fill('#toolFind', 'zzzz');
  assert(await p.isVisible('#toolNone'), 'no "nothing found" message');
  await done(p);
});

await test('a finished PDF shows a page preview and can go straight on to the next tool', async () => {
  const p = await page('/merge-pdf/');
  await p.setInputFiles('#fileInput', [file('a.pdf', OLD), file('b.pdf', NEW)]);
  await p.click('.tgt.preset');
  const row = p.locator('.row.done').first(); await row.waitFor({ timeout: 60000 });
  await p.waitForSelector('.row.done img.pic.page', { timeout: 20000 });
  assert(/4/.test(await row.locator('.meta').innerText()), 'no page count: ' + await row.locator('.meta').innerText());
  await row.locator('[data-next="shrink"]').click();
  await p.waitForFunction(() => document.querySelectorAll('.row.done').length >= 2, null, { timeout: 60000 });
  await done(p);
});

await test('unsaved work in the editor survives a reload and can be discarded', async () => {
  const p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('agreement.pdf', OLD));
  await allPages(p);
  await p.click('#edReverse');
  await p.waitForTimeout(1600);
  await p.reload();
  await p.waitForSelector('.draft-bar', { timeout: 10000 });
  assert(/agreement\.pdf/.test(await p.innerText('.draft-bar')), 'offer does not name the file');
  await p.click('.draft-bar [data-d="go"]');
  await p.waitForSelector('#edReverse', { timeout: 30000 });
  await p.waitForFunction(() => !document.querySelector('#edUndo')?.disabled, null, { timeout: 5000 });
  await p.click('#edCancel'); await p.click('#edDiscard');
  await p.waitForTimeout(300); await p.reload(); await p.waitForTimeout(800);
  assert(!(await p.$('.draft-bar')), 'draft still offered after discarding');
  await done(p);
});

await test('unsaved work is kept as plain bytes (Safari\'s private windows refuse files), and a copy kept by an earlier version still opens', async () => {
  const p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('agreement.pdf', OLD));
  await allPages(p);
  await p.click('#edReverse');
  await p.waitForTimeout(1600);
  // what is kept, and (outside WebKit, which runs here like a private window) put it back the way the earlier version kept it: as File objects
  const kept = await p.evaluate(old => new Promise(ok => {
    const r = indexedDB.open('lunaverta-draft', 1);
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction('d', 'readwrite'), st = tx.objectStore('d'), g = st.get('files'); let kind = 'nothing';
      g.onsuccess = () => { const v = g.result; kind = !v ? 'nothing' : v[0] instanceof Blob ? 'file' : v[0].buf instanceof ArrayBuffer && v[0].name ? 'bytes of ' + v[0].name : 'other'; if (v && old) st.put(v.map(f => new File([f.buf], f.name, { type: f.type })), 'files'); };
      tx.oncomplete = () => { db.close(); ok(kind); }; tx.onerror = tx.onabort = () => { db.close(); ok('failed'); };
    };
    r.onerror = () => ok('no database');
  }), engine !== webkit);
  assert(kept === 'bytes of agreement.pdf', 'kept as: ' + kept);
  await p.reload();
  await p.waitForSelector('.draft-bar', { timeout: 10000 });
  await p.click('.draft-bar [data-d="go"]');
  await p.waitForSelector('#edReverse', { timeout: 30000 });
  await p.waitForFunction(() => !document.querySelector('#edUndo')?.disabled, null, { timeout: 5000 });
  assert(await p.locator('.ed-thumb').count() === 2, 'the two pages did not come back');
  await p.click('#edCancel'); await p.click('#edDiscard');
  await done(p);
});

await test('a dropped folder adds the files inside it, in number order, and skips what can\'t be used', async () => {
  const p = await page('/');
  await p.evaluate(() => {
    const file = (name, type) => ({ isFile: true, isDirectory: false, name, file: ok => ok(new File(['x'], name, { type })) });
    const dir = (name, kids) => ({ isFile: false, isDirectory: true, name, createReader: () => { let done = false; return { readEntries: ok => { ok(done ? [] : kids); done = true; } }; } });
    const root = dir('scans', [file('scan10.jpg', 'image/jpeg'), file('scan2.jpg', 'image/jpeg'), file('notes.xyz', ''), file('.DS_Store', ''), dir('more', [file('scan1.jpg', 'image/jpeg')])]);
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: [], items: [{ webkitGetAsEntry: () => root }] } });
    window.dispatchEvent(e);
  });
  await p.waitForFunction(() => document.querySelectorAll('#tray .chip').length === 3, null, { timeout: 5000 });
  const names = await p.$$eval('#tray .chip .nm', els => els.map(e => e.textContent));
  assert(names.join(',') === 'scan1.jpg,scan2.jpg,scan10.jpg', 'order: ' + names.join(','));
  await done(p);
});

await test('files waiting to be merged show their first page and can be moved earlier without dragging', async () => {
  const p = await page('/merge-pdf/');
  await p.setInputFiles('#fileInput', [file('a.pdf', OLD), file('b.pdf', NEW), file('c.pdf', OLD)]);
  await p.waitForFunction(() => document.querySelectorAll('#tray .chip-pg').length === 3, null, { timeout: 20000 });
  await p.click('#tray .chip:nth-child(3) .chip-up');
  assert((await p.$$eval('#tray .nm', e => e.map(x => x.textContent))).join() === 'a.pdf,c.pdf,b.pdf', 'order after moving');
  await done(p);
});

await test('results say how much smaller they got, and a locked PDF offers Unlock instead of a dead end', async () => {
  let p = await page('/compress-image/');
  await p.setInputFiles('#fileInput', jpg('photo.jpg', await photo()));
  await p.waitForSelector('.img-dialog'); await p.click('.img-dialog [value="ok"]');
  const st = p.locator('.row.done .state').first(); await st.waitFor({ timeout: 60000 });
  assert(/→ .*% smaller/.test(await st.innerText()), 'no saving shown: ' + await st.innerText());
  await done(p);
  p = await page('/compress-pdf/');
  await p.setInputFiles('#fileInput', join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'locked.pdf'));
  await p.waitForSelector('.row.err .unlock', { timeout: 60000 });
  await p.click('.row.err .unlock');
  await p.waitForSelector('dialog[open] input[type="password"]', { timeout: 10000 });
  p.errors = []; await done(p);
});

await test('Enter in the tool search opens the tool, and "Clear everything" empties the page', async () => {
  let p = await page('/da/');
  await p.fill('#toolFind', 'underskrift'); await p.press('#toolFind', 'Enter'); await p.waitForURL(/underskriv/);
  await done(p);
  p = await page('/compress-pdf/');
  await p.setInputFiles('#fileInput', file('a.pdf', OLD)); await p.waitForSelector('.row.done');
  await p.click('#clearAll'); await p.waitForSelector('dialog[open]'); await p.click('dialog[open] [value="ok"]');
  await p.waitForFunction(() => !document.querySelector('.row') && !document.querySelector('#tray .chip'));
  await done(p);
});

await test('a PDF opened from Windows shows straight away, and the editor can save back over it', async () => {
  const p = await page('/');
  // what launchQueue hands over: the file and its handle (a stand-in that records what is written)
  await p.evaluate(async b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), file = new File([bytes], 'agreement.pdf', { type: 'application/pdf' });
    window.__written = null;
    const handle = { name: 'agreement.pdf', kind: 'file', requestPermission: async () => 'granted', createWritable: async () => { const parts = []; return { write: async x => parts.push(x), close: async () => { window.__written = await new Blob(parts).arrayBuffer().then(a => a.byteLength); } }; } };
    (await window.LVLoadViewer()).open(file, handle);
  }, OLD.toString('base64'));
  await p.waitForSelector('#viewer .vw-page canvas', { timeout: 30000 });
  await p.waitForSelector('#viewer .textLayer span', { timeout: 15000 });
  assert(/Service agreement/.test(await p.innerText('#viewer .vw-page')), 'text layer has no text');
  assert(/2/.test(await p.innerText('#vwInfo')), 'page count: ' + await p.innerText('#vwInfo'));
  await p.click('#vwEdit');
  await allPages(p);
  await p.click('#edReverse');
  await p.click('#edSave');
  await p.waitForSelector('dialog[open] input[value="over"]');
  assert(/agreement\.pdf/.test(await p.innerText('dialog[open]')), 'no file name in the save choice');
  await p.click('dialog[open] [value="ok"]');
  await p.waitForFunction(() => window.__written > 1000, null, { timeout: 30000 });
  await done(p);
});

await test('several PDFs open as tabs: one launch with two, a later launch adds one, the same file only once, tabs switch and close', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('lunaverta-welcome', '1'); localStorage.setItem('lunaverta-tour', '1'); } catch (e) {}
    Object.defineProperty(window, 'launchQueue', { configurable: true, value: { setConsumer(fn) { window.__launch = fn; } } });
  });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  await p.goto(BASE + '/');
  await p.waitForFunction(() => typeof window.__launch === 'function');
  const pdfs = { old: OLD.toString('base64'), quote: (await readFile(join(ROOT, 'samples', 'tilbud.pdf'))).toString('base64') };
  const launch = names => p.evaluate(([names, pdfs]) => {
    const mk = n => { const bytes = Uint8Array.from(atob(pdfs[n.split(':')[1]]), c => c.charCodeAt(0)), name = n.split(':')[0];
      return { kind: 'file', name, getFile: async () => new File([bytes], name, { type: 'application/pdf', lastModified: 1700000000000 }) }; };
    window.__launch({ files: names.map(mk) });
  }, [names, pdfs]);
  await launch(['agreement.pdf:old', 'tilbud.pdf:quote']);
  await p.waitForFunction(() => document.querySelectorAll('#vwTabs [role="tab"]').length === 2, null, { timeout: 30000 });
  assert(await p.isVisible('#vwTabs'), 'tab strip hidden');
  assert(/tilbud\.pdf/.test(await p.innerText('#vwName')), 'last opened not in front: ' + await p.innerText('#vwName'));
  await launch(['ordre.pdf:old']);
  await p.waitForFunction(() => document.querySelectorAll('#vwTabs [role="tab"]').length === 3, null, { timeout: 30000 });
  await launch(['tilbud.pdf:quote']);
  await p.waitForFunction(() => /tilbud\.pdf/.test(document.querySelector('#vwName').textContent));
  assert((await p.$$('#vwTabs [role="tab"]')).length === 3, 'the same file got a second tab');
  await p.click('#vwTabs [role="tab"]:has-text("agreement.pdf")');
  assert(/agreement\.pdf/.test(await p.innerText('#vwName')), 'tab did not switch');
  await p.waitForSelector('#viewer .vw-body:not([hidden]) .textLayer span', { timeout: 30000 });
  assert(/Service agreement/.test(await p.innerText('#viewer .vw-body:not([hidden])')), 'wrong PDF shown');
  await p.click('#vwTabs .vw-tab.on .vw-tab-x');
  assert((await p.$$('#vwTabs [role="tab"]')).length === 2, 'tab not closed');
  await p.click('#vwClose');
  assert(!(await p.isVisible('#vwTabs')), 'strip still shown with one PDF');
  await p.click('#vwClose');
  assert(!(await p.$('#viewer')), 'reader still open after the last tab closed');
  await done(p);
});

await test('a computer gets a note that LunaVerta can be installed, its button opens the install window, and it stays away once closed', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('lunaverta-welcome', '1'); localStorage.setItem('lunaverta-tour', '1'); } catch (e) {}
    Object.defineProperty(navigator, 'userAgentData', { get: () => ({ brands: [{ brand: 'Microsoft Edge', version: '130' }], mobile: false }) });
    addEventListener('load', () => setTimeout(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted = 1; }; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); dispatchEvent(e); }, 200));
  });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  await p.goto(BASE + '/da/');
  await p.waitForSelector('#installHint', { timeout: 8000 });
  await p.click('#installHint [data-ih="go"]');
  assert(await p.evaluate(() => window.__prompted === 1), 'install window not opened');
  await p.reload(); await p.waitForTimeout(3500);
  assert(!(await p.$('#installHint')), 'card came back after it was closed');
  await done(p);
});

await test('Add % to prices: 8 % on a quote recalculates lines, subtotal, VAT and total in the saved PDF', async () => {
  const p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf'));
  await p.waitForSelector('#edMarkup', { timeout: 30000 });
  await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]', { timeout: 30000 }); await p.check('input[name="mkBasis"][value="markup"]');
  assert((await p.$$('.mk-pct input')).length === 4, 'quote lines found: ' + (await p.$$('.mk-pct input')).length);
  await p.fill('#mkAll', '8'); await p.click('#mkAllGo');
  assert(/10\.123,65/.test(await p.innerText('#mkSums')), 'sums: ' + await p.innerText('#mkSums'));
  await p.click('.mk-dialog [value="ok"]');
  await p.waitForSelector('.ed-edit', { timeout: 15000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  for (const v of ['2.046,60', '730,08', '8.098,92', '2.024,73', '10.123,65']) assert(txt.includes(v), `missing ${v}: ` + txt.slice(0, 300));
  for (const v of ['7.499,00', '9.373,75']) assert(!txt.includes(v), `old amount still there: ${v}`);
  await done(p);
});

await test('Add % to prices as its own line: the prices stay, a "Tillæg 8 %" line is added and the sums include it', async () => {
  const p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf'));
  await p.waitForSelector('#edMarkup', { timeout: 30000 });
  await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]', { timeout: 30000 }); await p.check('input[name="mkBasis"][value="markup"]');
  await p.check('input[name="mkMode"][value="line"]');
  await p.fill('#mkAll', '8');
  const sums = await p.innerText('#mkSums');
  assert(/Tillæg 8 %/.test(sums) && /599,92/.test(sums) && /10\.123,65/.test(sums), 'sums: ' + sums);
  await p.click('.mk-dialog [value="ok"]');
  await p.waitForSelector('.ed-text textarea', { timeout: 15000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  for (const v of ['Tillæg 8 %', '599,92', '8.098,92', '2.024,73', '10.123,65']) assert(txt.includes(v), `missing ${v}: ` + txt.slice(0, 400));
  assert(!txt.includes('2.046,60'), 'a line price was changed');
  assert(!txt.includes('9.373,75'), 'old total still there');
  await done(p);
});

await test('Add % to prices as its own line with a different % per line: the markups are added together', async () => {
  const p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf'));
  await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]', { timeout: 30000 }); await p.check('input[name="mkBasis"][value="markup"]');
  await p.check('input[name="mkMode"][value="line"]');
  const ins = await p.$$('.mk-pct input'); const pct = ['5', '10', '0', '8'];
  for (let i = 0; i < ins.length; i++) await ins[i].fill(pct[i]);
  // 2.136,00 × 5 % + 1.895,00 × 10 % + 2.792,00 × 8 % = 106,80 + 189,50 + 223,36 = 519,66
  const sums = await p.innerText('#mkSums');
  assert(/Tillæg\s/.test(sums) && /519,66/.test(sums) && /8\.018,66/.test(sums), 'sums: ' + sums);
  await p.click('.mk-dialog [value="ok"]');
  await p.waitForSelector('.ed-text textarea', { timeout: 15000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  for (const v of ['519,66', '8.018,66', '2.004,67', '10.023,33', '2.136,00']) assert(txt.includes(v), `missing ${v}: ` + txt.slice(0, 400));
  await done(p);
});

await test('Add % to prices as dækningsgrad: 8 % DG divides each price by 0.92, and DG is the default', async () => {
  const p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf'));
  await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]', { timeout: 30000 });
  assert(await p.isChecked('input[name="mkBasis"][value="dg"]'), 'DG is not the default');
  await p.fill('#mkAll', '8');
  // 89,00 / 0,92 = 96,74 × 24 = 2.321,76; the four lines add up to 8.151,16
  const sums = await p.innerText('#mkSums');
  assert(/8\.151,16/.test(sums) && /2\.037,79/.test(sums) && /10\.188,95/.test(sums), 'sums: ' + sums);
  await p.click('.mk-dialog [value="ok"]');
  await p.waitForSelector('.ed-edit', { timeout: 15000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  for (const v of ['96,74', '2.321,76', '8.151,16', '10.188,95']) assert(txt.includes(v), `missing ${v}: ` + txt.slice(0, 400));
  await done(p);
});

await test('Add % to prices: you can correct what was read (a fee, a VAT amount at a rate of its own), and it is remembered for the supplier', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage([595, 842]);
  const put = (x, y, str, right) => pg.drawText(str, { x: right ? x - f.widthOfTextAtSize(str, 10) : x, y, size: 10, font: f });
  put(40, 800, 'Leverandor Eksempel ApS  CVR 11223344'); put(40, 786, 'ordre@leverandor-eksempel.invalid');
  [[700, 'Lægte 45x95', '10', '50,00', '500,00'], [680, 'Skruer', '2', '100,00', '200,00']].forEach(([y, n, q, u, t]) => { put(40, y, n); put(300, y, q, 1); put(420, y, u, 1); put(540, y, t, 1); });
  put(40, 660, 'Fragt'); put(540, 660, '100,00', 1);
  put(380, 620, 'Subtotal'); put(540, 620, '800,00', 1);
  put(380, 605, 'Afgifter'); put(540, 605, '187,00', 1); // not a known VAT rate of anything on the page
  put(380, 590, 'At betale'); put(540, 590, '987,00', 1);
  const buf = Buffer.from(await d.save());
  const p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', file('ordre.pdf', buf));
  await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup');
  await p.waitForSelector('.mk-review[open] .mk-tok', { timeout: 30000 });
  // as read: three lines, a subtotal, "Afgifter" as an amount that is added and stays, and the total of it all
  assert(/3 linjer/.test(await p.innerText('.mk-rv-side')) && !/passede ikke/.test(await p.innerText('.mk-rv-side')), 'as first read: ' + await p.innerText('.mk-rv-side'));
  await p.click('#mkRvNo');
  await p.click('.mk-tok[title^="100,00: Linjebeløb"]'); await p.click('.mk-rv-menu [data-r="fee"]');
  await p.click('.mk-tok[title^="187,00: Gebyr"]'); await p.click('.mk-rv-menu [data-r="vat"]');
  assert(/Gebyr, ingen procent/.test(await p.innerText('.mk-rv-mine')), 'corrections: ' + await p.innerText('.mk-rv-mine'));
  await p.click('#mkRvDone');
  await p.waitForSelector('.mk-dialog[open]'); await p.check('input[name="mkBasis"][value="markup"]');
  assert(/2 rettet af dig/.test(await p.innerText('.mk-dialog h2')), 'badge');
  await p.fill('#mkAll', '10');
  // lines 700 + 10 % = 770, fee 100 stays: subtotal 870. The amount pointed out as VAT keeps its share of the
  // subtotal (187 of 800): 203,36, and the total is 1.073,36
  const sums = await p.innerText('#mkSums');
  assert(/870,00/.test(sums) && /203,36/.test(sums) && /1\.073,36/.test(sums), 'sums: ' + sums);
  assert(await p.isChecked('#mkKeep'), 'remember is not ticked');
  await p.click('.mk-dialog [value="ok"]');
  await p.waitForSelector('.ed-edit', { timeout: 15000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  for (const v of ['550,00', '220,00', '100,00', '870,00', '203,36', '1.073,36']) assert(txt.includes(v), `missing ${v}: ` + txt.slice(0, 400));
  // the next document from the same supplier is read with the corrections
  await p.goto(BASE + '/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', file('ordre2.pdf', buf));
  await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup');
  await p.waitForSelector('.mk-review[open] .mk-rv-note', { timeout: 30000 });
  assert(/2 rettelser fra sidst/.test(await p.innerText('.mk-rv-note')), 'note: ' + await p.innerText('.mk-rv-note'));
  assert(await p.$('.mk-tok.r-fee') && await p.$('.mk-tok.r-vat'), 'remembered roles not used');
  await done(p);
});

await test('Add % to prices on every kind of supplier document in tests/quotes.mjs: each number in the saved PDF is what it must be', async () => {
  // Freight and fees between the lines and the VAT, sums in a footer across the page, amounts without a mark between the
  // thousands, discounts in per cent, prices per 100, German and English papers, lines without VAT, two pages …
  // Every layout gets 8 % on each line, and every second one also one of the other ways: contribution margin,
  // a percentage of its own on each line, or the percentage as a line of its own.
  //   PRICES=10 npm test   also runs every layout with ten sets of random amounts (ONLY="supplier document" for this test alone)
  const sets = +(process.env.PRICES || 0), wrong = [];
  const ways = [{ pct: 8, basis: 'markup' }, { pct: 12.5, basis: 'dg' }, { pct: 10, basis: 'markup', mixed: true }, { pct: 8, basis: 'markup', asLine: true }];
  let docs = 0;
  for (const [i, [name, written]] of Object.entries(FAMILIES).entries()) for (let k = 0; k <= sets; k++) {
    const spec = k ? vary(written, k * 7919 + name.length) : written;
    for (const way of k ? [ways[(i + k) % 4]] : i % 2 ? [ways[0]] : [ways[0], ways[1 + (i / 2) % 3]]) {
      const plan = { ...way, each: way.mixed ? spec.lines.map((l, j) => [10, 12.5, 0, -5, 3, 20, 7.5][(j + k) % 7]) : null };
      const p = await page('/da/rediger-pdf/'); let r;
      try { r = await checkQuote(p, spec, plan); } catch (e) { r = { bad: ['did not get through: ' + e.message.split('\n')[0]], read: '' }; }
      docs++;
      if (r.bad.length || p.errors.length) wrong.push(`${name}${k ? ' #' + k : ''} (${way.pct} % ${way.basis}${way.mixed ? ', a % per line' : way.asLine ? ', as a line' : ''}): ${[...r.bad, ...p.errors].slice(0, 3).join(' ; ')}  [read as: ${r.read}]`);
      await p.context().close();
    }
  }
  assert(!wrong.length, `${wrong.length} of ${docs} documents came out wrong:\n         ` + wrong.slice(0, 8).join('\n         '));
});

await test('Publisher to PDF: a .pub file becomes a PDF with its pages and searchable text', async () => {
  // tests/fixtures/sample.pub is Apache POI's test file Sample.pub (Apache License 2.0)
  const p = await page('/publisher-to-pdf/');
  await p.setInputFiles('#fileInput', join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'sample.pub'));
  const out = await saveFirst(p); assert(out.name === 'sample.pdf', 'name ' + out.name);
  assert((await PDFDocument.load(out.buf)).getPageCount() === 2, 'pages');
  const text = (await pdfText(out.buf)).replace(/\s+/g, ' ');
  assert(/This is some text on the first page/.test(text) && /second page/.test(text), 'text: ' + text.slice(0, 200));
  await done(p);
});

await test('Add % to prices: a unit price typed in the dialog or corrected afterwards updates the line and the sums; VAT stays the standard rate', async () => {
  // in the dialog: line 1 (24 × 89,00) gets a unit price of 100
  let p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', join(ROOT, 'samples', 'tilbud.pdf'));
  await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]', { timeout: 30000 }); await p.check('input[name="mkBasis"][value="markup"]');
  await p.fill('[data-u="0"]', '100');
  let sums = await p.innerText('#mkSums');
  assert(/7\.763,00/.test(sums) && /1\.940,75/.test(sums) && /9\.703,75/.test(sums), 'dialog sums: ' + sums);
  await p.click('.mk-dialog [value="cancel"]');
  // afterwards: 8 % on everything, then the first unit price corrected by hand to 100,00
  await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]'); await p.check('input[name="mkBasis"][value="markup"]');
  await p.fill('#mkAll', '8'); await p.click('.mk-dialog [value="ok"]');
  await p.waitForSelector('.ed-edit', { timeout: 15000 });
  await p.click('#edEditText'); await p.waitForTimeout(800);
  const all = await p.$$('.ed-edit'); let unitInput = null;
  for (const e of all) if (/96,12/.test(await e.inputValue())) unitInput = e;
  assert(unitInput, 'no edit with the new unit price');
  await unitInput.fill('100,00 kr.'); await unitInput.press('Tab');
  await p.waitForFunction(() => [...document.querySelectorAll('.ed-edit')].some(e => /2\.400,00/.test(e.value)), null, { timeout: 10000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
  const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
  for (const v of ['100,00', '2.400,00', '8.192,04', '2.048,01', '10.240,05']) assert(txt.includes(v), `after correcting: missing ${v}: ` + txt.slice(0, 400));
  await done(p);
  // VAT a few øre off on the document: the new VAT is exactly 25 % of the new subtotal
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage([595, 842]);
  const put = (x, y, str, right) => pg.drawText(str, { x: right ? x - f.widthOfTextAtSize(str, 10) : x, y, size: 10, font: f });
  [[700, 'Vare A', '2', '300,00', '600,00'], [680, 'Vare B', '4', '100,00', '400,00']].forEach(([y, n, q, u, tt]) => { put(40, y, n); put(300, y, q, 1); put(420, y, u, 1); put(540, y, tt, 1); });
  put(380, 620, 'Subtotal'); put(540, 620, '1.000,00', 1); put(380, 605, 'Moms 25 %'); put(540, 605, '250,30', 1); put(380, 590, 'Total'); put(540, 590, '1.250,30', 1);
  p = await page('/da/rediger-pdf/');
  await p.setInputFiles('#fileInput', file('moms.pdf', Buffer.from(await d.save())));
  await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup'); await p.click('#mkRvYes');
  await p.waitForSelector('.mk-dialog[open]'); await p.check('input[name="mkBasis"][value="markup"]');
  await p.fill('#mkAll', '10');
  sums = await p.innerText('#mkSums');
  assert(/1\.100,00/.test(sums) && /275,00/.test(sums) && /1\.375,00/.test(sums), 'VAT sums: ' + sums);
  await done(p);
});

await test('every language has every interface text, with the same {placeholders} as English', async () => {
  const { runInNewContext } = await import('node:vm');
  const ctx = { window: {} };
  for (const f of ['strings', 'strings-da', 'strings-sv', 'strings-no', 'strings-de', 'strings-es', 'strings-fr']) runInNewContext(await readFile(join(ROOT, 'assets', f + '.js'), 'utf8'), ctx);
  const S = ctx.window.LV_STR, en = S.en, holes = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join();
  const problems = [];
  for (const L of ['da', 'sv', 'no', 'de', 'es', 'fr']) for (const k of Object.keys(en)) {
    if (!(k in S[L])) problems.push(`${L}: missing ${k}`);
    else if (holes(S[L][k]) !== holes(en[k])) problems.push(`${L}: ${k} has {${holes(S[L][k])}}, English has {${holes(en[k])}}`);
  }
  assert(!problems.length, problems.slice(0, 8).join(' | ') + (problems.length > 8 ? ` (+${problems.length - 8} more)` : ''));
});

await test('Add % to prices understands order confirmations: discount rows, 3-decimal unit prices, sums by value', async () => {
  // Two made-up documents laid out like real supplier confirmations (none of their data).
  const mk = async rows => { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage([595, 842]);
    for (const [y, items] of rows) for (const [x, str, right] of items) pg.drawText(str, { x: right ? x - f.widthOfTextAtSize(str, 9) : x, y, size: 9, font: f });
    return Buffer.from(await d.save()); };
  const R = 560;
  const blockDoc = await mk([[700, [[40, 'Pos. Artikelnummer'], [300, 'Antal'], [380, 'Pris'], [R, 'Nettobeløb', 1]]],
    [680, [[40, '10'], [60, '3514019003'], [300, '465,216'], [340, 'M2'], [420, '176,40', 1], [R, '82.064,10', 1]]], [668, [[60, '34-Murfilt 190x267x1210']]],
    [656, [[80, 'Produktrabat'], [470, '-32,00 %', 1], [R, '-26.260,51', 1]]], [644, [[80, 'Kvantumsrabat'], [470, '-20,75 %', 1], [R, '-11.579,24', 1]]],
    [632, [[80, 'Projektrabat'], [470, '-12,00 %', 1], [R, '-5.306,92', 1]]], [620, [[80, 'netto pris'], [420, '83,65', 1], [R, '38.917,43', 1]]],
    [580, [[380, 'Nettobeløb:'], [R, '38.917,43', 1]]]]);
  const vatDoc = await mk([[700, [[40, 'Beskrivelse'], [300, 'Antal'], [420, 'Salgspris'], [R, 'Beløb', 1]]],
    [680, [[40, 'Lecablok 49x19x10 cm - 6 lag'], [250, '2562420'], [330, '1.080', 1], [340, 'stk'], [420, '10,988', 1], [R, '11.867,04', 1]]],
    [665, [[40, 'Olie- og energitillæg 6% - Blokke'], [250, '2617520'], [330, '1', 1], [340, 'Ialt'], [420, '1.130,22', 1], [R, '1.130,22', 1]]],
    [620, [[380, 'I alt DKK'], [R, '12.997,26', 1]]], [606, [[380, '25% moms'], [R, '3.249,32', 1]]], [592, [[380, 'I alt DKK inkl. moms'], [R, '16.246,58', 1]]]]);
  const run = async (buf, pcts) => {
    const p = await page('/da/rediger-pdf/');
    await p.setInputFiles('#fileInput', file('doc.pdf', buf));
    await p.waitForSelector('#edMarkup', { timeout: 30000 }); await p.click('#edMarkup'); await p.click('#mkRvYes');
    await p.waitForSelector('.mk-dialog[open]', { timeout: 30000 }); await p.check('input[name="mkBasis"][value="markup"]');
    const ins = await p.$$('.mk-pct input'); assert(ins.length === pcts.length, `lines found: ${ins.length}, expected ${pcts.length}`);
    for (let i = 0; i < pcts.length; i++) await ins[i].fill(String(pcts[i]));
    await p.click('.mk-dialog [value="ok"]'); await p.waitForSelector('.ed-edit', { timeout: 15000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]);
    const txt = (await pdfText(await readFile(await dl.path()))).replace(/\s+/g, ' ');
    await done(p); return txt;
  };
  let txt = await run(blockDoc, [8]);
  // 32 % of 88.628,30 is 28.361,06; 20,75 % of what is left 12.505,45; 12 % of what is left then 5.731,41; net 42.030,38, per m² 90,35
  for (const v of ['190,51', '88.628,30', '-28.361,06', '-12.505,45', '-5.731,41', '90,35', '42.030,38', '465,216', '-32,00']) assert(txt.includes(v), `block: missing ${v}: ` + txt.slice(0, 400));
  assert(!txt.includes('38.917,43'), 'block: old net still there');
  txt = await run(vatDoc, [8, 0]);
  for (const v of ['11,867', '12.816,36', '1.080', '1.130,22', '13.946,58', '3.486,65', '17.433,23']) assert(txt.includes(v), `VAT doc: missing ${v}: ` + txt.slice(0, 300));
});

await test('"Open with LunaVerta" in a Danish browser keeps the PDF (no jump to /da/), and a plain start still goes to /da/', async () => {
  const launch = async withFile => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'da-DK' });
    await ctx.addInitScript(([withFile, b64]) => {
      try { localStorage.setItem('lunaverta-welcome', '1'); localStorage.setItem('lunaverta-tour', '1'); } catch (e) {}
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      const mm = window.matchMedia.bind(window);
      window.matchMedia = q => /display-mode: standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);
      // what Windows hands the app: launchQueue with the file's handle
      Object.defineProperty(window, 'launchQueue', { configurable: true, value: { setConsumer(fn) { setTimeout(() => {
        if (!withFile || location.pathname !== '/') return fn({ files: [] });
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        fn({ files: [{ kind: 'file', name: 'ordre.PDF', getFile: async () => new File([bytes], 'ordre.PDF', { type: 'application/pdf' }) }] });
      }, 50); } } });
    }, [withFile, OLD.toString('base64')]);
    const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
    await p.goto(BASE + '/');
    return p;
  };
  let p = await launch(true);
  await p.waitForSelector('#viewer .vw-page canvas', { timeout: 30000 });
  assert(new URL(p.url()).pathname === '/', 'jumped to ' + p.url());
  assert(/Rediger/.test(await p.innerText('#vwTools')), 'viewer not in Danish: ' + await p.innerText('#vwTools'));
  // "/" holds English only: the Danish texts were fetched for this, and the page itself is in Danish too
  assert(await p.evaluate(() => !!window.LV_STR.da && document.documentElement.lang === 'da'), 'Danish texts not fetched in place');
  await done(p);
  p = await launch(false);
  await p.waitForURL(/\/da\/$/, { timeout: 5000 });
  await done(p);
});

// ---------- the front page and the working screen ----------
await test('Premium says it is coming soon, and nothing more, in every language', async () => {
  const SOON = { '/': 'Coming soon', '/da/': 'Kommer snart', '/sv/': 'Kommer snart', '/no/': 'Kommer snart', '/de/': 'Kommt bald', '/es/': null, '/fr/': null };
  for (const [path, text] of Object.entries(SOON)) {
    const p = await page(path);
    assert(!(await p.isVisible('.soon p')), 'note shown before the click on ' + path);
    await p.click('.soon summary');
    const said = (await p.innerText('.soon p')).trim();
    assert(said && said.length < 25 && (!text || said === text), `${path} says "${said}"`);
    assert(!(await p.$('.soon a, .soon button')) && new URL(p.url()).pathname === path, 'Premium leads somewhere on ' + path);
    await p.keyboard.press('Escape'); assert(!(await p.isVisible('.soon p')), 'Escape does not close the note');
    await done(p);
  }
});

await test('the quote on the front page shows what each choice does', async () => {
  const p = await page('/da/');
  const total = () => p.innerText('.q-total dd');
  assert(/10\.123,65/.test(await total()), 'with 8 %: ' + await total());
  await p.click('.demo-acts label:has(input[value="price"])');
  assert(!/\d/.test(await p.evaluate(() => [...document.querySelectorAll('.q .am i')].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => e.textContent).join(''))), 'prices still shown');
  await p.click('.demo-acts label:has(input[value="xls"])');
  assert(await p.isVisible('.q-xls') && !(await p.isVisible('.q')), 'no sheet');
  await done(p);
});

await test('the working screen: files open it, the side menu changes the tool in place, and clearing the list brings the page back', async () => {
  const p = await page('/da/');
  await p.setInputFiles('#fileInput', [file('a.pdf', OLD), file('b.pdf', NEW)]);
  await p.waitForSelector('html.working #work');
  assert(!(await p.isVisible('.hero')) && await p.isVisible('#options') && await p.isVisible('#toolFind'), 'page and working screen are mixed up');
  await p.fill('#toolFind', 'saml pdf'); await p.press('#toolFind', 'Enter');
  await p.waitForSelector('#targetMain .tgt.preset');
  assert(/Saml/.test(await p.innerText('#targetMain')) && new URL(p.url()).pathname === '/da/', 'the tool was not changed in place: ' + await p.innerText('#targetMain'));
  await p.click('#targetMain .tgt'); await p.waitForSelector('.row.done', { timeout: 60000 });
  await p.waitForFunction(() => /4 sider/.test(document.querySelector('.row.done .meta').innerText), null, { timeout: 20000 });
  await p.click('#clearOut');
  assert(await p.isVisible('.hero') && !(await p.isVisible('#work')), 'the page did not come back');
  await done(p);
});

await test('one file on the working screen: two sets of choices with plain names, the likely one marked, its first page shown, and settings that wait for a choice', async () => {
  const p = await page('/da/');
  await p.setInputFiles('#fileInput', file('a.pdf', OLD));
  await p.waitForSelector('html.working #targetRow .tgt');
  const sets = () => p.evaluate(() => [...document.querySelectorAll('#targetRow .target-set')].map(s => s.querySelector('.targets-label').textContent + ': ' + [...s.querySelectorAll('.tgt')].map(b => b.textContent).join(', ')));
  let got = await sets();
  assert(got.length === 2 && /^Ret: Redigér, /.test(got[0]) && /^Lav om til: .*Word, Excel/.test(got[1]) && !/DOCX|XLSX/.test(got.join()), 'the two sets: ' + got.join(' | '));
  assert(await p.locator('#targetRow .tgt.likely').count() === 1 && await p.innerText('#targetRow .tgt.likely') === 'Redigér', 'the likely choice for a PDF is not Redigér');
  // the top of its first page, and the number of pages beside its name; the list is not drawn again for it (a button in it keeps the focus)
  await p.focus('#targetRow .tgt.likely');
  await p.waitForFunction(() => { const i = document.querySelector('#peek:not([hidden]) img'); return i && i.complete && i.naturalWidth > 300; }, null, { timeout: 20000 });
  assert(/2 sider/.test(await p.innerText('#tray .sz')), 'pages beside the name: ' + await p.innerText('#tray .sz'));
  assert(await p.evaluate(() => document.activeElement.classList.contains('likely')), 'the focus was lost when the picture came');
  // no setting is shown before its format is chosen, and one line says so
  const state = () => p.evaluate(() => ({ opts: [...document.querySelectorAll('#options [data-opt]')].filter(o => !o.hidden).map(o => o.dataset.opt).join(), later: !document.querySelector('#optLater').hidden, peek: !!document.querySelector('#peek').offsetParent }));
  let st = await state(); assert(st.opts === '' && st.later && st.peek, 'before a choice: ' + JSON.stringify(st));
  await p.click('#targetRow .tgt:text-is("JPG")'); await p.waitForSelector('.row.done', { timeout: 60000 });
  st = await state(); assert(st.opts === 'quality,size' && !st.later && !st.peek, 'after choosing JPG: ' + JSON.stringify(st));
  await p.click('#clearOut'); await p.waitForSelector('html:not(.working)');
  // several files: merging is the likely choice; a CSV is most likely on its way to Excel
  await p.setInputFiles('#fileInput', [file('a.pdf', OLD), file('b.pdf', NEW)]);
  await p.waitForSelector('#targetRow .tgt.likely');
  assert(await p.innerText('#targetRow .tgt.likely') === 'Saml' && !(await p.evaluate(() => !!document.querySelector('#peek').offsetParent)), 'two PDFs: ' + await p.innerText('#targetRow .tgt.likely'));
  got = await sets(); assert(/^Konvertér alle til: /.test(got[1]), 'label for several files: ' + got[1]);
  await p.click('#clearOut'); await p.waitForSelector('html:not(.working)');
  await p.setInputFiles('#fileInput', { name: 'tal.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2\n') });
  await p.waitForSelector('#targetRow .tgt.likely');
  got = await sets(); assert(got.length === 1 && await p.innerText('#targetRow .tgt.likely') === 'Excel', 'a CSV: ' + got.join(' | ') + ' / ' + await p.innerText('#targetRow .tgt.likely'));
  await done(p);
});

await test('the editor opens a short PDF on its first page with the text tools first; a longer one, and the tools for whole pages, start in the overview', async () => {
  let p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('agreement.pdf', OLD)); // two pages
  await p.waitForSelector('#edEditText', { timeout: 30000 });
  assert(!(await p.locator('#edReverse').count()), 'the overview is shown as well');
  const ids = await p.evaluate(() => [...document.querySelectorAll('#edTools [id]')].map(e => e.id)), at = id => ids.indexOf(id);
  assert(at('edEditText') > 0 && at('edEditText') < at('edSign') && at('edSign') < at('edMark') && at('edMark') < at('edFind') && at('edFind') < at('edMarkup'), 'order of the tools: ' + ids.join(' '));
  await allPages(p); assert(await p.locator('.ed-thumb').count() === 2, 'the overview does not hold the two pages');
  await p.click('#edCancel'); await done(p);
  p = await page('/edit-pdf/');
  await p.setInputFiles('#fileInput', file('long.pdf', await makePdf([['One'], ['Two'], ['Three'], ['Four']])));
  await p.waitForSelector('#edReverse', { timeout: 30000 }); assert(!(await p.locator('#edEditText').count()), 'four pages opened on a page');
  await p.click('#edCancel'); await done(p);
  p = await page('/delete-pdf-pages/');
  await p.setInputFiles('#fileInput', file('agreement.pdf', OLD));
  await p.waitForSelector('#edReverse', { timeout: 30000 }); assert(!(await p.locator('#edEditText').count()), 'the page tool opened on a page');
  await p.click('#edCancel'); await done(p);
});

await test('the tabs over the quote on a phone: an arrow at the edge while more wait, none at the end, and a chosen tab comes into view', async () => {
  const p = await page('/da/', { viewport: { width: 390, height: 780 } });
  const st = () => p.evaluate(() => { const a = document.querySelector('.demo-acts'), last = a.querySelector('label:last-of-type').getBoundingClientRect(), box = a.getBoundingClientRect(); return { more: a.classList.contains('more'), arrow: getComputedStyle(a, '::after').color !== 'rgba(0, 0, 0, 0)', left: Math.round(a.scrollLeft), lastIn: last.right <= box.right + 1 }; });
  let s = await st(); assert(s.more && s.arrow && !s.lastIn && s.left === 0, 'at the start: ' + JSON.stringify(s));
  await p.evaluate(() => { const a = document.querySelector('.demo-acts'); a.scrollLeft = a.scrollWidth; }); await p.waitForTimeout(300);
  s = await st(); assert(!s.more && !s.arrow && s.lastIn && s.left > 100, 'at the end: ' + JSON.stringify(s));
  await p.evaluate(() => { document.querySelector('.demo-acts').scrollLeft = 0; }); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelectorAll('.demo-acts input')[3].click());
  await p.waitForFunction(() => { const a = document.querySelector('.demo-acts'), r = a.querySelectorAll('label')[3].getBoundingClientRect(), b = a.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right - 44; }, null, { timeout: 5000 });
  await done(p);
});

await test('only the settings that matter are shown, and a picture can be made again with new ones', async () => {
  const p = await page('/png-to-jpg/');
  const png = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); for (let i = 0; i < 900; i += 6) { x.fillStyle = `hsl(${i} 70% ${30 + i % 40}%)`; x.fillRect(i, 0, 6, 600); } return c.toDataURL('image/png').split(',')[1]; });
  await p.setInputFiles('#fileInput', { name: 'big.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await p.waitForSelector('.row.done');
  const shown = await p.evaluate(() => [...document.querySelectorAll('#options [data-opt]')].filter(o => o.offsetParent).map(o => o.dataset.opt));
  assert(shown.join() === 'quality,size', 'settings shown: ' + shown);
  await p.selectOption('#optSize', '512'); await p.click('#optAgain');
  await p.waitForFunction(() => document.querySelectorAll('.row.done').length === 1);
  const again = await saveFirst(p), w = await p.evaluate(async b => (await createImageBitmap(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))]))).width, again.buf.toString('base64'));
  assert(w === 512, 'width after new settings: ' + w);
  await done(p);
});

await test('a file dropped on the front page opens the ring where it was dropped', async () => {
  const p = await page('/');
  await p.evaluate(b64 => {
    const f = new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'a.pdf', { type: 'application/pdf' }), dt = new DataTransfer(); dt.items.add(f);
    for (const t of ['dragenter', 'dragover', 'drop']) document.querySelector('.hero').dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 600, clientY: 420 }));
  }, OLD.toString('base64'));
  await p.waitForSelector('#ring.open'); await p.click('.slice[data-t="png"]');
  await p.waitForSelector('.row.done'); await done(p);
});

await test('watermark and page numbers: what you came for is ticked, and is in the saved PDF', async () => {
  const p = await page('/da/tilfoej-sidetal-til-pdf/');
  await p.setInputFiles('#fileInput', file('a.pdf', OLD));
  await p.waitForSelector('.sig-dialog[open]'); assert(await p.isChecked('input[name="non"]'), 'page numbers are not ticked');
  await p.selectOption('select[name="nfmt"]', 'slash'); await p.click('#stOk'); await p.click('#edSave');
  const out = await saveFirst(p);
  const text = await p.evaluate(async b => { await window.LVApp.lib('pdfjs'); const d = await window.LVApp.pdfjsDoc(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'x.pdf')); return (await (await d.getPage(2)).getTextContent()).items.map(i => i.str).join(' '); }, out.buf.toString('base64'));
  assert(/2 \/ 2/.test(text), 'page 2 says: ' + text);
  await done(p);
});

await test('after one visit LunaVerta works with the server switched off', async () => {
  const s2 = createServer(async (req, res) => { // a server of its own, so it can be closed
    let q = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (q.endsWith('/')) q += 'index.html';
    try { const b = served(await readFile(join(ROOT, q)), q); res.writeHead(200, { 'content-type': TYPES[extname(q)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => s2.listen(0, '127.0.0.1', r));
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, locale: 'da-DK' });
  await ctx.addInitScript(() => { try { localStorage.setItem('lunaverta-ask-where', '0'); localStorage.setItem('lunaverta-welcome', '1'); localStorage.setItem('lunaverta-prep-seen', '1'); localStorage.setItem('lunaverta-tour', '1'); } catch (e) {} });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  await p.goto(`http://127.0.0.1:${s2.address().port}/da/`);
  await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; if (r.active.state !== 'activated') await new Promise(ok => r.active.addEventListener('statechange', () => r.active.state === 'activated' && ok())); });
  await p.reload(); await p.evaluate(() => document.fonts.ready);
  s2.closeAllConnections(); await new Promise(r => s2.close(r));
  await p.reload();
  assert(/uploade/.test(await p.innerText('h1')), 'the page did not open offline');
  assert(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px "Albert Sans"') && getComputedStyle(document.querySelector('.hero')).backgroundColor === 'rgb(28, 34, 99)'; }), 'no font or styles offline');
  const png = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 20, 20); return c.toDataURL('image/png').split(',')[1]; });
  await p.setInputFiles('#fileInput', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await p.click('#targetRow .tgt:has-text("JPG")'); await p.waitForSelector('.row.done');
  const errs = p.errors; await ctx.close(); assert(!errs.length, 'page errors: ' + errs.join(' | '));
});

await test('the menu on a phone opens and closes, and holds the languages', async () => {
  const p = await page('/da/', { viewport: { width: 390, height: 844 } });
  assert(!(await p.isVisible('#topNav')), 'menu open from the start');
  await p.click('.menu-btn'); assert(await p.isVisible('#topNav a >> nth=0'), 'menu did not open');
  await p.click('.lang-menu summary'); await p.click('.lang-menu a[lang="sv"]'); await p.waitForURL(/\/sv\//);
  await done(p);
});

// ---------- found in the full check of December 2026: each of these went wrong once ----------
const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const pdfItems = async (buf, n = 1) => { const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'), d = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise; return (await (await d.getPage(n)).getTextContent()).items; };
await test('a PDF that opens without a password but is locked against printing is unlocked without asking for one', async () => {
  const p = await page('/unlock-pdf/'); await p.setInputFiles('#fileInput', join(FIX, 'restricted.pdf'));
  const out = await saveFirst(p); assert(!(await p.$('dialog[open]')), 'asked for a password that does not exist');
  assert(!(await PDFDocument.load(out.buf)).isEncrypted, 'still locked'); await done(p);
});

await test('a CSV saved by Excel on Windows keeps its letters and its numbers (æ ø å, 1.234,50)', async () => {
  const csv = Buffer.from('Navn;By;Beløb\r\nSøren Ærø;Århus;1.234,50\r\n', 'latin1');
  let p = await page('/da/csv-til-excel/'); await p.setInputFiles('#fileInput', { name: 'dansk.csv', mimeType: 'text/csv', buffer: csv });
  const XL = require('xlsx'), ws = XL.read((await saveFirst(p)).buf).Sheets.Sheet1; same([ws.A2.v, ws.B2.v, ws.C2.v, ws.C1.v], ['Søren Ærø', 'Århus', 1234.5, 'Beløb']); await done(p);
  p = await page('/da/excel-til-pdf/'); await p.setInputFiles('#fileInput', { name: 'dansk.csv', mimeType: 'text/csv', buffer: csv });
  const t = (await pdfItems((await saveFirst(p)).buf)).map(i => i.str).join(' '); assert(/1\.234,50/.test(t) && /Søren Ærø/.test(t), 'PDF says: ' + t); await done(p);
});

await test('Excel to JSON writes a date as the day it is, and Word to Markdown keeps the title and the table', async () => {
  const XL = require('xlsx'), ws = XL.utils.aoa_to_sheet([['Dag', 'Antal'], [new Date(2026, 9, 1), 3]], { cellDates: true }), wb = XL.utils.book_new(); XL.utils.book_append_sheet(wb, ws, 'A');
  let p = await page('/'); await p.setInputFiles('#fileInput', { name: 'd.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XL.write(wb, { type: 'buffer', bookType: 'xlsx' }) });
  await p.click('#targetRow .tgt:text-is("JSON")'); const j = JSON.parse((await saveFirst(p)).buf.toString()); assert(j[0].Dag === '2026-10-01', 'date: ' + j[0].Dag); await done(p);
  p = await page('/'); await p.setInputFiles('#fileInput', { name: 'page.html', mimeType: 'text/html', buffer: Buffer.from('<h1>Title</h1><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><script>document.title="x"</script>') });
  await p.click('#targetRow .tgt:text-is("Markdown")'); const md = (await saveFirst(p)).buf.toString(); assert(/^# Title/m.test(md) && /\| A \| B \|\n\| --- \| --- \|\n\| 1 \| 2 \|/.test(md) && !/document/.test(md), 'markdown: ' + md); await done(p);
});

await test('a flattened form is a clean file, and edited details leave no old copy behind', async () => {
  let p = await page('/flatten-pdf/'); await p.setInputFiles('#fileInput', join(FIX, 'form.pdf'));
  let d = await PDFDocument.load((await saveFirst(p)).buf); assert(!d.catalog.has(PDFName.of('AcroForm')) && !d.getPage(0).node.has(PDFName.of('Annots')), 'fields or pointers to them are left'); await done(p);
  const src = await PDFDocument.create(); src.addPage([300, 300]); src.setTitle('Old secret title'); src.setAuthor('Old Author');
  const xmp = src.context.register(src.context.flateStream('<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:title>Old secret title</dc:title></x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })); src.catalog.set(PDFName.of('Metadata'), xmp);
  p = await page('/edit-pdf-metadata/'); await p.setInputFiles('#fileInput', file('m.pdf', Buffer.from(await src.save({ useObjectStreams: false }))));
  await p.waitForSelector('dialog[open]'); await p.fill('dialog input[name="title"]', 'New title'); await p.fill('dialog input[name="keywords"]', 'wood, nails'); await p.click('dialog[open] [value="ok"]');
  const out = (await saveFirst(p)).buf; d = await PDFDocument.load(out, { updateMetadata: false });
  assert(d.getTitle() === 'New title' && d.getKeywords() === 'wood, nails', `title "${d.getTitle()}", keywords "${d.getKeywords()}"`);
  assert(!d.catalog.has(PDFName.of('Metadata')) && !out.includes('Old Author'), 'the old details are still in the file'); await done(p);
});

await test('on a turned page, header, page number, added text and a signature all read the right way up', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); for (const r of [0, 90]) { const pg = d.addPage([595, 842]); pg.drawText('Body', { x: 60, y: 700, size: 14, font: f }); pg.setRotation({ type: 'degrees', angle: r }); }
  const turned = Buffer.from(await d.save());
  // the angle a text is written at, and where it lands on the page as shown (y from the top, as a share of the height)
  const where = async (buf, word) => { const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise, pg = await doc.getPage(2), vp = pg.getViewport({ scale: 1 }), it = (await pg.getTextContent()).items.find(i => i.str.includes(word)); if (!it) return null; const [a, b, , , e, g] = pdfjs.Util.transform(vp.transform, it.transform); return { upright: Math.abs(b) < .01 && a > 0, y: g / vp.height, x: e / vp.width }; };
  let p = await page('/add-header-footer-to-pdf/'); await p.setInputFiles('#fileInput', file('t.pdf', turned)); await p.waitForSelector('dialog[open]'); await p.fill('dialog input[name="header"]', 'HEADTEXT'); await p.click('dialog[open] [value="ok"]');
  let w = await where((await saveFirst(p)).buf, 'HEADTEXT'); assert(w && w.upright && w.y < .08, 'header on the turned page: ' + JSON.stringify(w)); await done(p);
  p = await page('/da/tilfoej-sidetal-til-pdf/'); await p.setInputFiles('#fileInput', file('t.pdf', turned)); await p.waitForSelector('.sig-dialog[open]'); await p.selectOption('select[name="nfmt"]', 'pageof'); await p.click('#stOk');
  // text with two lines and a signature on the turned page
  const L = p.locator('.ed-stage-wrap .ed-layer').nth(1); await L.scrollIntoViewIfNeeded(); let lb = await L.boundingBox();
  await p.click('#edAddText'); await p.mouse.click(lb.x + lb.width * .2, lb.y + lb.height * .4); await p.locator('.ed-text textarea').last().fill('Line one\nLine two');
  await p.click('#edSign'); const pad = p.locator('.sig-pad'); await pad.waitFor(); const b = await pad.boundingBox(); await p.mouse.move(b.x + 40, b.y + 110); await p.mouse.down(); for (let i = 1; i <= 24; i++) await p.mouse.move(b.x + 40 + i * 14, b.y + 110 - Math.sin(i / 2) * 18); await p.mouse.up(); await p.click('.sig-dialog button[type="submit"]');
  await L.scrollIntoViewIfNeeded(); lb = await L.boundingBox(); await p.mouse.click(lb.x + lb.width * .6, lb.y + lb.height * .75); await p.waitForSelector('.ed-img');
  const box = await p.locator('.ed-img').last().boundingBox(); assert(box.width > box.height * 1.5, `the signature is shown ${Math.round(box.width)} × ${Math.round(box.height)} on the turned page`);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]), out = await readFile(await dl.path());
  w = await where(out, 'Side 2 af 2'); assert(w && w.upright && w.y > .92, 'page number on the turned page: ' + JSON.stringify(w));
  const one = await where(out, 'Line one'), two = await where(out, 'Line two'); assert(one && two && one.upright && two.y > one.y && !(await where(out, '?')), 'added text: ' + JSON.stringify([one, two]));
  // the signature as it is drawn: wider than tall on the page as shown
  const ink = await p.evaluate(async b64 => { const d = await window.LVApp.pdfjsDoc(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'x.pdf')), pg = await d.getPage(2), vp = pg.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: x, viewport: vp }).promise; const px = x.getImageData(0, 0, c.width, c.height).data; let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0; for (let yy = Math.round(c.height * .55); yy < c.height * .9; yy++) for (let xx = 0; xx < c.width; xx++) { const k = (yy * c.width + xx) * 4; if (px[k + 2] > px[k] + 40) { x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy); } } return [x1 - x0, y1 - y0]; }, out.toString('base64'));
  assert(ink[0] > ink[1] * 1.5, 'the saved signature lies on its side: ' + ink); await done(p);
});

await test('a corrected line in a letter stays at the left margin, and text typed with a backslash makes a working Wi-Fi code', async () => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage([595, 842]);
  ['This first line of the letter runs all the way from the left margin to the right one, as most do.', 'So does the second line of the same paragraph, which is just as long as the first one was here.', 'And the third line of the paragraph is again a full line of text between the same two margins.'].forEach((t, i) => pg.drawText(t, { x: 72, y: 700 - i * 16, size: 10.6, font: f }));
  let p = await page('/edit-pdf/'); await p.setInputFiles('#fileInput', file('letter.pdf', Buffer.from(await d.save()))); await p.waitForSelector('#edEditText', { timeout: 30000 }); await p.waitForTimeout(600);
  await p.click('#edEditText'); await p.waitForSelector('.ed-run'); await p.locator('.ed-run').nth(1).click(); await p.locator('.ed-edit').fill('Short now.'); await p.keyboard.press('Enter');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#edSave')]), it = (await pdfItems(await readFile(await dl.path()))).find(i => i.str.includes('Short now'));
  assert(it && Math.abs(it.transform[4] - 72) < 1.5, 'the short line starts at x = ' + (it && it.transform[4])); await done(p);
  p = await page('/qr-code-generator/'); await p.waitForSelector('#qrText'); await p.click('label:has(input[value="wifi"])'); await p.fill('#qrSsid', 'Net'); await p.fill('#qrPass', 'a\\b;c');
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('#qrSvg')]); const n = (await readFile(await dl2.path())).toString().match(/viewBox="0 0 (\d+)/)[1];
  const plain = await page('/qr-code-generator/'); await plain.waitForSelector('#qrText'); await plain.fill('#qrText', 'WIFI:T:WPA;S:Net;P:a\\\\b\\;c;;'); const [dl3] = await Promise.all([plain.waitForEvent('download'), plain.click('#qrSvg')]);
  assert((await readFile(await dl2.path())).toString() === (await readFile(await dl3.path())).toString(), 'the Wi-Fi code does not hold P:a\\\\b\\;c (size ' + n + ')'); await done(plain); await done(p);
});

await test('a scanned PDF says why nothing was found, and the reader offers Fill in for a form made by another program', async () => {
  const img = await photo(600, 800), d = await PDFDocument.create(), im = await d.embedJpg(img); d.addPage([600, 800]).drawImage(im, { x: 0, y: 0, width: 600, height: 800 });
  let p = await page('/redact-pdf/'); await p.setInputFiles('#fileInput', file('scan.pdf', Buffer.from(await d.save()))); await p.waitForSelector('#edFindPanel');
  await p.waitForFunction(() => /scan/i.test(document.querySelector('#edFindStatus').textContent), null, { timeout: 30000 }); await done(p);
  p = await page('/'); await p.evaluate(async b64 => { (await window.LVLoadViewer()).open(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'form.pdf', { type: 'application/pdf' }), { name: 'form.pdf', kind: 'file' }); }, (await readFile(join(FIX, 'form.pdf'))).toString('base64'));
  await p.waitForSelector('#vwFill', { timeout: 30000 }); await done(p);
});

// ---------- added 30 December 2026: a large page on A4 sheets, and e-mail to PDF ----------
await test('Large page on A4 sheets: an A1 drawing becomes 12 sheets in its own size, also when the page is stored turned', async () => {
  const MM = 72 / 25.4, W = 841 * MM, H = 594 * MM;
  // An A1 drawing lying down, with a word in each corner (named after where it is when the page is shown) and two marks
  // 200 mm apart. "turn": the same drawing stored standing up and marked "show me turned a quarter", as plotters and scanners do.
  const drawing = async turn => {
    const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), pg = d.addPage(turn ? [H, W] : [W, H]);
    const put = (word, x, yUp) => pg.drawText(word, turn ? { x: H - yUp, y: x, size: 14, font: f } : { x, y: yUp, size: 14, font: f }); // (x, yUp): on the page as shown
    put('CORNER-TL', 15 * MM, H - 20 * MM); put('CORNER-TR', W - 45 * MM, H - 20 * MM); put('CORNER-BL', 15 * MM, 15 * MM); put('CORNER-BR', W - 45 * MM, 15 * MM);
    put('MARK-A', 40 * MM, H - 60 * MM); put('MARK-B', 240 * MM, H - 60 * MM);
    if (turn) pg.setRotation({ type: 'degrees', angle: 90 });
    return Buffer.from(await d.save());
  };
  const run = async (buf, choose) => {
    const p = await page('/print-large-pdf-on-a4/'); await p.setInputFiles('#fileInput', file('drawing.pdf', buf));
    await p.waitForSelector('dialog[open]'); if (choose) await choose(p); await p.click('dialog[open] [value="ok"]');
    await p.waitForSelector('.row.done, .row.err', { timeout: 60000 });
    return p;
  };
  // what is written inside a page's own edges (every sheet carries the whole drawing and shows a window of it)
  const onSheet = async (buf, n) => (await pdfItems(buf, n)).filter(it => it.transform[4] >= 0 && it.transform[4] <= 842 && it.transform[5] >= 0 && it.transform[5] <= 596);
  for (const turn of [false, true]) {
    const p = await run(await drawing(turn)), out = await saveFirst(p), doc = await PDFDocument.load(out.buf), what = turn ? 'turned page: ' : '';
    assert(out.name === 'drawing-a4-sheets.pdf', 'name ' + out.name);
    assert(doc.getPageCount() === 13, what + 'an overview and 12 sheets expected, got ' + doc.getPageCount() + ' pages');
    for (const pg of doc.getPages()) { const { width, height } = pg.getSize(); assert(Math.abs(width - 841.89) < 1 && Math.abs(height - 595.28) < 1, what + `a sheet is ${Math.round(width)} x ${Math.round(height)}, not A4 on its side`); }
    // the corners of the drawing are on the corner sheets (3 across, 4 down; page 1 is the overview)
    for (const [word, pageNo] of [['CORNER-TL', 2], ['CORNER-TR', 4], ['CORNER-BL', 11], ['CORNER-BR', 13]]) assert((await onSheet(out.buf, pageNo)).some(it => it.str === word), what + `${word} is not on page ${pageNo}`);
    // its own size: 200 mm on the drawing is 200 mm on the sheet
    const items = await onSheet(out.buf, 2), a = items.find(it => it.str === 'MARK-A'), b = items.find(it => it.str === 'MARK-B');
    assert(a && b, what + 'the two marks are not both on the first sheet');
    const mm = Math.hypot(b.transform[4] - a.transform[4], b.transform[5] - a.transform[5]) / MM;
    assert(Math.abs(mm - 200) < .1 && Math.abs(b.transform[5] - a.transform[5]) < .5, what + `200 mm on the drawing is ${mm.toFixed(2)} mm on the sheet`);
    assert(/12 sheets/.test(await p.innerText('.row.done')) && /Sheet 1 of 12/.test(await pdfText(out.buf)), what + 'the number of sheets is not said');
    await done(p);
  }
  // an A4 page already fits: nothing is cut, and the message says what to choose instead
  const a4 = async () => { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); d.addPage([595.28, 841.89]).drawText('Small page', { x: 60, y: 700, size: 20, font: f }); return Buffer.from(await d.save()); };
  let p = await run(await a4());
  assert(/already fits on one sheet/.test(await p.innerText('.row.err .msg')), 'message: ' + await p.innerText('.row'));
  await p.context().close();
  // ... and as a poster two sheets wide it becomes an overview and four upright sheets, enlarged
  p = await run(await a4(), async q => { await q.check('dialog[open] input[name="size"][value="wide"]'); await q.fill('dialog[open] input[name="n"]', '2'); });
  const poster = await PDFDocument.load((await saveFirst(p)).buf);
  assert(poster.getPageCount() === 5 && poster.getPage(1).getSize().height > 841, 'poster: ' + poster.getPageCount() + ' pages');
  await done(p);
  // a page with nothing drawn on it (a blank page in a set of drawings) gives empty sheets, not an error; the same in Booklet
  const blank = async () => { const d = await PDFDocument.create(); d.addPage([W, H]); d.addPage([W, H]); return Buffer.from(await d.save()); };
  p = await run(await blank()); assert((await PDFDocument.load((await saveFirst(p)).buf)).getPageCount() === 26, 'two empty A1 pages should give two overviews and 24 sheets'); await done(p);
  p = await page('/pdf-booklet/'); await p.setInputFiles('#fileInput', file('blank.pdf', await blank())); await p.waitForSelector('dialog[open]'); await p.click('dialog[open] [value="ok"]');
  assert((await PDFDocument.load((await saveFirst(p)).buf)).getPageCount() === 2, 'a booklet of two empty pages is one sheet, front and back'); await done(p);
});

// A mail as mail programs save it (.eml). The picture in the text travels inside the mail; the 1 x 1 picture on the internet
// is the kind that tells a sender the mail was opened, and must never be fetched.
const attachedPdf = async () => { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); d.addPage([595, 842]).drawText('ATTACHED QUOTE 4711', { x: 60, y: 700, size: 20, font: f }); return Buffer.from(await d.save()); };
await test('E-mail to PDF: an .eml becomes one PDF with who, when, the text, its picture and the attached files, and fetches nothing', async () => {
  const b64 = b => b.toString('base64').replace(/(.{76})/g, '$1\r\n'), png = await readFile(join(FIX, 'logo.png'));
  const eml = [
    'From: =?utf-8?B?' + Buffer.from('Mette Kjærgaard').toString('base64') + '?= <mette@nordlys.example>',
    'To: =?iso-8859-1?Q?S=F8ren_=D8stergaard?= <soren@example.dk>',
    'Subject: =?utf-8?Q?Tilbud_p=C3=A5_tag_=E2=80=93?=', ' =?utf-8?Q?_sag_118?=',
    'Date: Tue, 29 Dec 2026 10:15:00 +0100', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="mix"', '',
    '--mix', 'Content-Type: multipart/related; boundary="rel"', '',
    '--rel', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
    '<html><head><style>p{color:red}</style></head><body><div>Hej S=C3=B8ren</div><div><br></div><div>Her er <b>tilbuddet</b> som af=', 'talt.</div>',
    '<div>Se billedet:</div><div><img src=3D"cid:pic1@nordlys"></div><img src=3D"http://tracker.example/open.gif" width=3D"1" height=3D"1">',
    '<table><tr><td style=3D"border:1px solid #000">Tagsten</td><td style=3D"border:1px solid #000">48.100,00 kr.</td></tr></table>',
    '<table><tr><td>Mette</td><td>Tlf. 86 12 34 56 =F0=9F=91=8D</td></tr></table></body></html>', '',
    '--rel', 'Content-Type: image/png', 'Content-ID: <pic1@nordlys>', 'Content-Disposition: inline; filename="image001.png"', 'Content-Transfer-Encoding: base64', '', b64(png), '--rel--', '',
    '--mix', 'Content-Type: application/pdf', "Content-Disposition: attachment; filename*=utf-8''Tilbud%20p%C3%A5%20tag.pdf", 'Content-Transfer-Encoding: base64', '', b64(await attachedPdf()),
    '--mix', 'Content-Type: application/zip; name="tegninger.zip"', 'Content-Disposition: attachment; filename="tegninger.zip"', 'Content-Transfer-Encoding: base64', '', 'UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==', '--mix--', ''
  ].join('\r\n');
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, locale: 'en-GB', timezoneId: 'Europe/Copenhagen' });
  await ctx.addInitScript(() => { try { localStorage.setItem('lunaverta-ask-where', '0'); localStorage.setItem('lunaverta-welcome', '1'); localStorage.setItem('lunaverta-prep-seen', '1'); localStorage.setItem('lunaverta-tour', '1'); } catch (e) {} });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  const away = []; p.on('request', r => { if (!r.url().startsWith(BASE) && !/^(data|blob):/.test(r.url())) away.push(r.url()); });
  await p.goto(BASE + '/email-to-pdf/');
  await p.setInputFiles('#fileInput', { name: 'tilbud.eml', mimeType: 'message/rfc822', buffer: Buffer.from(eml, 'latin1') });
  const out = await saveFirst(p), text = (await pdfText(out.buf)).replace(/\s+/g, ' ');
  assert(out.name === 'tilbud.pdf', 'name ' + out.name);
  assert((await PDFDocument.load(out.buf)).getPageCount() === 2, 'the mail and the attached PDF should be two pages');
  for (const want of ['Tilbud på tag – sag 118', 'From: Mette Kjærgaard <mette@nordlys.example>', 'To: Søren Østergaard <soren@example.dk>', '29 December 2026', '10:15', 'Hej Søren', 'Her er tilbuddet som aftalt.', 'Tagsten', '48.100,00 kr.', 'Tlf. 86 12 34 56', 'Attached: Tilbud på tag.pdf', 'Not in this PDF: tegninger.zip', 'ATTACHED QUOTE 4711'])
    assert(text.includes(want), `"${want}" is not in the PDF: ` + text.slice(0, 400));
  assert(!/color:red|image001|\?\?/.test(text), 'something that is not text got into the PDF: ' + text.slice(0, 300));
  assert(/\/Subtype\s*\/Image/.test(out.buf.toString('latin1')), 'the picture in the text is not in the PDF');
  assert(/tegninger\.zip/.test(await p.innerText('.row.done')), 'the result does not say which file was left out');
  assert(!away.length, 'the page fetched something from outside: ' + away.join(', '));
  // a file that is no mail gets a clear message
  await p.setInputFiles('#fileInput', { name: 'x.eml', mimeType: '', buffer: Buffer.from('%PDF-1.4 not a mail\n\n\u0000\u0001') });
  await p.waitForSelector('.row.err .msg'); assert(/could not be read as an e-mail/.test(await p.innerText('.row.err .msg')), 'message: ' + await p.innerText('.row.err .msg'));
  const errs = p.errors; await ctx.close(); assert(!errs.length, 'page errors: ' + errs.join(' | '));
});

// Outlook's own file (.msg) is a compound file of numbered properties. This one is put together here the way Outlook
// writes it: subject, sender, one recipient, the text as HTML, the time it was sent and one attached PDF.
await test('E-mail to PDF: an Outlook .msg gives the same, and Outlook\'s packed text is unpacked', async () => {
  const XL = require('xlsx'), cfb = XL.CFB.utils.cfb_new(), u = s => Buffer.from(s, 'utf16le'), add = (path, buf) => XL.CFB.utils.cfb_add(cfb, path, buf);
  const prop = (tag, lo, hi = 0) => { const b = Buffer.alloc(16); b.writeUInt32LE(tag, 0); b.writeUInt32LE(6, 4); b.writeUInt32LE(lo >>> 0, 8); b.writeUInt32LE(hi >>> 0, 12); return b; };
  const sent = BigInt(Date.UTC(2026, 11, 29, 9, 15) + 11644473600000) * 10000n;
  add('/__properties_version1.0', Buffer.concat([Buffer.alloc(32), prop(0x00390040, Number(sent & 0xffffffffn), Number(sent >> 32n)), prop(0x3FDE0003, 65001)]));
  for (const [id, bytes] of [['0002', Buffer.alloc(16)], ['0003', Buffer.from([1, 0x85, 0, 0, 6, 0, 0, 0])], ['0004', Buffer.alloc(4)]]) add(`/__nameid_version1.0/__substg1.0_${id}0102`, bytes); // the list of named properties every .msg has
  add('/__substg1.0_001A001F', u('IPM.Note')); add('/__substg1.0_0037001F', u('Ordrebekræftelse 55871')); add('/__substg1.0_0C1A001F', u('Lager Træ & Tag'));
  add('/__substg1.0_0C1F001F', u('/O=EXCHANGELABS/OU=EXCHANGE ADMINISTRATIVE GROUP/CN=RECIPIENTS/CN=LAGER')); add('/__substg1.0_5D01001F', u('lager@trae.example'));
  add('/__substg1.0_1000001F', u('Vi bekræfter ordre 55871.\r\nLevering: 4. januar.'));
  add('/__substg1.0_10130102', Buffer.from('<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><p class="MsoNormal">Vi bekræfter <b>ordre 55871</b>.</p><p class="MsoNormal">Levering: 4. januar.</p></body></html>', 'utf8'));
  add('/__recip_version1.0_#00000000/__properties_version1.0', Buffer.concat([Buffer.alloc(8), prop(0x0C150003, 1)]));
  add('/__recip_version1.0_#00000000/__substg1.0_3001001F', u('Mette Kjærgaard')); add('/__recip_version1.0_#00000000/__substg1.0_39FE001F', u('mette@nordlys.example'));
  add('/__attach_version1.0_#00000000/__properties_version1.0', Buffer.concat([Buffer.alloc(8), prop(0x37050003, 1)]));
  add('/__attach_version1.0_#00000000/__substg1.0_3707001F', u('ordre-55871.pdf')); add('/__attach_version1.0_#00000000/__substg1.0_37010102', await attachedPdf());
  const p = await page('/email-to-pdf/');
  await p.setInputFiles('#fileInput', { name: 'ordre.msg', mimeType: 'application/vnd.ms-outlook', buffer: XL.CFB.write(cfb, { type: 'buffer' }) });
  const out = await saveFirst(p), text = (await pdfText(out.buf)).replace(/\s+/g, ' ');
  assert(out.name === 'ordre.pdf' && (await PDFDocument.load(out.buf)).getPageCount() === 2, 'name or pages: ' + out.name);
  for (const want of ['Ordrebekræftelse 55871', 'From: Lager Træ & Tag <lager@trae.example>', 'To: Mette Kjærgaard <mette@nordlys.example>', '29 December 2026', 'Vi bekræfter', 'ordre 55871', 'Levering: 4. januar.', 'Attached: ordre-55871.pdf', 'ATTACHED QUOTE 4711'])
    assert(text.includes(want), `"${want}" is not in the PDF: ` + text.slice(0, 400));
  // Outlook often keeps an HTML mail only as packed RTF with the HTML inside. Packed here the way the format describes:
  // the first eleven letters as a pointer into the window of common words, the rest letter by letter, then the end mark.
  const rtf = '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\deff0{\\fonttbl{\\f0\\fswiss Arial;}}{\\*\\htmltag64 <p>}\\htmlrtf \\par\\htmlrtf0 Hej S\\\'f8ren, {\\*\\htmltag84 <b>}\\htmlrtf {\\b \\htmlrtf0 fed\\htmlrtf }\\htmlrtf0 {\\*\\htmltag92 </b>} \\u8211 ? slut{\\*\\htmltag72 </p>}}';
  const body = [1, 0x00, 0x09]; let w = 207 + 11; // 207 letters are in the window from the start
  const rest = [...Buffer.from(rtf.slice(11), 'latin1')];
  for (let i = 0, first = true; i < rest.length || first; first = false) {
    const group = rest.slice(i, i + (first ? 7 : 8)); i += group.length; w += group.length;
    if (first) body.push(...group);
    else if (group.length === 8) body.push(0, ...group);
    else { body.push(1 << group.length, ...group, (w & 4095) >> 4, ((w & 4095) & 15) << 4); w = -1; }
  }
  if (w >= 0) body.push(1, (w & 4095) >> 4, ((w & 4095) & 15) << 4);
  const head = Buffer.alloc(16); head.writeUInt32LE(body.length + 12, 0); head.writeUInt32LE(rtf.length, 4); head.writeUInt32LE(0x75465a4c, 8);
  const got = await p.evaluate(async bytes => { const M = await window.LVApp.loadPart('mail', 'LVMail'), r = M.unpackRtf(new Uint8Array(bytes)); return { rtf: r, html: M.htmlFromRtf(r) }; }, [...head, ...body]);
  assert(got.rtf === rtf, 'unpacked: ' + JSON.stringify(got.rtf).slice(0, 160));
  assert(got.html === '<p>Hej Søren, <b>fed</b> \u2013 slut</p>', 'HTML taken out of the RTF: ' + JSON.stringify(got.html));
  await done(p);
});

await test('the home page works on a phone', async () => {
  const p = await page('/da/', { viewport: { width: 390, height: 844 } });
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  assert(wide <= 391, 'page scrolls sideways: ' + wide + 'px');
  await done(p);
});

await browser.close(); server.close();
const failed = results.filter(r => !r[0]).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
