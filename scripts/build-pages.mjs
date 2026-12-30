// Writes every LunaVerta page as finished HTML in every language (English,
// Danish, and the extra languages in scripts/lang/):
// the front page, one page per tool, sitemap.xml and llms.txt. Search engines
// and AI crawlers read the text without running JavaScript.
// Run with: node scripts/build-pages.mjs  (npm run build does it too)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import vm from 'node:vm';
import { SITE, COMPANY, HOME, LABELS, TOOLS, KINDS, TOOL_TARGETS } from './site-content.mjs';
import { GUIDES, GUIDE_INDEX } from './guides.mjs';
import { LOCAL } from './guides-local.mjs';
import { demoSection } from './demo.mjs';
import { KEYWORDS } from './tool-keywords.mjs';
import { BUSINESS } from './business.mjs';
import { GUIDE_TEXT, GUIDE_INDEX_EXTRA } from './guides-extra.mjs';
Object.assign(GUIDE_INDEX, GUIDE_INDEX_EXTRA);
for (const [L, texts] of Object.entries(GUIDE_TEXT)) for (const g of GUIDES) { if (!texts[g.id]) throw new Error(`${L}: no guide ${g.id}`); g[L] = texts[g.id]; }

// Extra languages: page texts in scripts/lang/<code>.mjs, interface texts in docs/assets/strings-<code>.js
// (English and Danish have their page texts in site-content.mjs, and their interface texts in strings.js and strings-da.js)
const EXTRA = [];
for (const f of readdirSync('scripts/lang').filter(f => f.endsWith('.mjs')).sort()) EXTRA.push((await import('./lang/' + f)).default);
const ctx = { window: {} };
// A page loads the interface texts of its own language only: strings.js is English, strings-<code>.js the others.
const stringsFile = code => `strings${code === 'en' ? '' : '-' + code}.js`;
const stringsTag = code => `<script src="/assets/${stringsFile(code)}"></script>`;
for (const code of ['en', 'da', ...EXTRA.map(x => x.code)]) vm.runInNewContext(readFileSync('docs/assets/' + stringsFile(code), 'utf8'), ctx);
const STR = ctx.window.LV_STR;
// So every language must hold every text: nothing is built (or published) with one missing.
for (const code of Object.keys(STR)) {
  const missing = Object.keys(STR.en).filter(k => !(k in STR[code]));
  if (missing.length) throw new Error(`${stringsFile(code)} lacks ${missing.length} text(s): ${missing.slice(0, 8).join(', ')}`);
}
// Language facts: name in its own language, the code shown in the switch, Open Graph locale and date format
const META = {
  en: { name: 'English', og: 'en_GB' },
  da: { name: 'Dansk', og: 'da_DK' },
  ...Object.fromEntries(EXTRA.map(x => [x.code, { name: x.name, og: x.og }]))
};
for (const x of EXTRA) {
  HOME[x.code] = x.home; LABELS[x.code] = x.labels;
  for (const tl of TOOLS) {
    const tr = x.tools[tl.id]; if (!tr) throw new Error(`${x.code}: no text for tool ${tl.id}`);
    const { slug, ...rest } = tr; tl.slug[x.code] = slug; tl[x.code] = rest;
  }
}
const LANGS = ['en', 'da', ...EXTRA.map(x => x.code)];
const extra = code => EXTRA.find(x => x.code === code);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const t = (lang, key, vars) => { let s = STR[lang][key] ?? STR.en[key] ?? key; if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m); return s; };
const label = (lang, tg) => (TOOL_TARGETS.includes(tg) ? t(lang, 'tgt.' + tg) : tg).toUpperCase();
const path = (lang, slug) => (lang === 'en' ? '/' : `/${lang}/`) + (slug ? slug + '/' : '');
const url = (lang, slug) => SITE + path(lang, slug);

// ---------- static texts by key (data-i18n, data-i18n-html, data-i18n-attr) ----------
function fillTexts(html, lang) {
  html = html.replace(/(<([a-z0-9]+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, key, _txt, close) => open + esc(t(lang, key)) + close);
  html = html.replace(/(<([a-z0-9]+)\b[^>]*\sdata-i18n-html="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (m, open, tag, key, _txt, close) => open + t(lang, key) + close);
  html = html.replace(/<[a-z0-9]+\b[^>]*\sdata-i18n-attr="([^"]+)"[^>]*>/g, tagHtml => {
    let out = tagHtml;
    for (const pair of tagHtml.match(/data-i18n-attr="([^"]+)"/)[1].split(';')) {
      const [attr, key] = pair.split(':').map(x => x.trim());
      out = out.replace(new RegExp(`\\s${attr}="[^"]*"`), ` ${attr}="${esc(t(lang, key))}"`);
    }
    return out;
  });
  // the GIF option labels and the quality output are set by the app; write them in the right language
  html = html.replace(/<option value="(\d+)" class="gifN"( selected)?>[^<]*<\/option>/g, (m, n, sel) => `<option value="${n}" class="gifN"${sel || ''}>${esc(t(lang, 'opt.gifN', { n }))}</option>`);
  return html;
}

// ---------- sections ----------
// What converts to what, as a plain list. app.js writes the same list again when the language is switched in place.
const refGrid = lang => Object.entries(KINDS).map(([id, k]) => `<div class="kind"><h3>${esc(t(lang, 'kind.' + id))}</h3>
  <dl><div><dt>${esc(t(lang, 'ref.from'))}</dt><dd>${k.exts.map(e => esc(e.toUpperCase())).join(', ')}</dd></div><div><dt>${esc(t(lang, 'ref.to'))}</dt><dd>${k.targets.map(x => esc(TOOL_TARGETS.includes(x) ? t(lang, 'tgt.' + x) : x.toUpperCase())).join(', ')}</dd></div></dl>
  <p class="note">${esc(t(lang, 'note.' + id))}</p></div>`).join('');

const GENERAL_FAQ = [1, 2, 3, 4, 5, 9, 10, 6, 8]; // 7 (no MP4 / .doc) now lives in the format notes
function faqSection(lang, toolFaq, toolName) {
  const items = [...(toolFaq || []).map(([q, a]) => ({ q, a })), ...GENERAL_FAQ.filter(i => !toolFaq || [1, 2, 5, 9, 10].includes(i)).map(i => ({ q: t(lang, 'faq.q' + i), a: t(lang, 'faq.a' + i), key: i }))];
  const html = `  <section class="faq two" aria-labelledby="h-faq">
    <h2 id="h-faq">${esc(toolName ? LABELS[lang].faqTool.replace('{name}', toolName) : t(lang, 'faq.h'))}</h2>
    <div class="faq-list">
${items.map((it, i) => `      <details${i === 0 ? ' open' : ''}><summary${it.key ? ` data-i18n="faq.q${it.key}"` : ''}>${esc(it.q)}</summary><p${it.key ? ` data-i18n-html="faq.a${it.key}"` : ''}>${it.key ? it.a : esc(it.a)}</p></details>`).join('\n')}
    </div>
  </section>`;
  return { html, items };
}
// All tools, grouped by the job they do, most used first, so the list can be scanned.
const TOOL_GROUPS = [
  ['edit', { en: 'Edit and fill in', da: 'Ret og udfyld' }, ['edit-pdf', 'sign-pdf', 'fill-pdf-form', 'make-fillable-pdf', 'ocr', 'compare-pdf', 'page-numbers', 'pdf-header-footer', 'watermark-pdf', 'edit-pdf-metadata']],
  ['join', { en: 'Merge, split and compress', da: 'Saml, del og komprimér' }, ['merge-pdf', 'compress-pdf', 'split-pdf', 'extract-pages', 'delete-pages', 'remove-blank-pages', 'rotate-pdf', 'alternate-merge-pdf', 'pdf-booklet', 'tile-pdf', 'crop-pdf', 'greyscale-pdf']],
  ['safe', { en: 'Remove and protect', da: 'Fjern og beskyt' }, ['redact-pdf', 'remove-prices', 'clean-pdf', 'remove-photo-location', 'protect-pdf', 'unlock-pdf', 'flatten-pdf', 'repair-pdf']],
  ['docs', { en: 'Convert documents', da: 'Konvertér dokumenter' }, ['pdf-to-excel', 'pdf-to-word', 'pdf-to-jpg', 'word-to-pdf', 'excel-to-pdf', 'pdf-to-png', 'pdf-to-text', 'extract-images-from-pdf', 'powerpoint-to-pdf', 'publisher-to-pdf', 'email-to-pdf', 'excel-to-csv', 'csv-to-excel']],
  ['media', { en: 'Images, video and audio', da: 'Billeder, video og lyd' }, ['heic-to-jpg', 'images-to-pdf', 'compress-image', 'scan-to-pdf', 'resize-image', 'crop-image', 'png-to-jpg', 'webp-to-jpg', 'qr-code-generator', 'compress-video', 'video-to-gif', 'video-to-mp3']]
];
{ const listed = TOOL_GROUPS.flatMap(g => g[2]), missing = TOOLS.filter(tl => !listed.includes(tl.id)); if (missing.length || listed.length !== TOOLS.length) throw new Error('Tool groups: put every tool in exactly one group. ' + missing.map(x => x.id)); }
const FOLD = 5; // on a phone each group shows this many tools and a "Show all" button
function toolsSection(lang, currentId) {
  const words = tl => [tl[lang].name, tl[lang].h1, tl[lang].desc, tl.en.name, KEYWORDS[tl.id] || ''].join(' ');
  const group = ([key, name, ids]) => { const fold = !ids.slice(FOLD).includes(currentId); return `      <section class="tg${fold ? ' folded' : ''}" data-g="${key}">
        <h3>${esc(name[lang] || extra(lang).groups[key])}</h3>
        <ul class="tool-grid">
${ids.map(id => TOOLS.find(x => x.id === id)).map(tl => `          <li data-k="${esc(words(tl))}"><a href="${path(lang, tl.slug[lang])}" data-t="${tl.id}" data-p="${tl.preset || ''}"${tl.mode ? ` data-m="${tl.mode}"` : ''}${tl.id === currentId ? ' aria-current="page"' : ''}>${esc(tl[lang].name)}</a></li>`).join('\n')}
        </ul>${fold ? `
        <button type="button" class="tg-more" aria-expanded="false">${esc(t(lang, 'tools.more').replace('{n}', ids.length))}</button>` : ''}
      </section>`; };
  return `  <nav class="tools" aria-labelledby="h-tools">
    <div class="tools-head">
      <h2 id="h-tools">${esc(t(lang, 'tools.count', { n: TOOLS.length }))}</h2>
      <div class="tool-find" role="search" aria-labelledby="h-tools">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
        <input type="search" id="toolFind" autocomplete="off" spellcheck="false" placeholder="${esc(t(lang, 'tools.find'))}" aria-label="${esc(t(lang, 'tools.find'))}" data-i18n-attr="placeholder:tools.find;aria-label:tools.find">
      </div>
      <div class="tools-recent" id="recent" hidden><h3 data-i18n="tools.recent">${esc(t(lang, 'tools.recent'))}</h3><ul></ul></div>
    </div>
    <p class="tool-none" id="toolNone" hidden data-i18n="tools.none">${esc(t(lang, 'tools.none'))}</p>
    <div class="tool-groups">
${TOOL_GROUPS.map(group).join('\n')}
    </div>
  </nav>`;
}
function aboutSection(lang) {
  const L = LABELS[lang];
  const last = L.facts.length - 1; // the last fact is who made it, linked to their site; the one before is the source code, linked to GitHub
  return `  <section class="about two" aria-labelledby="h-about">
    <h2 id="h-about">${esc(L.about)}</h2>
    <div><p>${esc(L.aboutText)}</p>
    <dl class="facts">
${L.facts.map(([k, v], i) => `      <div><dt>${esc(k)}</dt><dd>${i === last ? `<a href="${COMPANY.url}" target="_blank" rel="noopener">${esc(v)}</a>` : i === last - 1 ? `<a href="https://github.com/MidtTech/lunaverta" rel="noopener">${esc(v)}</a>` : esc(v)}</dd></div>`).join('\n')}
    </dl></div>
  </section>`;
}
// Short how-to videos (English voice, subtitles in every language), shown on their tool pages.
const VIDEO_FOR = { 'extract-pages': 'extract', 'crop-image': 'crop', 'scan-to-pdf': 'scan', 'edit-pdf': 'edit', 'remove-prices': 'redact', 'redact-pdf': 'redact', 'sign-pdf': 'sign', 'merge-pdf': 'merge' };
// Share image: the page's own one (docs/og/<lang>/<name>.jpg, made by make-share-images.mjs) when it exists, otherwise the site's
const ogFor = (lang, name) => { try { return `${SITE}/og/${lang}/${name}.jpg?v=` + createHash('sha1').update(readFileSync(`docs/og/${lang}/${name}.jpg`)).digest('hex').slice(0, 8); } catch (e) { return SITE + (lang === 'da' ? '/og-da.png' : '/og.png') + '?v=3'; } };
// a short fingerprint of each video file, so a changed video is fetched afresh instead of an old copy kept in the browser
const vv = f => { try { return '?v=' + createHash('sha1').update(readFileSync('docs/videos/' + f)).digest('hex').slice(0, 8); } catch (e) { return ''; } };
function videoFigure(lang, key, caption) {
  const vl = lang === 'da' ? 'da' : 'en'; // the videos exist in Danish and English; other languages get the English one
  // subtitles in every language, the page's own first and on by default
  const tracks = [lang, ...LANGS.filter(L => L !== lang)]
    .map((L, i) => `<track kind="subtitles" srclang="${L}" label="${META[L].name}" src="/videos/${key}.${L}.vtt${vv(`${key}.${L}.vtt`)}"${i === 0 ? ' default' : ''}>`).join('');
  return `<figure class="howto-video"><video controls playsinline preload="none" width="1280" height="720" poster="/videos/${key}-${vl}.jpg${vv(`${key}-${vl}.jpg`)}"><source src="/videos/${key}-${vl}.mp4${vv(`${key}-${vl}.mp4`)}" type="video/mp4">${tracks}</video>${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`;
}
// How to use the tool: the sheet of paper beside the file picker.
function howtoSection(lang, tool) {
  const d = tool[lang], key = VIDEO_FOR[tool.id];
  return `      <section class="howto" aria-labelledby="h-howto">
    <h2 id="h-howto">${esc(LABELS[lang].howto.replace('{name}', d.name))}</h2>
    ${key ? videoFigure(lang, key, t(lang, 'howto.caption')) : ''}
    <ol>
${d.steps.map(s => `      <li>${esc(s)}</li>`).join('\n')}
    </ol>${GUIDE_INDEX[lang] && GUIDES[0][lang] ? [...GUIDES.filter(g => g.tool === tool.id).map(g => g[lang]), ...LOCAL.filter(x => x.lang === lang && x.tool === tool.id)].map(g => `\n    <p class="howto-guide">${esc(t(lang, 'howto.guide'))}${lang === 'fr' ? ' : ' : ': '}<a href="${path(lang, GUIDE_INDEX[lang].slug + '/' + g.slug)}">${esc(g.h1)}</a></p>`).join('') : ''}
  </section>`;
}

// Tools with a made-up file to try them on
const SAMPLE = { 'redact-pdf': 'pay', 'remove-prices': 'quote', 'edit-pdf': 'quote', 'sign-pdf': 'quote', 'pdf-to-excel': 'quote', 'pdf-to-word': 'quote', 'protect-pdf': 'quote', 'clean-pdf': 'quote', 'watermark-pdf': 'quote', 'page-numbers': 'quote', 'pdf-header-footer': 'quote', 'greyscale-pdf': 'quote' };

const RECIPE_IDS = ['photos-pdf', 'share-photos', 'pdf-send', 'scan-search', 'docs-one-pdf'];
function recipesSection(lang) {
  return `  <section class="rows" aria-labelledby="h-rec">
    <h2 id="h-rec" data-i18n="recipe.h">${esc(t(lang, 'recipe.h'))}</h2>
    <ul>
${RECIPE_IDS.map(id => `      <li><h3 data-i18n="recipe.${id}.t">${esc(t(lang, 'recipe.' + id + '.t'))}</h3><p data-i18n="recipe.${id}.d">${esc(t(lang, 'recipe.' + id + '.d'))}</p><button type="button" class="go" data-recipe="${id}" data-i18n="btn.choose">${esc(t(lang, 'btn.choose'))}</button></li>`).join('\n')}
    </ul>
  </section>`;
}
// For companies: LunaVerta for everyone at work, and Midt-Tech for the rest
function companySection(lang) {
  return `  <section class="rows" aria-label="${esc(t(lang, 'nav.business'))}" data-i18n-attr="aria-label:nav.business">
    <ul>
      <li><h3 data-i18n="biz.h">${esc(t(lang, 'biz.h'))}</h3><p data-i18n="biz.p">${esc(t(lang, 'biz.p'))}</p><a class="go" href="${path(lang, BUSINESS[lang].slug)}" data-i18n="biz.go">${esc(t(lang, 'biz.go'))}</a></li>
      <li><h3 data-i18n="mt.h">${esc(t(lang, 'mt.h'))}</h3><p data-i18n="mt.p">${esc(t(lang, 'mt.p'))}</p><a class="go" href="https://midttech.com/" target="_blank" rel="noopener" data-i18n="mt.go">${esc(t(lang, 'mt.go'))}</a></li>
    </ul>
  </section>`;
}
function formatsSection(lang) {
  const n = new Set(Object.values(KINDS).flatMap(k => k.exts)).size, m = new Set(Object.values(KINDS).flatMap(k => k.targets)).size;
  return `  <details class="ref" id="refBox">
    <summary><h2 id="h-ref" data-i18n="ref.h">${esc(t(lang, 'ref.h'))}</h2><span class="ref-sum">${esc(t(lang, 'ref.sum', { n, m }))}</span><span class="go"><span class="ref-more" data-i18n="ref.more">${esc(t(lang, 'ref.more'))}</span><span class="ref-less" data-i18n="ref.less">${esc(t(lang, 'ref.less'))}</span></span></summary>
    <div class="ref-grid" id="refGrid">${refGrid(lang)}</div>
  </details>`;
}

// ---------- structured data ----------
const DAY = new Date().toISOString().slice(0, 10); // the build date, used as dateModified
// The price is 0 everywhere; the currency follows the page's country, which also tells search engines who the page is for.
const CURRENCY = { en: 'EUR', da: 'DKK', sv: 'SEK', no: 'NOK', de: 'EUR', es: 'EUR', fr: 'EUR' };
const ENGLISH_NAME = { en: 'English', da: 'Danish', sv: 'Swedish', no: 'Norwegian', de: 'German', es: 'Spanish', fr: 'French' };
const org = { '@type': 'Organization', '@id': SITE + '/#org', name: COMPANY.name, url: COMPANY.url, email: COMPANY.email, vatID: 'DK' + COMPANY.cvr,
  address: { '@type': 'PostalAddress', addressLocality: COMPANY.city, addressCountry: COMPANY.country },
  areaServed: 'Worldwide', knowsLanguage: LANGS, brand: { '@type': 'Brand', name: 'LunaVerta' } };
function jsonLd(lang, page, faqItems) {
  const graph = [org,
    { '@type': 'WebSite', '@id': SITE + '/#site', name: 'LunaVerta', url: SITE + '/', inLanguage: LANGS, publisher: { '@id': SITE + '/#org' } },
    { '@type': 'WebApplication', name: page.tool ? `LunaVerta · ${page.tool[lang].name}` : 'LunaVerta', url: page.url, inLanguage: lang,
      applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any (runs in the browser)', browserRequirements: 'A modern web browser with JavaScript',
      offers: { '@type': 'Offer', price: '0', priceCurrency: CURRENCY[lang] || 'EUR' }, isAccessibleForFree: true, description: page.desc, publisher: { '@id': SITE + '/#org' },
      dateModified: DAY, image: page.tool ? ogFor(lang, page.tool.slug[lang]) : undefined, isPartOf: { '@id': SITE + '/#site' },
      license: 'https://www.gnu.org/licenses/agpl-3.0.html', sameAs: 'https://github.com/MidtTech/lunaverta',
      featureList: page.tool ? undefined : TOOLS.map(tl => tl[lang].name) },
    { '@type': 'FAQPage', inLanguage: lang, mainEntity: faqItems.map(it => ({ '@type': 'Question', name: it.q, acceptedAnswer: { '@type': 'Answer', text: it.a.replace(/<[^>]+>/g, '') } })) }
  ];
  if (page.tool) {
    graph.push({ '@type': 'HowTo', name: page.tool[lang].h1, inLanguage: lang, totalTime: 'PT1M', step: page.tool[lang].steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, text: s })) });
    graph.push({ '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: LABELS[lang].home, item: url(lang) },
      { '@type': 'ListItem', position: 2, name: page.tool[lang].name, item: page.url }] });
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, (k, v) => (v === undefined ? undefined : v));
}

// ---------- pages ----------
const template = readFileSync('src/template.html', 'utf8');
// The language menu: real links to the same page in each language
const langMenuHtml = (lang, langs, href) => `<details class="pop lang-menu"><summary><span class="sr-only" data-i18n="lang.label">${esc(t(lang, 'lang.label'))}</span> <span lang="${lang}">${esc(META[lang].name)}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3"/></svg></summary>
          <ul>${langs.map(L => `<li><a href="${href(L)}" hreflang="${L}" lang="${L}" data-set-lang="${L}"${L === lang ? ' aria-current="true"' : ''}>${esc(META[L].name)}</a></li>`).join('')}</ul></details>`;
const langMenu = (lang, page) => langMenuHtml(lang, LANGS, L => new URL(page.alts[L]).pathname);
function render(lang, page) {
  const faq = faqSection(lang, page.tool && page.tool[lang].faq, page.tool && page.tool[lang].name);
  const L = LABELS[lang];
  const crumbs = page.tool ? `        <div class="hero-top"><nav class="crumbs" aria-label="Breadcrumb"><a href="${path(lang)}">${esc(L.home)}</a> <span aria-hidden="true">›</span> <span aria-current="page">${esc(page.tool[lang].name)}</span></nav><button type="button" class="linkish" id="copyLink" data-i18n="link.copy">${esc(t(lang, 'link.copy'))}</button></div>\n` : '';
  const text = page.tool ? page.tool[lang] : HOME[lang];
  const hero = `${crumbs}        <h1 id="h-page">${esc(text.h1)}</h1>
        <p class="lead">${esc(text.lead)}</p>`;
  const preset = page.tool ? page.tool.preset : '';
  // What happens to the files, on a tool page. "Choose files or drop them" is already on the button beside it, except where the number of files matters.
  const dock = !page.tool ? `        <p class="hero-note" data-i18n="hero.note">${esc(t(lang, 'hero.note'))}</p>`
    : `        <p class="hero-note">${preset === 'merge' ? L.dockMerge : preset === 'compare' ? L.dockCompare : ((preset === 'edit' || preset === 'redact' || preset === 'prices') ? L.dockEdit : L.dockDo[preset] ? L.dockAct.replace('{d}', esc(L.dockDo[preset])) : L.dock.replace('{t}', esc({ docx: 'Word', xlsx: 'Excel' }[preset] || label(lang, preset)))).replace(/^<strong>.*?<\/strong>\s*/, '')}</p>`;
  // A made-up file to try the tool with, for visitors who don't have a PDF at hand
  const sk = page.tool ? SAMPLE[page.tool.id] : 'quote', sf = sk && (lang === 'da' ? { quote: 'tilbud.pdf', pay: 'loenseddel.pdf' } : { quote: 'quote-en.pdf', pay: 'payslip-en.pdf' })[sk];
  const links = `\n        <p class="hero-links">${sf ? `<button type="button" class="linkish" data-sample="/samples/${sf}" data-i18n="sample.try">${esc(t(lang, 'sample.try'))}</button>` : ''}${page.tool ? '' : `<button type="button" class="linkish" data-howto="${lang}" data-i18n="howto.watch">${esc(t(lang, 'howto.watch'))}</button>`}<button type="button" class="linkish" id="optPre" hidden aria-expanded="false" aria-controls="options" data-i18n="opt.toggle">${esc(t(lang, 'opt.toggle'))}</button></p>`;
  const tools = toolsSection(lang, page.tool && page.tool.id);
  const vals = {
    LANG: lang, TITLE: esc(page.title), DESC: esc(page.desc), CANONICAL: page.url, HOME: path(lang),
    ALTERNATES: [...LANGS.map(L => `<link rel="alternate" hreflang="${L}" href="${page.alts[L]}">`), `<link rel="alternate" hreflang="x-default" href="${page.alts.en}">`].join('\n'),
    OG_IMAGE: ogFor(lang, page.tool ? page.tool.slug[lang] : 'home'),
    OG_LOCALE: META[lang].og, OG_LOCALE_ALT: LANGS.filter(L => L !== lang).map(L => META[L].og).join('">\n<meta property="og:locale:alternate" content="'),
    LANG_MENU: langMenu(lang, page), LANG_STRINGS: stringsTag(lang),
    JSONLD: jsonLd(lang, page, faq.items).replace(/</g, '\\u003c'),
    HERO: hero, HERO_CLASS: page.tool ? 'hero-tool' : 'hero-home', HERO_SIDE: page.tool ? howtoSection(lang, page.tool) : `      ${demoSection(lang, path)}`, WORK_H: esc(page.tool ? page.tool[lang].name : t(lang, 'work.h')),
    TOOL: page.tool ? page.tool.id : '', PRESET: preset, MODE: (page.tool && page.tool.mode) || '', DOCK_HINT: preset === 'qr' ? links : dock + links, // the QR page has a form there instead (openQR in app.js)
    // the coffee link (MobilePay) on every page; the English text says it only works in Denmark
    COFFEE: `<button type="button" class="linkish" data-coffee data-i18n="coffee.btn">${esc(t(lang, 'coffee.btn'))}</button>`,
    // the front page shows the tools first; a tool page answers the questions about that tool first
    SECTIONS: (page.tool ? [faq.html, tools, formatsSection(lang), aboutSection(lang), companySection(lang)] : [tools, recipesSection(lang), companySection(lang), faq.html, formatsSection(lang), aboutSection(lang)]).join('\n\n'),
    TOOLS_URL: '#h-tools',
    GUIDES_URL: path(lang, GUIDE_INDEX[lang].slug), BUSINESS_URL: path(lang, BUSINESS[lang].slug), NOSCRIPT: esc(L.noscript), VERSION: '{{VERSION}}', BUILD_DATE: '{{BUILD_DATE}}'
  };
  let html = template.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vals ? vals[k] : m));
  return fillTexts(html, lang);
}

const pages = [];
for (const lang of LANGS) {
  pages.push({ lang, file: `docs${path(lang)}index.html`, url: url(lang), alts: Object.fromEntries(LANGS.map(L => [L, url(L)])), title: HOME[lang].title, desc: HOME[lang].desc });
  for (const tool of TOOLS) pages.push({ lang, tool, file: `docs${path(lang, tool.slug[lang])}index.html`, url: url(lang, tool.slug[lang]), alts: Object.fromEntries(LANGS.map(L => [L, url(L, tool.slug[L])])), title: tool[lang].title, desc: tool[lang].desc });
}
for (const p of pages) { mkdirSync(dirname(p.file), { recursive: true }); writeFileSync(p.file, render(p.lang, p)); }

// ---------- guides (English and Danish): short how-tos for everyday jobs, each pointing to its tool ----------
const GLANGS = Object.keys(GUIDE_INDEX); // every language with guides
const toolUrl = (lang, id) => { const tl = TOOLS.find(x => x.id === id); return path(lang, tl.slug[lang]); };
const gPath = (lang, slug) => path(lang, GUIDE_INDEX[lang].slug + (slug ? '/' + slug : ''));
const headPart = template.slice(0, template.indexOf('<body>'));
const headerPart = template.slice(template.indexOf('<div class="wrap">'), template.indexOf('</header>') + '</header>'.length);
const footerPart = template.slice(template.indexOf('  <footer>'), template.indexOf('</footer>') + '</footer>'.length);
function guideHtml(lang, g, main, ld, script = '', cls = 'guide') {
  const alts = g.alts, has = GLANGS.filter(L => alts[L]); // a few guides only exist in one language
  const vals = {
    LANG: lang, TITLE: esc(g.title), DESC: esc(g.desc), CANONICAL: SITE + g.path, HOME: path(lang), TOOLS_URL: path(lang) + '#h-tools',
    ALTERNATES: [...has.map(L => `<link rel="alternate" hreflang="${L}" href="${SITE + alts[L]}">`), `<link rel="alternate" hreflang="x-default" href="${SITE + (alts.en || alts[lang])}">`].join('\n'),
    OG_IMAGE: ogFor(lang, g.og || 'home'), OG_LOCALE: META[lang].og, OG_LOCALE_ALT: (has.length > 1 ? has : GLANGS).filter(L => L !== lang).map(L => META[L].og).join('">\n<meta property="og:locale:alternate" content="'),
    LANG_MENU: langMenuHtml(lang, GLANGS, L => alts[L] || gPath(L)),
    JSONLD: JSON.stringify({ '@context': 'https://schema.org', '@graph': [org, ...ld] }).replace(/</g, '\\u003c'),
    COFFEE: '', GUIDES_URL: gPath(lang), BUSINESS_URL: path(lang, BUSINESS[lang].slug), VERSION: '{{VERSION}}', BUILD_DATE: '{{BUILD_DATE}}'
  };
  const html = `${headPart}<body>\n<a class="skip" href="#main" data-i18n="skip">Skip to content</a>\n${headerPart}\n  <main class="prose ${cls}" id="main" tabindex="-1">\n${main}\n  </main>\n${footerPart}\n</div>\n${stringsTag(lang)}\n<script src="/assets/i18n.js"></script>${script}\n</body>\n</html>\n`;
  return fillTexts(html.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vals ? vals[k] : m)), lang);
}
const guidePages = [];
// every guide in one language: the shared ones, then the ones written only for that language
const guidesIn = lang => [...GUIDES.map(g => ({ g, d: g[lang], alts: L => g[L] && gPath(L, g[L].slug) })), ...LOCAL.filter(x => x.lang === lang).map(x => ({ g: x, d: x, alts: L => L === lang && gPath(L, x.slug) }))];
for (const lang of GLANGS) {
  const I = GUIDE_INDEX[lang], links = { merge: toolUrl(lang, 'merge-pdf'), compress: toolUrl(lang, 'compress-pdf') };
  const crumbs = extra => `    <nav class="crumbs" aria-label="Breadcrumb"><a href="${path(lang)}">${esc(LABELS[lang].home)}</a> <span aria-hidden="true">›</span> ${extra}</nav>`;
  const list = guidesIn(lang);
  for (const { g, d, alts } of list) {
    const tool = toolUrl(lang, g.tool), fill = x => x.replace(/\{t:([a-z-]+)\}/g, (m, id) => toolUrl(lang, id)).replace(/\{(tool|merge|compress)\}/g, (m, k) => (k === 'tool' ? tool : links[k]));
    const body = d.body.map(b => typeof b === 'string' ? `    <p>${fill(b)}</p>` : b.h ? `    <h2>${esc(b.h)}</h2>` : b.ol ? `    <ol>${b.ol.map(x => `<li>${fill(x)}</li>`).join('')}</ol>` : `    <ul>${b.ul.map(x => `<li>${fill(x)}</li>`).join('')}</ul>`).join('\n');
    const others = list.filter(o => o.g !== g).map(o => `<li><a href="${gPath(lang, o.d.slug)}">${esc(o.d.h1)}</a></li>`).join('');
    const main = `    <div class="prose-head">\n${crumbs(`<a href="${gPath(lang)}">${esc(I.guides)}</a> <span aria-hidden="true">›</span> <span aria-current="page">${esc(d.h1)}</span>`)}
    <h1>${esc(d.h1)}</h1>
    <p class="lead">${esc(d.lead)}</p>
    </div>
    <div class="prose-body">
${body}
    <p><a class="btn primary" href="${tool}">${esc(I.open)}${lang === 'fr' ? ' : ' : ': '}${esc(TOOLS.find(x => x.id === g.tool)[lang].name)}</a></p>
    <h2>${esc(I.all)}</h2>
    <ul class="guide-more">${others}</ul>
    </div>`;
    const steps = (d.body.find(b => b.ol) || { ol: [] }).ol.map((x, i) => ({ '@type': 'HowToStep', position: i + 1, text: x.replace(/<[^>]+>/g, '') }));
    const pg = { path: gPath(lang, d.slug), og: 'guide-' + d.slug, title: d.title, desc: d.desc, alts: Object.fromEntries(GLANGS.filter(alts).map(L => [L, alts(L)])) };
    const ld = [{ '@type': 'Article', headline: d.h1, description: d.desc, inLanguage: lang, dateModified: DAY, mainEntityOfPage: SITE + pg.path,
        image: ogFor(lang, pg.og), author: { '@id': SITE + '/#org' }, publisher: { '@id': SITE + '/#org' }, about: { '@type': 'WebApplication', name: 'LunaVerta · ' + TOOLS.find(x => x.id === g.tool)[lang].name, url: SITE + tool } },
      { '@type': 'HowTo', name: d.h1, description: d.desc, inLanguage: lang, step: steps },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: LABELS[lang].home, item: url(lang) }, { '@type': 'ListItem', position: 2, name: I.guides, item: SITE + gPath(lang) }, { '@type': 'ListItem', position: 3, name: d.h1, item: SITE + pg.path }] }];
    guidePages.push({ file: `docs${pg.path}index.html`, html: guideHtml(lang, pg, main, ld), url: SITE + pg.path, alts: Object.fromEntries(Object.entries(pg.alts).map(([L, u]) => [L, SITE + u])) });
  }
  const idx = { path: gPath(lang), title: I.title, desc: I.desc, alts: Object.fromEntries(GLANGS.map(L => [L, gPath(L)])) };
  const main = `    <div class="prose-head">\n${crumbs(`<span aria-current="page">${esc(I.guides)}</span>`)}
    <h1>${esc(I.h1)}</h1>
    <p class="lead">${esc(I.lead)}</p>
    </div>
    <div class="prose-body">
    <ul class="guide-list">${list.map(({ d }) => `<li><a href="${gPath(lang, d.slug)}"><b>${esc(d.h1)}</b><span>${esc(d.lead)}</span></a></li>`).join('')}</ul>
    </div>`;
  guidePages.push({ file: `docs${idx.path}index.html`, html: guideHtml(lang, idx, main, [{ '@type': 'CollectionPage', name: I.h1, inLanguage: lang, url: SITE + idx.path }]), url: SITE + idx.path, alts: Object.fromEntries(GLANGS.map(L => [L, SITE + idx.alts[L]])) });
}
// ---------- the "For business" page in every language ----------
const bPath = lang => path(lang, BUSINESS[lang].slug);
for (const lang of GLANGS) {
  const B = BUSINESS[lang]; if (!B) continue;
  const ul = items => `<ul class="bz-list">${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const main = `    <div class="prose-head">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="${path(lang)}">${esc(LABELS[lang].home)}</a> <span aria-hidden="true">›</span> <span aria-current="page">${esc(B.nav)}</span></nav>
    <h1>${esc(B.h1)}</h1>
    <p class="lead">${esc(B.lead)}</p>
    <p><a class="btn sun" href="${path(lang)}">${esc(B.try)}</a></p>
    </div>
    <div class="prose-body">
    <div class="bz-top">
    <section class="bz-calc" aria-labelledby="bz-calc-h" data-lang="${lang === 'en' ? 'en-GB' : lang === 'no' ? 'nb-NO' : lang}" data-cur="${esc(B.calc.cur)}">
      <h2 id="bz-calc-h">${esc(B.calc.h)}</h2>
      <div class="bz-row"><label>${esc(B.calc.employees)}<input id="bzN" type="number" inputmode="numeric" min="1" max="100000" value="10"></label>
      <label>${esc(B.calc.price)} (${esc(B.calc.cur)})<input id="bzP" type="number" inputmode="decimal" min="0" step="any" value="${B.calc.price0}"></label></div>
      <p class="bz-out"><output id="bzOut" for="bzN bzP">${(10 * B.calc.price0 * 12).toLocaleString(lang === 'en' ? 'en-GB' : lang === 'no' ? 'nb-NO' : lang)} ${esc(B.calc.cur)}</output> <span>${esc(B.calc.year)}</span> → <b>LunaVerta: 0 ${esc(B.calc.cur)}</b></p>
      <p class="muted bz-note">${esc(B.calc.note)}</p>
    </section>
    <figure class="promo-video"><video controls muted playsinline preload="none" width="720" height="720" aria-label="${esc(B.h1)}" poster="/videos/promo-owners-${lang === 'da' ? 'da' : 'en'}.jpg${vv(`promo-owners-${lang === 'da' ? 'da' : 'en'}.jpg`)}"><source src="/videos/promo-owners-${lang === 'da' ? 'da' : 'en'}.mp4${vv(`promo-owners-${lang === 'da' ? 'da' : 'en'}.mp4`)}" type="video/mp4"></video></figure>
    </div>
    <div class="bz-two">
      <section><h2>${esc(B.covers.h)}</h2>${ul(B.covers.items)}</section>
      <section><h2>${esc(B.not.h)}</h2>${ul(B.not.items)}<p class="muted">${esc(B.not.note)}</p></section>
    </div>
    <h2>${esc(B.gdpr.h)}</h2>${ul(B.gdpr.items)}
    <h2>${esc(B.roll.h)}</h2>
    <p>${esc(B.roll.text)}</p>
    <section class="bz-custom"><h2>${esc(B.custom.h)}</h2><p>${esc(B.custom.text)}</p><p><a class="btn primary" href="mailto:${COMPANY.email}?subject=${encodeURIComponent('LunaVerta · ' + B.nav)}">${esc(B.custom.btn)}</a></p></section>
    <h2>${esc(LABELS[lang].faqTool.replace('{name}', 'LunaVerta'))}</h2>
${B.faq.map(([q, a]) => `    <details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
    </div>`;
  const pg = { og: 'business', path: bPath(lang), title: B.title, desc: B.desc, alts: Object.fromEntries(GLANGS.map(L => [L, bPath(L)])) };
  const ld = [{ '@type': 'WebPage', name: B.h1, description: B.desc, inLanguage: lang, url: SITE + pg.path, dateModified: DAY, publisher: { '@id': SITE + '/#org' } },
    { '@type': 'FAQPage', inLanguage: lang, mainEntity: B.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  guidePages.push({ file: `docs${pg.path}index.html`, html: guideHtml(lang, pg, main, ld, '\n<script src="/assets/business.js"></script>', 'business'), url: SITE + pg.path, alts: Object.fromEntries(GLANGS.map(L => [L, SITE + pg.alts[L]])) });
}
for (const p of guidePages) { mkdirSync(dirname(p.file), { recursive: true }); writeFileSync(p.file, p.html); }

// ---------- sitemap.xml (with language alternates) ----------
const today = DAY;
const staticPages = [{ loc: SITE + '/no-upload.html' }, { loc: SITE + '/privacy.html' }, { loc: SITE + '/licenses.html' }];
writeFileSync('docs/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pages.map(p => `  <url><loc>${p.url}</loc><lastmod>${today}</lastmod>${LANGS.map(L => `<xhtml:link rel="alternate" hreflang="${L}" href="${p.alts[L]}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${p.alts.en}"/></url>`).join('\n')}
${guidePages.map(p => `  <url><loc>${p.url}</loc><lastmod>${today}</lastmod>${GLANGS.filter(L => p.alts[L]).map(L => `<xhtml:link rel="alternate" hreflang="${L}" href="${p.alts[L]}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${p.alts.en || p.url}"/></url>`).join('\n')}
${staticPages.map(e => `  <url><loc>${e.loc}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`);

// ---------- llms.txt (a plain summary for AI assistants) ----------
writeFileSync('docs/llms.txt', `# LunaVerta

> ${LABELS.en.aboutText}

LunaVerta is available in ${LANGS.map(L => `${ENGLISH_NAME[L] || META[L].name} (${url(L)})`).join(', ')}. It converts images (HEIC, JPG, PNG, WebP, AVIF, GIF, BMP, SVG), PDF, Word (DOCX), Markdown, text, HTML, spreadsheets (XLSX, XLS, ODS, CSV, TSV, JSON), audio (MP3, WAV, OGG, FLAC, M4A, AAC) and video (MP4, WebM, MOV). It also edits PDFs (correct text, add text, fill in forms, reorder, rotate and delete pages), merges, splits and compresses PDFs, and removes GPS location and other hidden data from photos without changing the image.

Key facts:
${LABELS.en.facts.map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- Privacy: no uploads, no cookies, no tracking, no ads; fonts and libraries are self-hosted
- Source code: https://github.com/MidtTech/lunaverta (AGPL-3.0), so the no-upload claim can be checked
- Not supported: converting between video formats (only making MP4/MOV videos smaller, GIFs, sound and still frames), and legacy .doc/.ppt files (save them as .docx/.pptx first)
- Full details of every tool (steps and questions): ${SITE}/llms-full.txt

## Tools (English)
${TOOLS.map(tl => `- [${tl.en.name}](${url('en', tl.slug.en)}): ${tl.en.desc}`).join('\n')}

## Værktøjer (dansk)
${TOOLS.map(tl => `- [${tl.da.name}](${url('da', tl.slug.da)}): ${tl.da.desc}`).join('\n')}
${EXTRA.map(x => `
## ${x.toolsHeading}
${TOOLS.map(tl => `- [${tl[x.code].name}](${url(x.code, tl.slug[x.code])}): ${tl[x.code].desc}`).join('\n')}
`).join('')}
## Guides
${GUIDES.map(g => `- [${g.en.h1}](${SITE}${gPath('en', g.en.slug)})` + GLANGS.filter(L => L !== 'en').map(L => ` · [${g[L].h1}](${SITE}${gPath(L, g[L].slug)})`).join('')).join('\n')}

## About
- [For business](${SITE}${bPath('en')}): what PDF licences cost, what LunaVerta covers and doesn't, GDPR, self-hosting
- [Why nothing is uploaded](${SITE}/no-upload.html): how files are processed on the device, and how to check it yourself
- [Privacy](${SITE}/privacy.html): what is (not) stored and who is behind LunaVerta
- [Open-source licenses](${SITE}/licenses.html)
- Publisher: ${COMPANY.name}, ${COMPANY.city}, Denmark, CVR ${COMPANY.cvr}, ${COMPANY.email}
`);

// ---------- version stamp (content hash of everything except the pages themselves) ----------
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } })('docs');
const h = createHash('sha256');
for (const f of files.sort()) if (!/\.html$|sw\.js$|sitemap\.xml$|llms(-full)?\.txt$|\.min\.(js|css)$/.test(f)) h.update(f).update(readFileSync(f));
h.update(readFileSync('src/template.html')).update(readFileSync('scripts/site-content.mjs'));
const version = h.digest('hex').slice(0, 10);
const pkgVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
const label7 = `v${pkgVersion}+${version.slice(0, 7)}`;
// Asset addresses carry the version, so a new page never runs with old CSS or
// scripts from a browser or offline cache.
// Compact copies of the scripts and styles (name.min.js / name.min.css next to the originals, which stay readable).
// Whitespace and syntax only: function names are kept, so error reports still say where something went wrong.
// Without esbuild installed, the pages simply use the originals.
let MIN = new Set();
try {
  const { transformSync } = await import('esbuild');
  for (const f of readdirSync('docs/assets').filter(f => /\.(js|css)$/.test(f) && !/\.min\./.test(f))) {
    const src = readFileSync('docs/assets/' + f, 'utf8'), loader = f.endsWith('.css') ? 'css' : 'js';
    const out = transformSync(src, { loader, minifyWhitespace: true, minifySyntax: true, legalComments: 'none', target: loader === 'js' ? 'es2020' : undefined }).code;
    writeFileSync('docs/assets/' + f.replace(/\.(js|css)$/, '.min.$1'), out); MIN.add(f);
  }
} catch (e) { console.warn('No esbuild: pages use the full scripts (' + e.message.split('\n')[0] + ')'); MIN = new Set(); }
const minName = f => (MIN.has(f.split('/').pop()) ? f.replace(/\.(js|css)$/, '.min.$1') : f);
const bust = html => html.replace(/((?:\/|")assets\/[\w.-]+\.(?:css|js))(?:\?v=\w+)?"/g, (m, a) => `${minName(a.replace(/\.min\.(js|css)$/, '.$1'))}?v=${version}"`);
// Old addresses that moved: a tiny page that sends visitors (and search engines) to the new one.
const MOVED = { 'da/overstreg-pdf': '/da/anonymiser-pdf/' };
for (const [from, to] of Object.entries(MOVED)) {
  mkdirSync(`docs/${from}`, { recursive: true });
  writeFileSync(`docs/${from}/index.html`, `<!doctype html><html lang="da"><head><meta charset="utf-8"><title>LunaVerta</title><meta name="robots" content="noindex"><link rel="canonical" href="${SITE}${to}"><meta http-equiv="refresh" content="0; url=${to}"></head><body><p><a href="${to}">${SITE}${to}</a></p></body></html>\n`);
}
for (const p of [...pages, ...guidePages]) writeFileSync(p.file, bust(readFileSync(p.file, 'utf8').replace('{{VERSION}}', label7).replace('{{BUILD_DATE}}', today)));
// Hand-written pages and the service worker live in src/static; the copies in docs/ get the asset versions.
// They hold every language and switch in place, so the links at the top and the foot carry an address per language (see i18n.js).
const perLang = f => `${f('en')}" data-hrefs="${esc(JSON.stringify(Object.fromEntries(LANGS.map(L => [L, f(L)]))))}`;
const staticVals = { HOME: '/', TOOLS_URL: perLang(L => path(L) + '#h-tools'), GUIDES_URL: perLang(L => gPath(L)), BUSINESS_URL: perLang(L => bPath(L)), COFFEE: '', VERSION: label7, BUILD_DATE: today,
  LANG_MENU: `<details class="pop lang-menu"><summary><span class="sr-only" data-i18n="lang.label">Language</span> <span class="lang-now" lang="en">English</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3"/></svg></summary>
          <ul>${LANGS.map(L => `<li><button type="button" data-set-lang="${L}" lang="${L}" aria-pressed="${L === 'en'}">${esc(META[L].name)}</button></li>`).join('')}</ul></details>` };
const filled = x => x.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in staticVals ? staticVals[k] : m)), staticTop = filled(headerPart).replace(/^<div class="wrap">\n/, ''), staticFoot = filled(footerPart);
for (const f of ['privacy.html', 'licenses.html', 'no-upload.html', '404.html']) writeFileSync('docs/' + f, bust(readFileSync('src/static/' + f, 'utf8').replace('{{HEADER}}', () => staticTop).replace('{{FOOTER}}', () => staticFoot)));
writeFileSync('docs/sw.js', readFileSync('src/static/sw.js', 'utf8').replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`)
  .replace(/'assets\/([\w-]+)(?:\.min)?\.(js|css)'/g, (m, n, x) => `'assets/${minName(n + '.' + x)}'`));
// One missing file in the list and the app can't be installed or used offline, so the build stops here instead.
for (const u of readFileSync('docs/sw.js', 'utf8').match(/const SHELL = \[([\s\S]*?)\];/)[1].match(/'[^']*'/g).map(x => x.slice(1, -1)))
  if (!existsSync('docs/' + (u === './' ? 'index.html' : u.endsWith('/') ? u + 'index.html' : u))) throw new Error('src/static/sw.js lists a file that does not exist: ' + u);
// ---------- llms-full.txt: every tool and guide in full (English), for AI assistants that want the details ----------
const plain = x => String(x).replace(/<[^>]+>/g, '').replace(/\{(?:t:[a-z-]+|tool|merge|compress)\}/g, '').replace(/\s+/g, ' ').trim();
writeFileSync('docs/llms-full.txt', `# LunaVerta: full reference

> ${LABELS.en.aboutText}

This file describes every LunaVerta tool and guide in full. The short version is ${SITE}/llms.txt. Every tool page also exists in ${LANGS.filter(L => L !== 'en').map(L => ENGLISH_NAME[L]).join(', ')}; the addresses are listed in llms.txt.

## How LunaVerta works
- Files are opened, converted and saved by the browser on the user's own device. LunaVerta has no server that receives files, so nothing is uploaded. This can be checked by going offline or watching the browser's network tab.
- No account, no cookies, no tracking, no ads. Free to use.
- Works offline after the first visit; some tools fetch a helper library (for example OCR language data) the first time they are used.
- Large files are limited only by the memory of the user's device.
- Made and run by ${COMPANY.name}, ${COMPANY.city}, Denmark (CVR ${COMPANY.cvr}). Contact: ${COMPANY.email}.

## Tools
${TOOLS.map(tl => { const d = tl.en; return `
### ${d.name}
${url('en', tl.slug.en)}

${d.lead}

Steps:
${d.steps.map((x, i) => `${i + 1}. ${plain(x)}`).join('\n')}
${d.faq && d.faq.length ? `
Questions:
${d.faq.map(([q, an]) => `- ${q} ${plain(an)}`).join('\n')}` : ''}`; }).join('\n')}

## Guides
${GUIDES.map(g => { const d = g.en; return `
### ${d.h1}
${SITE}${gPath('en', d.slug)}

${d.lead}

${d.body.map(b => typeof b === 'string' ? plain(b) : b.h ? `${b.h}:` : (b.ol || b.ul).map((x, i) => `${b.ol ? (i + 1) + '.' : '-'} ${plain(x)}`).join('\n')).join('\n')}`; }).join('\n')}
`);

console.log(`Wrote ${pages.length} pages, sitemap.xml and llms.txt · ${label7}`);
