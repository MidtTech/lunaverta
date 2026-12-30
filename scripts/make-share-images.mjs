// Makes the share images (Open Graph, 1200×630) for every tool page and guide, in each page's language.
// Run after changing tool names, guides or the look:  node scripts/make-share-images.mjs
// After adding a tool or a guide, only the pictures that are not there yet:  NEW=1 node scripts/make-share-images.mjs
// (uses Playwright's Chromium). Images go to docs/og/<lang>/<slug>.jpg; build-pages.mjs uses them when they exist.
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { TOOLS, HOME } from './site-content.mjs';
import { GUIDES } from './guides.mjs';
import { LOCAL } from './guides-local.mjs';
import { GUIDE_TEXT } from './guides-extra.mjs';
import { BUSINESS } from './business.mjs';
for (const [L, texts] of Object.entries(GUIDE_TEXT)) for (const g of GUIDES) g[L] = texts[g.id];
const { chromium } = createRequire(import.meta.url)('playwright');
for (const L of ['sv', 'no', 'de', 'es', 'fr']) { const x = (await import(`./lang/${L}.mjs`)).default; if (x.home) HOME[L] = x.home; for (const tl of TOOLS) { const { slug, ...rest } = x.tools[tl.id]; tl.slug[L] = slug; tl[L] = rest; } }

const ROOT = new URL('../docs/', import.meta.url).pathname;
const ctx = { window: {} };
vm.runInNewContext(readFileSync(ROOT + 'assets/strings.js', 'utf8'), ctx); // English
for (const L of ['da', 'sv', 'no', 'de', 'es', 'fr']) vm.runInNewContext(readFileSync(ROOT + `assets/strings-${L}.js`, 'utf8'), ctx);
const STR = ctx.window.LV_STR, t = (L, k) => STR[L][k] ?? STR.en[k];
const LANGS = ['en', 'da', 'sv', 'no', 'de', 'es', 'fr'];
const GUIDE_WORD = { en: 'Guide', da: 'Vejledning', sv: 'Guide', no: 'Veiledning', de: 'Anleitung', es: 'Guía', fr: 'Guide' };
const MAKER = { en: 'A product by', da: 'Et produkt fra', sv: 'En produkt från', no: 'Et produkt fra', de: 'Ein Produkt von', es: 'Un producto de', fr: 'Un produit de' };
const WHERE = { en: 'Aarhus, Denmark', da: 'Aarhus, Danmark', sv: 'Aarhus, Danmark', no: 'Aarhus, Danmark', de: 'Aarhus, Dänemark', es: 'Aarhus, Dinamarca', fr: 'Aarhus, Danemark' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const firstSentence = s => { const m = String(s).match(/^.{20,140}?[.!?](?=\s|$)/); return m ? m[0] : String(s).slice(0, 120); };

// The look of the site: the indigo band with the heading, and a white sheet of paper with the one yellow button.
const font = file => `@font-face{font-family:'Albert Sans';src:url(data:font/woff2;base64,${readFileSync(ROOT + 'fonts/' + file).toString('base64')}) format('woff2');font-weight:100 900}`;
const CSS = [font('albert-sans-latin-wght-normal.woff2'), font('albert-sans-latin-ext-wght-normal.woff2')].join('') + `
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#1c2263;font-family:'Albert Sans',sans-serif;color:#fff;display:flex;align-items:center;padding:0 0 0 76px;gap:60px;overflow:hidden}
.l{flex:1;min-width:0}.brand{display:flex;align-items:center;gap:14px;font-weight:700;font-size:34px;letter-spacing:-.01em;margin-bottom:38px}.brand svg{width:46px;height:46px}
h1{font-weight:700;font-size:64px;line-height:1.05;letter-spacing:-.03em;margin:0 0 22px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
h1.long{font-size:52px}p{font-size:25px;line-height:1.4;color:#c9cef3;margin:0 0 30px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.keep{font-size:22px;font-weight:600;color:#f3d27a}.by{margin-top:10px;font-size:19px;color:#aab1e6}.by b{color:#fff;font-weight:600}
.r{flex:none;align-self:flex-end;width:400px;height:520px;margin-right:76px;padding:38px 40px;background:#fff;color:#14172b;display:flex;flex-direction:column;box-shadow:0 30px 70px -20px rgba(8,11,46,.7)}
.name{font-size:27px;font-weight:700;line-height:1.2;letter-spacing:-.015em;padding-bottom:20px;border-bottom:2px solid #14172b;margin-bottom:26px}
.line{height:12px;margin-bottom:18px;background:#e3e6f0}.line.s{width:62%}.line.m{width:84%}
.btn{margin-top:auto;align-self:flex-start;background:#f3d27a;color:#2a2205;font-weight:700;font-size:26px;padding:18px 34px;border-radius:6px}`;
const BRAND = `<svg viewBox="0 0 64 64"><defs><mask id="lm"><rect width="64" height="64" fill="#fff"/><circle cx="37" cy="27.5" r="9.5" fill="#000"/></mask></defs><circle cx="32" cy="32" r="24" fill="none" stroke="#8796ff" stroke-width="7" stroke-dasharray="14 4.8" transform="rotate(-80 32 32)"/><circle cx="32" cy="32" r="12" fill="#f3d27a" mask="url(#lm)"/></svg>`;
const page = (L, h1, sub, chip) => `<!doctype html><meta charset="utf-8"><style>${CSS}</style><body>
<div class="l"><div class="brand">${BRAND}LunaVerta</div><h1${h1.length > 34 ? ' class="long"' : ''}>${esc(h1)}</h1><p>${esc(sub)}</p>
<div class="keep">${esc(t(L, 'privacy.pill'))}</div>
<div class="by">${esc(MAKER[L])} <b>Midt-Tech</b> · ${esc(WHERE[L])}</div></div>
<div class="r"><div class="name">${esc(chip)}</div><div class="line"></div><div class="line m"></div><div class="line"></div><div class="line s"></div><div class="btn">${esc(t(L, 'btn.choose'))}</div></div></body>`;

const jobs = [];
// the front page in each language, and the two pictures at the top of the site that older links point to
for (const L of LANGS) jobs.push({ L, file: `${ROOT}og/${L}/home.jpg`, html: page(L, HOME[L].h1, HOME[L].lead, 'LunaVerta') });
jobs.push({ L: 'en', file: `${ROOT}og.png`, png: true, html: page('en', HOME.en.h1, HOME.en.lead, 'LunaVerta') }, { L: 'da', file: `${ROOT}og-da.png`, png: true, html: page('da', HOME.da.h1, HOME.da.lead, 'LunaVerta') });
for (const L of LANGS) for (const tl of TOOLS) jobs.push({ L, file: `${ROOT}og/${L}/${tl.slug[L]}.jpg`, html: page(L, tl[L].h1, firstSentence(tl[L].desc), tl[L].name) });
const BZ_CHIP = { en: 'No licences · No uploads', da: '21.600 kr./år → 0 kr.', sv: 'Inga licenser · Ingen uppladdning', no: 'Ingen lisenser · Ingen opplasting', de: 'Keine Lizenzen · Kein Upload', es: 'Sin licencias · Sin subidas', fr: 'Sans licences · Sans envoi' };
for (const L of LANGS) jobs.push({ L, file: `${ROOT}og/${L}/business.jpg`, html: page(L, BUSINESS[L].h1, firstSentence(BUSINESS[L].lead), BZ_CHIP[L]) });
for (const L of LANGS) for (const g of GUIDES) jobs.push({ L, file: `${ROOT}og/${L}/guide-${g[L].slug}.jpg`, html: page(L, g[L].h1, firstSentence(g[L].lead), GUIDE_WORD[L]) });
for (const g of LOCAL) jobs.push({ L: g.lang, file: `${ROOT}og/${g.lang}/guide-${g.slug}.jpg`, html: page(g.lang, g.h1, firstSentence(g.lead), GUIDE_WORD[g.lang]) });

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
const todo = process.env.NEW ? jobs.filter(j => !existsSync(j.file)) : jobs;
for (const j of todo) {
  mkdirSync(j.file.slice(0, j.file.lastIndexOf('/')), { recursive: true });
  await p.setContent(j.html, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready);
  await p.screenshot(j.png ? { path: j.file, type: 'png' } : { path: j.file, type: 'jpeg', quality: 72 });
}
await b.close();
console.log('share images:', todo.length, existsSync(ROOT + 'og') ? 'in docs/og' : '');
