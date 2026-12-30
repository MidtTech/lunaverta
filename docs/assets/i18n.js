// LunaVerta language handling. Most pages are written in one language at build
// time (data-page-lang on <html>), with the other language at its own address;
// the switch goes there. Pages without a fixed language (privacy, licences)
// swap their texts in place.
(() => {
'use strict';
// Always use the secure address: a visit over plain http:// is sent on to https://.
if (location.protocol === 'http:' && /(^|\.)lunaverta\.com$/.test(location.hostname)) location.replace('https://' + location.host + location.pathname + location.search + location.hash);
const STR = window.LV_STR || {};

const KEY = 'lunaverta-lang';
// Every language the site has pages in. A page loads the texts of its own language only (strings.js is English,
// strings-<code>.js the others); the pages that change language in place (privacy, licences) load them all.
const SUPPORTED = ['en', 'da', 'sv', 'no', 'de', 'es', 'fr'];
const browserLang = l => (/^(nb|nn|no)\b/i.test(l) ? 'no' : l.slice(0, 2).toLowerCase());
function detect() {
  try { const saved = localStorage.getItem(KEY); if (saved && SUPPORTED.includes(saved)) return saved; } catch (e) {}
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
  for (const l of langs) { const c = browserLang(l); if (SUPPORTED.includes(c)) return c; }
  return 'en';
}
const pageLang = STR[document.documentElement.dataset.pageLang] ? document.documentElement.dataset.pageLang : null;
// The texts of a language this page does not hold: its file (strings-<code>.js) is fetched from beside this page's own.
const texts = l => STR[l] ? Promise.resolve(true) : new Promise(done => {
  const own = document.querySelector('script[src*="assets/strings"]'), s = document.createElement('script');
  if (!own) return done(false);
  s.src = own.src.replace(/strings(-[a-z]{2})?((?:\.min)?\.js)/, `strings${l === 'en' ? '' : '-' + l}$2`);
  s.onload = () => done(!!STR[l]); s.onerror = () => done(false); setTimeout(() => done(!!STR[l]), 1500);
  document.head.appendChild(s);
});
// The other language's address, on whatever host this page is served from.
const altUrl = l => { const a = document.querySelector(`link[rel="alternate"][hreflang="${l}"]`); return a ? new URL(a.href).pathname : null; };
// Pages without a fixed language (privacy, licences) only have English and Danish texts.
let lang = pageLang || (STR[detect()] ? detect() : 'en');
// A Danish (Swedish, Norwegian, German) browser arriving at an English page goes
// to its own language, unless the visitor has chosen a language. Never the other
// way round: search engines read pages with English settings and must see them all.
if (pageLang === 'en') {
  let saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {}
  const want = detect(), jump = !saved && want !== 'en' && altUrl(want) && !navigator.webdriver;
  // The installed app opens "/" (English). If Windows handed it a file ("Open with LunaVerta"),
  // going to /da/ would lose that file, so the app stays and shows its texts in the visitor's
  // language in place. The file is kept for app.js in window.LV_LAUNCH. Without a file, a visitor
  // who has not chosen a language goes on to their language's page as usual.
  const appWindow = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)').matches;
  if (appWindow && 'launchQueue' in window && want !== 'en') {
    let decided = false;
    const go = () => { if (!decided) { decided = true; if (jump) location.replace(altUrl(want)); } };
    window.LV_LAUNCH = { params: null };
    launchQueue.setConsumer(p => {
      if (p && p.files && p.files.length) {
        decided = true;
        // this page holds English only: the visitor's language is fetched first (it waits a second and a half at most)
        texts(want).then(ok => {
          if (ok) { lang = want; const now = () => { apply(); document.dispatchEvent(new CustomEvent('lv-lang', { detail: want })); }; document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', now) : now(); }
          window.LV_LAUNCH.params = p;
          document.dispatchEvent(new CustomEvent('lv-launch', { detail: p }));
        });
      } else go();
    });
    setTimeout(go, 400); // a plain start of the app (no file)
  } else if (jump) location.replace(altUrl(want));
}

// A text in the page's language. English, where the page holds it too, fills in for a text that is missing.
function t(key, vars) {
  const en = STR.en || {}, d = STR[lang] || en;
  let s;
  if (vars && typeof vars.n === 'number') s = d[key + (vars.n === 1 ? '.one' : '.other')] ?? en[key + (vars.n === 1 ? '.one' : '.other')];
  if (s === undefined) s = d[key] ?? en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s;
}

// Static texts: data-i18n (text), data-i18n-html (trusted markup from above),
// data-i18n-attr="attr:key;attr:key". Blocks with data-lang show for one language.
function apply(root = document) {
  document.documentElement.lang = lang;
  const has = k => k in (STR[lang] || {}) || k in (STR.en || {});
  const tx = k => (has(k) ? t(k) : null);
  // A missing text keeps what the page already says rather than showing its key.
  root.querySelectorAll('[data-i18n]').forEach(el => { const s = tx(el.dataset.i18n); if (s !== null) el.textContent = s; });
  root.querySelectorAll('[data-i18n-html]').forEach(el => { const s = tx(el.dataset.i18nHtml); if (s !== null) el.innerHTML = s; });
  root.querySelectorAll('[data-i18n-attr]').forEach(el => el.dataset.i18nAttr.split(';').forEach(pair => { const [a, k] = pair.split(':'); const s = a && k && tx(k.trim()); if (s) el.setAttribute(a.trim(), s); }));
  root.querySelectorAll('[data-lang]').forEach(el => { el.hidden = el.dataset.lang !== lang; });
  // pages without a fixed language (privacy, licences): links to the front page go to this language's front page
  if (!pageLang) root.querySelectorAll('a[href="/"], a[data-home]').forEach(a => { a.dataset.home = '1'; a.setAttribute('href', lang === 'en' ? '/' : `/${lang}/`); });
  root.querySelectorAll('[data-hrefs]').forEach(a => { const h = JSON.parse(a.dataset.hrefs); a.setAttribute('href', h[lang] || h.en); });
  root.querySelectorAll('button[data-set-lang]').forEach(b => {
    const on = b.dataset.setLang === lang; b.setAttribute('aria-pressed', String(on));
    if (on) document.querySelectorAll('.lang-now').forEach(n => { n.textContent = b.textContent; n.lang = lang; });
  });
  const title = document.querySelector('[data-i18n-title]');
  if (title) document.title = title.dataset.i18nTitle === 'title' ? t('title') : t(title.dataset.i18nTitle) + ' · LunaVerta';
}
function setLang(l) {
  if (!SUPPORTED.includes(l)) return;
  try { localStorage.setItem(KEY, l); } catch (e) {}
  if (pageLang) { const u = altUrl(l); if (u && l !== pageLang) location.href = u; return; }
  if (l === lang || !STR[l]) return;
  lang = l;
  apply();
  document.dispatchEvent(new CustomEvent('lv-lang', { detail: l }));
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-set-lang]');
  if (b && b.tagName === 'A') { try { localStorage.setItem(KEY, b.dataset.setLang); } catch (x) {} return; } // a link in the language menu: remember, then follow it
  if (b) { setLang(b.dataset.setLang); const d = b.closest('details'); if (d) d.open = false; }
  // the small menus at the top (languages, Premium) close when you click outside them
  document.querySelectorAll('details.pop[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
  // on a phone the whole menu sits behind one button
  const m = e.target.closest('.menu-btn'), nav = document.getElementById('topNav');
  if (m) menu(!nav.classList.contains('open')); else if (nav && nav.classList.contains('open') && (!nav.contains(e.target) || e.target.closest('a'))) menu(false);
});
function menu(open) {
  const nav = document.getElementById('topNav'), btn = document.querySelector('.menu-btn'); if (!nav || !btn) return;
  nav.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open));
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const d = document.querySelector('details.pop[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); return; }
  const btn = document.querySelector('.menu-btn[aria-expanded="true"]'); if (btn) { menu(false); btn.focus(); }
});
// "Report a problem": a ready-made e-mail with the page and browser, nothing else
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-report]'); if (!a) return;
  const v = (document.getElementById('buildVer') || {}).title || '';
  const body = t('report.body').replace('{url}', location.href.split('#')[0]).replace('{ua}', navigator.userAgent).replace('{v}', v);
  a.href = 'mailto:lee@midttech.com?subject=' + encodeURIComponent(t('report.subject')) + '&body=' + encodeURIComponent(body);
});
// "Tell me when Premium is ready": a ready-made e-mail in the page's language. The page itself sends nothing.
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-notify]'); if (!a) return;
  a.href = 'mailto:lee@midttech.com?subject=' + encodeURIComponent(t('premium.mailSubject')) + '&body=' + encodeURIComponent(t('premium.mailBody'));
});
window.LV = { t, apply, setLang, get lang() { return lang; } };
const start = () => apply();
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
