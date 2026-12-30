// LunaVerta PDF editor: organise pages, add text and fill in forms, all in the
// browser. Opened from the converter with one or more PDFs; the first PDF's
// form fields can be filled in, and the result is saved as a new PDF.
(() => {
'use strict';
const app = () => window.LVApp;
const T = (k, v) => app().T(k, v);
const esc = s => app().esc(s);
const $ = sel => document.querySelector(sel);
const ICON = {
  rotL: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v6h6M4.6 10A8 8 0 1 1 6 17.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  rotR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v6h-6M19.4 10A8 8 0 1 0 18 17.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  del: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  redo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

// ---------- state ----------
let S = null; // { docs:[{file, js}], pages:[{id, doc, index, rotate, deleted}], texts:[], values:{}, view, current, adding, dirty }
let uid = 0;

async function loadPdfJs(file) {
  await app().lib('pdfjs');
  try { return await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...app().PDF_OPTS }).promise; }
  catch (e) { throw new Error(T(e && e.name === 'PasswordException' ? 'err.pdf.locked' : 'err.pdf.read')); }
}
async function addDoc(file) {
  const js = await loadPdfJs(file), d = S.docs.length;
  S.docs.push({ file, js });
  for (let i = 0; i < js.numPages; i++) S.pages.push({ id: ++uid, doc: d, index: i, rotate: 0, deleted: false });
}

// ---------- shell ----------
function build() {
  let el = $('#editor');
  if (el) el.remove();
  el = document.createElement('div');
  el.id = 'editor'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'edTitle');
  el.innerHTML = `
    <div class="ed-bar">
      <div class="ed-name"><strong id="edTitle"></strong><span id="edFile"></span></div>
      <div class="ed-tools" id="edTools"></div>
      <div class="ed-actions">
        <button class="btn ghost" type="button" id="edCancel"></button>
        <button class="btn primary" type="button" id="edSave"></button>
      </div>
    </div>
    <div class="ed-confirm" id="edConfirm" hidden role="alertdialog" aria-labelledby="edConfirmText">
      <span id="edConfirmText"></span>
      <button class="btn sm" type="button" id="edKeep"></button>
      <button class="btn sm danger" type="button" id="edDiscard"></button>
    </div>
    <div class="ed-body" id="edBody" tabindex="0" role="group" aria-labelledby="edTitle"></div>
    <input type="file" id="edAddInput" accept=".pdf,application/pdf" multiple hidden>`;
  document.body.appendChild(el);
  document.documentElement.classList.add('ed-open');
  toolStrip();
  $('#edCancel').onclick = cancel;
  $('#edSave').onclick = save;
  $('#edKeep').onclick = () => { $('#edConfirm').hidden = true; };
  $('#edDiscard').onclick = close;
  $('#edAddInput').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) { try { await addDoc(f); S.dirty = true; } catch (err) { app().toast(err.message); } }
    render();
  };
}
// On a phone the tools are a strip you swipe sideways. A button and a fade show that more
// tools wait to the right (or left), and the button moves the strip along.
function toolStrip() {
  const tools = $('#edTools'), bar = tools.parentElement;
  const more = document.createElement('button');
  more.type = 'button'; more.id = 'edMoreTools'; more.className = 'ed-more'; more.innerHTML = '&#8250;';
  bar.appendChild(more);
  const check = () => {
    const room = tools.scrollWidth - tools.clientWidth, x = tools.scrollLeft;
    bar.classList.toggle('more-r', room > 4 && x < room - 4);
    bar.classList.toggle('more-l', room > 4 && x > 4);
    more.setAttribute('aria-label', T('ed.moreTools')); more.title = T('ed.moreTools');
  };
  more.onclick = () => tools.scrollBy({ left: tools.clientWidth * .7, behavior: 'smooth' });
  tools.addEventListener('scroll', check, { passive: true });
  new MutationObserver(() => requestAnimationFrame(check)).observe(tools, { childList: true });
  new ResizeObserver(check).observe(tools);
}
function labels() {
  $('#edTitle').textContent = T('ed.title');
  $('#edFile').textContent = S.docs.map(d => d.file.name).join(', ');
  $('#edCancel').textContent = T('ed.cancel');
  $('#edSave').textContent = T('ed.save');
  $('#edConfirmText').textContent = T('ed.discardQ');
  $('#edKeep').textContent = T('ed.keep');
  $('#edDiscard').textContent = T('ed.discard');
}
function render() { labels(); S.view === 'page' ? buildPages(S.current) : renderGrid(); }
function cancel() { if (S && S.dirty) { $('#edConfirm').hidden = false; $('#edKeep').focus(); } else close(); }
function close() {
  closeFind(true);
  dropDraft();
  const el = $('#editor'); if (el) el.remove();
  document.documentElement.classList.remove('ed-open');
  S = null;
  const back = document.getElementById('pick'); if (back) back.focus();
}

// ---------- page thumbnails ----------
const thumbCache = new Map();
async function thumb(pg) {
  const key = pg.doc + ':' + pg.index;
  if (!thumbCache.has(key)) thumbCache.set(key, (async () => {
    const page = await S.docs[pg.doc].js.getPage(pg.index + 1), vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 260 / Math.max(vp1.width, vp1.height) });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return c.toDataURL('image/png');
  })());
  return thumbCache.get(key);
}
function renderGrid() {
  S.view = 'grid';
  $('#edTools').innerHTML = `${undoHTML()}<button class="btn sm" type="button" id="edAdd">${esc(T('ed.addPages'))}</button><button class="btn sm" type="button" id="edReverse">${esc(T('ed.reverse'))}</button><button class="btn sm" type="button" id="edMarkup" title="${esc(T('mk.tip'))}">${esc(T('mk.btn'))} <span class="beta">${esc(T('beta'))}</span></button><button class="btn sm" type="button" id="edFind">${ICON.search}<span>${esc(T('ed.find'))}</span></button><span class="ed-hint">${esc(T('ed.gridHint'))}</span>`;
  $('#edAdd').onclick = () => $('#edAddInput').click();
  // Reverse the order of the pages, e.g. a stack that was scanned upside down (undo brings it back)
  $('#edReverse').onclick = () => { S.pages.reverse(); S.dirty = true; renderGrid(); };
  $('#edMarkup').onclick = () => openMarkup().catch(e => app().toast(e.message));
  $('#edFind').onclick = openFind;
  wireUndo();
  const body = $('#edBody');
  body.innerHTML = `<div class="ed-grid" id="edGrid"></div>`;
  const grid = $('#edGrid');
  let n = 0;
  S.pages.forEach((pg, i) => {
    if (!pg.deleted) n++;
    const card = document.createElement('div');
    card.className = 'ed-card' + (pg.deleted ? ' deleted' : '');
    card.draggable = !pg.deleted; card.dataset.id = pg.id;
    const changed = S.edits.some(x => x.pageId === pg.id && x.text !== x.orig) || S.texts.some(t => t.pageId === pg.id && t.text.trim()) || S.boxes.some(b => b.pageId === pg.id) || S.images.some(im => im.pageId === pg.id) || S.marks.some(m => m.pageId === pg.id);
    const num = pg.deleted ? '' : T('ed.page', { n }) + (changed ? ' · ' + T('ed.changed') : '');
    card.innerHTML = `
      <button class="ed-thumb" type="button" aria-label="${esc(T('ed.openPage', { n: num || '' }))}" ${pg.deleted ? 'disabled' : ''}><img alt="" style="transform:rotate(${pg.rotate}deg)"></button>
      <div class="ed-card-foot">
        <span class="ed-num">${esc(num || T('ed.deleted'))}</span>
        <span class="ed-btns">${pg.deleted
          ? `<button type="button" class="ed-ico" data-act="restore" aria-label="${esc(T('ed.restore'))}" title="${esc(T('ed.restore'))}">${ICON.undo}</button>`
          : `<button type="button" class="ed-ico" data-act="rotL" aria-label="${esc(T('ed.rotL'))}" title="${esc(T('ed.rotL'))}">${ICON.rotL}</button><button type="button" class="ed-ico" data-act="rotR" aria-label="${esc(T('ed.rotR'))}" title="${esc(T('ed.rotR'))}">${ICON.rotR}</button><button type="button" class="ed-ico" data-act="del" aria-label="${esc(T('ed.del'))}" title="${esc(T('ed.del'))}">${ICON.del}</button><button type="button" class="ed-ico" data-act="blank" aria-label="${esc(T('blank.add'))}" title="${esc(T('blank.add'))}">+</button>`}
        </span>
      </div>`;
    thumb(pg).then(src => { const im = card.querySelector('img'); if (im) im.src = src; });
    card.querySelector('.ed-thumb').onclick = () => { if (!pg.deleted) openPage(pg.id); };
    card.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      const act = b.dataset.act;
      if (act === 'blank') { insertBlank(pg); return; }
      if (act === 'del' && S.pages.filter(p => !p.deleted).length === 1) { app().toast(T('ed.keepOne')); return; }
      if (act === 'rotL') pg.rotate = (pg.rotate + 270) % 360;
      if (act === 'rotR') pg.rotate = (pg.rotate + 90) % 360;
      if (act === 'del') pg.deleted = true;
      if (act === 'restore') pg.deleted = false;
      S.dirty = true; renderGrid();
      const again = grid.querySelector(`[data-id="${pg.id}"] [data-act="${act === 'del' ? 'restore' : act === 'restore' ? 'del' : act}"]`); if (again) again.focus();
    });
    card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-lunaverta-page', String(pg.id)); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/x-lunaverta-page')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
    card.addEventListener('drop', e => {
      const id = +e.dataTransfer.getData('text/x-lunaverta-page'); if (!id || id === pg.id) return;
      e.preventDefault();
      const from = S.pages.findIndex(p => p.id === id), moved = S.pages.splice(from, 1)[0];
      const r = card.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
      S.pages.splice(S.pages.indexOf(pg) + (after ? 1 : 0), 0, moved);
      S.dirty = true; renderGrid();
    });
    grid.appendChild(card);
  });
}

// ---------- one page: add text, fill in forms ----------
// All pages are shown one under the other, so you can scroll through the PDF
// and edit any page. Pages are drawn when they come near the screen and let go
// again when far away, so long PDFs stay light.
function openPage(id) { S.view = 'page'; S.current = id; S.adding = false; buildPages(id); const pg = S.pages.find(p => p.id === id); if (pg) pageLines(pg).catch(() => {}); }
// A line that starts where other lines on the page start stands at a margin. It is not a centred line,
// even when the margins happen to be equally wide (as in most letters and contracts).
function atMargin(pg, x) { const ls = textCache.get(pg.doc + ':' + pg.index); if (!ls) return false; let n = 0; for (const l of ls) { const p = l.pos.find(Boolean); if (p && Math.abs(p[0] - x) < 1.5 && ++n >= 3) return true; } return false; }
function showGrid() {
  S.adding = false; S.editing = false; S.redacting = false; S.marking = false; S.justDone = false;
  const f = $('#edFinish'); if (f) f.remove();
  dropPages(); renderGrid();
}
function dropPages() {
  if (!S.pv) return;
  S.pv.io.disconnect(); S.pv.body.removeEventListener('scroll', S.pv.onScroll);
  S.pv = null;
}
let renderSeq = 0;
// Redraws the page view: in place when it is already built (mode changes,
// undo), from scratch otherwise.
// Only one tool shows as chosen at a time. "Remove sensitive" counts as chosen
// while its panel is open and no other tool is on, because clicks on the page then go to it.
function endModes() { S.editing = S.adding = S.redacting = S.marking = S.paras = S.fielding = false; S.justDone = false; }
function findOn() { return !!document.getElementById('edFindPanel') && !S.editing && !S.adding && !S.redacting && !S.marking && !S.paras && !S.fielding; }
function renderPage() { if (S.pv && S.view === 'page') refreshModes(); else buildPages(S.current); }

// A short tour the first time someone opens a page: three steps, shown once.
const TOUR_KEY = 'lunaverta-tour';
function maybeTour() {
  try { if (localStorage.getItem(TOUR_KEY) || $('#edTour') || document.querySelector('dialog[open]')) return; } catch (e) { return; }
  const steps = [['#edEditText', 'tour.1'], ['#edFind', 'tour.2'], ['#edSave', 'tour.3']];
  let i = 0;
  const card = document.createElement('div');
  card.id = 'edTour'; card.className = 'ed-tour'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-live', 'polite');
  $('#editor').appendChild(card);
  const end = () => { try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) {} document.querySelectorAll('.ed-tour-hl').forEach(n => n.classList.remove('ed-tour-hl')); card.remove(); };
  const show = () => {
    document.querySelectorAll('.ed-tour-hl').forEach(n => n.classList.remove('ed-tour-hl'));
    const t = document.querySelector(steps[i][0]); if (t) t.classList.add('ed-tour-hl');
    card.innerHTML = `<span class="ed-tour-n">${i + 1} / ${steps.length}</span><p>${esc(T(steps[i][1]))}</p>
      <div class="ed-tour-btns"><button type="button" class="linkish" data-t="skip">${esc(T('tour.skip'))}</button><button type="button" class="btn sm primary" data-t="next">${esc(T(i === steps.length - 1 ? 'tour.done' : 'tour.next'))}</button></div>`;
    card.querySelector('[data-t="skip"]').onclick = end;
    card.querySelector('[data-t="next"]').onclick = () => { i++; if (i >= steps.length) end(); else show(); };
    card.querySelector('[data-t="next"]').focus();
  };
  show();
}
function pageTools() {
  const live = S.pages.filter(p => !p.deleted);
  $('#edTools').innerHTML = `
    <button class="btn sm" type="button" id="edBack">← ${esc(T('ed.allPages'))}</button>
    ${undoHTML()}
    <span class="ed-zoom"><button class="ed-ico" type="button" id="edZoomOut" aria-label="${esc(T('zoom.out'))}" title="${esc(T('zoom.out'))} (Ctrl −)">−</button><button class="ed-zoomv" type="button" id="edZoomReset" title="${esc(T('zoom.reset'))} (Ctrl 0)">${Math.round((S.zoom || 1) * 100)} %</button><button class="ed-ico" type="button" id="edZoomIn" aria-label="${esc(T('zoom.in'))}" title="${esc(T('zoom.in'))} (Ctrl +)">+</button></span>
    <button class="ed-ico" type="button" id="edSearchBtn" aria-label="${esc(T('search.open'))}" title="${esc(T('search.open'))} (Ctrl+F)">${ICON.search}</button>
    <span class="ed-pager"><button class="ed-ico" type="button" id="edPrev" aria-label="${esc(T('ed.prev'))}">‹</button>
      <span id="edPagerText"></span>
      <button class="ed-ico" type="button" id="edNext" aria-label="${esc(T('ed.next'))}">›</button></span>
    <span class="ed-group" role="group" aria-label="${esc(T('grp.text'))}" data-label="${esc(T('grp.text'))}">
      <button class="btn sm${S.editing ? ' primary' : ''}" type="button" id="edEditText" aria-pressed="${!!S.editing}" title="${esc(T('tip.edit'))}">${esc(T('ed.editText'))}</button>
      <button class="btn sm${S.paras ? ' primary' : ''}" type="button" id="edParas" aria-pressed="${!!S.paras}" title="${esc(T('tip.paras'))}">${esc(T('ed.paras'))}</button>
      <button class="btn sm${S.adding ? ' primary' : ''}" type="button" id="edAddText" aria-pressed="${!!S.adding}" title="${esc(T('tip.add'))}">${esc(T('ed.addText'))}</button>
      <label class="ed-size" title="${esc(T('tip.size'))}"><span class="sr-only">${esc(T('ed.size'))}</span><select id="edSize">${[9, 10, 11, 12, 14, 16, 20, 24, 32].map(v => `<option value="${v}"${v === (S.size || 12) ? ' selected' : ''}>${v} pt</option>`).join('')}</select></label>
    </span>
    <span class="ed-group" role="group" aria-label="${esc(T('grp.insert'))}" data-label="${esc(T('grp.insert'))}">
      <button class="btn sm" type="button" id="edSign" title="${esc(T('tip.sign'))}">${esc(T('ed.sign'))}</button>
      <button class="btn sm" type="button" id="edStamp" title="${esc(T('tip.stamp'))}">${esc(T('ed.stamp'))}</button>
      <button class="btn sm${S.fielding ? ' primary' : ''}" type="button" id="edFields" aria-pressed="${!!S.fielding}" title="${esc(T('tip.fields'))}">${esc(T('ed.fields'))}</button>
      ${S.fielding ? `<label class="ed-size"><span class="sr-only">${esc(T('fld.kind'))}</span><select id="edFieldKind"><option value="text"${S.fieldKind === 'text' ? ' selected' : ''}>${esc(T('fld.text'))}</option><option value="area"${S.fieldKind === 'area' ? ' selected' : ''}>${esc(T('fld.area'))}</option><option value="check"${S.fieldKind === 'check' ? ' selected' : ''}>${esc(T('fld.check'))}</option></select></label>` : ''}
    </span>
    <span class="ed-group" role="group" aria-label="${esc(T('grp.mark'))}" data-label="${esc(T('grp.mark'))}">
      <button class="btn sm${S.marking ? ' primary' : ''}" type="button" id="edMark" aria-pressed="${!!S.marking}" title="${esc(T('tip.mark'))}">${esc(T('ed.mark'))}</button>
      <button class="btn sm${S.redacting ? ' primary' : ''}" type="button" id="edRedact" aria-pressed="${!!S.redacting}" title="${esc(T('tip.redact'))}">${esc(T('ed.redact'))}</button>
    </span>
    <span class="ed-group ed-group-find" role="group" aria-label="${esc(T('grp.privacy'))}" data-label="${esc(T('grp.privacy'))}">
      <button class="btn sm${findOn() ? ' primary' : ''}" type="button" id="edFind" aria-pressed="${findOn()}" title="${esc(T('tip.find'))}">${ICON.search}<span>${esc(T('ed.find'))}</span></button>
    </span>
    <button class="btn sm" type="button" id="edMarkup" title="${esc(T('mk.tip'))}">${esc(T('mk.btn'))} <span class="beta">${esc(T('beta'))}</span></button>
    <span class="ed-hint" id="edPageHint"></span>`;
  $('#edBack').onclick = showGrid;
  setTimeout(maybeTour, 400);
  const go = d => { const i = live.findIndex(p => p.id === S.current); const t = live[i + d]; if (t) scrollToPage(t.id, true); };
  $('#edPrev').onclick = () => go(-1);
  $('#edNext').onclick = () => go(1);
  const mode = k => () => { const on = !S[k]; endModes(); S[k] = on; renderPage(); };
  $('#edRedact').onclick = mode('redacting');
  $('#edAddText').onclick = mode('adding');
  $('#edMarkup').onclick = () => { endModes(); openMarkup().catch(e => app().toast(e.message)); };
  $('#edEditText').onclick = mode('editing');
  $('#edParas').onclick = mode('paras');
  $('#edSize').onchange = e => { S.size = +e.target.value; };
  $('#edFind').onclick = () => { endModes(); openFind(); renderPage(); };
  $('#edSign').onclick = () => { endModes(); renderPage(); openSign(); };
  $('#edStamp').onclick = () => { endModes(); renderPage(); openStamps(); };
  $('#edMark').onclick = mode('marking');
  $('#edFields').onclick = mode('fielding');
  if ($('#edFieldKind')) $('#edFieldKind').onchange = e => { S.fieldKind = e.target.value; };
  $('#edZoomOut').onclick = () => stepZoom(-1); $('#edZoomIn').onclick = () => stepZoom(1); $('#edZoomReset').onclick = () => setZoom(1);
  $('#edSearchBtn').onclick = openSearch;
  wireUndo();
  updatePager();
}
function updatePager() {
  const live = S.pages.filter(p => !p.deleted), i = live.findIndex(p => p.id === S.current);
  const t = $('#edPagerText'); if (!t) return;
  t.textContent = T('ed.of', { n: i + 1, total: live.length });
  $('#edPrev').disabled = i <= 0; $('#edNext').disabled = i >= live.length - 1;
}
function setHint() {
  const h = $('#edPageHint'); if (!h) return;
  const justDone = S.justDone;
  const views = S.pv ? [...S.pv.views.values()] : [];
  const fields = views.reduce((n, v) => n + (v.fields || 0), 0);
  const noText = S.editing && views.some(v => v.drawn) && views.every(v => !v.drawn || v.runs === 0);
  h.textContent = justDone ? T('ed.doneHint') : S.paras ? T('ed.parasHint') + ' ' + T('blk.word') : S.redacting ? T('ed.redactHint') : S.fielding ? T('fld.hint') : S.adding ? T('ed.addTextHint')
    : S.editing ? (noText ? T('ed.noText') : T('ed.editHint')) : fields ? T('ed.formHint', { n: fields }) : T('ed.pageHint');
}
function scrollToPage(id, smooth) {
  const v = S.pv && S.pv.views.get(id); if (!v) return;
  // position inside the scrolling area (offsetTop would also count the toolbar above it)
  const body = S.pv.body, top = v.wrap.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
  body.scrollTo({ top: Math.max(0, top - 12), behavior: smooth ? 'smooth' : 'auto' });
  S.current = id; updatePager();
}

async function buildPages(startId) {
  const seq = ++renderSeq;
  dropPages();
  const live = S.pages.filter(p => !p.deleted);
  if (!live.length) return renderGrid();
  if (!live.some(p => p.id === startId)) startId = live[0].id;
  S.current = startId;
  pageTools();
  const body = $('#edBody');
  body.innerHTML = `<div class="ed-pages" id="edPages"></div>`;
  const list = $('#edPages');
  const avail = Math.min(body.clientWidth - 32, 980), dpr = window.devicePixelRatio || 1;
  const views = new Map();
  for (const pg of live) {
    const page = await S.docs[pg.doc].js.getPage(pg.index + 1);
    if (seq !== renderSeq || !S) return;
    const rot = (page.rotate + pg.rotate) % 360;
    const scale = Math.max(.3, avail * (S.zoom || 1) / page.getViewport({ scale: 1, rotation: rot }).width);
    const vp = page.getViewport({ scale, rotation: rot });
    const wrap = document.createElement('div');
    wrap.className = 'ed-stage-wrap'; wrap.dataset.id = pg.id;
    wrap.innerHTML = `<div class="ed-stage" role="group" aria-label="${esc(T('ed.page', { n: live.indexOf(pg) + 1 }))}"><canvas></canvas><div class="ed-layer"></div></div>`;
    const stage = wrap.firstChild;
    stage.style.width = vp.width + 'px'; stage.style.height = vp.height + 'px';
    const cv = stage.querySelector('canvas'); cv.width = cv.height = 0; cv.style.width = vp.width + 'px'; cv.style.height = vp.height + 'px';
    list.appendChild(wrap);
    const v = { pg, page, rot, scale, vp, dpr, wrap, stage, canvas: stage.querySelector('canvas'), layer: stage.querySelector('.ed-layer'), drawn: false, near: false, fields: 0, runs: 0, job: 0 };
    stage.classList.toggle('adding', !!S.adding); stage.classList.toggle('redacting', !!S.redacting || !!S.fielding); stage.classList.toggle('marking', !!S.marking);
    stage.addEventListener('click', e => addTextAt(v, e));
    views.set(pg.id, v);
  }
  const io = new IntersectionObserver(entries => {
    for (const en of entries) {
      const v = views.get(+en.target.dataset.id); if (!v) continue;
      v.near = en.isIntersecting;
      if (v.near) drawPage(v); else releasePage(v);
    }
  }, { root: body, rootMargin: '1200px 0px' });
  // The page across the middle of the screen is the current one.
  let ticking = false;
  const onScroll = () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false; if (!S) return; // closed in the meantime
      const mid = body.getBoundingClientRect().top + body.clientHeight / 2;
      for (const v of views.values()) {
        const r = v.wrap.getBoundingClientRect();
        if (r.top <= mid && r.bottom >= mid) { if (S.current !== v.pg.id) { S.current = v.pg.id; updatePager(); } break; }
      }
    });
  };
  S.pv = { views, io, body, onScroll };
  body.addEventListener('scroll', onScroll, { passive: true });
  views.forEach(v => io.observe(v.wrap));
  scrollToPage(startId);
  finishBar(); setHint();
}
async function drawPage(v) {
  if (v.drawn) return;
  v.drawn = true;
  const job = ++v.job, { canvas, vp, dpr } = v;
  canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
  canvas.style.width = vp.width + 'px'; canvas.style.height = vp.height + 'px';
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  try { await v.page.render({ canvasContext: ctx, viewport: vp }).promise; } catch (e) { return; }
  if (job !== v.job || !v.drawn) return;
  await fillLayer(v);
}
function releasePage(v) {
  if (!v.drawn || v.layer.contains(document.activeElement)) return;
  v.drawn = false; v.job++;
  v.canvas.width = v.canvas.height = 0;
  const fresh = document.createElement('div'); fresh.className = 'ed-layer';
  v.layer.replaceWith(fresh); v.layer = fresh;
}
// Puts the clickable lines, form fields, added text and boxes on a drawn page,
// in a fresh layer so no old handlers linger.
async function fillLayer(v) {
  const job = v.job, { pg, page, vp, rot, canvas, dpr } = v;
  const layer = document.createElement('div'); layer.className = 'ed-layer';
  v.layer.replaceWith(layer); v.layer = layer;
  v.fields = pg.doc === 0 ? await formFields(page, vp, layer) : 0;
  if (job !== v.job) return;
  v.runs = (S.editing || S.edits.some(x => x.pageId === pg.id)) ? await textRuns(page, pg, vp, layer, canvas, dpr) : 0;
  if (job !== v.job) return;
  S.texts.filter(t => t.pageId === pg.id).forEach(t => textBox(t, vp, layer, rot));
  if (S.paras) await paraLayer(v);
  if (job !== v.job) return;
  S.blocks.filter(b => b.pageId === pg.id).forEach(b => blockBox(v, b));
  S.boxes.filter(b => b.pageId === pg.id).forEach(b => blackBox(b, vp, layer));
  S.images.filter(im => im.pageId === pg.id).forEach(im => sigBox(v, im));
  S.marks.filter(m => m.pageId === pg.id).forEach(m => markEl(v, m));
  if (S.marking) markDraw(v);
  pageOverlays(v); searchMarks(v);
  if (S.redacting) drawBoxes(pg, vp, layer);
  S.fields.filter(f => f.pageId === pg.id).forEach(f => fieldBox(f, vp, layer));
  if (S.fielding) drawFields(pg, vp, layer);
  hitMarks(v);
  setHint();
}
// Mode changes: new toolbar, and the drawn pages get their layers again.
function refreshModes() {
  pageTools();
  for (const v of S.pv.views.values()) {
    v.stage.classList.toggle('adding', !!S.adding); v.stage.classList.toggle('redacting', !!S.redacting || !!S.fielding); v.stage.classList.toggle('marking', !!S.marking);
    if (v.drawn) { v.job++; fillLayer(v); }
  }
  finishBar(); setHint();
}
function addTextAt(v, e) {
  // placing a signature: it goes where the page was clicked, 150 points wide
  if (S.placing && (e.target === v.layer || e.target.classList.contains('ed-seg'))) {
    const r = v.layer.getBoundingClientRect(), [px, py] = v.vp.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top);
    // On a page that is shown turned (scans often are) the picture is 150 points wide as it is seen, and it is
    // remembered which way is up, so it is saved the way it looks here and not lying on its side.
    const turnOf = o => (((o && o.vp ? o.vp.rotation : 0) % 360) + 360) % 360, rot = turnOf(v), seen = [150, 150 * S.placing.ratio];
    const [w, h] = rot % 180 ? [seen[1], seen[0]] : seen;
    const im = { id: ++uid, pageId: v.pg.id, x: px - w / 2, y: py - h / 2, w, h, src: S.placing.src, rot };
    S.images.push(im);
    // "every page": the same spot on all the other pages too (each one can be moved on its own afterwards)
    if (S.placing.all) {
      for (const pg of S.pages) if (!pg.deleted && pg.id !== v.pg.id) {
        const o = S.pv.views.get(pg.id), orot = o && o.vp ? turnOf(o) : rot, flip = orot % 180 !== rot % 180; // a page turned another way gets it its own way up
        S.images.push({ ...im, id: ++uid, pageId: pg.id, rot: orot, w: flip ? im.h : im.w, h: flip ? im.w : im.h });
      }
      for (const o of S.pv.views.values()) if (o !== v && o.drawn) { o.job++; fillLayer(o); }
    }
    S.dirty = true; placingMode(false); sigBox(v, im); setHint();
    return;
  }
  if (!S.adding || e.target !== v.layer) return;
  const r = v.layer.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const size = S.size || 12;
  const [px, py] = v.vp.convertToPdfPoint(x, y + size * v.scale * .85); // baseline under the click
  const t = { id: ++uid, pageId: v.pg.id, x: px, y: py, size, rot: v.rot, text: '' };
  S.texts.push(t); S.dirty = true; S.adding = false;
  $('#edAddText').classList.remove('primary'); $('#edAddText').setAttribute('aria-pressed', 'false');
  S.pv.views.forEach(o => o.stage.classList.remove('adding'));
  finishBar(); $('#edPageHint').textContent = T('ed.pageHint');
  textBox(t, v.vp, v.layer, v.rot).querySelector('textarea').focus();
}
// ---------- finishing a page ----------
// While editing text, blacking out or adding text, a bar at the bottom of the
// page says what has been done and holds the Done button, so it is always
// clear how to finish.
function finishBar() {
  let bar = $('#edFinish');
  const mode = S.editing ? 'edit' : S.paras ? 'paras' : S.redacting ? 'redact' : S.fielding ? 'fields' : S.adding ? 'add' : S.marking ? 'mark' : '';
  if (!mode) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'edFinish'; bar.className = 'ed-finish'; bar.setAttribute('role', 'status');
    $('#editor').appendChild(bar);
  }
  bar.innerHTML = `${mode === 'mark' ? markTools() : ''}<span class="ed-finish-text" id="edFinishText"></span>
    <button class="btn primary ed-done-btn" type="button" id="edDone">${ICON.tick}<span>${esc(T('ed.donePage'))}</span></button>`;
  $('#edDone').onclick = finishPage;
  bar.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { S.markTool = b.dataset.tool; finishBar(); });
  bar.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { S.markColor = b.dataset.col; finishBar(); });
  updateFinish();
}
function updateFinish() {
  const el = $('#edFinishText'); if (!el) return;
  const live = new Set(S.pages.filter(p => !p.deleted).map(p => p.id));
  const lines = S.edits.filter(x => live.has(x.pageId) && x.text !== x.orig).length;
  const boxes = S.boxes.filter(b => live.has(b.pageId)).length;
  const blocks = S.blocks.filter(b => live.has(b.pageId)).length;
  el.textContent = S.editing ? (lines ? T('ed.barEdit', { n: lines }) : T('ed.barEditNone'))
    : S.paras ? (blocks ? T('ed.barBlocks', { n: blocks }) : T('ed.barBlocksNone'))
    : S.redacting ? (boxes ? T('ed.barRedact', { n: boxes }) : T('ed.barRedactNone'))
    : S.fielding ? T('fld.bar', { n: S.fields.filter(f => live.has(f.pageId)).length })
    : S.marking ? T('mark.hint.' + S.markTool)
    : T('ed.barAdd');
}
function finishPage() {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  endModes(); S.justDone = true;
  renderPage();
  const sv = $('#edSave'); sv.classList.remove('pulse'); void sv.offsetWidth; sv.classList.add('pulse');
}

// ---------- correcting existing text ----------
// Text in a PDF is drawn at fixed positions. On saving, the old letters are
// removed from the page (see pdf-text.js). Deleted words simply disappear and
// the rest of the line keeps its font; changed text is written in the same
// spot in the closest standard font, size and colour.
function fontStyle(page, fontName, styles) {
  let name = '';
  try { if (page.commonObjs.has(fontName)) { const f = page.commonObjs.get(fontName); name = (f && (f.name || f.loadedName)) || ''; } } catch (e) {}
  const all = name + ' ' + ((styles[fontName] && styles[fontName].fontFamily) || '');
  const mono = /courier|mono|consol/i.test(all);
  const serif = !mono && /times|georgia|garamond|cambria|minion|palatino|book|serif/i.test(all) && !/sans/i.test(all);
  return { family: mono ? 'mono' : serif ? 'serif' : 'sans', bold: /bold|black|heavy|semibold|demi/i.test(name), italic: /italic|oblique/i.test(name) };
}
// The family name of a PDF font ("ABCDEF+Georgia-Bold" → "Georgia"), to show edited text in it when the computer has it
function cssName(page, fontName) {
  try { const fo = page.commonObjs.has(fontName) && page.commonObjs.get(fontName); return String((fo && fo.name) || '').replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/(PS)?MT$|PS$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim(); } catch (e) { return ''; }
}
function lineRuns(items) {
  const runs = [];
  for (const it of items) {
    if (it.str === undefined || !it.transform) continue;
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > .01 || Math.abs(c) > .01 || a <= 0 || d <= 0) continue; // straight, upright text only
    const size = d, last = runs[runs.length - 1];
    const sameLine = last && Math.abs(last.y - f) < size * .2 && Math.abs(last.size - size) < .6 && last.fontName === it.fontName;
    const gap = last ? e - (last.x + last.w) : 0;
    if (sameLine && gap > -size * .3 && gap < size * .9) {
      const spaced = gap > size * .15 && !/\s$/.test(last.str) && !/^\s/.test(it.str);
      // a wide gap is the way to the next column, never the space inside "12 345,67"
      if (spaced && gap > size * .4) (last.joins || (last.joins = [])).push(last.str.length);
      last.str += (spaced ? ' ' : '') + it.str;
      // Spaces don't widen the line: some PDFs use one wide space to reach the next column.
      if (it.str.trim()) last.w = Math.max(last.w, e + it.width - last.x);
    } else if (it.str.trim()) runs.push({ str: it.str, x: e, y: f, w: it.width, size, fontName: it.fontName });
  }
  return runs.map(r => ({ ...r, str: r.str.replace(/\s+$/, '') })).filter(r => r.str.trim() && r.w > 0);
}
function sampleColours(canvas, dpr, box) {
  const ctx = canvas.getContext('2d');
  const x = Math.max(0, Math.floor(box.left * dpr) - 2), y = Math.max(0, Math.floor(box.top * dpr) - 2);
  const w = Math.min(canvas.width - x, Math.ceil(box.width * dpr) + 4), h = Math.min(canvas.height - y, Math.ceil(box.height * dpr) + 4);
  if (w < 3 || h < 3) return { ink: [0, 0, 0], bg: [255, 255, 255] };
  const d = ctx.getImageData(x, y, w, h).data, lum = i => d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
  const edge = [];
  for (let i = 0; i < w; i++) edge.push((i) * 4, ((h - 1) * w + i) * 4);
  for (let j = 0; j < h; j++) edge.push((j * w) * 4, (j * w + w - 1) * 4);
  edge.sort((p, q) => lum(q) - lum(p));
  const m = edge[Math.floor(edge.length * .5)], bl = lum(m); // a typical edge pixel: the background
  // The ink is the pixel that differs most from the background: dark text on light, or light text on dark.
  let ink = 0, far = -1;
  for (let i = 0; i < d.length; i += 4) { const f = Math.abs(lum(i) - bl); if (f > far) { far = f; ink = i; } }
  return { ink: [d[ink], d[ink + 1], d[ink + 2]], bg: [d[m], d[m + 1], d[m + 2]] };
}
const CSS_FONT = { sans: 'Helvetica, Arial, sans-serif', serif: '"Times New Roman", Times, serif', mono: '"Courier New", Courier, monospace' };
async function textRuns(page, pg, vp, layer, canvas, dpr) {
  let tc;
  try { tc = await page.getTextContent(); } catch (e) { return 0; }
  const runs = lineRuns(tc.items);
  for (const r of runs) {
    const key = `${pg.id}:${Math.round(r.x)}:${Math.round(r.y)}`;
    const [x1, y1, x2, y2] = app().viewRect(vp, [r.x - 1, r.y - r.size * .25, r.x + r.w + 1, r.y + r.size * .95]);
    const box = { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
    let edit = S.edits.find(x => x.key === key);
    if (!edit && !S.editing) continue;
    const show = () => {
      const el = document.createElement('input');
      el.type = 'text'; el.className = 'ed-edit'; el.value = edit.text; el.spellcheck = true;
      el.setAttribute('aria-label', T('ed.editLabel', { text: edit.orig }));
      const ro = !S.editing || !!edit.block;
      if (ro) { el.readOnly = true; el.tabIndex = -1; el.classList.add('ed-done'); }
      Object.assign(el.style, {
        left: box.left + 'px', top: box.top + 'px', minWidth: box.width + 'px', height: box.height + 'px',
        fontFamily: (edit.cssName ? `"${edit.cssName}", ` : '') + CSS_FONT[edit.font.family], fontWeight: edit.font.bold ? '700' : '400', fontStyle: edit.font.italic ? 'italic' : 'normal',
        fontSize: (edit.size * vp.scale) + 'px', color: `rgb(${edit.ink})`, background: `rgb(${edit.bg})`, textAlign: edit.align === 'right' ? 'right' : ''
      });
      // Size the box to its text in the font it is shown in, so all of it is visible.
      const fit = () => {
        const c = fit.c || (fit.c = document.createElement('canvas').getContext('2d'));
        c.font = `${el.style.fontStyle} ${el.style.fontWeight} ${el.style.fontSize} ${el.style.fontFamily}`;
        el.style.width = Math.ceil(c.measureText(edit.text || '  ').width + 12) + 'px';
      };
      if (ro) { layer.append(el); fit(); if (!edit.text) el.style.width = box.width + 'px'; return el; } // finished (or moved into a box): just show the result
      el.oninput = () => { edit.text = el.value; S.dirty = true; fit(); updateFinish(); };
      // Enter (or the tick) finishes the line. If some text is selected, Enter
      // deletes it first: select what should go, press Enter. Esc also finishes.
      el.onkeydown = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.blur(); return; }
        if (e.key !== 'Enter') return;
        e.preventDefault(); finishLine();
      };
      const finishLine = () => {
        if (el.selectionStart !== el.selectionEnd) {
          el.setRangeText('', el.selectionStart, el.selectionEnd, 'end');
          el.value = el.value.replace(/\s{2,}/g, ' ').trim();
          edit.text = el.value; S.dirty = true; fit(); el.dispatchEvent(new Event('input'));
        }
        el.blur();
      };
      const ok = document.createElement('button');
      ok.type = 'button'; ok.className = 'ed-ico ed-undo ed-ok'; ok.innerHTML = ICON.tick;
      ok.title = T('ed.finishLine'); ok.setAttribute('aria-label', T('ed.finishLine'));
      ok.onclick = () => finishLine();
      const undo = document.createElement('button');
      undo.type = 'button'; undo.className = 'ed-ico ed-undo'; undo.innerHTML = ICON.undo;
      undo.title = undo.ariaLabel = T('ed.undoEdit'); undo.setAttribute('aria-label', T('ed.undoEdit'));
      Object.assign(undo.style, { left: (box.left + Math.max(box.width, el.offsetWidth || box.width) + 4) + 'px', top: (box.top - 4) + 'px' });
      undo.onclick = () => { S.edits = S.edits.filter(x => x !== edit); S.dirty = true; renderPage(); };
      const badge = document.createElement('span');
      badge.className = 'ed-badge'; badge.innerHTML = ICON.tick; badge.setAttribute('aria-hidden', 'true');
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'ed-ico ed-undo ed-delline'; del.innerHTML = ICON.del;
      del.title = T('ed.deleteLine'); del.setAttribute('aria-label', T('ed.deleteLine'));
      del.onclick = () => { el.value = ''; edit.text = ''; S.dirty = true; fit(); el.focus(); };
      // The buttons sit just above the end of the line, so they don't hide the next column.
      const btns = [ok, undo, del];
      const place = () => {
        const end = box.left + Math.max(el.offsetWidth, box.width), t = Math.max(0, box.top - 30) + 'px';
        btns.forEach((b, i) => { b.style.left = (end - 82 + i * 28) + 'px'; b.style.top = t; });
        badge.style.left = (end - 9) + 'px'; badge.style.top = (box.top - 9) + 'px';
      };
      // The buttons show only for the line being edited; a finished line gets a tick.
      btns.forEach(b => b.addEventListener('pointerdown', e => e.preventDefault())); // keep the line focused
      const state = active => {
        btns.forEach(b => { b.hidden = !active; });
        el.classList.toggle('ed-set', !active && edit.text !== edit.orig);
        badge.hidden = active || edit.text === edit.orig;
      };
      el.addEventListener('focus', () => state(true));
      el.addEventListener('blur', () => {
        // A line clicked but left unchanged goes back to normal.
        if (edit.text === edit.orig) {
          S.edits = S.edits.filter(x => x !== edit); edit = null;
          [el, ...btns, badge].forEach(n => n.remove()); addHit(); updateFinish(); return;
        }
        state(false); updateFinish();
        mkFollow(edit).catch(e => console.warn('Sums not updated', e));
      });
      layer.append(el, ...btns, badge); fit(); place(); state(false);
      el.addEventListener('input', place);
      requestAnimationFrame(place);
      return el;
    };
    const addHit = () => {
      const hit = document.createElement('button');
      hit.type = 'button'; hit.className = 'ed-run';
      hit.setAttribute('aria-label', T('ed.editLabel', { text: r.str }));
      Object.assign(hit.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
      hit.onclick = () => {
        const c = sampleColours(canvas, dpr, box);
        edit = { key, pageId: pg.id, x: r.x, y: r.y, w: r.w, size: r.size, orig: r.str, text: r.str, font: fontStyle(page, r.fontName, tc.styles), cssName: cssName(page, r.fontName), ink: c.ink, bg: c.bg };
        S.edits.push(edit); S.dirty = true;
        hit.remove();
        const el = show(); el.focus(); el.select();
      };
      layer.appendChild(hit);
    };
    if (edit) show(); else addHit();
  }
  return runs.length;
}
function textBox(t, vp, layer, rot) {
  const scale = vp.scale;
  const box = document.createElement('div');
  box.className = 'ed-text';
  const place = () => {
    const [vx, vy] = vp.convertToViewportPoint(t.x, t.y);
    box.style.left = vx + 'px'; box.style.top = (vy - t.size * scale * .85) + 'px';
  };
  box.innerHTML = `<span class="ed-grip" title="${esc(T('ed.move'))}" aria-hidden="true"></span><textarea rows="1" spellcheck="true" placeholder="${esc(T('ed.typeHere'))}" aria-label="${esc(T('ed.textLabel'))}"></textarea><button type="button" class="ed-ico ed-x" aria-label="${esc(T('ed.removeText'))}" title="${esc(T('ed.removeText'))}">${ICON.x}</button>`;
  const ta = box.querySelector('textarea');
  ta.value = t.text;
  ta.style.fontSize = (t.size * scale) + 'px';
  const grow = () => {
    ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px';
    ta.style.width = 'auto';
    const lines = ta.value.split('\n'), longest = Math.max(4, ...lines.map(l => l.length));
    ta.style.width = `calc(${longest + 1}ch + 8px)`;
  };
  ta.addEventListener('input', () => { t.text = ta.value; S.dirty = true; grow(); });
  box.querySelector('.ed-x').onclick = () => { S.texts = S.texts.filter(x => x !== t); box.remove(); S.dirty = true; };
  // drag by the grip
  box.querySelector('.ed-grip').addEventListener('pointerdown', e => {
    e.preventDefault();
    const r = layer.getBoundingClientRect(), start = box.getBoundingClientRect(), ox = e.clientX - start.left, oy = e.clientY - start.top;
    const move = ev => {
      const x = Math.min(Math.max(0, ev.clientX - r.left - ox), r.width - 20), y = Math.min(Math.max(0, ev.clientY - r.top - oy), r.height - 10);
      [t.x, t.y] = vp.convertToPdfPoint(x + 14, y + t.size * scale * .85);
      place(); S.dirty = true;
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  place(); layer.appendChild(box); grow();
  return box;
}

// ---------- moving and rewriting text as boxes ----------
// A paragraph (or the lines inside a dragged frame) becomes a box: its letters are
// taken out of the page (as with Edit text), and the text is written again on saving,
// wrapped to the box's width, wherever the box now is, on this page or another.
// Pictures of the text as it was drawn, by box id (kept out of the undo history to keep it small)
const SNAPS = new Map();
function groupParas(runs) {
  const rs = runs.slice().sort((a, b) => b.y - a.y || a.x - b.x), paras = [];
  for (const r of rs) {
    let best = null;
    for (const p of paras) {
      // the same line (a bold word, say, is its own piece), right next to what is there
      if (p.lines.some(l => Math.abs(l.y - r.y) < l.size * .2 && r.x > l.x - r.size && r.x < l.x + l.w + r.size * 1.2)) { best = p; break; }
      const l = p.lines[p.lines.length - 1], gap = l.y - r.y, sz = Math.max(l.size, r.size);
      if (gap < sz * .4 || gap > sz * 1.75 || Math.abs(l.size - r.size) > sz * .2) continue;
      const ov = Math.min(l.x + l.w, r.x + r.w) - Math.max(l.x, r.x);
      if (ov < Math.min(l.w, r.w) * .3 && Math.abs(l.x - r.x) > sz) continue;
      if (!best || l.y < best.lines[best.lines.length - 1].y) best = p;
    }
    if (best) best.lines.push(r); else paras.push({ lines: [r] });
  }
  return paras;
}
// The runs as lines of text, top to bottom, joined into one paragraph (hyphenated words put back together)
function paraText(runs) {
  const rows = [];
  for (const r of runs.slice().sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find(w => Math.abs(w.y - r.y) < r.size * .3);
    if (row) row.runs.push(r); else rows.push({ y: r.y, runs: [r] });
  }
  let text = '';
  for (const w of rows) {
    const line = w.runs.sort((a, b) => a.x - b.x).map(r => r.str.trim()).join(' ');
    if (!text) text = line;
    else if (/[a-zæøåäöüß]-$/i.test(text) && /^[a-zæøåäöüß]/.test(line)) text = text.slice(0, -1) + line;
    else text += ' ' + line;
  }
  return { text, rows };
}
async function paraLayer(v) {
  const { pg, page, vp, layer, rot } = v;
  if (rot % 360) return;
  let tc; try { tc = await page.getTextContent(); } catch (e) { return; }
  const used = new Set(S.edits.filter(e => e.pageId === pg.id).map(e => e.key));
  const runs = lineRuns(tc.items).filter(r => !used.has(`${pg.id}:${Math.round(r.x)}:${Math.round(r.y)}`));
  v.paraRuns = runs; v.paraStyles = tc.styles;
  const rect = r => { const [x1, y1, x2, y2] = app().viewRect(vp, [r.x - 1, r.y - r.size * .25, r.x + r.w + 1, r.y + r.size * .95]); return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) }; };
  for (const p of groupParas(runs)) {
    const rs = p.lines.map(rect), b = { left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) };
    const hit = document.createElement('button');
    hit.type = 'button'; hit.className = 'ed-para';
    hit.setAttribute('aria-label', T('blk.label') + ': ' + paraText(p.lines).text.slice(0, 80));
    Object.assign(hit.style, { left: b.left - 3 + 'px', top: b.top - 3 + 'px', width: b.right - b.left + 6 + 'px', height: b.bottom - b.top + 6 + 'px' });
    hit.onclick = () => makeBlock(v, p.lines);
    layer.appendChild(hit);
  }
  // drag a frame over lines: exactly those become one box
  layer.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.ed-block')) return;
    const lr = layer.getBoundingClientRect(), x0 = e.clientX - lr.left, y0 = e.clientY - lr.top;
    let frame = null;
    const move = ev => {
      const x = ev.clientX - lr.left, y = ev.clientY - lr.top;
      if (!frame && Math.hypot(x - x0, y - y0) < 8) return;
      if (!frame) { frame = document.createElement('div'); frame.className = 'ed-frame'; layer.appendChild(frame); }
      Object.assign(frame.style, { left: Math.min(x, x0) + 'px', top: Math.min(y, y0) + 'px', width: Math.abs(x - x0) + 'px', height: Math.abs(y - y0) + 'px' });
    };
    const up = ev => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      if (!frame) return;
      const f = frame.getBoundingClientRect(); frame.remove();
      const swallow = c => { c.stopPropagation(); c.preventDefault(); removeEventListener('click', swallow, true); };
      addEventListener('click', swallow, true); setTimeout(() => removeEventListener('click', swallow, true), 50);
      const inside = (v.paraRuns || []).filter(r => { const b = rect(r), cx = lr.left + (b.left + b.right) / 2, cy = lr.top + (b.top + b.bottom) / 2; return cx >= f.left && cx <= f.right && cy >= f.top && cy <= f.bottom; });
      if (inside.length) makeBlock(v, inside);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}
function makeBlock(v, runs) {
  const { pg, page, vp, canvas, dpr } = v;
  if (v.rot % 360) { app().toast(T('blk.rotated')); return; }
  const id = ++uid, { text, rows } = paraText(runs);
  const first = runs.slice().sort((a, b) => b.y - a.y || a.x - b.x)[0];
  const [x1, y1, x2, y2] = app().viewRect(vp, [first.x, first.y - first.size * .25, first.x + first.w, first.y + first.size * .95]);
  const c = sampleColours(canvas, dpr, { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });
  const font = fontStyle(page, first.fontName, v.paraStyles || {});
  const fam = cssName(page, first.fontName);
  for (const r of runs) {
    const key = `${pg.id}:${Math.round(r.x)}:${Math.round(r.y)}`;
    S.edits = S.edits.filter(e => e.key !== key);
    S.edits.push({ key, pageId: pg.id, x: r.x, y: r.y, w: r.w, size: r.size, orig: r.str, text: '', font: fontStyle(page, r.fontName, v.paraStyles || {}), ink: c.ink, bg: c.bg, block: id });
  }
  const size = first.size, gaps = rows.slice(1).map((w, i) => rows[i].y - w.y);
  const lh = gaps.length ? Math.min(size * 1.8, Math.max(size * 1.05, gaps.reduce((a, b) => a + b, 0) / gaps.length)) : size * 1.2;
  const x = Math.min(...runs.map(r => r.x)), right = Math.max(...runs.map(r => r.x + r.w));
  // The text exactly as it is drawn (its own font, size and colour): this area of the page moves as it is,
  // until the words themselves are changed.
  const src = { doc: pg.doc, index: pg.index, x1: x - 1, x2: right + 1, y1: Math.min(...runs.map(r => r.y - r.size * .3)), y2: Math.max(...runs.map(r => r.y + r.size * 1.0)) };
  const [sx1, sy1, sx2, sy2] = app().viewRect(vp, [src.x1, src.y1, src.x2, src.y2]);
  const cx = Math.min(sx1, sx2) * dpr, cy = Math.min(sy1, sy2) * dpr, cw = Math.abs(sx2 - sx1) * dpr, ch = Math.abs(sy2 - sy1) * dpr;
  const snap = document.createElement('canvas'); snap.width = Math.max(1, Math.round(cw)); snap.height = Math.max(1, Math.round(ch));
  snap.getContext('2d').drawImage(canvas, cx, cy, cw, ch, 0, 0, snap.width, snap.height);
  SNAPS.set(id, snap.toDataURL('image/png'));
  S.blocks.push({ id, pageId: pg.id, x: src.x1, top: src.y2, w: src.x2 - src.x1, h: src.y2 - src.y1, src, retype: false, size, lh: lh / size, text, orig: text, font, cssName: fam, ink: c.ink,
    // one line stays one line; centred text stays centred
    single: rows.length === 1, align: Math.abs((x + right) / 2 - (page.view[0] + page.view[2]) / 2) < size * 1.5 && right - x < (page.view[2] - page.view[0]) * .8 && !atMargin(pg, x) ? 'center' : 'left', cx: (x + right) / 2 });
  S.dirty = true; v.job++; fillLayer(v).then(() => { const el = v.layer.querySelector(`.ed-block[data-id="${id}"]`); if (el) el.focus(); });
  updateFinish();
}
function refreshPage(id) { const o = S.pv && S.pv.views.get(id); if (o && o.drawn) { o.job++; fillLayer(o); } }
function blockBox(v, b) {
  const { vp, layer } = v, k = vp.scale;
  const el = document.createElement('div');
  el.className = 'ed-block'; el.dataset.id = b.id;
  const live = S.pages.filter(p => !p.deleted);
  const pic = !b.retype && SNAPS.has(b.id);
  el.tabIndex = pic ? 0 : -1; el.classList.toggle('ed-block-pic', pic);
  el.setAttribute('aria-label', T('blk.label'));
  el.innerHTML = `<div class="ed-block-bar">
      <button type="button" class="ed-ico ed-grip2" data-b="move" title="${esc(T('blk.move'))}" aria-label="${esc(T('blk.move'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3m3-3 3 3M12 21l-3-3m3 3 3-3M3 12l3-3m-3 3 3 3M21 12l-3-3m3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      ${pic ? `<button type="button" class="ed-ico ed-rewrite" data-b="rewrite" title="${esc(T('blk.rewriteTip'))}">✎ ${esc(T('blk.rewrite'))}</button>` : `<button type="button" class="ed-ico" data-b="smaller" title="${esc(T('blk.smaller'))}" aria-label="${esc(T('blk.smaller'))}">A−</button>
      <button type="button" class="ed-ico" data-b="bigger" title="${esc(T('blk.bigger'))}" aria-label="${esc(T('blk.bigger'))}">A+</button>
      <button type="button" class="ed-ico" data-b="bold" aria-pressed="${!!b.font.bold}" title="${esc(T('blk.bold'))}" aria-label="${esc(T('blk.bold'))}"><b>B</b></button>`}
      <label class="ed-blk-page" title="${esc(T('blk.toPage'))}"><span class="sr-only">${esc(T('blk.toPage'))}</span><select>${live.map((p, i) => `<option value="${p.id}"${p.id === b.pageId ? ' selected' : ''}>${esc(T('ed.page', { n: i + 1 }))}</option>`).join('')}</select></label>
      <button type="button" class="ed-ico" data-b="restore" title="${esc(T('blk.restore'))}" aria-label="${esc(T('blk.restore'))}">${ICON.undo}</button>
      <button type="button" class="ed-ico" data-b="delete" title="${esc(T('blk.delete'))}" aria-label="${esc(T('blk.delete'))}">${ICON.del}</button>
    </div>${pic ? `<img class="ed-block-img" alt="" draggable="false" src="${SNAPS.get(b.id)}">` : `<textarea rows="1" spellcheck="true" aria-label="${esc(T('blk.label'))}"></textarea><span class="ed-block-w" title="${esc(T('blk.width'))}" aria-hidden="true"></span>`}`;
  const ta = el.querySelector('textarea') || el.querySelector('img');
  const style = () => {
    const [vx, vy] = vp.convertToViewportPoint(b.x, b.top);
    Object.assign(el.style, { left: vx + 'px', top: vy + 'px', width: b.w * k + 'px' });
    if (pic) { ta.style.width = b.w * k + 'px'; ta.style.height = b.h * k + 'px'; return; }
    Object.assign(ta.style, { fontFamily: (b.cssName && !b.restyled ? `"${b.cssName}", ` : '') + CSS_FONT[b.font.family], fontWeight: b.font.bold ? '700' : '400', fontStyle: b.font.italic ? 'italic' : 'normal', fontSize: b.size * k + 'px', lineHeight: b.size * b.lh * k + 'px', color: `rgb(${b.ink})` });
    ta.style.textAlign = b.align || 'left';
    if (b.single && !b.text.includes('\n')) { // grow sideways with the text (around the middle when centred)
      ta.style.whiteSpace = 'pre';
      const m = (blockBox.ctx || (blockBox.ctx = document.createElement('canvas').getContext('2d')));
      m.font = `${ta.style.fontStyle} ${ta.style.fontWeight} ${ta.style.fontSize} ${ta.style.fontFamily}`;
      const need = m.measureText(b.text).width / k + b.size * .4;
      if (need > b.w) { b.w = need; if (b.align === 'center' && b.cx) b.x = b.cx - b.w / 2; const [vx] = vp.convertToViewportPoint(b.x, b.top); el.style.left = vx + 'px'; el.style.width = b.w * k + 'px'; }
    } else ta.style.whiteSpace = '';
    ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px';
  };
  if (!pic) { ta.value = b.text; ta.addEventListener('input', () => { b.text = ta.value; S.dirty = true; style(); }); }
  const bar = el.querySelector('.ed-block-bar');
  const btn = n => bar.querySelector(`[data-b="${n}"]`) || {};
  // Rewrite: from here on the text is typed again, in the closest standard font, at the same size
  btn('rewrite').onclick = () => {
    b.retype = true; S.dirty = true;
    const o = S.pv.views.get(b.pageId); if (o) { o.job++; fillLayer(o).then(() => { const t = o.layer.querySelector(`.ed-block[data-id="${b.id}"] textarea`); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }); }
  };
  bar.addEventListener('pointerdown', e => { if (e.target.closest('[data-b="move"]') === null && e.target.tagName !== 'SELECT') e.preventDefault(); });
  btn('smaller').onclick = () => { b.size = Math.max(5, Math.round((b.size - 1) * 2) / 2); S.dirty = true; style(); };
  btn('bigger').onclick = () => { b.size = Math.min(96, Math.round((b.size + 1) * 2) / 2); S.dirty = true; style(); };
  btn('bold').onclick = e => { b.font = { ...b.font, bold: !b.font.bold }; b.restyled = true; e.currentTarget.setAttribute('aria-pressed', String(b.font.bold)); S.dirty = true; style(); };
  bar.querySelector('[data-b="restore"]').onclick = () => { S.blocks = S.blocks.filter(x => x !== b); S.edits = S.edits.filter(x => x.block !== b.id); S.dirty = true; renderPage(); };
  bar.querySelector('[data-b="delete"]').onclick = () => { S.blocks = S.blocks.filter(x => x !== b); S.dirty = true; el.remove(); updateFinish(); };
  bar.querySelector('select').onchange = e => moveBlockTo(b, +e.target.value, null);
  // drag to move: anywhere on this page or onto another one
  const startMove = e => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); el.focus({ preventScroll: true });
    const r0 = el.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top - (ta.offsetTop || 0);
    el.classList.add('dragging');
    const ghost = el.cloneNode(true); ghost.classList.add('ed-ghost'); ghost.style.width = r0.width + 'px'; document.body.appendChild(ghost);
    el.style.visibility = 'hidden';
    const at = ev => { ghost.style.left = ev.clientX - ox + 'px'; ghost.style.top = ev.clientY - oy - (ta.offsetTop || 0) + 'px'; };
    at(e);
    const move = ev => {
      at(ev);
      const body = S.pv.body.getBoundingClientRect(); // scroll the pages when dragging near the top or bottom
      if (ev.clientY > body.bottom - 40) S.pv.body.scrollBy(0, 18); else if (ev.clientY < body.top + 40) S.pv.body.scrollBy(0, -18);
    };
    const up = ev => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      ghost.remove(); el.style.visibility = ''; el.classList.remove('dragging');
      const tx = ev.clientX - ox, ty = ev.clientY - oy; // where the text's top-left corner was dropped
      for (const o of S.pv.views.values()) {
        const sr = o.stage.getBoundingClientRect();
        if (ev.clientX >= sr.left && ev.clientX <= sr.right && ev.clientY >= sr.top && ev.clientY <= sr.bottom) {
          if (o.rot % 360) { app().toast(T('blk.rotated')); return; }
          const [px, py] = o.vp.convertToPdfPoint(tx - sr.left, ty - sr.top);
          moveBlockTo(b, o.pg.id, [px, py]); return;
        }
      }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  bar.querySelector('[data-b="move"]').addEventListener('pointerdown', startMove);
  // the text itself can be dragged too, as long as it isn't being typed in
  if (pic) ta.addEventListener('pointerdown', startMove);
  // drag the right edge to change the width; the text wraps again
  if (pic) ta.addEventListener('dblclick', () => btn('rewrite').onclick());
  if (!pic) el.querySelector('.ed-block-w').addEventListener('pointerdown', e => {
    e.preventDefault();
    const x0 = e.clientX, w0 = b.w;
    const move = ev => { b.w = Math.max(b.size * 3, w0 + (ev.clientX - x0) / k); style(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); S.dirty = true; };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  layer.appendChild(el); style();
  return el;
}
function moveBlockTo(b, pageId, at) {
  const from = b.pageId, o = S.pv.views.get(pageId);
  if (o) { // keep it on the page
    const [, , pw, ph] = o.page.view;
    if (at) [b.x, b.top] = at;
    b.x = Math.min(Math.max(o.page.view[0], b.x), pw - Math.min(b.w, pw - o.page.view[0]) );
    b.top = Math.min(Math.max(o.page.view[1] + (b.retype || !b.h ? b.size : b.h), b.top), ph);
    if (b.w > pw - b.x) b.w = Math.max(b.size * 3, pw - b.x);
  }
  if (b.cx !== undefined) b.cx = b.x + b.w / 2;
  b.pageId = pageId; S.dirty = true;
  refreshPage(from); if (pageId !== from) refreshPage(pageId);
  if (pageId !== from && !at) scrollToPage(pageId, true);
  updateFinish();
}
// Wrap a box's text to its width, measured with the font(s) it will be written in
function wrapBlock(b, width, text) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? line + ' ' + word : word;
      if (!line || width(tryLine) <= b.w) line = tryLine; else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

// ---------- never lose work ----------
// While the editor is open, the PDFs and the changes are kept in this browser's own
// storage (IndexedDB, on this device only). If the tab is closed or the browser crashes,
// the next visit offers to carry on. Saving or discarding removes the copy.
const draftDb = () => new Promise((ok, no) => { const r = indexedDB.open('lunaverta-draft', 1); r.onupgradeneeded = () => r.result.createObjectStore('d'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function draftDo(fn) { const db = await draftDb(); try { return await new Promise((ok, no) => { const tx = db.transaction('d', 'readwrite'), st = tx.objectStore('d'); let out; const r = fn(st); if (r) r.onsuccess = () => { out = r.result; }; tx.oncomplete = () => ok(out); tx.onerror = tx.onabort = () => no(tx.error); }); } finally { db.close(); } }
let draftFiles = 0, draftTimer = 0;
// The PDFs are kept as plain bytes with their names: a private window in Safari refuses to keep a File in IndexedDB.
const draftFile = async f => ({ name: f.name, type: f.type, lastModified: f.lastModified, buf: await f.arrayBuffer() });
const fromDraft = f => f instanceof Blob ? f : new File([f.buf], f.name, { type: f.type, lastModified: f.lastModified }); // a File: kept by an earlier version
function keepDraft() {
  if (!S || H.i <= 0 || !window.indexedDB) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(async () => {
    if (!S) return;
    try {
      const docs = S.docs.length;
      if (docs !== draftFiles) { const kept = await Promise.all(S.docs.map(d => draftFile(d.file))); await draftDo(st => st.put(kept, 'files')); draftFiles = docs; }
      if (!S) return;
      await draftDo(st => st.put({ when: Date.now(), names: S.docs.map(d => d.file.name), state: snap(), view: S.view, current: S.current }, 'state'));
    } catch (e) { /* storage full or blocked (private mode): editing goes on without a copy */ }
  }, 800);
}
function dropDraft() { clearTimeout(draftTimer); draftFiles = 0; if (window.indexedDB) draftDo(st => { st.delete('state'); st.delete('files'); }).catch(() => {}); }
async function resume() {
  let files, d;
  try { files = await draftDo(st => st.get('files')); d = await draftDo(st => st.get('state')); } catch (e) { files = null; }
  if (!files || !d) { app().toast(T('draft.gone')); dropDraft(); return; }
  await open(files.map(fromDraft));
  if (!S) return;
  const o = JSON.parse(d.state);
  H.quiet = true;
  Object.assign(S, { pages: o.pages, texts: o.texts, blocks: o.blocks || [], edits: o.edits, boxes: o.boxes, fields: o.fields || [], images: o.images, marks: o.marks || [], values: o.values, watermark: o.wm || null, pageNums: o.nums || null });
  uid = Math.max(uid, ...[...d.state.matchAll(/"id":(\d+)/g)].map(m => +m[1]));
  H.quiet = false; S.dirty = true; draftFiles = files.length;
  const cur = d.current && S.pages.find(p => p.id === d.current && !p.deleted);
  if (d.view === 'page' && cur) { S.view = 'page'; S.current = cur.id; } else S.view = 'grid'; // back where the work was left
  render();
  app().toast(T('draft.back'), true);
}


// ---------- percentage on the prices in a quote ----------
// A salesperson's request: put 8 % on the prices of a supplier's quote or order confirmation (or a
// different % per line, as in the ERP), and have the sums worked out again. Suppliers lay these out
// in many ways, so the amounts are understood from the numbers more than from the words:
//  - a line is a block: the row with the item and the rows under it (discounts, net price);
//  - in a row, quantity × unit price = amount tells which number is the quantity (never changed);
//  - percentages (discounts, "25% moms") are never changed;
//  - a sum is recognised by its value: the lines added up (subtotal), a clean share of that (VAT),
//    or the two together (total), whatever the supplier calls it.
// The new amounts go in as ordinary text edits (the PDF's own font, right-aligned where the column
// is), so they show on the page, can be changed by hand and undone like any other edit.
const MK_SUMWORD = /(subtotal|sub-total|i ?alt|total|netto ?beløb|nettobeløb|beløb|at betale|til betaling|samlet|moms|vat|mwst|mva|iva|tva|tax|gesamt|summe|summa|delsum|zwischensumme|att betala|å betale)/i;
const MK_SUBROW = /(rabat|netto ?pris|nettopris|net price|discount|skonto|nachlass|tillæg i %)/i;
const MK_VAT = /(moms|merværdi|\bvat\b|value added|mwst|\bust\b|umsatzsteuer|mehrwertsteuer|\bmva\b|merverdiavgift|mervärdes|\biva\b|i\.v\.a|\btva\b|t\.v\.a|\btax\b|\bbtw\b|\balv\b|\bgst\b)/i;
// about VAT, but not a VAT amount: the amount it is worked out on, a sum with or without it, a part that has none
const MK_NOVAT = /(momsfri|moms-fri|uden moms|u\/moms|eks(kl)?\.? ?moms|ex\.? ?moms|excl|exkl|ohne|sans|sin iva|free|zero|inkl\.? ?moms|incl|inkl|med moms|m\/moms|grundlag|pligtig|basis|\bbase\b|netto)/i;
const MK_NET = /(netto ?pris|nettopris|net price|netto)/i;
// a sum carried from the foot of one page to the top of the next
const MK_CARRY = /(transport|overf[øo]r|carried|brought forward|übertrag|report\b|suma y sigue|fortsættes)/i;
// rounding to whole kroner (or 50 øre) at the end
const MK_ROUND = /(afrund|avrund|rounding|rundung|redondeo|arrondi)/i;
// what the columns of the lines are called, for telling a quantity from a price when both have two decimals
const MK_HEAD = { qty: /^(antal|ant\.?|stk\.?|mængde|kvantum|qty\.?|quantity|menge|anzahl|antall|kvantitet|cantidad|cant\.?|quantité|qté)\b/i, price: /(pris|price|preis|precio|prix|\bá\b|p\.u\.)/i, amount: /(beløb|i ?alt|total|amount|betrag|gesamt|summe?\b|belopp|importe|montant)/i };
// the rates at home, for a VAT amount that is a little off and has no rate beside it
const MK_HOME = { da: [25], sv: [25, 12, 6], no: [25, 15, 12], de: [19, 7], fr: [20, 10, 5.5, 2.1], es: [21, 10, 4], en: [20, 25, 21, 19, 5] };
// VAT rates in use; a rate written on the page is always taken first
const MK_RATES = [25, 20, 21, 19, 12, 6, 7, 10, 15, 5.5, 24, 23, 22, 18, 17, 16, 14, 13.5, 13, 9.5, 9, 8.1, 8, 7.7, 5, 4.8, 4, 3.8, 3, 2.6, 2.5, 2.1];
// Numbers in a run: the decimal mark is worked out per document (1.234,56 or 1,234.56). Thousands are written
// with a mark (12.345,67), with a space (12 345,67: only where the document writes them so) or not at all
// (12345,67). A space that was put in between two pieces of text is never part of a number.
function mkTokens(str, dec, o = {}) {
  let s = str;
  if (o.joins && o.joins.length) { const a = [...s]; for (const i of o.joins) if (a[i] === ' ') a[i] = '\u0001'; s = a.join(''); }
  const th = (dec === ',' ? '[.\\u00a0\\u202f' : '[,\\u00a0\\u202f') + (o.space ? ' ' : '') + ']', d = dec === ',' ? ',' : '\\.';
  const re = new RegExp(`(?<![\\w.,/-])([-−])?(\\d{1,3}(?:${th}\\d{3})+|\\d+)(?:${d}(\\d+|-))?(-(?=\\s|$))?(?![\\w/]|[.,]\\d)`, 'g');
  const out = [];
  for (const m of s.matchAll(re)) {
    const [raw, neg, int, frac, negAfter] = m, rest = s.slice(m.index + raw.length);
    const pct = /^\s*%/.test(rest);
    const kind = pct ? 'pct' : frac === '-' ? 'money' : frac && frac.length === 2 ? 'money' : frac ? 'num' : 'int';
    const v = parseFloat(int.replace(/\D/g, '') + '.' + (frac && frac !== '-' ? frac : '0')) * (neg || negAfter ? -1 : 1);
    const sep = (int.match(/\D/) || [''])[0];
    out.push({ i0: m.index, i1: m.index + raw.length, raw, v, kind, places: frac === '-' ? 0 : (frac || '').length, fmt: { neg: neg || negAfter || '', after: !!negAfter, sep, dash: frac === '-', dec } });
  }
  return out;
}
const mkRound = (v, places) => { const k = 10 ** places; return Math.round((v + Math.sign(v) * 1e-9) * k) / k; };
function mkFormat(v, t) {
  const f = t.fmt, a = Math.abs(v), places = t.places, k = 10 ** places;
  const n = Math.round(a * k + 1e-9), whole = Math.floor(n / k), part = String(n % k).padStart(places, '0');
  // the document's own way with thousands (f.doc), which may be none at all
  const sep = f.doc ? f.sep : f.sep || (f.dec === ',' ? '.' : ','), int = sep ? String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, sep) : String(whole);
  const num = int + (f.dash ? f.dec + '-' : places ? f.dec + part : '');
  if (v >= 0) return num;
  const m = f.neg || '-';
  return f.after ? num + m : m + num;
}
// The amount a row adds up to (the person may have pointed at another one): the one under the column
// called "Beløb" if the columns have names, else the last amount in the row.
const mkTotal = row => row.forceTotal || row.headTotal || row.money.at(-1);
// A number's own place on the page, so a correction can be kept: page, run and position in the run.
const mkKey = (P, t) => `${P.pg.id}|${Math.round(t.run.x)}|${Math.round(t.run.y)}|${t.i0}`;
// A row's words without numbers, for remembering a correction on the next document from the same supplier.
const mkLabelKey = row => row.words.toLowerCase().replace(/[^a-zæøåäöüéèß]+/g, ' ').trim();
const mkRight = t => t.run.x + t.run.w * t.i1 / Math.max(1, t.run.str.length);
const mkLeft = t => t.run.x + t.run.w * t.i0 / Math.max(1, t.run.str.length);
const mkNear = (a, b, places = 2) => Math.abs(a - b) < (places >= 2 ? .05 : .6);
const mkOrder = (pages, P, row) => pages.indexOf(P) * 1e6 - row.y;
async function mkScan(ov = new Map(), rules = []) {
  // 1. Every row of every page, with its number tokens.
  const pages = [];
  let commas = 0, dots = 0, marked = 0, spaced = 0, bare = 0;
  for (const pg of S.pages.filter(p => !p.deleted)) {
    const page = await S.docs[pg.doc].js.getPage(pg.index + 1);
    let tc; try { tc = await page.getTextContent(); } catch (e) { continue; }
    const runs = lineRuns(tc.items);
    for (const r of runs) {
      commas += (r.str.match(/\d,\d{2}(?!\d)/g) || []).length; dots += (r.str.match(/\d\.\d{2}(?!\d)/g) || []).length;
      // how thousands are written: 12.345,67, 12 345,67 or 12345,67
      marked += (r.str.match(/\d[.,\u00a0\u202f]\d{3}[.,]\d{2}(?!\d)/g) || []).length; bare += (r.str.match(/(?<![\d.,\u00a0\u202f ])\d{4,}[.,]\d{2}(?!\d)/g) || []).length;
      for (const m of r.str.matchAll(/\d \d{3}[.,]\d{2}(?!\d)/g)) if (!(r.joins || []).includes(m.index + 1)) spaced++;
    }
    pages.push({ pg, page, tc, runs, width: page.view[2] - page.view[0], left: page.view[0] });
  }
  const dec = commas >= dots ? ',' : '.';
  const space = spaced > 0 && marked === 0, tokOpt = r => ({ space, joins: r.joins });
  // the document's way with thousands, for amounts that grow past 999
  const docSep = space ? ' ' : bare > marked ? '' : null;
  const blocks = [], sums = [];
  for (const P of pages) {
    const rows = [];
    for (const r of P.runs.slice().sort((a, b) => b.y - a.y || a.x - b.x)) {
      let row = rows.find(w => Math.abs(w.y - r.y) < Math.max(w.size, r.size) * .45);
      if (!row) rows.push(row = { y: r.y, size: r.size, runs: [] });
      row.runs.push(r);
    }
    rows.sort((a, b) => b.y - a.y);
    P.rows = rows;
    for (const row of rows) {
      row.P = P;
      row.runs.sort((a, b) => a.x - b.x);
      row.toks = [];
      row.runs.forEach((r, ri) => mkTokens(r.str, dec, tokOpt(r)).forEach(t => {
        // "-32,00" followed by a separate "%" run is a percentage too
        if (t.kind !== 'pct' && t.i1 === r.str.length && row.runs[ri + 1] && /^\s*%/.test(row.runs[ri + 1].str)) t.kind = 'pct';
        if (docSep !== null && !t.fmt.sep) { t.fmt.sep = docSep; t.fmt.doc = true; }
        row.toks.push({ ...t, run: r });
      }));
      row.money = row.toks.filter(t => t.kind === 'money');
      row.label = row.runs.map(r => r.str).join(' ').replace(/\s+/g, ' ').trim();
      row.words = row.runs.map(r => mkTokens(r.str, dec, tokOpt(r)).reduceRight((s, t) => t.kind === 'pct' ? s : s.slice(0, t.i0) + s.slice(t.i1), r.str)).join(' ').replace(/\s+/g, ' ').trim();
      row.x0 = row.runs[0].x - P.left;
    }
    // the names over the columns of the lines, where there are any: "Antal", "Pris", "Beløb"
    const head = rows.find(row => !row.money.length && row.runs.filter(r => MK_HEAD.qty.test(r.str.trim()) || MK_HEAD.price.test(r.str) || MK_HEAD.amount.test(r.str)).length >= 2);
    P.head = head ? head.runs.map(r => ({ x0: r.x, x1: r.x + r.w, kind: MK_HEAD.qty.test(r.str.trim()) ? 'qty' : MK_HEAD.price.test(r.str) ? 'price' : MK_HEAD.amount.test(r.str) ? 'amount' : '' })).filter(h => h.kind) : [];
    // the amount under the column called "Beløb": the one whose right (or left) edge is nearest to the name's
    for (const h of P.head.filter(h => h.kind === 'amount')) for (const row of rows) if (row !== head && row.y < head.y && row.money.length > 1 && !row.headTotal) {
      const t = row.money.map(t => ({ t, d: Math.min(Math.abs(h.x1 - mkRight(t)), Math.abs(h.x0 - mkLeft(t))) })).sort((a, b) => a.d - b.d)[0];
      if (t.d < 16) row.headTotal = t.t;
    }
  }
  // 2. Lines (blocks) until the sums start. The sums start at a row that is no line itself (no quantity × price)
  // and holds the lines added up, or that is named as a sum and sits in the right part of the page, or that is
  // the VAT of the lines. A sum carried over to the next page, or a line with quantity × price further down,
  // means that the lines go on.
  let cur = null, inSums = false;
  const lineSum = () => blocks.reduce((s, b) => s + mkTotal(b.rows.at(-1)).v, 0);
  for (const P of pages) for (const row of P.rows) {
    if (!row.money.length) {
      if (!inSums && cur && /[a-zæøå]{3}/i.test(row.words) && cur.text.length < 1 && !/^(ean|tun\.?nr|db\.?nr)/i.test(row.words)) cur.text.push(row);
      continue;
    }
    const pair = mkPair(row), run = lineSum(), any = blocks.length > 0, word = MK_SUMWORD.test(row.words) && !MK_SUBROW.test(row.words);
    const adds = any && Math.abs(run) > .005 && row.money.some(t => mkNear(t.v, run, t.places));
    if (!inSums && !pair && adds && MK_CARRY.test(row.words)) { for (const t of row.money) sums.push({ P, row, tok: t }); cur = null; continue; }
    if (!inSums && !pair && any) {
      const vat = MK_VAT.test(row.words) && MK_RATES.some(r => mkNear(row.money.at(-1).v, run * r / 100));
      if ((word && row.x0 > P.width * .35) || (adds && (blocks.length > 1 || word)) || vat) inSums = true;
    }
    if (inSums && pair) inSums = false; // a line again: what came before it was a sum on the way
    if (inSums) { for (const t of row.money) sums.push({ P, row, tok: t }); cur = null; continue; }
    if (cur && MK_SUBROW.test(row.words)) cur.rows.push(row);
    else { cur = { P, rows: [row], text: [], pct: 0 }; blocks.push(cur); }
  }
  // Remembered corrections for this supplier, matched by a row's words and the number's column.
  let applied = 0;
  if (rules.length) for (const P of pages) for (const row of P.rows) for (const t of row.toks) {
    if (t.kind !== 'money' && t.kind !== 'num') continue;
    const k = mkKey(P, t), lk = mkLabelKey(row);
    if (ov.has(k)) continue;
    const r = rules.find(r => r.label === lk && Math.abs(r.col - mkRight(t)) < 8);
    if (r) { ov.set(k, r.role); applied++; }
  }
  mkOverride(pages, blocks, sums, ov);
  // What a line is called: the text left of its quantity and price columns (the description).
  const leftOf = (runs, x) => runs.filter(r => r.x + r.w <= x + .5).map(r => r.str).join(' ').replace(/\s+/g, ' ').trim();
  for (const b of blocks) {
    const first = b.rows[0]; first.pair = mkPair(first);
    for (const r of b.rows.slice(1)) r.pair = mkPair(r);
    const cols = [first.pair && first.pair.q, first.pair && first.pair.u, first.pair && first.pair.gross && first.pair.gross.g, first.forceUnit, mkTotal(first), ...first.money].filter(Boolean);
    b.xq = Math.min(...cols.map(t => t.run.x));
    b.label = [leftOf(first.runs, b.xq), ...b.text.map(row => leftOf(row.runs, b.xq))].filter(Boolean).join(' · ') || first.words;
    b.total = mkTotal(b.rows.at(-1));
  }
  // What a sum is called: the words before it in its row, or, in a footer across the page, the name over it.
  for (const s of sums) {
    const row = s.row, t = s.tok, at = row.toks.indexOf(t), prev = row.toks.slice(0, at).filter(x => x.kind === 'money').at(-1);
    let text = '';
    for (const r of row.runs) {
      if (r.x > t.run.x || (prev && r.x < prev.run.x)) continue;
      text += ' ' + r.str.slice(prev && r === prev.run ? prev.i1 : 0, r === t.run ? t.i0 : r.str.length);
    }
    s.words = text.replace(/\s+/g, ' ').trim();
    if (!/[a-zæøåäöüß]{2}/i.test(s.words)) { // no words of its own: the name over it
      const x0 = mkLeft(t), x1 = mkRight(t), over = s.P.rows.filter(w => w.y > row.y && w.y - row.y < row.size * 4).sort((a, b) => a.y - b.y)
        .map(w => w.runs.filter(r => /[a-zæøåäöüß]{2}/i.test(r.str) && r.x < x1 + 4 && r.x + r.w > x0 - 4).sort((a, b) => Math.abs(a.x + a.w - x1) - Math.abs(b.x + b.w - x1))[0]).find(Boolean);
      if (over) { s.words = over.str.replace(/\s+/g, ' ').trim(); s.above = true; } else s.words = row.words;
    }
    s.pcts = mkTokens(s.words, dec).filter(x => x.kind === 'pct').map(x => Math.abs(x.v));
    s.label = s.words.replace(/[:\s]+$/, '') || row.words;
  }
  // right- or left-aligned: amounts that share a right edge are a right-aligned column
  const runsWithMoney = [...new Set([...blocks.flatMap(b => b.rows), ...sums.map(s => s.row)].flatMap(r => r.toks.filter(t => t.kind !== 'pct').map(t => t.run)))];
  for (const r of runsWithMoney) {
    const right = r.x + r.w;
    const sameRight = runsWithMoney.filter(o => o !== r && Math.abs(o.x + o.w - right) < 1.5).length, sameLeft = runsWithMoney.filter(o => o !== r && Math.abs(o.x - r.x) < 1.5).length;
    r.align = sameLeft > sameRight ? 'left' : 'right';
  }
  return { blocks, sums, dec, pages, applied, tokOpt };
}
// the name over a number's column: 'qty', 'price', 'amount' or ''
function mkCol(P, t) {
  if (!P || !P.head || !P.head.length) return '';
  const x0 = mkLeft(t), x1 = mkRight(t);
  const h = P.head.map(h => ({ h, d: Math.min(Math.abs(h.x1 - x1), Math.abs(h.x0 - x0)) })).filter(x => x.d < 16).sort((a, b) => a.d - b.d)[0];
  return h ? h.h.kind : '';
}
// In a row, quantity × unit price = the row's amount tells which number is the quantity. Suppliers also print
// a discount in per cent, a price per 100 or per 1000, or a net price beside the list price: the sum that
// holds on the page is the one that is kept. Where a quantity is printed with two decimals like a price, the
// names over the columns say which is which, and without names the quantity is the one to the left.
function mkPair(row) {
  const usual = mkTotal(row);
  if (row.forceTotal || row.money.length < 3) return mkPairFor(row, usual);
  // The line's amount is the one that quantity × price gives, plainly. Where the usual one (under "Beløb", or the
  // last in the row) is not that, another one may be: the last can be the amount with VAT, or the line's VAT.
  const plain = row.money.map(t => ({ t, p: mkPairFor(row, t) })).filter(x => x.p && x.p.per === 1 && !x.p.d);
  const pick = plain.find(x => x.t === usual) || plain[0];
  if (pick) { if (pick.t !== usual) row.headTotal = pick.t; return pick.p; }
  return mkPairFor(row, usual);
}
function mkPairFor(row, total) {
  if (!total) return null;
  const sized = t => /^\s*[x×]\s*\d/i.test(t.run.str.slice(t.i1)) || /\d\s*[x×]\s*$/i.test(t.run.str.slice(0, t.i0)); // "45 x 95": a size
  const P = row.P, nums = row.toks.filter(t => t.kind !== 'pct' && t !== total && !sized(t));
  const units = row.forceUnit ? [row.forceUnit] : nums.filter(t => t.kind === 'money' || t.kind === 'num');
  const pcts = row.toks.filter(t => t.kind === 'pct' && t.v > 0 && t.v < 100);
  const fits = (a, tol = .011) => Math.abs(a - total.v) <= tol + Math.abs(total.v) * 5e-6;
  let best = null;
  const take = (c, rank) => {
    const cu = mkCol(P, c.u), cq = mkCol(P, c.q);
    // the column called "Antal" is the quantity; without names, the quantity is the number nearest to the price, on its left
    // (the same number further left is part of the description: "plade 12 mm", 12 stk)
    const score = rank * 20 + (cq === 'qty' ? -8 : cq ? 3 : 0) + (cu === 'price' ? -3 : cu === 'qty' ? 8 : 0) + (mkLeft(c.q) < mkLeft(c.u) ? 0 : 1) + Math.min(3, Math.abs(mkRight(c.q) - mkLeft(c.u)) / 60);
    if (!best || score < best.score) best = { ...c, score };
  };
  for (const u of units) for (const q of nums) {
    if (q === u || !q.v) continue;
    for (const per of [1, 100, 1000]) {
      if (per > 1 && !new RegExp(per === 100 ? '(^|[^\\d.,])100(?![\\d.,]\\d|\\d)' : '(^|[^\\d.,])1[. ]?000(?![\\d.,]\\d|\\d)').test(row.label)) continue; // "pr. 100", "/1000"

      if (fits(u.v * q.v / per)) take({ u, q, per }, per === 1 ? 0 : 1);
      for (const d of pcts) if (fits(u.v * q.v * (1 - d.v / 100) / per)) take({ u, q, per, d }, per === 1 ? 2 : 3);
    }
  }
  if (!best) return null;
  // a list price and its discount beside the net price: net = list × (1 − discount)
  if (!best.d) for (const g of nums) for (const d of pcts) {
    if (g !== best.u && g !== best.q && g.kind === 'money' && Math.abs(g.v * (1 - d.v / 100) - best.u.v) <= .0051 + 1e-9) best.gross = { g, d };
  }
  return best;
}
// The person's corrections (number → what it is), applied to what the scan found:
// a line's amount, a fee (counted in the sums, no %), a unit price, a sum of a given kind, or nothing.
function mkOverride(pages, blocks, sums, ov) {
  const order = (P, row) => mkOrder(pages, P, row);
  if (ov.size) for (const P of pages) for (const row of P.rows) for (const t of row.toks) {
    const role = ov.get(mkKey(P, t)); if (!role) continue;
    const b = blocks.find(x => x.rows.includes(row)), si = sums.findIndex(x => x.tok === t);
    const dropSum = () => { for (let i = sums.length - 1; i >= 0; i--) if (sums[i].row === row) sums.splice(i, 1); };
    const dropRow = () => { if (!b) return; if (b.rows[0] === row) blocks.splice(blocks.indexOf(b), 1); else b.rows.splice(b.rows.indexOf(row), 1); };
    const asBlock = () => { if (b) return b; const nb = { P, rows: [row], text: [], pct: 0 }; blocks.push(nb); return nb; };
    if (role === 'none') { if (si >= 0) sums.splice(si, 1); if (b && mkTotal(row) === t) dropRow(); else if (row.forceUnit === t) row.forceUnit = null; }
    else if (role === 'fee') { dropSum(); asBlock().fee = true; row.forceTotal = t; }
    else if (role === 'line') { dropSum(); const nb = asBlock(); nb.fee = false; row.forceTotal = t; }
    else if (role === 'unit') { dropSum(); asBlock(); row.forceUnit = t; }
    else { dropRow(); if (si >= 0) sums[si].force = role; else sums.push({ P, row, tok: t, force: role }); }
  }
  blocks.sort((a, b) => order(a.P, a.rows[0]) - order(b.P, b.rows[0]));
  sums.sort((a, b) => order(a.P, a.row) - order(b.P, b.row) || a.tok.run.x - b.tok.run.x || a.tok.i0 - b.tok.i0);
}
// One row: the unit price takes the % and the amount becomes the new unit price × the quantity
// (the quantity stays), with the row's own discount or "per 100" as on the page. Without a quantity,
// every amount takes the %.
const MK_MEASURE = /^\s*(mm|cm|dm|m|m2|m²|m3|m³|km|g|kg|t|ton|l|ltr|liter|ml|cl|dl|stk|pk|pcs|rl|ps|kWh|W|V|A|bar|°|"|')(?![\wæøå])/i;
// The other amounts of a line that take the % too (a net price, a VAT amount of the line). Not the quantity, and
// not a number in the description: a measure ("12,50 mm", "1,20 x 2,40 m") or anything left of the quantity.
function mkAlso(row) {
  const total = mkTotal(row), p = row.pair, edge = p ? Math.min(...[p.q, p.u, p.gross && p.gross.g].filter(Boolean).map(mkLeft)) - .5 : -Infinity;
  return row.money.filter(t => {
    if (t === total || (p && (t === p.q || t === p.u || (p.gross && t === p.gross.g)))) return false;
    if (t === row.forceUnit) return true;
    const after = t.run.str.slice(t.i1), before = t.run.str.slice(0, t.i0);
    return mkLeft(t) >= edge && !MK_MEASURE.test(after) && !/^\s*[x×]\s*\d/i.test(after) && !/\d\s*[x×]\s*$/i.test(before);
  });
}
function mkRow(row, f, out) {
  const total = mkTotal(row), pair = row.pair;
  for (const t of mkAlso(row)) out.set(t, mkRound(t.v * f, t.places));
  if (row.forceUnit && row.forceUnit !== total) out.set(row.forceUnit, mkRound(row.forceUnit.v * f, row.forceUnit.places));
  if (pair) out.set(total, mkAmount(row, mkPrice(row, f, out), total));
  else out.set(total, mkRound(total.v * f, total.places));
  // the line's own VAT amount, or its amount with VAT: the line's per cent of its new amount
  const nt = out.get(total);
  for (const t of mkAlso(row)) for (const p of row.toks) {
    if (p.kind !== 'pct' || !(p.v > 0)) continue;
    if (Math.abs(t.v - total.v * p.v / 100) <= .011) out.set(t, mkRound(nt * p.v / 100, t.places));
    else if (Math.abs(t.v - total.v * (1 + p.v / 100)) <= .011) out.set(t, mkRound(nt * (1 + p.v / 100), t.places));
  }
}
// the row's new unit price: its own price × f, or, beside a list price with a discount, the new list price less the discount
function mkPrice(row, f, out, typed) {
  const p = row.pair, g = p.gross;
  let nu = typed != null ? mkRound(typed, p.u.places) : mkRound(p.u.v * f, p.u.places);
  if (g && typed == null) { const ng = mkRound(g.g.v * f, g.g.places); out.set(g.g, ng); nu = mkRound(ng * (1 - g.d.v / 100), p.u.places); }
  else if (g) out.set(g.g, mkRound(nu / (1 - g.d.v / 100), g.g.places));
  out.set(p.u, nu);
  return nu;
}
const mkAmount = (row, nu, total) => { const p = row.pair; return mkRound(nu * p.q.v * (p.d ? 1 - p.d.v / 100 : 1) / (p.per || 1), total.places); };
// A percentage as a price factor. Tradespeople usually think in contribution margin (dækningsgrad):
// 8 % DG means 8 % of the selling price is the margin, so the price is cost ÷ 0.92 (+8.7 %).
// As a plain markup, 8 % is cost × 1.08. A minus is always a plain discount.
function mkFactor(scan, pct) {
  const p = pct || 0;
  if (scan.basis === 'dg' && p > 0) return p < 100 ? 1 / (1 - p / 100) : 1;
  return 1 + p / 100;
}
const mkUnit = row => row.forceUnit || (row.pair && row.pair.u) || null;
function mkCompute(scan) {
  const out = new Map(); // token → new value
  const asLine = scan.mode === 'line';
  for (const b of scan.blocks) {
    const [first, ...rest] = b.rows, G = mkTotal(first), unit = mkUnit(first);
    // a price typed by the person wins over the %: the line's other amounts follow it in proportion
    const over = b.fee ? null : b.over;
    let f = asLine || b.fee ? 1 : mkFactor(scan, b.pct);
    if (over != null) f = unit && unit.v ? over / unit.v : G.v ? over / G.v : 1;
    mkRow(first, f, out);
    if (over != null && unit && first.pair) { const nu = first.pair.u === unit ? mkPrice(first, f, out, over) : mkRound(over, unit.places); out.set(unit, nu); out.set(G, mkAmount(first, nu, G)); }
    else if (over != null && !unit) out.set(G, mkRound(over, G.places));
    if (rest.length) {
      const G2 = out.get(G), last = b.rows.at(-1), N = mkTotal(last);
      const discRows = rest.filter(r => r !== last || !MK_NET.test(r.words)), disc = discRows.map(r => mkTotal(r));
      // gross + discounts = net in the original: keep it so after the change
      const holds = last !== first && MK_NET.test(last.words) && Math.abs(G.v + disc.reduce((s, t) => s + t.v, 0) - N.v) < .03;
      for (const r of rest) for (const t of r.money) out.set(t, mkRound(t.v * f, t.places));
      if (holds) {
        // each discount with its per cent beside it is that per cent of what is left above it, on the page and
        // afterwards; one without a per cent keeps its share
        let was = G.v, now = G2;
        for (const r of discRows) {
          const t = mkTotal(r), p = r.toks.find(x => x.kind === 'pct' && Math.abs(Math.abs(t.v) - Math.abs(was * x.v / 100)) <= .011);
          const nv = p ? mkRound(Math.sign(t.v) * Math.abs(now * p.v / 100), t.places) : G.v ? mkRound(t.v * G2 / G.v, t.places) : t.v;
          out.set(t, nv); was += t.v; now += nv;
        }
        const N2 = mkRound(now, N.places); out.set(N, N2);
        // a net price per unit beside the net amount: the net amount ÷ the quantity
        const pr = first.pair, q = pr && pr.q;
        if (q && q.v) for (const t of last.money) if (t !== N && Math.abs(t.v - N.v / q.v * (pr.per || 1)) <= .0051) out.set(t, mkRound(N2 / q.v * (pr.per || 1), t.places));
      }
    }
  }
  // "As its own line": the lines stay, one markup line is added and the sums include it.
  // each line's markup (its own %), added together into the one line
  let add = 0, linePct = null;
  if (asLine && scan.blocks.length) {
    const places = scan.blocks[0].total.places, pcts = new Set(scan.blocks.filter(b => !b.fee).map(b => b.pct || 0));
    for (const b of scan.blocks) { b.extra = !b.fee && b.over == null ? mkRound(b.total.v * (mkFactor(scan, b.pct) - 1), places) : 0; add += b.extra; }
    add = mkRound(add, places);
    // the same % everywhere: the line can say which (not for DG, where the amount is not that % of the subtotal)
    if (pcts.size === 1 && !pcts.has(0) && scan.basis !== 'dg') linePct = [...pcts][0];
  }
  const results = mkSums(scan, out, add);
  for (const x of results) if (x.nv !== null) out.set(x.s.tok, x.nv);
  const oldSum = scan.blocks.reduce((s, b) => s + b.total.v, 0), newSum = scan.blocks.reduce((s, b) => s + out.get(b.total), 0) + add;
  return { out, oldSum, newSum, results, add, linePct };
}
// The sums under the lines. Each one is understood from its amount: what it adds up to on the page is what it
// is made to add up to afterwards, whatever the supplier calls it and wherever it stands.
//  - the lines added up, here or carried over to the next page;
//  - an amount that is added and has no % of its own (freight, a fee, a payment on account): it stays as it is;
//  - a discount or surcharge in per cent of the sum: the same per cent of the new sum;
//  - VAT: the rate on the page (else the rate the amounts show) of what it is worked out on in the original,
//    which may leave a fee out or take one in. The rate is never changed;
//  - the sum before VAT, the total with VAT, what is left to pay, rounding to whole kroner.
// A sum that cannot be explained is left alone and the person is told (kind ''). An amount in the text under
// the sums that no sum uses is no sum ('unused').
function mkSums(scan, out, add) {
  const blocks = scan.blocks, N = blocks.length, at = (P, row) => mkOrder(scan.pages, P, row);
  // (with the percentage as a line of its own, `ex` is the share of that line that belongs to each line)
  const bl = blocks.map(b => ({ at: at(b.P, b.rows[0]), old: b.total.v, nw: out.get(b.total), ex: add ? b.extra || 0 : 0 }));
  const upTo = s => bl.filter(b => b.at < at(s.P, s.row)).length;
  const sumOf = (k, n, from = 0) => bl.slice(from, n).reduce((s, b) => s + b[k], 0);
  const round = (v, t) => mkRound(v, t.places), near = (a, b, t) => mkNear(a, b, t ? t.places : 2);
  // the same % on every line: then every sum that is a share of the lines grows by the same factor
  const results = [];
  const done = (s, kind, nv) => { const r = { s, kind, nv: nv == null ? null : round(nv, s.tok) }; results.push(r); return r; };
  // sums on the way (carried over, or a section's own sum): the lines before them
  const cuts = [...new Set(scan.sums.map(upTo))].sort((a, b) => a - b), tail = [];
  for (const s of scan.sums) {
    const n = upTo(s), from = cuts.filter(c => c < n).at(-1) || 0, v = s.tok.v;
    if (n >= N) { tail.push(s); continue; }
    if (near(v, sumOf('old', n), s.tok)) done(s, 'sub', sumOf('nw', n));
    else if (from && near(v, sumOf('old', n, from), s.tok)) done(s, 'sub', sumOf('nw', n, from));
    else done(s, s.force || MK_SUMWORD.test(s.words) ? '' : 'unused', null);
  }
  // the sums at the end
  const L0 = sumOf('old', N), L1 = sumOf('nw', N) + add;
  // the other amounts of the lines, column by column (a VAT amount per line, an amount with VAT per line), added up
  const columns = [];
  for (const b of blocks) for (const t of mkAlso(b.rows[0])) {
    const x = mkRight(t); let c = columns.find(c => Math.abs(c.x - x) < 3); if (!c) columns.push(c = { x, old: 0, nw: 0, n: 0 });
    c.old += t.v; c.nw += out.has(t) ? out.get(t) : t.v; c.n++;
  }
  const column = v => columns.find(c => c.n === N && N > 1 && Math.abs(c.old - v) < .005);
  const adds = []; // amounts added on the way down: { s, old, nw, used, res }
  const parts = []; // named sums of some of the lines ("Momspligtigt beløb"): { old, nw }
  const vats = []; // VAT amounts added on top: { old, nw }
  let vatLost = false; // a VAT amount that could not be explained: no total can be trusted after it
  const live = () => adds.filter(a => !a.dead);
  const net = k => (k === 'old' ? L0 : L1) + live().reduce((s, a) => s + a[k], 0);
  const gross = k => net(k) + vats.reduce((s, v) => s + v[k], 0);
  const subsets = list => { const r = [[]]; for (const x of list.slice(-6)) for (const y of r.slice()) r.push([...y, x]); return r.sort((a, b) => a.length - b.length); };
  // an amount that is a sum of what is above it, perhaps without some amounts that turn out not to belong
  const asSum = (s, base, kind, exact) => {
    const loose = live().filter(a => !a.used);
    for (const drop of exact ? [[]] : subsets(loose).filter(d => d.length)) {
      if (!near(s.tok.v, base('old') - drop.reduce((x, a) => x + a.old, 0), s.tok)) continue;
      for (const a of drop) { a.dead = true; a.res.kind = a.res.s.force ? '' : 'unused'; a.res.nv = null; }
      for (const a of live()) a.used = true;
      // rounded to whole kroner: the amount just above evens it out
      const r = live().at(-1);
      if (r && r.round) {
        const step = [100, 50, 25, 10, 5].find(k => Math.abs(Math.round(s.tok.v * 100) % k) < 1e-6) || 1, bare = base('nw') - r.nw, due = Math.round(bare * 100 / step + 1e-9) * step / 100;
        r.nw = mkRound(due - bare, r.s.tok.places); r.res.nv = r.nw;
      }
      return done(s, kind, base('nw'));
    }
    return null;
  };
  // every way of adding lines up (for up to 18 lines), to find the lines an amount is the sum of
  let combos = null;
  const lineSets = () => {
    if (combos || N > 18 || N < 2) return combos || [];
    combos = [];
    for (let m = 1; m < (1 << N) - 1; m++) { let o = 0, n = 0; for (let i = 0; i < N; i++) if (m >> i & 1) { o += bl[i].old; n += bl[i].nw + bl[i].ex; } combos.push({ old: o, nw: n }); }
    return combos.sort((a, b) => a.old - b.old);
  };
  // the lines that add up to v: only if every way of reaching v gives the same new sum (else it cannot be known)
  const linesFor = (v, tol) => {
    const c = lineSets(); let lo = 0, hi = c.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (c[m].old < v - tol) lo = m + 1; else hi = m; }
    let hit = null;
    for (let i = lo; i < c.length && c[i].old <= v + tol; i++) { if (hit && Math.abs(hit.nw - c[i].nw) > .005) return null; hit = hit || c[i]; }
    return hit;
  };
  const rateOf = (s, v, bases) => {
    const rates = s.pcts.length ? s.pcts : MK_RATES, tol = Math.max(.03, Math.min(.25, .006 * N));
    for (const b of bases) for (const r of rates) if (b.old && Math.abs(v - b.old * r / 100) <= tol) return { r, b, incl: false };
    // prices that include VAT ("heraf moms"): the VAT inside the amount
    for (const b of bases.slice(0, 1)) for (const r of rates) if (b.old && Math.abs(v - b.old * r / (100 + r)) <= tol) return { r, b, incl: true };
    return null;
  };
  const onTheWay = results.length;
  tail.forEach((s, i) => {
    const t = s.tok, v = t.v;
    if (Math.abs(v) < .005 && !s.force && !MK_ROUND.test(s.words)) { done(s, 'unused', null); return; }
    if (s.force === 'sub') { for (const a of live()) a.used = true; done(s, 'sub', net('nw')); return; }
    if (s.force === 'total') { for (const a of live()) a.used = true; done(s, 'total', null).late = true; return; }
    const isVat = s.force === 'vat' || (MK_VAT.test(s.words) && !MK_NOVAT.test(s.words));
    const tol = Math.max(.03, Math.min(.25, .006 * N));
    // 1. a sum of what is above it: with VAT or before VAT, the lines alone, or the same without an amount that
    //    turns out not to belong. A total with VAT can also stand there with no VAT amount of its own.
    if (!s.force && !MK_ROUND.test(s.words)) {
      if (vats.length && asSum(s, gross, 'total', true)) return;
      if (asSum(s, net, 'sub', true)) return;
      if (live().length && near(v, L0, t)) { done(s, 'sub', L1); return; }
      if (vats.length && asSum(s, gross, 'total')) return;
      if (asSum(s, net, 'sub')) return;
      const r = !vats.length && !isVat && (s.pcts.length ? s.pcts : MK_RATES).find(r => Math.abs(v - net('old') * (1 + r / 100)) <= tol);
      if (r) { const nv = round(net('nw') * (1 + r / 100), t); for (const a of live()) a.used = true; vats.push({ old: v - net('old'), nw: nv - net('nw') }); done(s, 'total', nv); return; }
    }
    // 2. VAT: the same rate of the same base
    // (also an amount with no such name that is exactly a common rate of the sum above it and is added in the total under it)
    const byValue = !isVat && !s.force && v > 0 && !vats.length && !MK_SUBROW.test(s.words) && tail.slice(i + 1).some(o => near(o.tok.v, net('old') + v, o.tok))
      && (s.pcts.length ? MK_RATES.includes(s.pcts[0]) : MK_RATES.slice(0, 13).some(r => Math.abs(v - net('old') * r / 100) <= tol));
    if (isVat || byValue) {
      if (vats.length && near(v, vats.reduce((x, y) => x + y.old, 0), t)) { done(s, 'vat', vats.reduce((x, y) => x + y.nw, 0)); return; } // the VAT named once more
      const col = column(v); // the VAT of each line, added up
      if (col) { for (const a of live()) a.used = true; vats.push({ old: v, nw: mkRound(col.nw, t.places) }); done(s, 'vat', col.nw); return; }
      const comp = list => ({ old: L0 + list.reduce((x, a) => x + a.old, 0), nw: L1 + list.reduce((x, a) => x + a.nw, 0), list });
      const bases = [comp(live()), comp([]), ...subsets(live()).filter(l => l.length && l.length < live().length).map(comp)];
      // a fee that stands under the VAT but is part of what the VAT is worked out on
      const next = tail.slice(i + 1, i + 3).filter(o => !o.force && Math.abs(o.tok.v) < Math.abs(L0) && !MK_VAT.test(o.words));
      for (const l of subsets(next).filter(l => l.length)) { const e = l.reduce((x, o) => x + o.tok.v, 0); bases.push({ old: net('old') + e, nw: net('nw') + e, list: live(), later: true }); }
      for (const p of parts) bases.push({ old: p.old, nw: p.nw, list: [] }); // VAT on the part of the lines that is named on the page
      const hit = rateOf(s, v, bases);
      if (hit && !(hit.b.later && !tail.slice(i + 1).some(o => near(o.tok.v, hit.b.old + v, o.tok)))) {
        const nv = round(hit.incl ? hit.b.nw * hit.r / (100 + hit.r) : hit.b.nw * hit.r / 100, t);
        for (const a of hit.b.list) a.used = true;
        if (!hit.incl) vats.push({ old: v, nw: nv });
        done(s, 'vat', nv); return;
      }
      // VAT on some of the lines only (the others have none, or another rate), with the rate written beside it:
      // the lines whose sum fits that rate
      for (const r of s.pcts) {
        const part = linesFor(v * 100 / r, Math.max(.05, tol * 100 / r));
        if (part) { const nv = round(part.nw * r / 100, t); vats.push({ old: v, nw: nv }); done(s, 'vat', nv); return; }
      }
      // a little off the rate on the page (the supplier's rounding, VAT worked out line by line): the rate still holds
      for (const b of bases.slice(0, 2)) {
        if (!b.old) continue;
        // (the rate written beside it, else the rates of the country whose language the page is in: no guessing among all rates)
        const real = v / b.old * 100, r = (s.pcts.length ? s.pcts : MK_HOME[(document.documentElement.lang || 'da').slice(0, 2)] || MK_HOME.en).reduce((a, r) => (Math.abs(r - real) < Math.abs(a - real) ? r : a));
        if (Math.abs(r - real) <= .6) { const nv = round(b.nw * r / 100, t); for (const a of b.list) a.used = true; vats.push({ old: v, nw: nv }); done(s, 'vat', nv); return; }
      }
      // pointed out as VAT by the person, at a rate of its own: the same share of the sum before VAT
      if (s.force === 'vat' && net('old')) { const nv = round(v * net('nw') / net('old'), t); for (const a of live()) a.used = true; vats.push({ old: v, nw: nv }); done(s, 'vat', nv); return; }
      vatLost = true; done(s, '', null); return;
    }
    if (s.force) { done(s, '', null); return; }
    if (v > 0 && v < L0 - .05 && MK_SUMWORD.test(s.words) && !MK_SUBROW.test(s.words) && !s.pcts.length) { const part = linesFor(v, .05); if (part) { parts.push(part); done(s, 'sub', part.nw); return; } }
    // 3. an amount that is added: a discount or surcharge in per cent follows the sum, anything else stays as it is
    const a = { s, old: v, nw: v, used: false, round: MK_ROUND.test(s.words) };
    const p = s.pcts[0];
    if (p) for (const ref of [[net('old'), net('nw')], [L0, L1]]) if (Math.abs(Math.abs(v) - Math.abs(ref[0]) * p / 100) <= .03) { a.nw = round(Math.sign(v) * Math.abs(ref[1]) * p / 100, t); a.part = true; break; }
    a.res = done(s, a.part ? 'part' : a.round ? 'round' : 'fee', a.part ? a.nw : null);
    adds.push(a);
  });
  for (const a of adds) if (!a.used && !a.dead) { a.res.kind = 'unused'; a.res.nv = null; }
  // an amount with the name of a sum that nothing here explains is not passed over in silence
  for (const x of results) if (x.kind === 'unused' && Math.abs(x.s.tok.v) > .005 && MK_SUMWORD.test(x.s.words) && !MK_SUBROW.test(x.s.words)) x.kind = '';
  results.forEach((x, i) => { x.end = i >= onTheWay; });
  for (const x of results) {
    if (x.late) x.nv = round(gross('nw'), x.s.tok);
    // after a VAT amount that was not understood, a total cannot be right
    if (vatLost && x.kind === 'total') { x.kind = ''; x.nv = null; }
    if (x.kind === 'round') { x.kind = 'fee'; }
  }
  return results;
}
async function mkApply(scan, res) {
  const pages = new Map();
  const canvasOf = async P => {
    if (pages.has(P.pg.id)) return pages.get(P.pg.id);
    const vp = P.page.getViewport({ scale: 1.5 }), c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await P.page.render({ canvasContext: ctx, viewport: vp }).promise;
    const v = { c, vp }; pages.set(P.pg.id, v); return v;
  };
  // the changed tokens, per run
  const byRun = new Map();
  const add = (P, row) => { for (const t of row.toks) if (res.out.has(t)) { const nv = res.out.get(t); if (Math.abs(nv - t.v) < 1e-9) continue; if (!byRun.has(t.run)) byRun.set(t.run, { P, toks: [] }); byRun.get(t.run).toks.push({ t, nv }); } };
  for (const b of scan.blocks) for (const row of b.rows) add(b.P, row);
  for (const row of new Set(scan.sums.map(s => s.row))) add(row.P, row);
  let n = 0;
  for (const [r, { P, toks }] of byRun) {
    let text = r.str;
    for (const { t, nv } of toks.sort((a, b) => b.t.i0 - a.t.i0)) text = text.slice(0, t.i0) + mkFormat(nv, t) + text.slice(t.i1);
    const key = `${P.pg.id}:${Math.round(r.x)}:${Math.round(r.y)}`, old = S.edits.find(e => e.key === key);
    if (old) { old.text = text; n++; continue; }
    const { c, vp } = await canvasOf(P);
    const [x1, y1, x2, y2] = app().viewRect(vp, [r.x - 1, r.y - r.size * .25, r.x + r.w + 1, r.y + r.size * .95]);
    const col = sampleColours(c, 1, { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });
    S.edits.push({ key, pageId: P.pg.id, x: r.x, y: r.y, w: r.w, size: r.size, orig: r.str, text, font: fontStyle(P.page, r.fontName, P.tc.styles), cssName: cssName(P.page, r.fontName), ink: col.ink, bg: col.bg, align: r.align });
    n++;
  }
  if (n) S.dirty = true;
  return n;
}
// Where the markup line goes: in the free space just above the subtotal ("Tillæg 8 %"), or, when
// the rows are packed tight, under the last sum ("Heraf tillæg 8 %"). The two halves (words and
// amount) line up with the subtotal's words and amount; they are ordinary added text, so they can
// be moved or changed by hand.
async function mkLine(scan, res) {
  if (!res.add) return null;
  const pctTxt = res.linePct === null ? '' : String(res.linePct).replace('.', scan.dec);
  const target = (res.results.find(x => x.end && x.kind === 'sub') || res.results.find(x => x.end && x.kind !== 'unused') || {}).s;
  const real = res.results.filter(x => x.end && x.kind !== 'unused').map(x => x.s);
  const lastSum = real.filter(x => !target || x.P === target.P).sort((a, b) => a.row.y - b.row.y)[0];
  const lastRow = scan.blocks.at(-1).rows.at(-1);
  const ref = target ? target.row : lastRow, P = target ? target.P : scan.blocks.at(-1).P;
  const tok = target ? target.tok : lastRow.money.at(-1), size = ref.size;
  const x0 = ref.runs[0].x, x1 = tok.run.x + tok.run.w;
  const across = r => r.x < x1 + 2 && r.x + r.w > x0 - 2;
  // the nearest text above and below a row, in the same columns
  const gapAbove = row => { const up = P.runs.filter(r => r.y > row.y + row.size * .5 && across(r)).sort((a, b) => a.y - b.y)[0]; return up ? up.y - row.y : Infinity; };
  const gapBelow = row => { const dn = P.runs.filter(r => r.y < row.y - row.size * .5 && across(r)).sort((a, b) => b.y - a.y)[0]; return dn ? row.y - dn.y : row.y - P.page.view[1]; };
  let y, below = false;
  if (target && gapAbove(ref) >= size * 2.4) y = ref.y + Math.min(gapAbove(ref) / 2, size * 1.6);
  else { const low = lastSum ? lastSum.row : lastRow; below = !!target; y = low.y - Math.min(gapBelow(low) / 2, size * 1.6); }
  // the amount in the subtotal's own number format, with the same "kr." or "DKK" after it
  const after = tok.run.str.slice(tok.i1).match(/^\s*(kr\.?|dkk|eur|€|sek|nok)?/i)[0];
  const amount = mkFormat(res.add, tok) + after;
  const label = T((below ? 'mk.lineOf' : 'mk.lineLabel') + (pctTxt ? '' : 'Mix'), { p: pctTxt });
  await app().lib('pdflib');
  const doc = await PDFLib.PDFDocument.create(), hv = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const wAmt = hv.widthOfTextAtSize(amount, size);
  const right = tok.run.align === 'left' ? tok.run.x + hv.widthOfTextAtSize(tok.run.str.slice(0, tok.i0), size) + wAmt : tok.run.x + tok.run.w;
  const amtX = Math.max(x0 + hv.widthOfTextAtSize(label, size) + size, right - wAmt);
  return { P, y, size, below, items: [{ x: x0, text: label }, { x: amtX, text: amount }] };
}
// After the prices are in: a unit price corrected by hand with "Ret tekst" updates its line's amount
// (price × quantity) and the subtotal, VAT and total on the page.
async function mkFollow(edit) {
  const M = S.mk; if (!M || !edit) return;
  const scan = M.scan;
  for (const b of scan.blocks) {
    const row = b.rows[0], u = mkUnit(row); if (!u || b.fee) continue;
    const r = u.run;
    if (b.P.pg.id !== edit.pageId || Math.abs(r.x - edit.x) > 1.5 || Math.abs(r.y - edit.y) > 1.5) continue;
    const idx = row.toks.filter(t => t.run === r && t.kind !== 'pct').indexOf(u);
    const nt = mkTokens(edit.text, scan.dec).filter(t => t.kind !== 'pct')[idx];
    if (!nt) return;
    const res0 = mkCompute(scan), was = res0.out.has(u) ? res0.out.get(u) : u.v;
    if (Math.abs(Math.abs(nt.v) - was) < 1e-9) return;
    b.over = Math.abs(nt.v);
    await mkApply(scan, mkCompute(scan));
    refreshAfterFind();
    app().toast(T('mk.followed'), true);
    return;
  }
}
// ---- "Have I read it right?" ----
// Supplier documents differ, so before any % goes on, the page is shown with a coloured frame round
// every number LunaVerta will use, and the person can say what a number really is. Corrections can be
// kept for the supplier (in this browser only) and are used on their next document.
const MK_RULES = 'lunaverta-mk-rules';
const mkRulesLoad = () => { try { const v = JSON.parse(localStorage.getItem(MK_RULES) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const mkRulesSave = list => { try { localStorage.setItem(MK_RULES, JSON.stringify(list.slice(0, 30))); } catch (e) {} };
// The supplier's saved corrections. A key that turns up in several suppliers' sets is the person's
// own (their CVR or e-mail is on every confirmation), so it never picks a set.
async function mkRulesFind() {
  const keys = await docKeys(), all = mkRulesLoad(), freq = new Map();
  for (const set of all) for (const k of set.keys || []) freq.set(k, (freq.get(k) || 0) + 1);
  const set = all.find(x => (x.keys || []).some(k => keys.includes(k) && freq.get(k) === 1)) || null;
  return { keys, set };
}
// Where a number sits inside its run of text: measured with real letter widths (a space or a "1" is
// much narrower than a "0"), not by counting characters.
let mkMeasureCtx = null;
function mkSpan(t, P) {
  const str = t.run.str, fam = (P && P.tc.styles[t.run.fontName] || {}).fontFamily || 'sans-serif';
  if (!mkMeasureCtx) mkMeasureCtx = document.createElement('canvas').getContext('2d');
  // the PDF's own kind of font (monospace, serif or sans) gives the right proportions
  mkMeasureCtx.font = '100px ' + (/mono/i.test(fam) ? 'Courier New, monospace' : /serif/i.test(fam) && !/sans/i.test(fam) ? 'Times New Roman, serif' : 'Helvetica, Arial, sans-serif');
  const w = s => mkMeasureCtx.measureText(s).width, all = w(str) || 1;
  return [t.run.x + t.run.w * w(str.slice(0, t.i0)) / all, t.run.x + t.run.w * w(str.slice(0, t.i1)) / all];
}
const MK_ROLES = ['line', 'fee', 'unit', 'sub', 'vat', 'total', 'none'];
// what each number on the pages is now: for the frames and the summary
function mkRoles(scan, res) {
  const roles = new Map();
  for (const b of scan.blocks) for (const row of b.rows) {
    if (row.pair) { roles.set(row.pair.u, 'unit'); if (row.pair.q) roles.set(row.pair.q, 'qty'); }
    if (row.forceUnit) roles.set(row.forceUnit, 'unit');
    // every other amount in a line's rows takes the % too (a net price under a discount, say)
    for (const t of mkAlso(row)) if (!roles.has(t)) roles.set(t, b.fee ? 'fee' : 'unit');
    if (row.pair && row.pair.gross) roles.set(row.pair.gross.g, 'unit');
    roles.set(mkTotal(row), b.fee ? 'fee' : 'line');
  }
  for (const x of res.results) roles.set(x.s.tok, x.kind || 'odd');
  return roles;
}
async function mkReview(st) {
  const d = document.createElement('dialog');
  d.className = 'pw-dialog mk-review';
  d.innerHTML = `<div class="mk-rv-top"><h2>${esc(T('mk.rvTitle'))} <span class="beta">${esc(T('beta'))}</span></h2><span class="mk-rv-hint" id="mkRvHint"></span></div>
    <div class="mk-rv-body"><div class="mk-rv-pages" id="mkRvPages"></div><div class="mk-rv-side" id="mkRvSide"></div></div>`;
  document.body.appendChild(d);
  let fixing = st.mine.length > 0;
  // the pages that have numbers, drawn once; the frames are redrawn after each correction
  const pagesEl = d.querySelector('#mkRvPages'), views = [];
  for (const P of st.scan.pages) {
    if (!P.rows.some(r => r.toks.some(t => t.kind === 'money' || t.kind === 'num'))) continue;
    const vp1 = P.page.getViewport({ scale: 1 }), sc = Math.min(2, (window.devicePixelRatio || 1) * 820 / vp1.width), vp = P.page.getViewport({ scale: sc });
    const wrap = document.createElement('div'); wrap.className = 'mk-rv-page';
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    wrap.appendChild(c); const layer = document.createElement('div'); layer.className = 'mk-rv-layer'; wrap.appendChild(layer);
    pagesEl.appendChild(wrap);
    await P.page.render({ canvasContext: ctx, viewport: vp }).promise;
    views.push({ id: P.pg.id, vp1, layer });
  }
  const side = d.querySelector('#mkRvSide');
  const roleName = r => T('mk.role.' + r);
  const close = v => { d.close(v); };
  const draw = () => {
    const scan = st.scan, res = mkCompute(scan), roles = mkRoles(scan, res);
    d.querySelector('#mkRvHint').textContent = T(fixing ? 'mk.rvFixHint' : 'mk.rvHint');
    for (const v of views) {
      const P = scan.pages.find(x => x.pg.id === v.id); v.layer.replaceChildren();
      for (const row of P.rows) for (const t of row.toks) {
        const role = roles.get(t) || (t.kind === 'money' || t.kind === 'num' ? 'unused' : null);
        if (!role) continue;
        const [x0, x1] = mkSpan(t, P);
        const [a, b, c2, e] = app().viewRect(v.vp1, [x0, t.run.y - t.run.size * .2, x1, t.run.y + t.run.size * .82]);
        const W = v.vp1.width, H = v.vp1.height;
        const el = document.createElement(role === 'qty' ? 'span' : 'button');
        el.className = 'mk-tok r-' + role + (st.mine.some(m => m.key === mkKey(P, t)) ? ' mine' : '');
        Object.assign(el.style, { left: (Math.min(a, c2) - 1.5) / W * 100 + '%', top: (Math.min(b, e) - 1) / H * 100 + '%', width: (Math.abs(c2 - a) + 3) / W * 100 + '%', height: (Math.abs(e - b) + 2) / H * 100 + '%' });
        if (role !== 'qty') {
          el.type = 'button'; el.title = t.raw + ': ' + roleName(role);
          el.setAttribute('aria-label', T('mk.rvTok', { n: t.raw, role: roleName(role) }));
          el.onclick = () => menu(P, row, t, role, el);
        }
        v.layer.appendChild(el);
      }
    }
    const lines = scan.blocks.filter(b => !b.fee).length, fees = scan.blocks.filter(b => b.fee).length;
    const sumTxt = res.results.filter(x => x.kind !== 'unused').map(x => `<li>${esc(x.s.label || T('mk.sum'))}${x.kind && (x.s.label || '').toLowerCase() === roleName(x.kind).toLowerCase() ? '' : ':'} ${x.kind ? ((x.s.label || '').toLowerCase() === roleName(x.kind).toLowerCase() ? '' : esc(roleName(x.kind))) + ' ✓' : `<span class="mk-rv-bad">${esc(T('mk.rvOdd'))}</span>`}</li>`).join('');
    side.innerHTML = `<div class="mk-rv-card"><h3>${esc(T('mk.rvRead'))}</h3>
        <div class="mk-rv-legend">${['unit', 'line', 'qty', 'sub', 'fee', 'unused'].map(r => `<span><i class="mk-sw r-${r}"></i>${esc(T('mk.lg.' + r))}</span>`).join('')}</div>
        <ul class="mk-rv-sum"><li>${esc(T('mk.rvLines', { n: lines }))}${fees ? ' · ' + esc(T('mk.rvFees', { n: fees })) : ''}</li>${sumTxt || `<li>${esc(T('mk.rvNoSums'))}</li>`}</ul>
        ${st.scan.applied && !st.forgot ? `<p class="mk-rv-note">${esc(T('mk.rvApplied', { n: st.scan.applied }))} <button type="button" class="linkish" id="mkRvForget">${esc(T('mk.rvForget'))}</button></p>` : ''}</div>
      ${fixing ? `<div class="mk-rv-card"><h3>${esc(T('mk.rvMine'))}</h3>
        ${st.mine.length ? `<ol class="mk-rv-mine">${st.mine.map(m => `<li><b>${esc(m.label ? m.label + ' ' : '')}${esc(m.text)}</b><br>${esc(roleName(m.from))} → ${esc(roleName(m.to))}</li>`).join('')}</ol><button type="button" class="linkish" id="mkRvUndo">${esc(T('mk.rvUndo'))}</button>` : `<p>${esc(T('mk.rvNone'))}</p>`}
        <p class="mk-rv-tip">${esc(T('mk.rvMissing'))}</p></div>
        <div class="mk-rv-btns"><button type="button" class="btn" id="mkRvCancel">${esc(T('pw.cancel'))}</button><button type="button" class="btn primary" id="mkRvDone"${scan.blocks.some(b => !b.fee) ? '' : ' disabled'}>${esc(T('mk.rvDone'))}</button></div>`
      : `<div class="mk-rv-ask"><h3>${esc(T('mk.rvAsk'))}</h3><p>${esc(T('mk.rvAskP'))}</p>
        <div class="mk-rv-btns"><button type="button" class="btn primary" id="mkRvYes"${scan.blocks.some(b => !b.fee) ? '' : ' disabled'}>${esc(T('mk.rvYes'))}</button><button type="button" class="btn" id="mkRvNo">${esc(T('mk.rvNo'))}</button></div>
        <button type="button" class="linkish" id="mkRvCancel">${esc(T('pw.cancel'))}</button></div>`}`;
    const on = (id, fn) => { const b = side.querySelector('#' + id); if (b) b.onclick = fn; };
    on('mkRvYes', () => close('ok')); on('mkRvDone', () => close('ok')); on('mkRvCancel', () => close('cancel'));
    on('mkRvNo', () => { fixing = true; draw(); });
    on('mkRvUndo', async () => { const m = st.mine.pop(); if (m) { if (m.prev) st.ov.set(m.key, m.prev); else st.ov.delete(m.key); } await st.rescan(); draw(); });
    on('mkRvForget', async () => { if (st.found.set) mkRulesSave(mkRulesLoad().filter(x => x.id !== st.found.set.id)); st.forgot = true; st.rules = []; st.ov.clear(); st.mine.length = 0; await st.rescan(); draw(); });
  };
  // the little menu by a number: what is it?
  const menu = (P, row, t, role, el) => {
    fixing = true;
    d.querySelectorAll('.mk-rv-menu').forEach(m => m.remove());
    const m = document.createElement('div'); m.className = 'mk-rv-menu'; m.setAttribute('role', 'group'); m.setAttribute('aria-label', T('mk.rvWhat', { n: t.raw }));
    m.innerHTML = `<p>${esc(T('mk.rvWhat', { n: t.raw }))}</p>` + MK_ROLES.map(r => `<button type="button" data-r="${r}"${r === role ? ' aria-pressed="true" class="on"' : ''}>${esc(roleName(r))}</button>`).join('');
    el.parentNode.appendChild(m);
    // open towards the middle of the page, so the menu is never cut off at the edge
    const L = parseFloat(el.style.left), Wd = parseFloat(el.style.width);
    Object.assign(m.style, L > 50 ? { right: (100 - L - Wd) + '%' } : { left: el.style.left }, { top: `calc(${el.style.top} + ${el.style.height})` });
    m.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
      const to = b.dataset.r; m.remove();
      if (to === role) { draw(); return; }
      const key = mkKey(P, t);
      st.mine.push({ key, text: t.raw, label: mkLabelKey(row) ? (row.words.split(/\s+/).slice(0, 4).join(' ')) : '', from: role, to, prev: st.ov.get(key), lk: mkLabelKey(row), col: mkRight(t) });
      st.ov.set(key, to);
      await st.rescan(); draw();
    });
    const first = m.querySelector('button'); if (first) first.focus();
  };
  draw();
  d.addEventListener('keydown', e => { if (e.key === 'Escape' && d.querySelector('.mk-rv-menu')) { e.preventDefault(); d.querySelectorAll('.mk-rv-menu').forEach(m => m.remove()); } });
  d.showModal();
  const v = await new Promise(r => d.addEventListener('close', () => r(d.returnValue), { once: true }));
  d.remove();
  return v === 'ok';
}
async function openMarkup() {
  const found = await mkRulesFind();
  const st = { ov: new Map(), mine: [], found, rules: found.set ? found.set.rules : [], forgot: false };
  st.rescan = async () => { st.scan = await mkScan(st.ov, st.rules); return st.scan; };
  await st.rescan();
  if (!st.scan.pages.some(P => P.rows.some(r => r.money.length))) { app().toast(T('mk.none')); return; }
  for (;;) {
    if (!(await mkReview(st))) return;
    const r = await mkDialog(st);
    if (r === 'fix') { continue; }
    return;
  }
}
async function mkDialog(st) {
  const scan = st.scan;
  let basis = 'dg'; try { basis = localStorage.getItem('lunaverta-mk-basis') === 'markup' ? 'markup' : 'dg'; } catch (e) {}
  const pctOf = s => { const v = parseFloat(String(s).replace('−', '-').replace('–', '-').replace(',', '.').replace(/[^\d.-]/g, '')); return isFinite(v) ? v : 0; };
  const fmt = (v, t) => mkFormat(v, t);
  const d = document.createElement('dialog');
  d.className = 'pw-dialog mk-dialog';
  const lineRow = (b, i) => b.fee
    ? `<tr class="mk-fee"><td class="mk-desc" title="${esc(b.label)}">${esc(b.label)} <span class="mk-tag">${esc(T('mk.role.fee'))}</span></td><td class="mk-num">${esc(fmt(b.total.v, b.total))}</td><td class="mk-pct">${esc(T('mk.noPct'))}</td><td class="mk-num">${esc(fmt(b.total.v, b.total))}</td></tr>`
    : `<tr><td class="mk-desc" title="${esc(b.label)}">${esc(b.label)}</td><td class="mk-num">${esc(fmt(b.total.v, b.total))}</td><td class="mk-pct"><input type="text" inputmode="decimal" data-i="${i}" aria-label="${esc(T('mk.pctFor', { name: b.label.slice(0, 40) }))}" placeholder="0"> %</td><td class="mk-unit">${mkUnit(b.rows[0]) ? `<input type="text" inputmode="decimal" data-u="${i}" aria-label="${esc(T('mk.unitFor', { name: b.label.slice(0, 40) }))}" placeholder="${esc(fmt(mkUnit(b.rows[0]).v, mkUnit(b.rows[0])))}">` : ''}</td><td class="mk-num mk-new" data-new="${i}"></td></tr>`;
  const canKeep = st.mine.length && st.found.keys.length;
  d.innerHTML = `<form method="dialog">
    <h2>${esc(T('mk.title'))} <span class="beta">${esc(T('beta'))}</span>${st.mine.length ? ` <span class="mk-mine">${esc(T('mk.mineN', { n: st.mine.length }))}</span>` : ''}</h2>
    <div class="mk-beware" role="note"><strong>${esc(T('mk.bewareH'))}</strong> ${esc(T('mk.beware'))}</div>
    <div class="mk-mode" role="radiogroup" aria-label="${esc(T('mk.how'))}">
      <label><input type="radio" name="mkMode" value="each" checked> <span><b>${esc(T('mk.each'))}</b>${esc(T('mk.eachD'))}</span></label>
      <label><input type="radio" name="mkMode" value="line"> <span><b>${esc(T('mk.asLine'))}</b>${esc(T('mk.asLineD'))}</span></label></div>
    <div class="mk-mode mk-basis" role="radiogroup" aria-label="${esc(T('mk.basis'))}">
      <label><input type="radio" name="mkBasis" value="dg"${basis === 'dg' ? ' checked' : ''}> <span><b>${esc(T('mk.dg'))}</b>${esc(T('mk.dgD'))}</span></label>
      <label><input type="radio" name="mkBasis" value="markup"${basis === 'markup' ? ' checked' : ''}> <span><b>${esc(T('mk.markup'))}</b>${esc(T('mk.markupD'))}</span></label></div>
    <p class="pw-note" id="mkIntro">${esc(T('mk.intro'))}</p>
    <div class="mk-all"><label for="mkAll" id="mkAllL">${esc(T('mk.all'))}</label><input type="text" id="mkAll" inputmode="decimal" placeholder="8"> %<button type="button" class="btn sm" id="mkAllGo">${esc(T('mk.allGo'))}</button></div>
    <div class="mk-wrap"><table class="mk-table"><thead><tr><th>${esc(T('mk.line'))}</th><th class="mk-num">${esc(T('mk.now'))}</th><th class="mk-pct-h">${esc(T('mk.pct'))}</th><th class="mk-unit-h">${esc(T('mk.unitNew'))}</th><th class="mk-num mk-new-h">${esc(T('mk.new'))}</th></tr></thead><tbody>${scan.blocks.map(lineRow).join('')}</tbody></table></div>
    <dl class="mk-sums" id="mkSums"></dl>
    <p class="pw-note" id="mkWarn" hidden></p>
    ${canKeep ? `<label class="mk-keep"><input type="checkbox" id="mkKeep" checked> <span><b>${esc(T('mk.keep'))}</b>${esc(T('mk.keepD'))}</span></label>` : ''}
    <div class="pw-btns"><button class="btn mk-fixlink" value="fix" formnovalidate>${esc(T('mk.fixAgain'))}</button><button class="btn" value="cancel" formnovalidate>${esc(T('pw.cancel'))}</button><button class="btn primary" value="ok">${esc(T('mk.ok'))}</button></div>
  </form>`;
  document.body.appendChild(d);
  const update = () => {
    scan.mode = d.querySelector('input[name="mkMode"]:checked').value;
    scan.basis = d.querySelector('input[name="mkBasis"]:checked').value;
    try { localStorage.setItem('lunaverta-mk-basis', scan.basis); } catch (e) {}
    d.querySelector('.mk-pct-h').textContent = T(scan.basis === 'dg' ? 'mk.pctDg' : 'mk.pct');
    const asLine = scan.mode === 'line';
    d.querySelector('#mkIntro').textContent = T(asLine ? 'mk.lineIntro' : 'mk.intro');
    d.querySelectorAll('[data-i]').forEach(inp => { scan.blocks[+inp.dataset.i].pct = pctOf(inp.value); });
    scan.blocks.forEach(b => { if (b.fee) b.pct = 0; b.over = null; });
    // a unit price typed in: that line follows it, whatever its %
    d.querySelectorAll('[data-u]').forEach(inp => { const b = scan.blocks[+inp.dataset.u], v = inp.value.trim(); if (v) { const t = mkTokens(v.replace(/\s/g, ''), scan.dec)[0]; if (t) b.over = Math.abs(t.v); } inp.closest('tr').classList.toggle('mk-over', b.over != null); });
    const res = mkCompute(scan);
    scan.blocks.forEach((b, i) => { const u = mkUnit(b.rows[0]), ui = d.querySelector(`[data-u="${i}"]`); if (ui && u) ui.placeholder = fmt(res.out.has(u) ? res.out.get(u) : u.v, u); });
    scan.blocks.forEach((b, i) => { if (b.fee) return; d.querySelector(`[data-new="${i}"]`).textContent = b.over != null ? fmt(res.out.get(b.total), b.total) : !b.pct ? '' : asLine ? '+ ' + fmt(mkRound(b.total.v * (mkFactor(scan, b.pct) - 1), b.total.places), b.total) : fmt(res.out.get(b.total), b.total); });
    d.querySelector('.mk-new-h').textContent = T(asLine ? 'mk.lineAdd' : 'mk.new');
    const lineName = res.linePct === null ? T('mk.lineLabelMix') : T('mk.lineLabel', { p: String(res.linePct).replace('.', scan.dec) });
    const tok0 = scan.blocks[0].total;
    d.querySelector('#mkSums').innerHTML = (res.add ? `<dt>${esc(lineName)}</dt><dd><b>+ ${esc(fmt(res.add, tok0))}</b></dd>` : '') + res.results.filter(x => x.kind === '' || (x.nv !== null && x.kind !== 'unused')).map(x => `<dt>${esc(x.s.label || T('mk.sum'))}</dt><dd><s>${esc(fmt(x.s.tok.v, x.s.tok))}</s> → <b>${esc(x.nv === null ? fmt(x.s.tok.v, x.s.tok) : fmt(x.nv, x.s.tok))}</b></dd>`).join('');
    const odd = res.results.filter(x => x.kind === '').length, w = d.querySelector('#mkWarn');
    const over = scan.basis === 'dg' && scan.blocks.some(b => b.pct >= 100);
    w.hidden = !odd && !over; w.textContent = [over ? T('mk.dg100') : '', odd ? T('mk.odd', { n: odd }) : ''].filter(Boolean).join(' ');
    return res;
  };
  d.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset && t.dataset.i != null) { const u = d.querySelector(`[data-u="${t.dataset.i}"]`); if (u) u.value = ''; }
    if (t.dataset && t.dataset.u != null) { const p2 = d.querySelector(`[data-i="${t.dataset.u}"]`); if (p2) p2.value = ''; }
    update();
  });
  d.addEventListener('change', update);
  d.querySelector('#mkAllGo').onclick = () => { const v = d.querySelector('#mkAll').value; d.querySelectorAll('[data-i]').forEach(inp => { inp.value = v; }); update(); };
  // the field at the top fills every line as you type; a line can then be given its own %
  d.querySelector('#mkAll').addEventListener('input', () => { const v = d.querySelector('#mkAll').value; d.querySelectorAll('[data-i]').forEach(inp => { inp.value = v; }); d.querySelectorAll('[data-u]').forEach(inp => { inp.value = ''; }); });
  d.querySelector('#mkAll').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); d.querySelector('#mkAllGo').click(); } });
  update();
  d.showModal(); d.querySelector('#mkAll').focus();
  const how = await new Promise(r => d.addEventListener('close', () => r(d.returnValue), { once: true }));
  const keep = !!(d.querySelector('#mkKeep') && d.querySelector('#mkKeep').checked);
  const res = update(); d.remove();
  if (how === 'fix') return 'fix';
  if (how !== 'ok') return null;
  // keep the corrections for this supplier: the row's words and the number's column, not the amount
  if (keep) {
    const all = mkRulesLoad(), set = (st.found.set && all.find(x => x.id === st.found.set.id)) || { id: 'm' + Date.now().toString(36), keys: st.found.keys, rules: [] };
    for (const m of st.mine) if (m.lk) { set.rules = set.rules.filter(r => !(r.label === m.lk && Math.abs(r.col - m.col) < 8)); set.rules.push({ label: m.lk, col: Math.round(m.col * 10) / 10, role: m.to }); }
    set.rules = set.rules.slice(-200); set.at = Date.now();
    mkRulesSave([set, ...all.filter(x => x.id !== set.id)]);
  }
  let n = await mkApply(scan, res);
  S.mk = { scan }; // a unit price corrected afterwards with "Ret tekst" updates its line and the sums (mkFollow)
  const line = await mkLine(scan, res);
  if (line) {
    for (const it of line.items) S.texts.push({ id: ++uid, pageId: line.P.pg.id, x: it.x, y: line.y, size: line.size, rot: 0, text: it.text });
    S.dirty = true; n++;
  }
  if (!n) { app().toast(T('mk.nothing')); return; }
  S.editing = false;
  if (S.view !== 'page') { S.view = 'page'; S.current = scan.blocks[0].P.pg.id; }
  render();
  app().toast(line ? (res.linePct === null ? T('mk.lineDoneMix') : T('mk.lineDone', { p: String(res.linePct).replace('.', scan.dec) })) : T('mk.done', { n }), true);
}

// ---------- undo and redo ----------
// Every change sets S.dirty; a moment later the state is noted down. Undo and
// redo step through those notes (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y).
const H = { stack: [], i: -1, timer: 0, quiet: false };
const snap = () => JSON.stringify({ pages: S.pages, texts: S.texts, blocks: S.blocks, edits: S.edits, boxes: S.boxes, fields: S.fields, images: S.images, marks: S.marks, values: S.values, wm: S.watermark, nums: S.pageNums });
function trackChanges() {
  let dirty = false;
  Object.defineProperty(S, 'dirty', { configurable: true, enumerable: true, get: () => dirty, set: v => { dirty = v; if (v && !H.quiet) { clearTimeout(H.timer); H.timer = setTimeout(noteState, 350); } } });
  H.stack = [snap()]; H.i = 0;
}
function noteState() {
  if (!S) return;
  clearTimeout(H.timer); H.timer = 0;
  const j = snap();
  if (j === H.stack[H.i]) return;
  H.stack = H.stack.slice(0, H.i + 1); H.stack.push(j);
  if (H.stack.length > 100) H.stack.shift();
  H.i = H.stack.length - 1;
  undoButtons();
  keepDraft();
}
function undoButtons() {
  const u = $('#edUndo'), r = $('#edRedo');
  if (u) u.disabled = H.i <= 0;
  if (r) r.disabled = H.i >= H.stack.length - 1;
}
function stepHistory(d) {
  if (H.timer) noteState();
  const to = H.i + d;
  if (to < 0 || to >= H.stack.length) return;
  H.i = to;
  const o = JSON.parse(H.stack[to]);
  H.quiet = true;
  Object.assign(S, { pages: o.pages, texts: o.texts, blocks: o.blocks || [], edits: o.edits, boxes: o.boxes, fields: o.fields || [], images: o.images, marks: o.marks || [], values: o.values, watermark: o.wm || null, pageNums: o.nums || null });
  S.dirty = true; H.quiet = false;
  if (S.view === 'page') buildPages(S.current); else renderGrid();
  app().toast(T(d < 0 ? 'hist.undone' : 'hist.redone'));
}
const undoHTML = () => `<span class="ed-undo-grp"><button class="ed-ico" type="button" id="edUndo" aria-label="${esc(T('hist.undo'))}" title="${esc(T('hist.undo'))} (Ctrl+Z)">${ICON.undo}</button><button class="ed-ico" type="button" id="edRedo" aria-label="${esc(T('hist.redo'))}" title="${esc(T('hist.redo'))} (Ctrl+Y)">${ICON.redo}</button></span>`;
function wireUndo() { $('#edUndo').onclick = () => stepHistory(-1); $('#edRedo').onclick = () => stepHistory(1); undoButtons(); }

// ---------- zoom ----------
const ZOOMS = [.5, .75, 1, 1.25, 1.5, 2, 3];
function setZoom(z) {
  S.zoom = Math.min(3, Math.max(.5, z));
  if (S.view === 'page') buildPages(S.current);
}
const stepZoom = d => { const i = ZOOMS.findIndex(z => z >= (S.zoom || 1) - 1e-6); setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 2 : i) + d))]); };

// ---------- search (Ctrl+F) ----------
function openSearch() {
  if (S.view !== 'page') { openPage(S.current || S.pages.find(p => !p.deleted).id); setTimeout(openSearch, 300); return; }
  let bar = $('#edSearch');
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'edSearch'; bar.className = 'ed-search'; bar.setAttribute('role', 'search');
    bar.innerHTML = `<input type="search" id="edSearchQ" placeholder="${esc(T('search.ph'))}" aria-label="${esc(T('search.ph'))}"><span id="edSearchN" class="ed-search-n"></span>
      <button class="ed-ico" type="button" id="edSearchPrev" aria-label="${esc(T('search.prev'))}" title="${esc(T('search.prev'))}">↑</button><button class="ed-ico" type="button" id="edSearchNext" aria-label="${esc(T('search.next'))}" title="${esc(T('search.next'))}">↓</button>
      <button class="ed-ico" type="button" id="edSearchX" aria-label="${esc(T('find.close'))}">${ICON.x}</button>`;
    $('#editor').appendChild(bar);
    let t = 0;
    $('#edSearchQ').addEventListener('input', () => { clearTimeout(t); t = setTimeout(runSearch, 250); });
    $('#edSearchQ').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); moveSearch(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSearch(); }
    });
    $('#edSearchPrev').onclick = () => moveSearch(-1); $('#edSearchNext').onclick = () => moveSearch(1); $('#edSearchX').onclick = closeSearch;
  }
  $('#edSearchQ').focus(); $('#edSearchQ').select();
}
function closeSearch() { const b = $('#edSearch'); if (b) b.remove(); S.search = null; paintSearch(); }
async function runSearch() {
  const q = ($('#edSearchQ') || {}).value || '';
  if (!q.trim()) { S.search = null; $('#edSearchN').textContent = ''; paintSearch(); return; }
  const hits = await findAll(new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi'));
  S.search = { hits, i: hits.length ? 0 : -1 };
  if (hits.length) { const cur = hits.findIndex(h => h.pg.id === S.current); S.search.i = cur < 0 ? 0 : cur; }
  showSearchHit();
}
function moveSearch(d) { if (!S.search || !S.search.hits.length) return; S.search.i = (S.search.i + d + S.search.hits.length) % S.search.hits.length; showSearchHit(); }
function showSearchHit() {
  const s = S.search, n = $('#edSearchN');
  if (n) n.textContent = s && s.hits.length ? T('search.count', { i: s.i + 1, n: s.hits.length }) : T('search.none');
  paintSearch();
  if (s && s.hits[s.i]) { const h = s.hits[s.i]; if (S.current !== h.pg.id) { S.current = h.pg.id; updatePager(); } peek(h); }
}
function searchMarks(v) {
  v.layer.querySelectorAll('.ed-shit').forEach(n => n.remove());
  if (!S.search) return;
  S.search.hits.forEach((h, k) => {
    if (h.pg.id !== v.pg.id) return;
    const [x1, y1, x2, y2] = app().viewRect(v.vp, [h.x1, h.y1, h.x2, h.y2]);
    const el = document.createElement('div'); el.className = 'ed-shit' + (k === S.search.i ? ' cur' : '');
    Object.assign(el.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
    v.layer.appendChild(el);
  });
}
function paintSearch() { if (S && S.pv) for (const v of S.pv.views.values()) if (v.drawn) searchMarks(v); }

// ---------- blank pages ----------
async function insertBlank(after) {
  await app().lib('pdflib');
  const page = await S.docs[after.doc].js.getPage(after.index + 1), [x0, y0, x1, y1] = page.view;
  const doc = await PDFLib.PDFDocument.create(); doc.addPage([x1 - x0, y1 - y0]);
  const file = new File([await doc.save()], T('blank.name') + '.pdf', { type: 'application/pdf' });
  await addDoc(file);
  const blank = S.pages.pop();
  S.pages.splice(S.pages.indexOf(after) + 1, 0, blank);
  S.dirty = true;
  renderGrid();
}

// ---------- stamps, watermark and page numbers ----------
const STAMP_COLORS = { red: '#c62828', blue: '#1f4fb8', green: '#1b7a3c', grey: '#555b66' };
function stampImage(text, color, withDate) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d'), fs = 64;
  const lines = [text.toUpperCase()]; if (withDate) lines.push(new Date().toLocaleDateString(dateLang()));
  ctx.font = `800 ${fs}px Arial, Helvetica, sans-serif`;
  const w = Math.max(...lines.map((l, i) => { ctx.font = `${i ? 600 : 800} ${i ? fs * .45 : fs}px Arial, Helvetica, sans-serif`; return ctx.measureText(l).width; })) + 60;
  const h = fs + 44 + (withDate ? fs * .55 : 0);
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  ctx.strokeStyle = ctx.fillStyle = STAMP_COLORS[color] || color; ctx.lineWidth = 7;
  const r = 14; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(5, 5, c.width - 10, c.height - 10, r) : ctx.rect(5, 5, c.width - 10, c.height - 10); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${fs}px Arial, Helvetica, sans-serif`; ctx.fillText(lines[0], c.width / 2, 22 + fs * .85);
  if (withDate) { ctx.font = `600 ${fs * .45}px Arial, Helvetica, sans-serif`; ctx.fillText(lines[1], c.width / 2, 22 + fs * .85 + fs * .55); }
  return c.toDataURL('image/png');
}
function openStamps(startTab) {
  const wm = S.watermark || { text: T('stamp.copy'), color: 'red', opacity: .15 }, nums = S.pageNums || { pos: 'bc', fmt: 'n', start: 1 };
  const d = document.createElement('dialog');
  d.className = 'pw-dialog sig-dialog';
  const colors = sel => Object.keys(STAMP_COLORS).map(k => `<label class="st-col"><input type="radio" name="${sel}" value="${k}"><span style="background:${STAMP_COLORS[k]}" title="${esc(T('stamp.col.' + k))}"></span><span class="sr-only">${esc(T('stamp.col.' + k))}</span></label>`).join('');
  d.innerHTML = `<form method="dialog">
    <h2>${esc(T('stamp.title'))}</h2>
    <div class="sig-tabs" role="tablist">
      <button type="button" role="tab" data-tab="stamp" aria-selected="true">${esc(T('stamp.stamp'))}</button>
      <button type="button" role="tab" data-tab="wm" aria-selected="false">${esc(T('stamp.wm'))}</button>
      <button type="button" role="tab" data-tab="nums" aria-selected="false">${esc(T('stamp.nums'))}</button>
    </div>
    <div class="sig-pane" data-pane="stamp">
      <div class="st-presets">${['copy', 'draft', 'paid', 'approved', 'confidential'].map(k => `<button type="button" class="ed-chip" data-text="${esc(T('stamp.' + k))}">${esc(T('stamp.' + k))}</button>`).join('')}</div>
      <label>${esc(T('stamp.text'))}<input type="text" name="stext" maxlength="30" value="${esc(T('stamp.copy'))}"></label>
      <div class="st-row">${colors('scol')}<label class="pw-show"><input type="checkbox" name="sdate"> ${esc(T('stamp.date'))}</label></div>
      <img class="sig-preview st-prev" alt="">
    </div>
    <div class="sig-pane" data-pane="wm" hidden>
      <label class="pw-show"><input type="checkbox" name="won" ${S.watermark ? 'checked' : ''}> ${esc(T('stamp.wmOn'))}</label>
      <label>${esc(T('stamp.text'))}<input type="text" name="wtext" maxlength="30" value="${esc(wm.text)}"></label>
      <div class="st-row">${colors('wcol')}<label>${esc(T('stamp.opacity'))} <input type="range" name="wop" min="5" max="40" value="${Math.round(wm.opacity * 100)}"></label></div>
    </div>
    <div class="sig-pane" data-pane="nums" hidden>
      <label class="pw-show"><input type="checkbox" name="non" ${S.pageNums ? 'checked' : ''}> ${esc(T('stamp.numsOn'))}</label>
      <label>${esc(T('stamp.pos'))}<select name="npos">${['bc', 'br', 'bl', 'tr', 'tc'].map(k => `<option value="${k}"${nums.pos === k ? ' selected' : ''}>${esc(T('stamp.pos.' + k))}</option>`).join('')}</select></label>
      <label>${esc(T('stamp.fmt'))}<select name="nfmt">${['n', 'page', 'pageof', 'slash'].map(k => `<option value="${k}"${nums.fmt === k ? ' selected' : ''}>${esc(numText(k, 1, 5))}</option>`).join('')}</select></label>
      <label>${esc(T('stamp.start'))}<input type="number" name="nstart" min="0" max="9999" value="${nums.start}"></label>
    </div>
    <div class="pw-btns"><button type="button" class="btn sm" value="cancel">${esc(T('pw.cancel'))}</button><button type="submit" class="btn sm primary" id="stOk">${esc(T('stamp.place'))}</button></div>
  </form>`;
  document.body.appendChild(d);
  const f = d.querySelector('form'); let tab = 'stamp';
  f.scol.value = 'red'; f.wcol.value = wm.color;
  const prev = () => { d.querySelector('.st-prev').src = stampImage(f.stext.value || ' ', f.scol.value, f.sdate.checked); };
  d.querySelectorAll('.st-presets [data-text]').forEach(b => b.onclick = () => { f.stext.value = b.dataset.text; prev(); });
  [f.stext, f.sdate, ...f.scol].forEach(i => i.addEventListener('input', prev)); prev();
  d.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    tab = b.dataset.tab;
    d.querySelectorAll('[data-tab]').forEach(o => o.setAttribute('aria-selected', String(o === b)));
    d.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== tab; });
    $('#stOk').textContent = T(tab === 'stamp' ? 'stamp.place' : 'stamp.apply');
  });
  d.querySelector('[value="cancel"]').onclick = () => d.close();
  f.onsubmit = e => {
    e.preventDefault();
    if (tab === 'stamp') {
      const src = stampImage(f.stext.value.trim() || T('stamp.copy'), f.scol.value, f.sdate.checked);
      d.close();
      const im = new Image(); im.onload = () => { S.placing = { src, ratio: im.height / im.width }; placingMode(true); }; im.src = src;
      return;
    }
    if (tab === 'wm') S.watermark = f.won.checked ? { text: f.wtext.value.trim() || T('stamp.copy'), color: f.wcol.value, opacity: +f.wop.value / 100 } : null;
    if (tab === 'nums') S.pageNums = f.non.checked ? { pos: f.npos.value, fmt: f.nfmt.value, start: +f.nstart.value || 0 } : null;
    S.dirty = true; d.close();
    if (S.view === 'page' && S.pv) for (const v of S.pv.views.values()) if (v.drawn) { v.job++; fillLayer(v); }
  };
  d.addEventListener('close', () => d.remove());
  d.showModal();
  if (startTab) { const b = d.querySelector(`[data-tab="${startTab}"]`); if (b) { b.click(); b.focus(); } }
  // Whoever comes for a watermark or page numbers, or fills in how they should look, wants them on the pages
  if (startTab === 'wm') f.won.checked = true;
  if (startTab === 'nums') f.non.checked = true;
  for (const [pane, box] of [['wm', f.won], ['nums', f.non]]) d.querySelector(`[data-pane="${pane}"]`).addEventListener('input', e => { if (e.target !== box) box.checked = true; });
}
function numText(fmt, n, total) {
  return fmt === 'page' ? T('stamp.f.page', { n }) : fmt === 'pageof' ? T('stamp.f.pageof', { n, total }) : fmt === 'slash' ? `${n} / ${total}` : String(n);
}
// previews on the page: the watermark across it and the page number
function pageOverlays(v) {
  v.layer.querySelectorAll('.ed-wm, .ed-pnum').forEach(n => n.remove());
  const live = S.pages.filter(p => !p.deleted), i = live.indexOf(v.pg);
  if (S.watermark) {
    const el = document.createElement('div'); el.className = 'ed-wm';
    el.innerHTML = `<span style="color:${STAMP_COLORS[S.watermark.color]};opacity:${S.watermark.opacity}">${esc(S.watermark.text)}</span>`;
    el.firstChild.style.fontSize = Math.min(v.vp.width, v.vp.height) * .16 + 'px';
    v.layer.appendChild(el);
  }
  if (S.pageNums) {
    const p = S.pageNums, el = document.createElement('div'); el.className = 'ed-pnum ' + p.pos;
    el.textContent = numText(p.fmt, i + p.start, live.length - 1 + p.start);
    el.style.fontSize = 10 * v.scale + 'px';
    v.layer.appendChild(el);
  }
}

// ---------- marking up: highlighter, box, arrow, note ----------
const MARK_COLORS = { yellow: '#ffd400', red: '#e0312b', blue: '#2f6fe4', green: '#22a052' };
const MARK_TOOLS = ['hl', 'rect', 'arrow', 'note'];
function markTools() {
  return `<span class="ed-mtools" role="radiogroup" aria-label="${esc(T('mark.tools'))}">${MARK_TOOLS.map(k => `<button type="button" class="ed-chip${S.markTool === k ? ' on' : ''}" data-tool="${k}" aria-pressed="${S.markTool === k}">${esc(T('mark.' + k))}</button>`).join('')}</span>
    <span class="ed-mcolors">${Object.keys(MARK_COLORS).map(k => `<button type="button" class="ed-mcol${S.markColor === k ? ' on' : ''}" data-col="${k}" style="background:${MARK_COLORS[k]}" aria-label="${esc(T('stamp.col.' + (k === 'yellow' ? 'yellow' : k)))}" aria-pressed="${S.markColor === k}"></button>`).join('')}</span>`;
}
function markEl(v, m) {
  const r = m.type === 'arrow' ? [Math.min(m.x1, m.x2), Math.min(m.y1, m.y2), Math.max(m.x1, m.x2), Math.max(m.y1, m.y2)] : [m.x1, m.y1, m.x2, m.y2];
  const [a, b, c, d] = app().viewRect(v.vp, r);
  const left = Math.min(a, c), top = Math.min(b, d), w = Math.abs(c - a), h = Math.abs(d - b);
  const el = document.createElement('div'); el.className = 'ed-mark ' + m.type;
  const col = MARK_COLORS[m.color] || m.color;
  if (m.type === 'arrow') {
    const pad = 12, [sx, sy] = v.vp.convertToViewportPoint(m.x1, m.y1), [ex, ey] = v.vp.convertToViewportPoint(m.x2, m.y2);
    Object.assign(el.style, { left: left - pad + 'px', top: top - pad + 'px', width: w + pad * 2 + 'px', height: h + pad * 2 + 'px' });
    const ang = Math.atan2(ey - sy, ex - sx), L = 12 * v.scale / 1.4, x2 = ex - left + pad, y2 = ey - top + pad;
    const h1 = [x2 - L * Math.cos(ang - .45), y2 - L * Math.sin(ang - .45)], h2 = [x2 - L * Math.cos(ang + .45), y2 - L * Math.sin(ang + .45)];
    el.innerHTML = `<svg width="100%" height="100%"><g stroke="${col}" stroke-width="${2.2 * v.scale / 1.4}" stroke-linecap="round" fill="none"><line x1="${sx - left + pad}" y1="${sy - top + pad}" x2="${x2}" y2="${y2}"/><polyline points="${h1.join(',')} ${x2},${y2} ${h2.join(',')}"/></g></svg>`;
  } else {
    Object.assign(el.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
    if (m.type === 'hl') el.style.background = col;
    if (m.type === 'rect') el.style.borderColor = col;
    if (m.type === 'note') {
      el.style.fontSize = 10 * v.scale + 'px';
      el.innerHTML = `<textarea aria-label="${esc(T('mark.note'))}" placeholder="${esc(T('mark.notePh'))}"></textarea>`;
      const ta = el.querySelector('textarea'); ta.value = m.text || ''; ta.readOnly = !S.marking;
      ta.oninput = () => { m.text = ta.value; S.dirty = true; };
    }
  }
  if (S.marking) {
    const x = document.createElement('button'); x.type = 'button'; x.className = 'ed-ico ed-box-x'; x.innerHTML = ICON.x;
    x.title = T('mark.remove'); x.setAttribute('aria-label', T('mark.remove'));
    x.onclick = e => { e.stopPropagation(); S.marks = S.marks.filter(o => o !== m); S.dirty = true; el.remove(); updateFinish(); };
    el.appendChild(x);
  }
  v.layer.appendChild(el);
  return el;
}
function markDraw(v) {
  const layer = v.layer;
  layer.addEventListener('pointerdown', e => {
    if (!S.marking || e.target !== layer || e.button) return;
    e.preventDefault();
    const r = layer.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [px, py] = v.vp.convertToPdfPoint(sx, sy);
    if (S.markTool === 'note') {
      const m = { id: ++uid, pageId: v.pg.id, type: 'note', color: S.markColor, x1: px, y1: py - 60, x2: px + 150, y2: py, text: '' };
      S.marks.push(m); S.dirty = true; const el = markEl(v, m); el.querySelector('textarea').focus(); updateFinish();
      return;
    }
    let ex = sx, ey = sy;
    const ghost = document.createElement('div'); ghost.className = 'ed-box drawing'; layer.appendChild(ghost);
    const move = ev => {
      ex = Math.min(Math.max(0, ev.clientX - r.left), r.width); ey = Math.min(Math.max(0, ev.clientY - r.top), r.height);
      Object.assign(ghost.style, { left: Math.min(sx, ex) + 'px', top: Math.min(sy, ey) + 'px', width: Math.abs(ex - sx) + 'px', height: Math.abs(ey - sy) + 'px' });
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); ghost.remove();
      if (Math.hypot(ex - sx, ey - sy) < 5) return;
      const [qx, qy] = v.vp.convertToPdfPoint(ex, ey);
      const m = S.markTool === 'arrow'
        ? { id: ++uid, pageId: v.pg.id, type: 'arrow', color: S.markColor, x1: px, y1: py, x2: qx, y2: qy }
        : { id: ++uid, pageId: v.pg.id, type: S.markTool, color: S.markColor, x1: Math.min(px, qx), y1: Math.min(py, qy), x2: Math.max(px, qx), y2: Math.max(py, qy) };
      S.marks.push(m); S.dirty = true; markEl(v, m); updateFinish();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}
// writes the marks, the watermark and the page number into a saved page
async function drawExtras(out, page, pg, i, total, fonts) {
  const { rgb, degrees, StandardFonts } = PDFLib;
  const hex = h => { const n = parseInt(h.slice(1), 16); return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
  fonts.reg = fonts.reg || await out.embedFont(StandardFonts.Helvetica);
  fonts.bold = fonts.bold || await out.embedFont(StandardFonts.HelveticaBold);
  for (const m of S.marks.filter(x => x.pageId === pg.id)) {
    const col = hex(MARK_COLORS[m.color] || '#ffd400');
    if (m.type === 'hl') page.drawRectangle({ x: m.x1, y: m.y1, width: m.x2 - m.x1, height: m.y2 - m.y1, color: col, opacity: .38 });
    if (m.type === 'rect') page.drawRectangle({ x: m.x1, y: m.y1, width: m.x2 - m.x1, height: m.y2 - m.y1, borderColor: col, borderWidth: 2 });
    if (m.type === 'arrow') {
      const ang = Math.atan2(m.y2 - m.y1, m.x2 - m.x1), L = 10;
      page.drawLine({ start: { x: m.x1, y: m.y1 }, end: { x: m.x2, y: m.y2 }, thickness: 2, color: col });
      for (const s of [-.45, .45]) page.drawLine({ start: { x: m.x2, y: m.y2 }, end: { x: m.x2 - L * Math.cos(ang + s), y: m.y2 - L * Math.sin(ang + s) }, thickness: 2, color: col });
    }
    if (m.type === 'note') {
      page.drawRectangle({ x: m.x1, y: m.y1, width: m.x2 - m.x1, height: m.y2 - m.y1, color: rgb(1, .96, .66), borderColor: hex(MARK_COLORS[m.color] || '#ffd400'), borderWidth: 1 });
      const words = (m.text || '').replace(/[^\s]/g, ch => ch.replace(app().WIN_ANSI, '?')).split(/(\s+)/), lines = [];
      let cur = '';
      // the note's text is laid out in the box as it is seen, so on a turned page it still reads the right way up
      const nr = ((page.getRotation().angle % 360) + 360) % 360, bw = nr % 180 ? m.y2 - m.y1 : m.x2 - m.x1, bh = nr % 180 ? m.x2 - m.x1 : m.y2 - m.y1;
      const spot = (lx, ly) => nr === 90 ? [m.x2 - ly, m.y1 + lx] : nr === 180 ? [m.x2 - lx, m.y2 - ly] : nr === 270 ? [m.x1 + ly, m.y2 - lx] : [m.x1 + lx, m.y1 + ly];
      for (const part of words) { if (part === '\n' || /\n/.test(part)) { lines.push(cur); cur = ''; continue; } const t = cur + part; if (fonts.reg.widthOfTextAtSize(t, 10) > bw - 8 && cur) { lines.push(cur); cur = part.trimStart(); } else cur = t; }
      lines.push(cur);
      lines.forEach((l, k) => { const ly = bh - 14 - k * 12; if (ly > 2) { const [x, y] = spot(4, ly); page.drawText(l, { x, y, size: 10, font: fonts.reg, color: rgb(.15, .15, .15), rotate: degrees(nr) }); } });
    }
  }
  const { width: W, height: Hh, x: X0, y: Y0 } = page.getMediaBox();
  // The watermark and the page number go on the page as it is shown: a page that is turned (scans often are)
  // gets them across its visible middle and along its visible bottom, reading the right way up.
  const rot = ((page.getRotation().angle % 360) + 360) % 360, VW = rot % 180 ? Hh : W, VH = rot % 180 ? W : Hh;
  const toPage = (vx, vy) => { const [px, py] = rot === 90 ? [W - vy, vx] : rot === 180 ? [W - vx, Hh - vy] : rot === 270 ? [vy, Hh - vx] : [vx, vy]; return [X0 + px, Y0 + py]; };
  if (S.watermark) {
    const wm = S.watermark, text = wm.text.replace(app().WIN_ANSI, '?'), size = Math.min(W, Hh) * .16, tw = fonts.bold.widthOfTextAtSize(text, size);
    const a = Math.PI / 4, [x, y] = toPage(VW / 2 - Math.cos(a) * tw / 2 + Math.sin(a) * size * .35, VH / 2 - Math.sin(a) * tw / 2 - Math.cos(a) * size * .35);
    page.drawText(text, { x, y, size, font: fonts.bold, color: hex(STAMP_COLORS[wm.color]), opacity: wm.opacity, rotate: degrees(45 + rot) });
  }
  if (S.pageNums) {
    const p = S.pageNums, text = numText(p.fmt, i + p.start, total - 1 + p.start).replace(app().WIN_ANSI, '?'), size = 10, tw = fonts.reg.widthOfTextAtSize(text, size);
    const [x, y] = toPage(p.pos.endsWith('c') ? (VW - tw) / 2 : p.pos.endsWith('r') ? VW - 36 - tw : 36, p.pos.startsWith('b') ? 22 : VH - 30);
    page.drawText(text, { x, y, size, font: fonts.reg, color: rgb(.3, .3, .3), rotate: degrees(rot) });
  }
}

// ---------- signatures ----------
// Draw a signature or choose a picture of one, then click a page to place it.
// It can be moved and resized, and is written into the PDF as a picture.
// Signatures are only remembered (in this browser) when the visitor asks.
const SIG_KEY = 'lunaverta-signatures';
const savedSigs = () => { try { return JSON.parse(localStorage.getItem(SIG_KEY) || '[]'); } catch (e) { return []; } };
const storeSigs = list => { try { localStorage.setItem(SIG_KEY, JSON.stringify(list.slice(0, 6))); } catch (e) {} };
// Crops to the ink and, if asked, makes near-white pixels transparent.
function cleanSig(src, dropWhite) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
  let x1 = c.width, y1 = c.height, x2 = -1, y2 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const i = (y * c.width + x) * 4;
    if (dropWhite && d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) d[i + 3] = 0;
    if (d[i + 3] > 20) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
  }
  if (x2 < 0) return null;
  ctx.putImageData(img, 0, 0);
  const pad = 4, out = document.createElement('canvas');
  out.width = x2 - x1 + 1 + pad * 2; out.height = y2 - y1 + 1 + pad * 2;
  out.getContext('2d').drawImage(c, x1 - pad, y1 - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
function openSign() {
  const d = document.createElement('dialog');
  d.className = 'pw-dialog sig-dialog';
  d.innerHTML = `<form method="dialog">
    <h2>${esc(T('sign.title'))}</h2>
    <div class="sig-tabs" role="tablist">
      <button type="button" role="tab" data-tab="draw" aria-selected="true">${esc(T('sign.draw'))}</button>
      <button type="button" role="tab" data-tab="upload" aria-selected="false">${esc(T('sign.upload'))}</button>
      <button type="button" role="tab" data-tab="saved" aria-selected="false">${esc(T('sign.saved'))}</button>
    </div>
    <div class="sig-pane" data-pane="draw"><p class="pw-note">${esc(T('sign.drawHint'))}</p><canvas class="sig-pad" width="560" height="${innerWidth < 600 ? 300 : 200}"></canvas><button type="button" class="linkish" data-act="clear">${esc(T('sign.clear'))}</button></div>
    <div class="sig-pane" data-pane="upload" hidden><label>${esc(T('sign.pick'))}<input type="file" accept="image/*"></label><label class="pw-show"><input type="checkbox" name="white" checked> ${esc(T('sign.white'))}</label><img class="sig-preview" alt="" hidden></div>
    <div class="sig-pane" data-pane="saved" hidden><div class="sig-saved"></div></div>
    <label class="pw-show"><input type="checkbox" name="remember"> ${esc(T('sign.remember'))}</label>
    <label class="pw-show"><input type="checkbox" name="all"> ${esc(T('sign.all'))}</label>
    <label class="pw-show"><input type="checkbox" name="date"> ${esc(T('sign.date'))}</label>
    <p class="pw-err" role="alert" hidden></p>
    <div class="pw-btns"><button type="button" class="btn sm" value="cancel">${esc(T('pw.cancel'))}</button><button type="submit" class="btn sm primary">${esc(T('sign.place'))}</button></div>
  </form>`;
  document.body.appendChild(d);
  const f = d.querySelector('form'), err = d.querySelector('.pw-err');
  let tab = 'draw', chosen = null, upload = null;
  d.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    tab = b.dataset.tab;
    d.querySelectorAll('[data-tab]').forEach(o => o.setAttribute('aria-selected', String(o === b)));
    d.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== tab; });
  });
  // drawing pad
  const pad = d.querySelector('.sig-pad'), pctx = pad.getContext('2d');
  pctx.lineWidth = 2.6; pctx.lineCap = pctx.lineJoin = 'round'; pctx.strokeStyle = '#0b1a5c';
  let drawing = false, inked = false, last = null;
  const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
  pad.addEventListener('pointerdown', e => { drawing = true; last = at(e); pad.setPointerCapture(e.pointerId); });
  pad.addEventListener('pointermove', e => {
    if (!drawing) return;
    const p = at(e);
    pctx.beginPath(); pctx.moveTo(last[0], last[1]); pctx.quadraticCurveTo(last[0], last[1], (last[0] + p[0]) / 2, (last[1] + p[1]) / 2); pctx.lineTo(p[0], p[1]); pctx.stroke();
    last = p; inked = true;
  });
  pad.addEventListener('pointerup', () => { drawing = false; });
  d.querySelector('[data-act="clear"]').onclick = () => { pctx.clearRect(0, 0, pad.width, pad.height); inked = false; };
  // picture
  const prev = d.querySelector('.sig-preview');
  const loadUpload = async () => {
    const file = d.querySelector('input[type="file"]').files[0]; if (!file) return;
    const im = await createImageBitmap(file);
    const k = Math.min(1, 1200 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    upload = cleanSig(c, f.white.checked); prev.src = upload || ''; prev.hidden = !upload;
  };
  d.querySelector('input[type="file"]').onchange = loadUpload;
  f.white.onchange = loadUpload;
  // saved ones
  const drawSaved = () => {
    const list = savedSigs(), box = d.querySelector('.sig-saved');
    box.innerHTML = list.length ? list.map((src, i) => `<div class="sig-item${chosen === src ? ' on' : ''}"><button type="button" data-i="${i}" aria-label="${esc(T('sign.use'))}"><img src="${src}" alt=""></button><button type="button" class="ed-ico" data-del="${i}" aria-label="${esc(T('sign.forget'))}" title="${esc(T('sign.forget'))}">${ICON.x}</button></div>`).join('') : `<p class="pw-note">${esc(T('sign.none'))}</p>`;
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { chosen = list[+b.dataset.i]; drawSaved(); });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const l = savedSigs(); l.splice(+b.dataset.del, 1); storeSigs(l); chosen = null; drawSaved(); });
  };
  drawSaved();
  if (savedSigs().length) d.querySelector('[data-tab="saved"]').click();
  d.querySelector('[value="cancel"]').onclick = () => d.close();
  f.onsubmit = e => {
    e.preventDefault();
    const src = tab === 'draw' ? (inked ? cleanSig(pad, false) : null) : tab === 'upload' ? upload : chosen;
    if (!src) { err.textContent = T('sign.empty'); err.hidden = false; return; }
    if (f.remember.checked && tab !== 'saved') storeSigs([src, ...savedSigs().filter(s => s !== src)]);
    d.close();
    const all = f.all.checked;
    const place = s2 => { const im = new Image(); im.onload = () => { S.placing = { src: s2, ratio: im.height / im.width, all }; placingMode(true); }; im.src = s2; };
    if (f.date.checked) withDate(src).then(place); else place(src);
  };
  d.addEventListener('close', () => d.remove());
  d.showModal();
}
// Dates the way the page's language writes them.
const dateLang = () => ({ da: 'da-DK', sv: 'sv-SE', no: 'nb-NO', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' }[window.LV && window.LV.lang] || 'en-GB');
// The signature with today's date written under it, in the page's language (the saved signature stays without it).
function withDate(src) {
  return new Promise(resolve => {
    const im = new Image();
    im.onload = () => {
      const day = new Date().toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric' });
      const fs = Math.max(18, Math.round(im.height * 0.24)), c = document.createElement('canvas'), x = c.getContext('2d');
      x.font = `${fs}px "Albert Sans", Helvetica, Arial, sans-serif`;
      const tw = Math.ceil(x.measureText(day).width);
      c.width = Math.max(im.width, tw + 8); c.height = im.height + Math.round(fs * 1.5);
      x.drawImage(im, 0, 0);
      x.font = `${fs}px "Albert Sans", Helvetica, Arial, sans-serif`; x.fillStyle = '#0b1a5c'; x.textBaseline = 'alphabetic';
      x.fillText(day, 4, im.height + Math.round(fs * 1.1));
      resolve(c.toDataURL('image/png'));
    };
    im.src = src;
  });
}
function placingMode(on) {
  document.documentElement.classList.toggle('ed-placing', on);
  const h = $('#edPageHint'); if (h && on) h.textContent = T('sign.placeHint');
  if (!on) S.placing = null;
}
// a placed signature: drag to move, corner to resize, × to remove
// A signature (or other picture) must stay on the page: anything outside it would be cut off in the saved PDF.
function keepOnPage(im, box) {
  const [x0, y0, x1, y1] = box;
  im.w = Math.min(im.w, x1 - x0); im.h = Math.min(im.h, y1 - y0);
  im.x = Math.min(Math.max(im.x, x0), x1 - im.w); im.y = Math.min(Math.max(im.y, y0), y1 - im.h);
}
function sigBox(v, im) {
  const el = document.createElement('div');
  el.className = 'ed-img';
  el.innerHTML = `<img src="${im.src}" alt="" draggable="false"><span class="ed-img-size" title="${esc(T('sign.resize'))}" aria-hidden="true"></span><button type="button" class="ed-ico ed-box-x" aria-label="${esc(T('sign.remove'))}" title="${esc(T('sign.remove'))}">${ICON.x}</button>`;
  const place = () => {
    keepOnPage(im, v.vp.viewBox);
    const [x1, y1, x2, y2] = app().viewRect(v.vp, [im.x, im.y, im.x + im.w, im.y + im.h]);
    Object.assign(el.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
  };
  place();
  el.querySelector('.ed-box-x').onclick = e => { e.stopPropagation(); S.images = S.images.filter(o => o !== im); S.dirty = true; el.remove(); };
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('.ed-box-x')) return;
    e.preventDefault(); e.stopPropagation();
    const resize = e.target.classList.contains('ed-img-size');
    // Worked out on the page as it is shown, then turned into the page's own measure: right whichever way the page is turned.
    const start = { x: e.clientX, y: e.clientY, im: { ...im } }, vp = v.vp;
    const [a1, b1, a2, b2] = app().viewRect(vp, [im.x, im.y, im.x + im.w, im.y + im.h]), left = Math.min(a1, a2), top = Math.min(b1, b2), vw = Math.abs(a2 - a1), vh = Math.abs(b2 - b1);
    const setBox = (l, t, w, h) => { const [p1, q1] = vp.convertToPdfPoint(l, t), [p2, q2] = vp.convertToPdfPoint(l + w, t + h); im.x = Math.min(p1, p2); im.y = Math.min(q1, q2); im.w = Math.abs(p2 - p1); im.h = Math.abs(q2 - q1); };
    const move = ev => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (resize) { const w = Math.min(Math.max(20 * v.scale, vw + dx), vp.width - left, (vp.height - top) * vw / vh); setBox(left, top, w, w * vh / vw); }
      else setBox(left + dx, top + dy, vw, vh);
      S.dirty = true; place();
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  v.layer.appendChild(el);
}

// ---------- blacking out ----------
// Boxes are kept in PDF units, so they stay put whatever the zoom or rotation.
function blackBox(b, vp, layer) {
  const [x1, y1, x2, y2] = app().viewRect(vp, [b.x1, b.y1, b.x2, b.y2]);
  const el = document.createElement('div');
  el.className = 'ed-box' + (b.blank ? ' blank' : '');
  Object.assign(el.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
  if (S.redacting) {
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'ed-ico ed-box-x'; x.innerHTML = ICON.x;
    x.title = T('ed.removeBox'); x.setAttribute('aria-label', T('ed.removeBox'));
    x.onclick = e => { e.stopPropagation(); S.boxes = S.boxes.filter(o => o !== b); S.dirty = true; el.remove(); updateFinish(); };
    el.appendChild(x);
  }
  layer.appendChild(el);
  return el;
}
function drawBoxes(pg, vp, layer) {
  layer.addEventListener('pointerdown', e => {
    if (!S.redacting || e.target !== layer || e.button) return;
    e.preventDefault();
    const r = layer.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const ghost = document.createElement('div'); ghost.className = 'ed-box drawing'; layer.appendChild(ghost);
    let ex = sx, ey = sy;
    const move = ev => {
      ex = Math.min(Math.max(0, ev.clientX - r.left), r.width); ey = Math.min(Math.max(0, ev.clientY - r.top), r.height);
      Object.assign(ghost.style, { left: Math.min(sx, ex) + 'px', top: Math.min(sy, ey) + 'px', width: Math.abs(ex - sx) + 'px', height: Math.abs(ey - sy) + 'px' });
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); ghost.remove();
      if (Math.abs(ex - sx) < 4 || Math.abs(ey - sy) < 4) return;
      const [ax, ay] = vp.convertToPdfPoint(sx, sy), [bx, by] = vp.convertToPdfPoint(ex, ey);
      const b = { id: ++uid, pageId: pg.id, x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) };
      S.boxes.push(b); S.dirty = true; blackBox(b, vp, layer); updateFinish();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}

// ---------- fillable form fields ----------
// Drag a box where people should type (or click for a tick box); saving adds real PDF form fields there.
function fieldBox(f, vp, layer) {
  const [x1, y1, x2, y2] = app().viewRect(vp, [f.x1, f.y1, f.x2, f.y2]);
  const el = document.createElement('div');
  el.className = 'ed-fieldbox ' + f.kind;
  Object.assign(el.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
  el.innerHTML = `<span>${f.kind === 'check' ? '' : esc(T(f.kind === 'area' ? 'fld.area' : 'fld.text'))}</span>`;
  if (S.fielding) {
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'ed-ico ed-box-x'; x.innerHTML = ICON.x;
    x.title = T('fld.remove'); x.setAttribute('aria-label', T('fld.remove'));
    x.onclick = e => { e.stopPropagation(); S.fields = S.fields.filter(o => o !== f); S.dirty = true; el.remove(); updateFinish(); };
    el.appendChild(x);
  }
  layer.appendChild(el);
}
function drawFields(pg, vp, layer) {
  layer.addEventListener('pointerdown', e => {
    if (!S.fielding || e.target !== layer || e.button) return;
    e.preventDefault();
    const r = layer.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const ghost = document.createElement('div'); ghost.className = 'ed-fieldbox drawing'; layer.appendChild(ghost);
    let ex = sx, ey = sy;
    const move = ev => {
      ex = Math.min(Math.max(0, ev.clientX - r.left), r.width); ey = Math.min(Math.max(0, ev.clientY - r.top), r.height);
      Object.assign(ghost.style, { left: Math.min(sx, ex) + 'px', top: Math.min(sy, ey) + 'px', width: Math.abs(ex - sx) + 'px', height: Math.abs(ey - sy) + 'px' });
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); ghost.remove();
      const kind = S.fieldKind || 'text';
      let [ax, ay] = vp.convertToPdfPoint(sx, sy), [bx, by] = vp.convertToPdfPoint(ex, ey);
      if (Math.abs(ex - sx) < 6 || Math.abs(ey - sy) < 6) {
        // a click: a field of a sensible size starting there
        const w = kind === 'check' ? 14 : kind === 'area' ? 240 : 180, h = kind === 'check' ? 14 : kind === 'area' ? 60 : 20;
        bx = ax + w; by = ay - h;
      }
      const f = { id: ++uid, pageId: pg.id, kind, x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) };
      if (kind === 'check') { const sz = Math.min(f.x2 - f.x1, f.y2 - f.y1, 24); f.x2 = f.x1 + sz; f.y1 = f.y2 - sz; }
      S.fields.push(f); S.dirty = true; fieldBox(f, vp, layer); updateFinish();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}

// ---------- find and remove ----------
// Search all pages for text (or amounts, CPR numbers, e-mails, phone numbers),
// tick the hits to remove, and remove them all at once. Each hit becomes a box
// that deletes the letters under it when the PDF is saved: "blank" boxes leave
// the spot empty, black boxes black it out.
// Suggestions: kinds of text people usually want gone before sharing a PDF.
const CATS = {
  prices: /(?:(?:kr\.?|DKK|EUR|€|\$|£|SEK|NOK|USD)\s?-?\d[\d.  ]*(?:,\d{1,2}|,-)?|-?(?:\d{1,3}(?:[.  ]\d{3})+|\d+),(?:\d{2}|-)(?:\s?(?:kr\.?|DKK|EUR|€))?|\d{1,3}(?:,\d{3})+\.\d{2}|-?\d[\d.  ]*\s?(?:kr\.?|DKK|EUR|€)(?![A-Za-zÆØÅæøå]))/gi,
  priceText: null, // found by findPriceText: labels, terms and notes about money
  // Danish CPR (ddmmyy-xxxx), Norwegian fødselsnummer (ddmmyy xxxxx) and Swedish personnummer ((yy)yymmdd-xxxx)
  // … plus German Sozialversicherungsnummer (12 345678 A 123) and Steuer-ID (12 345 678 901, or 11 digits after "Steuer-ID"/"IdNr"),
  // Spanish DNI/NIE and Seguridad Social, French NIR, UK National Insurance (QQ 12 34 56 C) and US SSN (123-45-6789)
  cpr: /\b(?:(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])\d{2}[-\s]?\d{4,5}|(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[-+]\d{4}|\d{2}\s?(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])\d{2}\s?[A-Z]\s?\d{3}|[1-9]\d\s\d{3}\s\d{3}\s\d{3}|\d{8}[-\s]?[A-HJ-NP-TV-Z]|[XYZ][-\s]?\d{7}[-\s]?[A-HJ-NP-TV-Z]|\d{2}\/\d{7,8}\/\d{2}|[12]\s?\d{2}\s?(?:0[1-9]|1[0-2]|[2-9]\d)\s?(?:\d{2}|2[AB])\s?\d{3}\s?\d{3}(?:\s?\d{2})?)\b|\b[A-CEGHJ-PR-TW-Z]{2}\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b|\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b|(?<=(?:Steuer-?ID|Steuer-?Identifikationsnummer|Identifikationsnummer|IdNr\.?)\s*:?\s*)[1-9]\d{10}\b/gi,
  accounts: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b|\b(?:\d{4}[\s-]){3}\d{4}\b|\b\d{4}[\s-]\d{6,10}\b/g,
  emails: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  // Danish/Norwegian 8 digits; anything written internationally (+44 20 7946 0000); the usual national
  // formats in the UK, France, Germany, Sweden, Spain and the US; and any number right after "Tel"/"Phone"/"Tlf".
  phones: /(?<!\d\s?)(?:\+45\s?)?\b\d{2}\s?\d{2}\s?\d{2}\s?\d{2}\b(?!\s?\d)|\+\d{1,3}[\s.-]?(?:\(0\)\s?)?\d{1,4}(?:[\s.-]?\d{2,4}){2,4}\b|\b0[1-9](?:[\s.]\d{2}){4}\b|\b0\d{2,4}\s\d{3,4}\s?\d{3,4}\b|\b0\d{2,4}[/-]\d{4,8}\b|\b0\d{1,3}-\d{2,3}\s?\d{2}\s?\d{2}\b|\b[6789]\d{2}\s\d{3}\s\d{3}\b|\(\d{3}\)\s?\d{3}-\d{4}\b|\b\d{3}-\d{3}-\d{4}\b|(?<=\b(?:tlf|tel|telefon|phone|mobil|mobile|cell|téléphone|teléfono|móvil|handy)\.?\s*(?:nr\.?|no\.?)?\s*:?\s*)\+?\d[\d\s().\/-]{5,16}\d/gi,
  addresses: /\b[A-ZÆØÅ][a-zæøåé]+(?:vej|gade|allé|alle|vænge|plads|torv|stræde|parken|boulevard|have|toften|bakken|høj|vang|park|sti|gyde)\s\d{1,4}[A-Za-z]?(?:,?\s?\d{1,2}\.?\s?(?:th|tv|mf)\.?)?|(?<![\d./-])\b(?:[1-9]\d{3})\s(?:[A-ZÆØÅ][a-zæøå]+)(?:\s[A-ZÆØÅ][a-zæøå]+)?(?=\s|,|$)|\b[A-ZÆØÅ]{3,}(?:VEJ|GADE|ALLÉ|ALLE|VÆNGE|PLADS|TORV|STRÆDE|PARKEN|BOULEVARD|HAVE|BAKKEN|VANG|PARK)\s\d{1,4}[A-Z]?(?:,?\s?\d{1,2}\.?\s?(?:TH|TV|MF)\.?)?|(?<![\d./-])\b[1-9]\d{3}\s{1,2}[A-ZÆØÅ]{3,}(?:\s[A-ZÆØÅ]{1,3}\b)?/g,
  dates: /(?<![\d./-])(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1(?:\d{4}|\d{2})(?![\d./-]?\d)|\b\d{1,2}\.?\s(?:januar|februar|marts|april|maj|juni|juli|august|september|oktober|november|december|january|february|march|may|june|july|october)\s\d{4}\b/gi,
  refs: /(?<=(?:ordre|faktura|kunde|tilbuds?|sags|order|invoice|customer|quote)\s?(?:nr\.?|nummer|no\.?|#)?\s?:?\s?)\d[\d-]{3,}/gi
};
const textCache = new Map(), libDocs = new Map(), pathCache = new Map();
// The page's text as lines, with each character's position. The exact letter
// positions come from reading the page (pdf-text.js), the same way they are
// removed; pdf.js text (positions estimated) is the fallback.
async function pageLines(pg) {
  const key = pg.doc + ':' + pg.index;
  if (textCache.has(key)) return textCache.get(key);
  const est = await estimatedLines(pg);
  let exact = null;
  try { exact = await exactLines(pg); } catch (e) { console.warn('Exact text positions unavailable', e); }
  const count = ls => ls.reduce((n, l) => n + l.str.replace(/\s/g, '').length, 0);
  const lines = exact && count(exact) >= count(est) * .9 ? exact : est;
  textCache.set(key, lines);
  return lines;
}
async function exactLines(pg) {
  await app().lib('pdflib');
  if (!libDocs.has(pg.doc)) libDocs.set(pg.doc, S.docs[pg.doc].file.arrayBuffer().then(b => app().loadPdfBytes(new Uint8Array(b), { updateMetadata: false })));
  const doc = await libDocs.get(pg.doc);
  const rd = await window.LVPdfText.readPage(doc, doc.getPage(pg.index));
  if (!rd) return null;
  pathCache.set(pg.doc + ':' + pg.index, rd.paths || []);
  const rows = [];
  for (const g of rd.glyphs) {
    if (!g.upright || !g.ch || !g.size) continue;
    let row = rows.find(r => Math.abs(r.y - g.y0) < g.size * .25 && Math.abs(r.size - g.size) < g.size * .5);
    if (!row) rows.push(row = { y: g.y0, size: g.size, gl: [] });
    row.gl.push(g);
  }
  return rows.map(row => {
    row.gl.sort((p, q) => p.xL - q.xL);
    let str = '', pos = [], end = null;
    for (const g of row.gl) {
      const ch = g.ch.normalize('NFKC');
      if (end !== null) {
        const gap = g.xL - end;
        const sep = gap > row.size * 1.5 ? '\t\t' : gap > row.size * .2 && !/\s$/.test(str) && !/^\s/.test(ch) ? ' ' : '';
        for (const c of sep) { str += c; pos.push(null); }
      }
      for (const c of ch) { str += c; pos.push(/\s/.test(c) ? null : [g.xL, g.xR]); }
      end = Math.max(end ?? -Infinity, g.xR);
    }
    return { str, pos, y: row.y, size: row.size };
  });
}
async function estimatedLines(pg) {
  const page = await S.docs[pg.doc].js.getPage(pg.index + 1);
  let items = [];
  try { items = (await page.getTextContent()).items; } catch (e) {}
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.transform) continue;
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > .01 || Math.abs(c) > .01 || a <= 0 || d <= 0 || !it.width) continue;
    let row = rows.find(r => Math.abs(r.y - f) < d * .25 && Math.abs(r.size - d) < d * .5);
    if (!row) rows.push(row = { y: f, size: d, items: [] });
    row.items.push({ str: it.str, x: e, w: it.width });
  }
  const lines = rows.map(row => {
    row.items.sort((p, q) => p.x - q.x);
    let str = '', pos = [], end = null;
    for (const it of row.items) {
      if (end !== null) {
        const gap = it.x - end;
        // a wide gap is a new column: two tabs keep a search from running across it
        const sep = gap > row.size * 1.5 ? '\t\t' : gap > row.size * .15 && !/\s$/.test(str) ? ' ' : '';
        for (const ch of sep) { str += ch; pos.push(null); }
      }
      const n = it.str.length;
      for (let k = 0; k < n; k++) { str += it.str[k]; pos.push([it.x + it.w * k / n, it.x + it.w * (k + 1) / n]); }
      end = it.x + it.w;
    }
    return { str, pos, y: row.y, size: row.size };
  });
  return lines;
}
// Long searches give the page a moment to breathe now and then, so it never freezes.
let lastBreath = 0;
const breathe = async () => { if (performance.now() - lastBreath > 40) { await new Promise(r => setTimeout(r, 0)); lastBreath = performance.now(); } };
async function findAll(re, progress, judge) {
  const hits = [];
  const live = S.pages.filter(p => !p.deleted);
  for (const [i, pg] of live.entries()) {
    await breathe();
    for (const ln of await pageLines(pg)) {
      re.lastIndex = 0; let m;
      while ((m = re.exec(ln.str))) {
        if (!m[0]) { re.lastIndex++; continue; }
        let s0 = m.index, s1 = m.index + m[0].length;
        while (s0 < s1 && /\s/.test(ln.str[s0])) s0++;
        while (s1 > s0 && /\s/.test(ln.str[s1 - 1])) s1--;
        // judge: 0 = skip, a number = how sure, or { kind, grow } to take in a few more characters (a % sign)
        let kind = judge ? judge(ln.str.slice(s0, s1), ln.str.slice(0, s0), ln.str.slice(s1), ln.str) : 1;
        let rate = false, dot = false;
        if (kind && typeof kind === 'object') { s1 += kind.grow || 0; rate = !!kind.rate; dot = !!kind.dot; kind = kind.kind; }
        if (!kind) continue;
        const xs = ln.pos.slice(s0, s1).filter(Boolean);
        if (!xs.length) continue;
        const x1 = Math.min(...xs.map(p => p[0])), x2 = Math.max(...xs.map(p => p[1]));
        hits.push({ pg, n: i + 1, kind, rate, dot, text: ln.str.slice(s0, s1), before: ln.str.slice(Math.max(0, s0 - 28), s0).replace(/\s+/g, ' '), after: ln.str.slice(s1, s1 + 28).replace(/\s+/g, ' '),
          x1: x1 - .5, y1: ln.y - ln.size * .25, x2: x2 + .5, y2: ln.y + ln.size * .95 });
      }
    }
    if (progress) progress(i + 1, live.length);
  }
  return hits;
}
// Prices: finds amounts and leaves other numbers (measurements, technical values,
// dates, quantities, order numbers) alone. A number counts as a price when it
// has a currency (kr., DKK, €, ,-) or is written like money (18.175,94);
// a plain number with two decimals (0,00 or 499,00) counts when its line
// talks about money or it sits in the same column as other prices.
const MONEY = /(?:(?:kr\.?|DKK|EUR|€|\$|£|SEK|NOK|USD)\s?)?-?(?:\d{1,3}(?:[.  ,]\d{3})+|\d+)(?:[.,]\d{2}(?!\d)|,-)?(?:\s?(?:kr\.?|DKK|EUR|€|,-)(?![A-Za-zÆØÅæøå]))?/gi;
const CUR = /kr\.?|DKK|EUR|€|\$|£|SEK|NOK|USD|,-/i;
const RATE_WORDS = /moms|rabat|rente|renter|rentesats|gebyr|afgift|tillæg|vat|discount|interest|fee/i;
const PAY_WORDS = /betaling|betales|forfald|rettidig|sidste frist|due|payment/i;
// column headings above prices (Pris, Beløb …) and words about money, for the "Price words" suggestion
const PRICE_HEAD = /(?<![A-Za-zæøåÆØÅ])(?:pris|priser|stykpris|enhedspris|à-pris|a-pris|totalpris|beløb|total(?!\s?\/\s?gennemsnit)|i alt|moms(?!\s?[-.]?\s?(?:nr|nummer|reg))|rabat|price|amount|unit price|subtotal)(?![A-Za-zæøåÆØÅ])/gi;
const MONEY_WORDS = /\b(?:pris|priser|stykpris|enhedspris|beløb|total|totalt|i alt|subtotal|moms|rabat|netto|brutto|sum|at betale|price|amount|vat|discount|dkk|kr)\b/i;
function judgePrice(m, before, after, line) {
  const num = m.replace(/(?:kr\.?|DKK|EUR|€|\$|£|SEK|NOK|USD|,-)/gi, '').trim();
  if (!/\d/.test(num)) return 0;
  // not part of a date, a range like 4-20-4, a size like 728 x 2178, or a code
  if (/[\d./-]$/.test(before) || /^[./-]?\d/.test(after) || /^[./]\d{4}/.test(after)) return 0;
  if (/[x×]\s*$/i.test(before) || /^\s*[x×]\s*\d/i.test(after)) return 0;
  // a rate on a line about VAT, discount or interest: 25,00 % moms, 2,00 % rente
  const pct = /^\s*%/.exec(after);
  if (pct) return { kind: RATE_WORDS.test(line) ? 2 : 1, grow: pct[0].length, rate: true };
  // a value with a unit or label that isn't money
  if (/(?:\b[UgRλ][a-z]{0,2}\s*[=:]|værdi\s*:?|nr\.?\s*:?|no\.?\s*:?|#)\s*$/i.test(before)) return 0;
  if (/^\s*(?:mm|cm|m²|m2|m³|m3|m\b|km|kg|g\b|t\b|l\b|ml|%|‰|w\b|kw|kwh|°|stk|pcs|timer|t\.|dage|sider|år)/i.test(after)) return 0;
  const cur = CUR.test(m) || /(?:kr\.?|DKK|EUR|€|\$)\s?$/i.test(before) || /^\s?(?:kr|DKK|€|,-)/i.test(after);
  const dec = /\d[.,]\d{2}$/.test(num), thou = /\d[.  ,]\d{3}(?:[.,]\d{2})?$/.test(num);
  if (cur && (dec || thou || /\d/.test(num))) return 2;      // with a currency
  // 0.72 (point decimals, no currency): a measurement in Danish documents; decided below
  if (/^-?\d+\.\d{2}$/.test(num)) return { kind: 1, dot: true };
  if (dec && thou) return 2;                                  // 18.175,94
  // averages ("Total / gennemsnit") are not money
  const money = (MONEY_WORDS.test(line) || /(?:^|\s)à\s/.test(line)) && !/gennemsnit|middel|average|mean/i.test(line);
  if (thou && money) return 2;                                // Pris i alt: 1.234
  if (dec) return money ? 2 : 1;                              // 0,00: decided by its column below
  return 0;
}
async function findPrices(progress) {
  let hits = await findAll(new RegExp(MONEY.source, MONEY.flags), progress, judgePrice);
  // A document that writes money with decimal commas (3.951,34) uses points
  // for other things (0.72, 1.59): those are not prices.
  const comma = hits.some(h => h.kind === 2 && /\d,\d{2}|,-/.test(h.text));
  if (comma) hits = hits.filter(h => !h.dot);
  const strong = hits.filter(h => h.kind === 2 && !h.dot);
  const heads = await findAll(new RegExp(PRICE_HEAD.source, PRICE_HEAD.flags));
  // plain decimals count when right-aligned with a price, or under a Pris/Beløb heading
  const rateHeads = await findAll(new RegExp(RATE_WORDS.source, 'gi'));
  // grouped by page, so long documents (thousands of amounts) stay quick
  const byPage = list => { const m = new Map(); for (const h of list) { const a = m.get(h.pg.id); if (a) a.push(h); else m.set(h.pg.id, [h]); } return m; };
  const strongP = byPage(strong), headsP = byPage(heads), rateP = byPage(rateHeads), none = [];
  const keep = hits.filter(h => h.kind === 2
    // a percentage just under a heading like Rentesats or Moms
    || (h.rate && (rateP.get(h.pg.id) || none).some(c => h.y2 < c.y1 + 1 && c.y1 - h.y2 < 30 && h.x2 > c.x1 - 20 && h.x1 < c.x2 + 20))
    || (!h.rate && (strongP.get(h.pg.id) || none).some(s => Math.abs(s.x2 - h.x2) < 2.5))
    || (!h.rate && (headsP.get(h.pg.id) || none).some(c => h.y2 < c.y1 + 1 && h.x2 > c.x1 - 12 && h.x1 < c.x2 + 12)));
  // payment dates (Betaling 02.12.26, Forfald …)
  const dates = await findAll(new RegExp(CATS.dates.source, CATS.dates.flags), null, (m, b, a, line) => (PAY_WORDS.test(line) ? 2 : 0));
  const keepP = byPage(keep);
  return keep.concat(dates.filter(d => !(keepP.get(d.pg.id) || none).some(k => sameSpot(k, d))));
}
// One hit from characters s0..s1 of a line.
function makeHit(pg, n, ln, s0, s1) {
  while (s0 < s1 && /\s/.test(ln.str[s0])) s0++;
  while (s1 > s0 && /\s/.test(ln.str[s1 - 1])) s1--;
  const xs = ln.pos.slice(s0, s1).filter(Boolean);
  if (!xs.length) return null;
  const x1 = Math.min(...xs.map(p => p[0])), x2 = Math.max(...xs.map(p => p[1]));
  return { pg, n, text: ln.str.slice(s0, s1), before: ln.str.slice(Math.max(0, s0 - 28), s0).replace(/\s+/g, ' '), after: ln.str.slice(s1, s1 + 28).replace(/\s+/g, ' '),
    x1: x1 - .5, y1: ln.y - ln.size * .25, x2: x2 + .5, y2: ln.y + ln.size * .95 };
}
// The pieces of a line between column gaps: a cell, a label, a value.
function segments(ln) {
  const out = []; let s0 = 0;
  const re = /\t\t/g; let m;
  while ((m = re.exec(ln.str))) { if (m.index > s0) out.push([s0, m.index]); s0 = m.index + 2; }
  if (s0 < ln.str.length) out.push([s0, ln.str.length]);
  return out.filter(([a, b]) => ln.str.slice(a, b).trim());
}
// Words that show a text is about money. Every sender lays out invoices
// differently, so this is a broad list in Danish and English.
const PRICE_TEXT = /(?<![A-Za-zæøåÆØÅ])(?:(?:liste|netto|brutto|enheds|styk|total|salgs|kost|ny|tilbuds|vejl\.?\s?|udsalgs)?pris(?:er|en)?|[a-zæøå-]*beløb(?:et)?|moms(?:grundlag|beløb|fri|pligtig)?(?!\s?[-.]?\s?(?:nr|nummer|reg))|ekskl\.?\s?moms|inkl\.?\s?moms|rabat(?:ten)?|total(?:t|en)?|i alt|sub-?total|sum(?:men)?|netto|brutto|at betale|til betaling|betaling(?:s?betingelse(?:r)?|sfrist|sdato|en)?|betales|betalt|forfald(?:sdato)?|sidste rettidige|rente(?:sats|r)?|gebyr(?:er)?|fragt|afgift(?:er)?|[a-zæøå]*tillæg|depositum|saldo|kredit|debet|udlæg|valuta|DKK|EUR|NOK|SEK|kr\.|pr\.?\s?(?:md|mdr|måned|stk|enhed|time)\.?|à|a-pris|belopp(?:et)?|beløp(?:et)?|summa|totalt|att betala|å betale|mva|preis(?:e)?|betrag|gesamt(?:betrag|summe|preis)?|summe|mwst\.?|ust\.?|zu zahlen|rabatt|price|prices|amount|subtotal|vat|tax|discount|due|payment|balance|net|gross|freight|fee|interest|currency|paid)(?![A-Za-zæøåÆØÅ])/i;
async function findPriceText(progress) {
  const hits = [];
  const live = S.pages.filter(p => !p.deleted);
  for (const [i, pg] of live.entries()) {
    await breathe();
    for (const ln of await pageLines(pg)) {
      for (const [a, b] of segments(ln)) {
        const seg = ln.str.slice(a, b);
        if (/gennemsnit|middel|average/i.test(seg)) continue; // "Total / gennemsnit" is an average, not money
        // small linking words between amounts ("25,00 % af 1,00", "2 à 499,00") go too
        const link = /^\s*(?:af|à|a|x|pr\.?|of|at|á)\s*$/i.test(seg) && /\d[.,]\d{2}/.test(ln.str);
        if (!link && !PRICE_TEXT.test(seg)) continue;
        // A short label or term goes whole ("Betalingsbetingelse: PBS: Lbm + 32 dage netto").
        // In a sentence, or a cell that also holds a quantity or amount ("1 STK a DKK 18.175,94"),
        // only the money words go (the amount itself is a Price), so "1 STK" stays.
        const amount = /(?<![\d.,])\d{1,3}(?:[.  ]\d{3})*,\d{2}(?![\d.,])/.test(seg);
        const qty = /\b\d+\s?(?:stk|pcs|styk|sæt|par|m²|m2|m|kg|l)\b/i.test(seg);
        if (link || (seg.trim().length <= 60 && !amount && !qty)) { const h = makeHit(pg, i + 1, ln, a, b); if (h) hits.push(h); continue; }
        const re = new RegExp(PRICE_TEXT.source + '|(?<![A-Za-zæøåÆØÅ])(?:a|à|á|af)(?=\\s+(?:DKK|kr\\.?|EUR|€)?\\s?\\d)', 'gi'); let m;
        while ((m = re.exec(seg))) { const h = makeHit(pg, i + 1, ln, a + m.index, a + m.index + m[0].length); if (h) hits.push(h); }
      }
    }
    if (progress) progress(i + 1, live.length);
  }
  return hits;
}
const covers = (b, h) => b.pageId === h.pg.id && b.x1 <= h.x1 + 1 && b.x2 >= h.x2 - 1 && b.y1 <= h.y1 + 1 && b.y2 >= h.y2 - 1;
const sameSpot = (a, b) => a.pg.id === b.pg.id && Math.abs(a.x1 - b.x1) < 1 && Math.abs(a.x2 - b.x2) < 1 && Math.abs(a.y1 - b.y1) < 1;

// Templates: the choices made for one sender's documents, kept in this
// browser only. A template remembers which suggestions were on, which texts
// were kept or added, and marked areas and lines (by page number). It is
// recognised again by the sender's CVR number, e-mail domain or website.
const TPL_KEY = 'lunaverta-templates';
const loadTpls = () => { try { return JSON.parse(localStorage.getItem(TPL_KEY) || '[]'); } catch (e) { return []; } };
const saveTpls = list => { try { localStorage.setItem(TPL_KEY, JSON.stringify(list.slice(0, 50))); } catch (e) {} };
const FREE_MAIL = /^(gmail|hotmail|outlook|live|yahoo|icloud|me|mail|msn|protonmail|proton)\./i;
async function docKeys() {
  const keys = new Set();
  for (const pg of S.pages.filter(p => !p.deleted).slice(0, 3)) for (const ln of await pageLines(pg)) {
    for (const m of ln.str.matchAll(/(?:CVR|SE|VAT)[\s.:-]*(?:nr\.?|no\.?)?[\s.:-]*(?:DK)?[\s-]?(\d{2}\s?\d{2}\s?\d{2}\s?\d{2})\b/gi)) keys.add('cvr:' + m[1].replace(/\s/g, ''));
    for (const m of ln.str.matchAll(/@([\w-]+(?:\.[\w-]+)+)/g)) if (!FREE_MAIL.test(m[1])) keys.add('dom:' + m[1].toLowerCase());
    for (const m of ln.str.matchAll(/\bwww\.([\w-]+(?:\.[\w-]+)+)/gi)) keys.add('dom:' + m[1].toLowerCase());
  }
  return [...keys].slice(0, 6);
}

// The panel. S.find holds the suggestions: per category its hits, which
// categories are switched on, and each hit's on/off (also clickable on the pages).
async function openFind() {
  let panel = $('#edFindPanel');
  if (panel) { panel.querySelector('input[type="search"]').focus(); return; }
  panel = document.createElement('aside');
  panel.id = 'edFindPanel'; panel.className = 'ed-findpanel'; panel.setAttribute('aria-labelledby', 'edFindTitle');
  panel.innerHTML = `
    <div class="ed-find-head"><h2 id="edFindTitle">${esc(T('find.title'))}</h2><button type="button" class="ed-ico ed-find-min" id="edFindMin" aria-expanded="true" aria-label="${esc(T('find.fold'))}" title="${esc(T('find.fold'))}">⌄</button><button type="button" class="ed-ico" id="edFindClose" aria-label="${esc(T('find.close'))}" title="${esc(T('find.close'))}">${ICON.x}</button></div>
    <p class="ed-find-intro">${esc(T('find.intro'))}</p>
    <div class="ed-tpl"><label for="edTplSel">${esc(T('tpl.label'))}</label><select id="edTplSel"></select>
      <button type="button" class="linkish" id="edTplSave">${esc(T('tpl.save'))}</button><button type="button" class="linkish" id="edTplDel" hidden>${esc(T('tpl.delete'))}</button></div>
    <form class="ed-tpl-form" id="edTplForm" hidden><input id="edTplName" maxlength="40" placeholder="${esc(T('tpl.namePh'))}" aria-label="${esc(T('tpl.namePh'))}"><button class="btn sm primary" type="submit">${esc(T('tpl.saveBtn'))}</button></form>
    <div class="ed-find-cats" id="edFindCats" role="group" aria-label="${esc(T('find.suggest'))}"></div>
    <form class="ed-find-form" id="edFindForm"><input type="search" id="edFindQ" placeholder="${esc(T('find.placeholder'))}" aria-label="${esc(T('find.placeholder'))}" autocomplete="off"><button class="btn sm" type="submit">${esc(T('find.add'))}</button></form>
    <div class="ed-find-status" id="edFindStatus" role="status"></div>
    <div class="ed-find-list" id="edFindList"></div>
    <div class="ed-find-foot" id="edFindFoot" hidden>
      <div class="ed-find-drag" role="radiogroup" aria-label="${esc(T('find.dragLabel'))}"><span>${esc(T('find.dragLabel'))}</span>
        <label><input type="radio" name="edFindDrag" value="add" checked> ${esc(T('find.dragAdd'))}</label>
        <label><input type="radio" name="edFindDrag" value="off"> ${esc(T('find.dragOff'))}</label></div>
      <button type="button" class="btn sm ed-find-review" id="edFindReview">${esc(T('find.review'))}</button>
      <div class="ed-find-sel"><button type="button" class="linkish" id="edFindAll">${esc(T('find.all'))}</button><button type="button" class="linkish" id="edFindNone">${esc(T('find.noneSel'))}</button></div>
      <fieldset class="ed-find-mode"><legend class="sr-only">${esc(T('find.how'))}</legend>
        <label><input type="radio" name="edFindMode" value="blank" checked> ${esc(T('find.modeBlank'))}</label>
        <label><input type="radio" name="edFindMode" value="black"> ${esc(T('find.modeBlack'))}</label></fieldset>
      <p class="ed-find-sum" id="edFindSum" role="status" hidden></p>
      <div class="ed-find-btns"><button type="button" class="btn" id="edFindApply"></button><button type="button" class="btn primary" id="edFindSave"></button></div>
    </div>`;
  $('#editor').appendChild(panel);
  document.documentElement.classList.add('ed-finding');
  const F = S.find = { cats: {}, active: new Set(), custom: [], hits: [] };
  const status = $('#edFindStatus'), list = $('#edFindList'), foot = $('#edFindFoot'), catsEl = $('#edFindCats');
  // the hits shown: those of the switched-on categories, one per spot
  const collect = () => {
    const out = [], seen = new Map(); // seen: hits so far per page, so long documents stay quick
    for (const k of [...Object.keys(CATS), 'custom']) {
      if (!F.active.has(k)) continue;
      for (const h of (k === 'custom' ? F.custom : F.cats[k] || [])) {
        const onPage = seen.get(h.pg.id) || []; if (!seen.has(h.pg.id)) seen.set(h.pg.id, onPage);
        if (!onPage.some(o => sameSpot(o, h))) { out.push(h); onPage.push(h); }
      }
    }
    out.sort((a, b) => a.n - b.n || b.y1 - a.y1 || a.x1 - b.x1);
    out.forEach(h => { h.done = S.boxes.some(b => covers(b, h)); });
    F.hits = out;
  };
  const drawCats = () => {
    catsEl.innerHTML = Object.keys(CATS).map(k => {
      const n = F.cats[k] ? F.cats[k].length : null;
      return `<button type="button" class="ed-cat${F.active.has(k) ? ' on' : ''}" data-k="${k}" aria-pressed="${F.active.has(k)}" ${n === 0 ? 'disabled' : ''}>
        <span class="ed-cat-name">${esc(T('find.cat.' + k))}</span><span class="ed-cat-n">${n === null ? '…' : n}</span>
        <span class="ed-cat-ex">${n ? esc(F.cats[k].slice(0, 2).map(h => h.text).join(', ')) : esc(T(n === 0 ? 'find.noneFound' : 'find.searching'))}</span></button>`;
    }).join('');
    catsEl.querySelectorAll('.ed-cat').forEach(b => b.onclick = () => {
      const k = b.dataset.k;
      if (F.active.has(k)) F.active.delete(k); else { F.active.add(k); (F.cats[k] || []).forEach(h => { h.on = true; }); }
      update();
    });
  };
  const count = () => {
    const picked = F.hits.filter(h => h.on && !h.done), sel = picked.length;
    // Say plainly what will happen before anything is removed.
    const selPages = new Set(picked.map(h => h.n)).size;
    const sum = $('#edFindSum'); if (sum) { sum.hidden = !sel; sum.textContent = T(selPages === 1 ? 'find.sum1' : 'find.sum', { n: sel, p: selPages }); }
    $('#edFindApply').textContent = T('find.remove', { n: sel }); $('#edFindApply').disabled = !sel;
    $('#edFindSave').textContent = T('find.removeSave', { n: sel }); $('#edFindSave').disabled = !sel && !S.boxes.length;
  };
  // The list of hits, grouped by page. Built off-screen in one go, and a single tick only updates the
  // numbers (not the whole list), so documents with thousands of hits stay responsive.
  const status2 = () => {
    const open = F.hits.filter(h => !h.done), pages = new Set(open.map(h => h.n)).size;
    status.textContent = F.noText ? T('find.noText') : !F.active.size ? T('find.pick') : F.hits.length ? T('find.count', { n: open.length }) + (open.length ? ' ' + T('find.pages', { n: pages }) : '') : T('find.none');
  };
  let heads = new Map();
  const headState = n => {
    const hd = heads.get(n); if (!hd) return;
    const sel = hd.onPage.filter(o => o.on).length;
    hd.cb.checked = sel === hd.onPage.length && sel > 0; hd.cb.indeterminate = sel > 0 && sel < hd.onPage.length; hd.cb.disabled = !hd.onPage.length;
    hd.cnt.textContent = T('find.pageSel', { n: sel, m: hd.onPage.length });
  };
  let listGen = 0;
  const drawList = () => {
    status2();
    const gen = ++listGen, groups = new Map();
    for (const h of F.hits) { const g = groups.get(h.n); if (g) g.push(h); else groups.set(h.n, [h]); }
    heads = new Map();
    list.replaceChildren();
    // Pages are added a batch at a time: the first ones at once, the rest in the background,
    // so a very long list (thousands of hits) never freezes the page.
    const todo = [...groups];
    const addPage = ([n, hits], frag) => {
      // the page heading switches every hit on that page at once
      const onPage = hits.filter(o => !o.done);
      const hd = document.createElement('label'); hd.className = 'ed-find-page';
      hd.innerHTML = `<input type="checkbox"> <span>${esc(T('ed.page', { n }))}</span><span class="ed-find-pcount"></span>`;
      const cb = hd.querySelector('input');
      heads.set(n, { cb, cnt: hd.querySelector('.ed-find-pcount'), onPage });
      cb.onchange = () => { onPage.forEach(o => { o.on = cb.checked; if (o.row) o.row.querySelector('input').checked = cb.checked; }); headState(n); count(); paintHits(); };
      frag.appendChild(hd); headState(n);
      for (const h of hits) {
        const row = document.createElement('label');
        row.className = 'ed-find-hit' + (h.done ? ' done' : '');
        row.innerHTML = `<input type="checkbox" ${h.on && !h.done ? 'checked' : ''} ${h.done ? 'disabled' : ''}><span class="ctx">${esc(h.before)}<mark>${esc(h.text)}</mark>${esc(h.after)}</span>${h.done ? `<span class="tag">${esc(T('find.already'))}</span>` : ''}`;
        row.querySelector('input').onchange = e => { h.on = e.target.checked; headState(n); count(); paintHits(); };
        row.addEventListener('mouseenter', () => peek(h));
        row.addEventListener('focusin', () => peek(h));
        h.row = row;
        frag.appendChild(row);
      }
      return hits.length + 1;
    };
    const batch = limit => {
      if (gen !== listGen) return;
      const frag = document.createDocumentFragment(); let n = 0;
      while (todo.length && n < limit) n += addPage(todo.shift(), frag);
      list.appendChild(frag);
      if (todo.length) setTimeout(() => batch(250), 0);
    };
    batch(300);
    foot.hidden = !F.hits.length && !S.boxes.length; count();
  };
  const update = () => { collect(); drawCats(); drawList(); paintHits(); };
  // one click on the page: that text is added (or switched back on if it was a suggestion)
  F.add = h => {
    const known = F.hits.find(o => sameSpot(o, h));
    if (known) { known.on = true; } else { h.on = true; h.cat = 'custom'; F.custom.push(h); F.active.add('custom'); }
    update();
  };
  F.dragMode = () => (panel.querySelector('input[name="edFindDrag"]:checked') || {}).value || 'add';
  // switch off every hit inside an area of a page
  F.deselectIn = (pg, r) => {
    let n = 0;
    for (const h of F.hits) if (h.pg.id === pg.id && h.on && !h.done && h.x1 < r.x2 && h.x2 > r.x1 && h.y1 < r.y2 && h.y2 > r.y1) { h.on = false; n++; }
    drawList(); paintHits();
    status.textContent = T('find.deselected', { n });
  };
  F.toggle = h => { h.on = !h.on; const cb = h.row && h.row.querySelector('input'); if (cb) cb.checked = h.on; headState(h.n); count(); };
  // apply: every ticked hit becomes a removal box
  const apply = () => {
    const blank = panel.querySelector('input[name="edFindMode"]:checked').value === 'blank';
    let n = 0;
    // found text removes only its own letters; a dragged area removes everything in it
    for (const h of F.hits) if (h.on && !h.done) { S.boxes.push({ id: ++uid, pageId: h.pg.id, x1: h.x1, y1: h.y1, x2: h.x2, y2: h.y2, blank, found: !h.area, text: h.area ? '' : h.text }); n++; }
    if (n) S.dirty = true;
    return n;
  };
  $('#edFindApply').onclick = () => {
    const before = S.boxes.length, n = apply(), added = S.boxes.slice(before);
    update(); refreshAfterFind();
    status.innerHTML = `${esc(T('find.removed', { n }))} <button type="button" class="linkish" id="edFindUndo">${esc(T('find.undo'))}</button>`;
    $('#edFindUndo').onclick = () => { const gone = new Set(added); S.boxes = S.boxes.filter(b => !gone.has(b)); update(); refreshAfterFind(); };
  };
  $('#edFindSave').onclick = () => { apply(); save({ suffix: '-redacted' }); };
  $('#edFindForm').onsubmit = async e => {
    e.preventDefault();
    const q = $('#edFindQ').value.trim(); if (!q) return;
    status.textContent = T('find.searching');
    const found = await findAll(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi'));
    found.forEach(h => { h.on = true; });
    F.custom = F.custom.concat(found.filter(h => !F.custom.some(o => sameSpot(o, h))));
    F.active.add('custom'); $('#edFindQ').value = '';
    update();
  };
  // ---- templates ("remember my choices") ----
  const drawTpls = sel => {
    const list = loadTpls(), el = $('#edTplSel');
    el.innerHTML = `<option value="">${esc(T('tpl.none'))}</option>` + list.map(t => `<option value="${t.id}"${t.id === sel ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
    $('#edTplDel').hidden = !el.value;
  };
  const applyTpl = async (t, auto) => {
    F.active = new Set((t.cats || []).filter(k => F.cats[k] && F.cats[k].length));
    for (const k of Object.keys(F.cats)) (F.cats[k] || []).forEach(h => { h.on = !(t.keep || []).includes(h.text); });
    F.custom = [];
    const live = S.pages.filter(p => !p.deleted);
    for (const text of t.remove || []) {
      const found = await findAll(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'g'));
      for (const h of found) if (!F.custom.some(o => sameSpot(o, h))) { h.on = true; h.cat = 'custom'; F.custom.push(h); }
    }
    for (const a of t.areas || []) if (live[a.n - 1]) F.custom.push({ pg: live[a.n - 1], n: a.n, area: true, line: !!a.line, text: T(a.line ? 'find.line' : 'find.area'), before: '', after: '', x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, on: true, cat: 'custom' });
    if (F.custom.length) F.active.add('custom');
    const m = panel.querySelector(`input[name="edFindMode"][value="${t.mode === 'black' ? 'black' : 'blank'}"]`); if (m) m.checked = true;
    update();
    status.textContent = T(auto ? 'tpl.autoUsed' : 'tpl.used', { name: t.name });
  };
  F.drawTpls = drawTpls; F.applyTpl = applyTpl;
  drawTpls();
  $('#edTplSel').onchange = async () => {
    const t = loadTpls().find(o => o.id === $('#edTplSel').value);
    $('#edTplDel').hidden = !t;
    if (t) await applyTpl(t, false);
  };
  $('#edTplSave').onclick = () => {
    const f = $('#edTplForm'); f.hidden = !f.hidden;
    const cur = loadTpls().find(o => o.id === $('#edTplSel').value);
    $('#edTplName').value = cur ? cur.name : ''; if (!f.hidden) $('#edTplName').focus();
  };
  $('#edTplForm').onsubmit = async e => {
    e.preventDefault();
    const name = $('#edTplName').value.trim(); if (!name) return;
    const uniq = a => [...new Set(a)];
    const t = {
      id: (loadTpls().find(o => o.name.toLowerCase() === name.toLowerCase()) || {}).id || 't' + Date.now().toString(36),
      name, keys: await docKeys(), at: Date.now(),
      cats: [...F.active].filter(k => k !== 'custom'),
      keep: uniq(Object.values(F.cats).flat().filter(h => !h.on && !h.done).map(h => h.text)).slice(0, 200),
      remove: uniq(F.custom.filter(h => !h.area && h.on).map(h => h.text)).slice(0, 100),
      areas: F.custom.filter(h => h.area && h.on).map(h => ({ n: h.n, line: !!h.line, x1: h.x1, y1: h.y1, x2: h.x2, y2: h.y2 })).slice(0, 100),
      mode: (panel.querySelector('input[name="edFindMode"]:checked') || {}).value || 'blank'
    };
    saveTpls([t, ...loadTpls().filter(o => o.id !== t.id)]);
    $('#edTplForm').hidden = true; drawTpls(t.id);
    status.textContent = T(t.keys.length ? 'tpl.saved' : 'tpl.savedManual', { name });
  };
  $('#edTplDel').onclick = () => {
    const id = $('#edTplSel').value; if (!id) return;
    saveTpls(loadTpls().filter(o => o.id !== id)); drawTpls('');
    status.textContent = T('tpl.deleted');
  };
  // One at a time: each hit is shown on its page, and the visitor says remove or keep.
  $('#edFindReview').onclick = () => {
    const todo = F.hits.filter(h => !h.done);
    if (!todo.length) return;
    let i = 0;
    const box = document.createElement('div');
    box.className = 'ed-review'; box.id = 'edReview'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', T('find.review'));
    list.hidden = true; foot.hidden = true; list.after(box);
    const end = () => { box.remove(); document.removeEventListener('keydown', keys, true); list.hidden = false; drawList(); paintHits(); };
    const show = () => {
      if (i >= todo.length) {
        const on = todo.filter(h => h.on).length;
        box.innerHTML = `<p class="ed-rv-done">${esc(T('find.reviewDone', { n: on, k: todo.length - on }))}</p><button type="button" class="btn primary" id="edRvBack">${esc(T('find.reviewBack'))}</button>`;
        box.querySelector('#edRvBack').onclick = end; box.querySelector('#edRvBack').focus();
        return;
      }
      const h = todo[i];
      box.innerHTML = `<div class="ed-rv-top"><span>${esc(T('find.reviewPos', { i: i + 1, n: todo.length }))} · ${esc(T('ed.page', { n: h.n }))}</span><button type="button" class="ed-ico" id="edRvClose" aria-label="${esc(T('find.reviewStop'))}" title="${esc(T('find.reviewStop'))}">${ICON.x}</button></div>
        <p class="ed-rv-ctx">${esc(h.before)}<mark>${esc(h.text)}</mark>${esc(h.after)}</p>
        <p class="ed-rv-now">${esc(T(h.on ? 'find.reviewIsOn' : 'find.reviewIsOff'))}</p>
        <div class="ed-rv-btns"><button type="button" class="btn primary" id="edRvYes">${esc(T('find.reviewYes'))}</button><button type="button" class="btn" id="edRvNo">${esc(T('find.reviewNo'))}</button></div>
        <div class="ed-rv-nav"><button type="button" class="linkish" id="edRvPrev" ${i ? '' : 'disabled'}>← ${esc(T('find.reviewPrev'))}</button><button type="button" class="linkish" id="edRvNext">${esc(T('find.reviewNext'))} →</button></div>`;
      const pick = on => { h.on = on; paintHits(); i++; show(); };
      box.querySelector('#edRvYes').onclick = () => pick(true);
      box.querySelector('#edRvNo').onclick = () => pick(false);
      box.querySelector('#edRvPrev').onclick = () => { i = Math.max(0, i - 1); show(); };
      box.querySelector('#edRvNext').onclick = () => { i++; show(); };
      box.querySelector('#edRvClose').onclick = end;
      box.querySelector('#edRvYes').focus();
      peek(h);
    };
    const keys = e => {
      if (!document.getElementById('edReview')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
      else if (e.key === 'ArrowRight' && i < todo.length) { e.preventDefault(); i++; show(); }
      else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); i--; show(); }
    };
    document.addEventListener('keydown', keys, true);
    show();
  };
  $('#edFindAll').onclick = () => { F.hits.forEach(h => { if (!h.done) h.on = true; }); drawList(); paintHits(); };
  $('#edFindNone').onclick = () => { F.hits.forEach(h => { h.on = false; }); drawList(); paintHits(); };
  $('#edFindClose').onclick = () => closeFind();
  // On a phone the panel is a sheet at the bottom; fold it down to see the page, tap again to open it.
  $('#edFindMin').onclick = () => { const p = $('#edFindPanel'), min = p.classList.toggle('min'); $('#edFindMin').setAttribute('aria-expanded', String(!min)); document.documentElement.classList.toggle('ed-find-min', min); };
  relayout();
  drawCats(); drawList();
  // Look for every kind of suggestion straight away.
  status.textContent = T('find.scanning');
  for (const k of Object.keys(CATS)) {
    if (!S || S.find !== F) return;
    F.cats[k] = (k === 'prices' ? await findPrices() : k === 'priceText' ? await findPriceText() : await findAll(new RegExp(CATS[k].source, CATS[k].flags))).map(h => ({ ...h, on: true, cat: k }));
    if (!S || S.find !== F) return;
    drawCats();
  }
  // A scan is pictures of pages: there is no text to find, and the visitor should know why nothing turned up
  { let any = false; for (const pg of S.pages.filter(p => !p.deleted)) { if ((await pageLines(pg)).some(l => l.str.trim())) { any = true; break; } if (!S || S.find !== F) return; } F.noText = !any; }
  update();
  // a saved template for this sender is used straight away
  const keys = await docKeys(), tpl = loadTpls().find(t => t.keys && t.keys.some(k => keys.includes(k)));
  drawTpls(tpl && tpl.id);
  if (tpl) await applyTpl(tpl, true);
}
function closeFind(leaving) {
  const p = $('#edFindPanel'); if (!p) return;
  p.remove(); document.documentElement.classList.remove('ed-finding', 'ed-find-min');
  if (!S) return;
  S.find = null;
  if (leaving) return;
  paintHits(); relayout();
  if (S.view === 'page' && S.pv) pageTools();
}
// On wide screens the panel sits beside the pages, so the pages are laid out again to fit.
function relayout() { if (S && S.view === 'page' && S.pv && innerWidth >= 900) buildPages(S.current); }
function refreshAfterFind() {
  if (S.view === 'page' && S.pv) { for (const v of S.pv.views.values()) if (v.drawn) { v.job++; fillLayer(v); } updateFinish(); }
  else if (S.view === 'grid') renderGrid();
}
// The suggested spots on the pages: yellow means "will be removed", outlined
// means "stays". Clicking one switches it.
function hitMarks(v) {
  v.layer.querySelectorAll('.ed-hit, .ed-seg').forEach(n => n.remove());
  if (!S.find) return;
  if (!S.editing && !S.adding && !S.redacting) { segMarks(v); areaSelect(v); }
  for (const h of S.find.hits) {
    if (h.pg.id !== v.pg.id || h.done) continue;
    const [x1, y1, x2, y2] = app().viewRect(v.vp, [h.x1, h.y1, h.x2, h.y2]);
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'ed-hit' + (h.on ? ' on' : '');
    el.setAttribute('aria-pressed', String(!!h.on)); el.setAttribute('aria-label', T(h.on ? 'find.markOn' : 'find.markOff', { text: h.text }));
    el.title = T(h.on ? 'find.markOn' : 'find.markOff', { text: h.text });
    Object.assign(el.style, { left: Math.min(x1, x2) - 1 + 'px', top: Math.min(y1, y2) - 1 + 'px', width: Math.abs(x2 - x1) + 2 + 'px', height: Math.abs(y2 - y1) + 2 + 'px' });
    el.onclick = e => { e.stopPropagation(); S.find.toggle(h); paintHits(); };
    v.layer.appendChild(el);
  }
}
// While the panel is open, any text on the page can be added with one click:
// each cell or label is a clickable area.
async function segMarks(v) {
  const F = S.find, job = v.job, mine = v.segJob = (v.segJob || 0) + 1;
  const lines = await pageLines(v.pg);
  if (S.find !== F || job !== v.job || !v.drawn || mine !== v.segJob) return; // a newer call draws them
  v.layer.querySelectorAll('.ed-seg').forEach(n => n.remove());
  const n = S.pages.filter(p => !p.deleted).indexOf(v.pg) + 1;
  const frag = document.createDocumentFragment();
  for (const ln of lines) for (const [a, b] of segments(ln)) {
    const h = makeHit(v.pg, n, ln, a, b);
    if (!h || F.hits.some(o => o.pg.id === h.pg.id && o.x1 < h.x2 && o.x2 > h.x1 && o.y1 < h.y2 && o.y2 > h.y1 && !o.done && o.on)) continue;
    const [x1, y1, x2, y2] = app().viewRect(v.vp, [h.x1, h.y1, h.x2, h.y2]);
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'ed-seg';
    el.title = el.ariaLabel = T('find.addThis', { text: h.text }); el.setAttribute('aria-label', T('find.addThis', { text: h.text }));
    Object.assign(el.style, { left: Math.min(x1, x2) - 1 + 'px', top: Math.min(y1, y2) - 1 + 'px', width: Math.abs(x2 - x1) + 2 + 'px', height: Math.abs(y2 - y1) + 2 + 'px' });
    el.onclick = e => { e.stopPropagation(); if (v.justDragged) return; F.add(h); };
    frag.appendChild(el);
  }
  // Lines and rules (underlines, sum lines, table borders) can be clicked away too.
  for (const pa of pathCache.get(v.pg.doc + ':' + v.pg.index) || []) {
    const w = pa.x2 - pa.x1, hgt = pa.y2 - pa.y1;
    if (Math.min(w, hgt) > 3 || Math.max(w, hgt) < 8) continue; // only thin lines, not boxes or backgrounds
    const pad = pa.w / 2 + 1.5;
    const h = { pg: v.pg, n, area: true, line: true, text: T('find.line'), before: '', after: '', x1: pa.x1 - pad, y1: pa.y1 - pad, x2: pa.x2 + pad, y2: pa.y2 + pad };
    if (F.hits.some(o => o.on && !o.done && sameSpot(o, h)) || S.boxes.some(b => covers(b, h))) continue;
    const [x1, y1, x2, y2] = app().viewRect(v.vp, [h.x1, h.y1, h.x2, h.y2]);
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'ed-seg ed-seg-line';
    el.title = T('find.addLine'); el.setAttribute('aria-label', T('find.addLine'));
    const top = Math.min(y1, y2), height = Math.max(8, Math.abs(y2 - y1)); // at least 8px to hit
    Object.assign(el.style, { left: Math.min(x1, x2) + 'px', top: top - (height - Math.abs(y2 - y1)) / 2 + 'px', width: Math.max(8, Math.abs(x2 - x1)) + 'px', height: height + 'px' });
    el.onclick = e => { e.stopPropagation(); if (v.justDragged) return; F.add(h); };
    frag.appendChild(el);
  }
  v.layer.prepend(frag); // under the yellow marks
}
// Anything else in the PDF (a logo, a stamp, a signature, part of a picture,
// a few words): drag a box over it. Text, pictures and drawings under the box
// are removed when saving.
function areaSelect(v) {
  const layer = v.layer;
  if (layer.dataset.area) return;
  layer.dataset.area = '1';
  layer.addEventListener('pointerdown', e => {
    if (!S.find || S.editing || S.adding || S.redacting || e.button) return;
    if (e.target !== layer && !e.target.classList.contains('ed-seg') && !e.target.classList.contains('ed-hit')) return;
    const r = layer.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    let ghost = null, ex = sx, ey = sy;
    // Shift-drag, or the "Deselect" choice, switches off everything in the box instead
    const off = e.shiftKey || (S.find.dragMode && S.find.dragMode() === 'off');
    v.justDragged = false;
    const move = ev => {
      ex = Math.min(Math.max(0, ev.clientX - r.left), r.width); ey = Math.min(Math.max(0, ev.clientY - r.top), r.height);
      if (!ghost && Math.hypot(ex - sx, ey - sy) < 6) return; // a click, not a drag
      if (!ghost) { ghost = document.createElement('div'); ghost.className = off ? 'ed-hit drawing off' : 'ed-hit on drawing'; layer.appendChild(ghost); }
      Object.assign(ghost.style, { left: Math.min(sx, ex) + 'px', top: Math.min(sy, ey) + 'px', width: Math.abs(ex - sx) + 'px', height: Math.abs(ey - sy) + 'px' });
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      if (!ghost) return;
      ghost.remove(); v.justDragged = true; setTimeout(() => { v.justDragged = false; }, 0);
      const [ax, ay] = v.vp.convertToPdfPoint(sx, sy), [bx, by] = v.vp.convertToPdfPoint(ex, ey);
      const n = S.pages.filter(p => !p.deleted).indexOf(v.pg) + 1;
      if (off) { S.find.deselectIn(v.pg, { x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) }); return; }
      S.find.add({ pg: v.pg, n, area: true, text: T('find.area'), before: '', after: '',
        x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) });
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}
function paintHits() {
  if (S && S.view === 'page' && S.pv) for (const v of S.pv.views.values()) if (v.drawn) hitMarks(v);
  if (S && S.view === 'grid') { /* thumbnails don't show marks */ }
}
// Shows where a hit is: opens the page view if needed, scrolls to it and flashes the spot.
function peek(h) {
  if (S.view !== 'page' || !S.pv) return;
  const v = S.pv.views.get(h.pg.id); if (!v) return;
  const [x1, y1, x2, y2] = app().viewRect(v.vp, [h.x1, h.y1, h.x2, h.y2]);
  const body = S.pv.body, top = body.scrollTop + v.stage.getBoundingClientRect().top - body.getBoundingClientRect().top + Math.min(y1, y2);
  if (top < body.scrollTop + 40 || top > body.scrollTop + body.clientHeight - 80) body.scrollTo({ top: top - body.clientHeight / 3, behavior: 'smooth' });
  let f = $('#edFlash');
  if (!f) { f = document.createElement('div'); f.id = 'edFlash'; f.className = 'ed-flash'; }
  v.stage.appendChild(f);
  Object.assign(f.style, { left: Math.min(x1, x2) - 3 + 'px', top: Math.min(y1, y2) - 3 + 'px', width: Math.abs(x2 - x1) + 6 + 'px', height: Math.abs(y2 - y1) + 6 + 'px' });
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}

async function formFields(page, vp, layer) {
  let annots = [];
  try { annots = await page.getAnnotations({ intent: 'display' }); } catch (e) { return 0; }
  let n = 0;
  for (const a of annots) {
    if (a.subtype !== 'Widget' || !a.fieldName || a.readOnly) continue;
    const [x1, y1, x2, y2] = app().viewRect(vp, a.rect);
    const left = Math.min(x1, x2), top = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    const name = a.fieldName, cur = name in S.values ? S.values[name] : undefined;
    let el;
    if (a.fieldType === 'Tx') {
      el = document.createElement(a.multiLine ? 'textarea' : 'input');
      if (!a.multiLine) el.type = 'text';
      el.value = cur !== undefined ? cur : (a.fieldValue || '');
      el.style.fontSize = Math.max(9, Math.min(h * .62, 16 * vp.scale)) + 'px';
      if (a.maxLen) el.maxLength = a.maxLen;
      el.oninput = () => { S.values[name] = el.value; S.dirty = true; };
    } else if (a.fieldType === 'Btn' && (a.checkBox || a.radioButton)) {
      el = document.createElement('input');
      el.type = a.checkBox ? 'checkbox' : 'radio';
      if (a.radioButton) { el.name = 'ed-radio-' + name; el.value = a.buttonValue; el.checked = cur !== undefined ? cur === a.buttonValue : a.fieldValue === a.buttonValue; }
      else el.checked = cur !== undefined ? !!cur : (a.fieldValue && a.fieldValue !== 'Off');
      el.onchange = () => { S.values[name] = a.radioButton ? (el.checked ? a.buttonValue : S.values[name]) : el.checked; S.dirty = true; };
    } else if (a.fieldType === 'Ch' && a.options) {
      el = document.createElement('select');
      el.innerHTML = a.options.map(o => `<option value="${esc(o.exportValue)}">${esc(o.displayValue)}</option>`).join('');
      const v = cur !== undefined ? cur : (Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue);
      if (v !== undefined) el.value = v;
      el.onchange = () => { S.values[name] = el.value; S.dirty = true; };
    } else continue;
    el.className = 'ed-field'; el.setAttribute('aria-label', a.alternativeText || name);
    Object.assign(el.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
    layer.appendChild(el); n++;
  }
  return n;
}

// ---------- saving ----------
async function save(opt) {
  const btn = $('#edSave');
  // Ask where to save first, while the click still counts as the visitor's.
  const name = app().base(S.docs[0].file.name) + ((opt && opt.suffix) || '-edited') + '.pdf';
  let handle;
  // Opened with LunaVerta from Windows: offer to save over that file, the way a PDF reader does.
  if (S.origHandle && S.docs.length === 1) {
    const a = await app().askOptions(T('ed.saveWhere'), [{ id: 'where', type: 'radio', value: 'over', options: [['over', T('ed.saveOver', { name: S.origHandle.name }), T('ed.saveOverD')], ['copy', T('ed.saveCopy'), T('ed.saveCopyD')]] }], 'ed.save');
    if (!a) return;
    if (a.where === 'over') {
      try { if ((await S.origHandle.requestPermission({ mode: 'readwrite' })) === 'granted') handle = S.origHandle; } catch (e) { handle = undefined; }
      if (!handle) { app().toast(T('ed.saveOverNo')); return; }
    }
  }
  if (!handle) handle = await app().pickTarget(name, 'application/pdf');
  if (handle === null) return; // cancelled: stay in the editor
  btn.disabled = true; btn.textContent = T('ed.saving');
  try {
    await app().lib('pdflib');
    const { PDFDocument, StandardFonts, degrees, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList, rgb } = PDFLib;
    const libs = [];
    for (const d of S.docs) {
      libs.push(await app().loadPdfBytes(new Uint8Array(await d.file.arrayBuffer())));
    }
    const out = libs[0];
    // 1. form values (first PDF only)
    if (Object.keys(S.values).length) {
      const form = out.getForm();
      for (const [name, v] of Object.entries(S.values)) {
        try {
          const f = form.getField(name);
          if (f instanceof PDFTextField) f.setText(String(v || '').replace(/[^\n]/g, ch => ch.replace(app().WIN_ANSI, '?'))); // a line break in a field with several lines stays
          else if (f instanceof PDFCheckBox) v ? f.check() : f.uncheck();
          else if (f instanceof PDFRadioGroup) {
            // The page shows each button's own "on" name; pick the button with that name.
            const on = v && f.acroField.getOnValues().find(n => (n.decodeText ? n.decodeText() : n.asString().slice(1)) === String(v));
            if (on) f.acroField.setValue(on); else if (v) f.select(v);
          }
          else if (f instanceof PDFDropdown || f instanceof PDFOptionList) { if (v) f.select(v); }
        } catch (e) { console.warn('Could not fill', name, e); }
      }
    }
    // 2. pages in their new order, with pages from other PDFs copied in
    const origPages = out.getPages(), keptMain = new Set();
    const final = [];
    for (const pg of S.pages) {
      if (pg.deleted) continue;
      let page;
      if (pg.doc === 0) { page = origPages[pg.index]; keptMain.add(pg.index); }
      else page = (await out.copyPages(libs[pg.doc], [pg.index]))[0];
      final.push({ pg, page });
    }
    // Deleted pages are emptied, so nothing of them is left in the file even if
    // a bookmark still points at them.
    const N = k => PDFLib.PDFName.of(k), oldRefs = [];
    origPages.forEach((p, i) => {
      if (keptMain.has(i)) return;
      oldRefs.push(p.node.get(N('Contents')));
      p.node.set(N('Contents'), out.context.obj([]));
      p.node.set(N('Resources'), out.context.obj({}));
      p.node.delete(N('Annots'));
    });
    for (let i = out.getPageCount() - 1; i >= 0; i--) out.removePage(i);
    for (const { page } of final) out.addPage(page);
    // 3. rotation, corrected text and added text
    const font = await out.embedFont(StandardFonts.Helvetica);
    const STD = { sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'], serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'], mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'] };
    const fonts = {};
    const fontFor = async f => { const n = STD[f.family][(f.bold ? 1 : 0) + (f.italic ? 2 : 0)]; return fonts[n] || (fonts[n] = await out.embedFont(StandardFonts[n])); };
    const col = c => rgb(c[0] / 255, c[1] / 255, c[2] / 255);
    let covered = 0;
    const sigCache = {}, extraFonts = {}, snapDocs = {};
    // rewritten boxes are typed in the font their text had, read from the source page before it changes
    const ownFont = new Map();
    for (const b of S.blocks) {
      if (!b.retype || !b.src || b.restyled) continue;
      const from = final.find(e => e.pg.doc === b.src.doc && e.pg.index === b.src.index);
      if (from) { try { ownFont.set(b.id, await window.LVPdfText.fontAt(out, from.page, [b.src.x1, b.src.y1, b.src.x2, b.src.y2])); } catch (e) { console.warn('Font not reusable', e); } }
    }
    const flatten = [];
    for (const [pi, { pg, page }] of final.entries()) {
      const turn = (page.getRotation().angle + pg.rotate) % 360;
      if (pg.rotate) page.setRotation(degrees(turn));
      const mb = page.getMediaBox();
      // Changed lines: the old letters are taken out of the page. Where that
      // isn't possible, the old line is covered with its background colour.
      const eds = S.edits.filter(x => x.pageId === pg.id && x.text !== x.orig);
      if (eds.length) await pageLines(pg).catch(() => {}); // where the page's lines start, to tell a margin from a centred line
      const boxList = S.boxes.filter(b => b.pageId === pg.id);
      const boxes = boxList.map(b => [b.x1, b.y1, b.x2, b.y2, !!b.found]);
      let how = eds.map(() => 'failed');
      // each changed line's own font, read before its letters are taken out
      const lineFont = [];
      for (const ed of eds) { try { lineFont.push(ed.text.trim() ? await window.LVPdfText.fontAt(out, page, [ed.x - 1, ed.y - ed.size * .3, ed.x + ed.w + 1, ed.y + ed.size]) : null); } catch (e) { lineFont.push(null); } }
      if (eds.length || boxes.length) {
        try { how = await window.LVPdfText.strip(out, page, eds, boxes); if (how.oldContents) oldRefs.push(how.oldContents); }
        catch (e) { console.warn('Text removal failed', e); how.flatten = boxes.length > 0; }
      }
      // Black-out boxes: letters under them are gone (above); draw the box, and
      // drop comments and form fields under it.
      // Deleted (blank) text needs no box, unless the page has to become an
      // image (text in a picture): then it is painted over in white.
      for (const b of boxList) if (!b.blank || how.flatten) page.drawRectangle({ x: b.x1, y: b.y1, width: b.x2 - b.x1, height: b.y2 - b.y1, color: b.blank ? rgb(1, 1, 1) : rgb(0, 0, 0) });
      if (boxes.length) {
        const annots = page.node.lookup(N('Annots'));
        if (annots && annots.size) {
          const keep = [];
          for (let i = 0; i < annots.size(); i++) {
            const a = annots.lookup(i), r = a && a.lookup && a.lookup(N('Rect'));
            const rc = r && r.size ? [0, 1, 2, 3].map(k => r.lookup(k).asNumber()) : null;
            const under = rc && boxes.some(b => Math.max(rc[0], rc[2]) > b[0] && Math.min(rc[0], rc[2]) < b[2] && Math.max(rc[1], rc[3]) > b[1] && Math.min(rc[1], rc[3]) < b[3]);
            if (!under) keep.push(annots.get(i));
          }
          page.node.set(N('Annots'), out.context.obj(keep));
        }
      }
      if (how.flatten) flatten.push(pi);
      for (const [i, ed] of eds.entries()) {
        if (how[i] === 'kept') continue; // only words were deleted; the rest stays in its own font
        if (how[i] === 'failed' || how[i] === 'picture') { covered++; page.drawRectangle({ x: ed.x - 1, y: ed.y - ed.size * .25, width: ed.w + 2, height: ed.size * 1.2, color: col(ed.bg) }); }
        if (!ed.text.trim()) continue;
        const own = lineFont[i];
        if (own) { // the line's own font, at its own size
          const L = window.LVPdfText, fb = await fontFor(ed.font), notAnsi = new RegExp(app().WIN_ANSI.source);
          const t2 = [...ed.text].map(ch => L.canDraw(own, ch) || !notAnsi.test(ch) ? ch : '?').join('');
          const tw = L.measure(own, fb, t2, ed.size), mid = ed.x + ed.w / 2;
          const centred = Math.abs(mid - (mb.x + mb.width / 2)) < mb.width * .03 && ed.w < mb.width * .8 && !atMargin(pg, ed.x);
          L.writeLine(out, page, own, fb, t2, ed.align === 'right' ? ed.x + ed.w - tw : centred ? mid - tw / 2 : ed.x, ed.y, ed.size, ed.ink.map(v => v / 255));
          continue;
        }
        const f = await fontFor(ed.font), text = ed.text.replace(app().WIN_ANSI, '?');
        // Size the standard font so the original line would have had its original width.
        const natural = f.widthOfTextAtSize(ed.orig.replace(app().WIN_ANSI, '?'), ed.size);
        const size = natural ? ed.size * Math.min(1.1, Math.max(.75, ed.w / natural)) : ed.size;
        // Keep centred lines centred.
        const mid = ed.x + ed.w / 2, centred = Math.abs(mid - (mb.x + mb.width / 2)) < mb.width * .03 && ed.w < mb.width * .8 && !atMargin(pg, ed.x);
        const x = ed.align === 'right' ? ed.x + ed.w - f.widthOfTextAtSize(text, size) : centred ? mid - f.widthOfTextAtSize(text, size) / 2 : ed.x;
        page.drawText(text, { x, y: ed.y, size, font: f, color: col(ed.ink) });
      }
      // Text is drawn turned with the page, so it reads upright however the page is shown.
      // signatures and other pictures
      for (const im of S.images.filter(x => x.pageId === pg.id)) {
        sigCache[im.src] = sigCache[im.src] || await out.embedPng(await (await fetch(im.src)).arrayBuffer());
        const cb = page.getCropBox(), at = { ...im }; keepOnPage(at, [cb.x, cb.y, cb.x + cb.width, cb.y + cb.height]);
        // the way it was placed: on a turned page the picture is turned with it, so it reads the right way up
        const t = im.rot || 0, [ix, iy, iw, ih] = t === 90 ? [at.x + at.w, at.y, at.h, at.w] : t === 180 ? [at.x + at.w, at.y + at.h, at.w, at.h] : t === 270 ? [at.x, at.y + at.h, at.h, at.w] : [at.x, at.y, at.w, at.h];
        page.drawImage(sigCache[im.src], { x: ix, y: iy, width: iw, height: ih, rotate: PDFLib.degrees(t) });
      }
      await drawExtras(out, page, pg, pi, final.length, extraFonts);
      for (const b of S.blocks.filter(x => x.pageId === pg.id && x.text.trim())) {
        if (!b.retype && b.src) { // the original drawing of the text, moved as it is (same font, size and colour)
          // a fresh copy of the source page with every letter outside the box taken out, so only this text moves
          snapDocs[b.src.doc] = snapDocs[b.src.doc] || new Uint8Array(await S.docs[b.src.doc].file.arrayBuffer());
          const copy = await app().loadPdfBytes(snapDocs[b.src.doc].slice()), sp = copy.getPage(b.src.index), { x1, y1, x2, y2 } = b.src, F = 1e5;
          try { await window.LVPdfText.strip(copy, sp, [], [[-F, -F, F, y1, false], [-F, y2, F, F, false], [-F, y1, x1, y2, false], [x2, y1, F, y2, false]]); } catch (e) { console.warn('Could not trim the moved text', e); }
          const emb = await out.embedPage(sp, { left: x1, bottom: y1, right: x2, top: y2 });
          page.drawPage(emb, { x: b.x, y: b.top - (b.src.y2 - b.src.y1) });
          continue;
        }
        const f = await fontFor(b.font), own = ownFont.get(b.id), L = window.LVPdfText;
        // letters neither font can draw become "?"
        const notAnsi = new RegExp(app().WIN_ANSI.source);
        const text = own ? [...b.text].map(ch => ch === '\n' || L.canDraw(own, ch) || !notAnsi.test(ch) ? ch : '?').join('') : b.text.replace(app().WIN_ANSI, '?');
        const width = own ? t => L.measure(own, f, t, b.size) : t => f.widthOfTextAtSize(t, b.size);
        const lines = b.single && !text.includes('\n') ? [text] : wrapBlock(b, width, text);
        lines.forEach((line, i) => {
          if (!line) return;
          const y = b.top - b.size * .9 - i * b.size * b.lh;
          const x = b.align === 'center' ? (b.single && b.cx ? b.cx : b.x + b.w / 2) - width(line) / 2 : b.x;
          if (own) L.writeLine(out, page, own, f, line, x, y, b.size, b.ink.map(v => v / 255));
          else page.drawText(line, { x, y, size: b.size, font: f, color: col(b.ink) });
        });
      }
      for (const t of S.texts.filter(x => x.pageId === pg.id && x.text.trim())) {
        // line by line, so a line break stays a line break (it is not a letter the font lacks)
        page.drawText(t.text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n').map(l => l.replace(app().WIN_ANSI, '?')).join('\n'), { x: t.x, y: t.y, size: t.size, font, color: rgb(0, 0, 0), lineHeight: t.size * 1.2, rotate: degrees(turn) });
      }
    }
    // Pages where a box covers a picture (or text LunaVerta can't read) become
    // an image of the finished page, so nothing under the box survives.
    if (flatten.length) {
      await app().lib('pdfjs');
      const js = await pdfjsLib.getDocument({ data: await out.save(), ...app().PDF_OPTS }).promise;
      const pages = out.getPages();
      for (const pi of flatten) {
        const jp = await js.getPage(pi + 1), vp = jp.getViewport({ scale: 200 / 72, rotation: 0 });
        const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await jp.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
        const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', .92));
        const img = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
        const [bx, by, bx2, by2] = jp.view, page = pages[pi];
        const tmp = out.addPage([bx2 - bx, by2 - by]);
        tmp.drawImage(img, { x: bx, y: by, width: bx2 - bx, height: by2 - by });
        oldRefs.push(page.node.get(N('Contents')));
        page.node.set(N('Contents'), tmp.node.get(N('Contents')));
        page.node.set(N('Resources'), tmp.node.get(N('Resources')));
        page.node.delete(N('Annots'));
        out.removePage(out.getPageCount() - 1);
      }
    }
    // Form fields left without a visible box (deleted or blacked-out pages) go.
    if (oldRefs.length || S.boxes.length) {
      try {
        const shown = new Set();
        for (const p of out.getPages()) { const a = p.node.lookup(N('Annots')); if (a && a.size) for (let i = 0; i < a.size(); i++) shown.add(String(a.get(i))); }
        const form = out.getForm();
        for (const f of form.getFields()) {
          const ws = f.acroField.getWidgets();
          if (ws.length && ws.every(w => !shown.has(String(out.context.getObjectRef(w.dict))))) form.removeField(f);
        }
      } catch (e) { console.warn('Form clean-up skipped', e); }
    }
    // New fillable fields drawn in the editor become real form fields
    if (S.fields.length) {
      const form = out.getForm(); let k = 0;
      const nextName = () => { let nm; do { nm = T('fld.name', { n: ++k }); } while (form.getFieldMaybe(nm)); return nm; };
      for (const f of S.fields) {
        const fin = final.find(x => x.pg.id === f.pageId); if (!fin) continue;
        const box = { x: f.x1, y: f.y1, width: f.x2 - f.x1, height: f.y2 - f.y1, borderColor: PDFLib.rgb(.45, .5, .6), borderWidth: 1, backgroundColor: PDFLib.rgb(.96, .97, 1) };
        try {
          if (f.kind === 'check') form.createCheckBox(nextName()).addToPage(fin.page, box);
          else { const tf = form.createTextField(nextName()); if (f.kind === 'area') tf.enableMultiline(); tf.addToPage(fin.page, box); tf.setFontSize(f.kind === 'area' ? 11 : 0); }
        } catch (e) { console.warn('Field not added', e); }
      }
    }
    // Old page drawings that are no longer used are deleted from the file.
    const inUse = new Set();
    for (const p of out.getPages()) { const c = p.node.get(N('Contents')); (c && c.asArray ? c.asArray() : [c]).forEach(r => inUse.add(String(r))); }
    for (const c of oldRefs) for (const r of (c && c.asArray ? c.asArray() : [c])) if (r instanceof PDFLib.PDFRef && !inUse.has(String(r))) out.context.delete(r);
    let bytes = await out.save();
    // Rewrite so only what the PDF still uses is kept (removed pages, letters,
    // pictures and fields are then really gone).
    if (oldRefs.length || S.boxes.length) { try { bytes = await app().tidyPDF(bytes); } catch (e) { console.warn('Tidy-up skipped', e); } }
    // Removed text: read the new file back and check that it really is gone, and say so.
    const gone = S.boxes.filter(b => b.text && b.text.replace(/\s+/g, '').length >= 3);
    let check = null;
    if (gone.length) { try { check = await verifyGone(bytes, gone); } catch (e) { console.warn('Check skipped', e); } }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    let where = handle ? handle.name : name;
    if (handle) await app().writeTo(handle, blob); else app().download(name, blob);
    const note = check ? (check.left.length ? { noteKey: 'find.verifyBadShort', noteVars: { n: check.left.length } } : { noteKey: 'find.verifyOkShort', noteVars: { n: check.n } }) : {};
    app().addResult(S.docs.map(d => d.file.name).join(', '), 'edit', [{ name: where, blob, ...note }], true);
    S.dirty = false; close();
    const said = T(covered ? 'ed.savedCovered' : 'ed.saved', { name: where });
    if (check && check.left.length) app().toast(said + ' ' + T('find.verifyBad', { n: check.left.length, list: check.left.slice(0, 3).join(', ') }), false, blob);
    else app().toast(said + (check ? ' ' + T('find.verifyOk', { n: check.n }) : ''), true, blob);
  } catch (e) {
    console.error(e); app().toast(e.message || T('job.failed')); if (app().reportError) app().reportError(e, 'editor save');
    // The Save as window has already made an empty file: take it away again (never the file that was opened).
    if (handle && handle.remove && handle !== S.origHandle) handle.remove().catch(() => {});
    btn.disabled = false; btn.textContent = T('ed.save');
  }
}

// After saving with removed text: is any of it still in the new file? Counted with the spaces taken
// out (a PDF can split a word anywhere), and compared with how often it was in the pages before, so
// the same number left on purpose somewhere else is not taken for a miss.
async function verifyGone(bytes, gone) {
  const flat = async (getPage, n) => { let t = ''; for (let i = 0; i < n; i++) { const tc = await (await getPage(i)).getTextContent(); t += tc.items.map(x => x.str).join('') + '\n'; } return t.replace(/\s+/g, ''); };
  const count = (hay, needle) => { let c = 0, k = 0; while ((k = hay.indexOf(needle, k)) >= 0) { c++; k += needle.length; } return c; };
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), ...app().PDF_OPTS }).promise;
  const after = await flat(i => doc.getPage(i + 1), doc.numPages); doc.loadingTask.destroy();
  const live = S.pages.filter(p => !p.deleted);
  const before = await flat(i => S.docs[live[i].doc].js.getPage(live[i].index + 1), live.length);
  const texts = new Map();
  for (const b of gone) { const k = b.text.replace(/\s+/g, ''); texts.set(k, (texts.get(k) || 0) + 1); }
  const left = [];
  for (const [k, removed] of texts) if (count(after, k) > Math.max(0, count(before, k) - removed)) left.push(k);
  return { n: gone.length, left };
}

// ---------- open ----------
const SHORT = 3; // pages
async function open(files, opt = {}) {
  S = { docs: [], pages: [], texts: [], blocks: [], paras: false, edits: [], boxes: [], fields: [], fielding: false, fieldKind: 'text', images: [], marks: [], watermark: null, pageNums: null, zoom: 1, marking: false, markTool: 'hl', markColor: 'yellow', search: null, placing: null, redacting: false, editing: false, values: {}, view: 'grid', current: null, adding: false, dirty: false, size: 12 };
  thumbCache.clear(); textCache.clear(); libDocs.clear(); pathCache.clear();
  build(); labels();
  $('#edBody').innerHTML = `<p class="ed-loading">${esc(T('ed.loading'))}</p>`;
  try { for (const f of files) await addDoc(f); }
  catch (e) { close(); app().toast(e.message); return; }
  trackChanges();
  S.origHandle = (files.length === 1 && opt.handle) || null; // opened from Windows: Save can write back to the same file
  // The Redact PDF page opens the first page ready to black out.
  if (opt.redact && S.pages.length) { S.view = 'page'; S.current = S.pages[0].id; S.redacting = true; }
  if (opt.find && S.pages.length) { S.view = 'page'; S.current = S.pages[0].id; }
  // Tool pages that open straight at one job: sign, page numbers, watermark, filling in a form.
  if (['sign', 'nums', 'wm', 'form', 'makeform'].includes(opt.action) && S.pages.length) { S.view = 'page'; S.current = S.pages[0].id; }
  if (opt.action === 'makeform') S.fielding = true; // the Make a fillable PDF page opens ready to draw fields
  // A short PDF opened just to be edited starts on its first page, with the text tools at hand: that is what most people
  // come for. The overview of the pages is one button away, and it is still where longer PDFs and the page tools start.
  if (S.view === 'grid' && !opt.action && files.length === 1 && S.pages.length && S.pages.length <= SHORT) { S.view = 'page'; S.current = S.pages[0].id; }
  render();
  if (opt.action === 'sign') openSign();
  else if (opt.action === 'nums' || opt.action === 'wm') openStamps(opt.action);
  else if (opt.action === 'markup') openMarkup().catch(e => app().toast(e.message));
  // Opened to remove sensitive text: the suggestions panel opens, with amounts switched on.
  if (opt.find) {
    await openFind();
    // "Prices" opens with the prices marked; Redact lets the visitor choose.
    // Prices: the amounts and the words about them (Moms, Pris, Beløb …).
    const want = opt.preset === 'prices' ? ['prices', 'priceText'] : opt.preset ? [opt.preset] : [];
    if (S && S.find && !S.find.active.size) for (const k of want) { const c = document.querySelector(`#edFindCats .ed-cat[data-k="${k}"]:not([disabled])`); if (c) c.click(); }
  }
  $('#edSave').focus();
}
document.addEventListener('lv-lang', () => { if (S) render(); });
// Editor shortcuts: undo/redo, search, zoom.
document.addEventListener('keydown', e => {
  if (!S || !$('#editor') || !(e.ctrlKey || e.metaKey)) return;
  const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
  const k = e.key.toLowerCase();
  if (k === 'f') { e.preventDefault(); openSearch(); return; }
  if (typing) return;
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); stepHistory(-1); }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); stepHistory(1); }
  else if (S.view === 'page' && (k === '+' || k === '=')) { e.preventDefault(); stepZoom(1); }
  else if (S.view === 'page' && k === '-') { e.preventDefault(); stepZoom(-1); }
  else if (S.view === 'page' && k === '0') { e.preventDefault(); setZoom(1); }
});
// Esc: finishes a line, then the page, then goes back to all pages.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !S || !$('#editor')) return;
  // In a line being edited, Esc finishes that line (handled there).
  if (S.placing) { placingMode(false); setHint(); return; }
  if (!e.target.closest || e.target.closest('.ed-edit')) return;
  if (e.target.closest('textarea, input, select')) return;
  e.preventDefault();
  if (S.view === 'page' && (S.editing || S.adding || S.redacting || S.marking)) finishPage();
  else S.view === 'page' ? showGrid() : cancel();
});
window.LVEditor = { open, resume };
})();
