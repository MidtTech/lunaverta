// PDF to Excel. Reads the words on each page (with text recognition where a page is a scan), finds the rows
// and columns, and writes the workbook. The window "Columns and rows" shows the page and the sheet side by
// side: the lines between the columns can be moved, added and removed, and rows joined or separated.
// Only fetched when a PDF is turned into Excel. Like everything else, the file never leaves the device.
(() => {
'use strict';
const app = () => window.LVApp;
const T = (k, v) => app().T(k, v);
const esc = s => app().esc(s);

// ---------- numbers ----------
// 12.000 is twelve thousand in Danish and twelve in English, so the PDF's other amounts decide (numberStyle).
// If nothing tells, such an amount stays as text rather than becoming a wrong number.
const CURRENCY = /\s?(kr\.?|,-|DKK|EUR|SEK|NOK|USD|€|\$|£)$/i, CURRENCY_FIRST = /^(kr\.?|DKK|SEK|NOK|EUR|USD|€|\$|£)\s?/i;
const PLAIN_NUMBER = /^[-+]?(\d{1,3}([.,\u00a0\u202f ]\d{3})+|\d+)([.,]\d+)?$/;
const bareNumber = v => { const t = v.trim().replace(CURRENCY, '').replace(CURRENCY_FIRST, '').trim(); return /^\d.*\d-$/.test(t) ? '-' + t.slice(0, -1) : t; }; // 1.234,50- is a minus too
const EITHER_WAY = /^[-+]?[1-9]\d{0,2}[.,]\d{3}$/; // 12.000 or 12,000: thousands or three decimals
// Which sign the amounts use for decimals: ',' or '.', or '' when the texts don't say.
function numberStyle(texts) {
  let comma = 0, dot = 0;
  for (const v of texts) {
    const t = bareNumber(v);
    if (!PLAIN_NUMBER.test(t) || EITHER_WAY.test(t)) continue;
    const signs = t.replace(/[^.,]/g, ''), last = signs.slice(-1); if (!last) continue;
    const thousands = signs.length > 1 && new Set(signs).size === 1; // 1.250.000
    if ((last === ',') !== thousands) comma++; else dot++;
  }
  if (comma > dot * 3) return ',';
  if (dot > comma * 3) return '.';
  if (!comma && !dot && texts.some(v => /\d\s?(kr\.?|,-|DKK|SEK|NOK)$|^(kr\.?|DKK|SEK|NOK)\s?\d/i.test(v.trim()))) return ',';
  return '';
}
function toNumber(v, style = '') {
  const t = bareNumber(v);
  if (!PLAIN_NUMBER.test(t) || /^[-+]?0\d/.test(t)) return v;
  let s = t.replace(/[\u00a0\u202f ]/g, '');
  // bar codes and payment references stay text: Excel shows them as 5,7E+12 and rounds off the last digits
  if (/^\d{12,}$/.test(s) || s.replace(/\D/g, '').length > 15) return v;
  if (EITHER_WAY.test(s)) {
    if (!style) return v;
    s = s.includes(style) ? s.replace(',', '.') : s.replace(/[.,]/, '');
  } else {
    const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    if (lastComma > lastDot && lastDot >= 0) s = s.replace(/\./g, '').replace(',', '.');   // 1.234,50
    else if (lastDot > lastComma && lastComma >= 0) s = s.replace(/,/g, '');               // 1,234.50
    else if (s.split(/[.,]/).length > 2) s = s.replace(/[.,]/g, '');                       // 1.250.000
    else s = s.replace(',', '.');
  }
  const n = Number(s); return Number.isFinite(n) ? n : v;
}
// How many decimals an amount is written with, so it looks the same in Excel; null for a plain number such as 24.
function decimals(v, n) {
  const t = bareNumber(v); if (!/[.,\u00a0\u202f ]/.test(t)) return null;
  if (n && Math.abs(n) === Number(t.replace(/\D/g, ''))) return 0; // the signs only part the thousands
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(',')); return last < 0 ? 0 : t.length - 1 - last;
}

// ---------- the words on a page ----------
// Letter positions straight from the page's drawing instructions (pdf-text.js), so two cells close together
// are never glued into one, as pdf.js's own text reading sometimes does. Letters become words; null if unreadable.
async function exactWords(doc, index, view) {
  try {
    const page = doc.getPage(index), rd = await window.LVPdfText.readPage(doc, page);
    if (!rd || rd.unknown) return null;
    const gl = rd.glyphs.filter(g => g.upright && !g.hidden && g.ch).sort((a, b) => (b.y0 - a.y0) || a.xL - b.xL), words = [];
    let space = false;
    for (const g of gl) {
      const w = words[words.length - 1], x = g.xL - view[0], y = view[3] - g.y0, h = g.size || 10;
      if (/^\s*$/.test(g.ch)) { space = true; continue; }
      const same = w && Math.abs(w.y - y) < h * .3, gap = w ? x - (w.x + w.w) : 0;
      if (same && !space && gap < h * .15 && gap > -h * .5) { w.s += g.ch; w.w = x + g.xR - g.xL - w.x; }
      else words.push({ s: g.ch, x, y, w: g.xR - g.xL, h, sp: !!same && space });
      space = false;
    }
    return words;
  } catch (e) { console.warn('Letter positions unavailable', e); return null; }
}
// pdf.js gives whole pieces of text: cut into words, each with its share of the width.
let ruler = null;
function readerWords(tc, vp) {
  ruler = ruler || document.createElement('canvas').getContext('2d');
  const out = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim() || !(it.width > 0)) continue;
    const m = pdfjsLib.Util.transform(vp.transform, it.transform), h = Math.hypot(m[2], m[3]) || 10;
    ruler.font = `100px ${(tc.styles[it.fontName] || {}).fontFamily || 'sans-serif'}`;
    const full = ruler.measureText(it.str).width || 1; let first = true;
    for (const w of it.str.matchAll(/\S+/g)) {
      out.push({ s: w[0], x: m[4] + it.width * ruler.measureText(it.str.slice(0, w.index)).width / full, y: m[5], w: it.width * ruler.measureText(w[0]).width / full, h, sp: !first || /^\s/.test(it.str) });
      first = false;
    }
  }
  return out;
}
// A scanned page: text recognition, with the words turned level if the paper lay a little crooked.
async function scannedWords(page, onPart) {
  const vp1 = page.getViewport({ scale: 1 }), k = Math.min(4, 3500 / Math.max(vp1.width, vp1.height)), vp = page.getViewport({ scale: k });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  // 4: one column of text in different sizes. It keeps the rows of a table together and finds the most of them.
  const found = await app().ocrRead(c, onPart, { tessedit_pageseg_mode: '4' });
  c.width = c.height = 0;
  const slopes = [...new Set(found.map(f => f.line))].map(l => l.baseline).filter(b => b && b.x1 - b.x0 > 100).map(b => ({ v: (b.y1 - b.y0) / (b.x1 - b.x0), n: b.x1 - b.x0 })).sort((a, b) => a.v - b.v);
  let half = slopes.reduce((n, s) => n + s.n, 0) / 2, slope = 0;
  for (const s of slopes) { half -= s.n; if (half <= 0) { slope = s.v; break; } }
  const turn = Math.abs(slope) > .001 && Math.abs(slope) < .15 ? Math.atan(slope) : 0, cos = Math.cos(turn), sin = Math.sin(turn), cx = vp1.width / 2, cy = vp1.height / 2;
  const words = [];
  for (const { text, confidence, bbox, line } of found) {
    const s = text.trim().replace(/^[|¦[\]]+|[|¦[\]]+$/g, '');               // the lines of a table are easily read as | and ]
    if (!/[\p{L}\p{N}%&+@/]/u.test(s) || (confidence <= 30 && !/\d/.test(s))) continue; // specks; a number is kept and marked instead
    const b = line.baseline, mx = (bbox.x0 + bbox.x1) / 2, base = b && b.x1 > b.x0 ? b.y0 + (mx - b.x0) * (b.y1 - b.y0) / (b.x1 - b.x0) : bbox.y1;
    const x = bbox.x0 / k - cx, y = base / k - cy, high = ((line.rowAttributes || {}).rowHeight || bbox.y1 - bbox.y0) / k;
    words.push({ s, x: cx + x * cos + y * sin, y: cy - x * sin + y * cos, w: (bbox.x1 - bbox.x0) / k, h: high, sp: true, sure: confidence >= (/\d/.test(s) ? 80 : 60) });
  }
  return { words, turn };
}
const letters = words => words.reduce((n, w) => n + w.s.length, 0);
// A page with next to no text, but with a picture or drawn shapes on it, is most likely a scan.
async function looksScanned(page, n) {
  const fn = (await page.getOperatorList()).fnArray, O = pdfjsLib.OPS;
  return fn.some(f => f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintImageMaskXObject || f === O.paintImageXObjectRepeat) || (!n && fn.includes(O.constructPath));
}
async function readPages(file, pdf, progress) {
  let doc = null, told = false; const pages = [];
  try { await window.LVLoadEditor(); doc = await app().loadPdfBytes(new Uint8Array(await file.arrayBuffer())); } catch (e) { doc = null; }
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), vp = page.getViewport({ scale: 1 }), p = { n, w: vp.width, h: vp.height, turn: 0, scan: false };
    let words = readerWords(await page.getTextContent(), vp);
    // the exact letter positions are used when they account for (nearly) all the text pdf.js sees, and the page isn't turned
    const exact = doc && !page.rotate ? await exactWords(doc, n - 1, page.view) : null;
    if (exact && exact.length && letters(exact) >= letters(words) * .9) words = exact;
    if (letters(words) <= 20 && await looksScanned(page, letters(words))) {
      if (!told) { told = true; app().toast(T('xl.reading')); }
      const scan = await scannedWords(page, f => progress((n - 1 + f) / pdf.numPages * .95));
      if (letters(scan.words) > letters(words)) { words = scan.words; p.turn = scan.turn; p.scan = true; }
    }
    p.lines = toLines(words); pages.push(p);
    progress(n / pdf.numPages * .95);
  }
  return pages;
}

// ---------- lines, cells and columns ----------
// Words on the same baseline form a line.
function toLines(words) {
  const lines = [];
  for (const w of words.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const ln = lines.find(l => Math.abs(l.y - w.y) < Math.min(l.h, w.h) * .45);
    if (ln) ln.words.push(w); else lines.push({ y: w.y, h: w.h, words: [w] });
  }
  lines.sort((a, b) => a.y - b.y); lines.forEach(l => l.words.sort((a, b) => a.x - b.x));
  return lines;
}
const joinWords = ws => ws.reduce((s, w, i) => s + (i && (w.sp || w.x - (ws[i - 1].x + ws[i - 1].w) > w.h * .15) ? ' ' : '') + w.s, '');
const toCell = ws => ({ words: ws, s: joinWords(ws), x: ws[0].x, x2: ws.reduce((m, w) => Math.max(m, w.x + w.w), 0), h: ws[0].h });
// How eagerly a line is cut into cells (gap, in text heights), and what is put back together afterwards:
// few keeps close texts in one cell, many cuts at every clear gap and leaves each line as its own row.
const MODES = { few: 1.2, auto: .45, many: .45 };
const EDGE = 4; // points two edges may differ and still be the same column
const clusters = (vals, tol = EDGE) => { const out = []; for (const v of vals.sort((x, y) => x - y)) { const g = out[out.length - 1]; if (g && v - g.last <= tol) { g.n++; g.sum += v; g.last = v; } else out.push({ n: 1, sum: v, last: v }); } return out.filter(g => g.n >= 2).map(g => ({ v: g.sum / g.n, n: g.n })); };
const near = (list, v) => list.find(a => Math.abs(a.v - v) <= EDGE);
function cutPage(lines, mode) {
  for (const ln of lines) {
    const parts = []; let end = 0; // end: how far the last cell reaches
    for (const w of ln.words) {
      if (parts.length && w.x - end < w.h * MODES[mode]) { parts[parts.length - 1].push(w); end = Math.max(end, w.x + w.w); }
      else { parts.push([w]); end = w.x + w.w; }
    }
    ln.cells = parts.map(toCell);
  }
  if (mode !== 'auto') return;
  // A small gap is only a new column when other lines have an edge in the same place; else it is just wide spacing.
  const lefts = clusters(lines.flatMap(l => l.cells.map(c => c.x)), 1.5), rights = clusters(lines.flatMap(l => l.cells.map(c => c.x2)), 1.5);
  const shared = (list, v) => list.some(a => a.n >= 3 && Math.abs(a.v - v) <= 1.5);
  const amount = s => { const t = bareNumber(s); return PLAIN_NUMBER.test(t) && (/[.,]\d\d$/.test(t) || t !== s.trim()); }; // 9.373,75 or 500 kr.
  for (const ln of lines) for (let i = 1; i < ln.cells.length; i++) {
    const L = ln.cells[i - 1], R = ln.cells[i];
    if (R.x - L.x2 >= R.h * 1.1 || shared(lefts, R.x) || shared(rights, R.x2) || (i === ln.cells.length - 1 && amount(R.s))) continue;
    ln.cells.splice(--i, 2, toCell([...L.words, ...R.words]));
  }
}
// Columns: cells that start at the same place (or end at the same place, for right-aligned amounts)
// belong together. Columns that never meet in one row and overlap on the page are then joined.
function findColumns(lines, mode) {
  const cells = lines.flatMap((ln, r) => ln.cells.map(c => ({ x: c.x, x2: c.x2, r })));
  const multi = cells.filter(c => lines[c.r].cells.length > 1);
  const lefts = clusters(multi.map(c => c.x)), rights = clusters(multi.map(c => c.x2));
  const cols = [], byKey = new Map();
  for (const c of cells) {
    // the edge shared with more cells wins: amounts line up on the right, words on the left
    const l = near(lefts, c.x), rr = near(rights, c.x2);
    const key = l && (!rr || l.n >= rr.n) ? 'L' + l.v.toFixed(1) : rr ? 'R' + rr.v.toFixed(1) : 'X' + c.r + ':' + c.x.toFixed(1);
    let col = byKey.get(key); if (!col) { col = { cells: [], rows: new Set(), x1: Infinity, x2: -Infinity }; byKey.set(key, col); cols.push(col); }
    col.cells.push(c); col.rows.add(c.r); col.x1 = Math.min(col.x1, c.x); col.x2 = Math.max(col.x2, c.x2);
  }
  const mid = k => k.cells.reduce((n, c) => n + (c.x + c.x2) / 2, 0) / k.cells.length;
  const meet = (A, B) => [...A.rows].some(r => B.rows.has(r));
  const join = i => { const A = cols[i], B = cols[i + 1]; A.cells = A.cells.concat(B.cells); B.rows.forEach(r => A.rows.add(r)); A.x1 = Math.min(A.x1, B.x1); A.x2 = Math.max(A.x2, B.x2); cols.splice(i + 1, 1); };
  cols.sort((x, y) => mid(x) - mid(y));
  // join the pair that overlaps most first (a heading with the amounts under it), then look again
  for (;;) {
    let best = -1, most = 0;
    for (let i = 0; i + 1 < cols.length; i++) {
      const A = cols[i], B = cols[i + 1], ov = (Math.min(A.x2, B.x2) - Math.max(A.x1, B.x1)) / Math.min(A.x2 - A.x1, B.x2 - B.x1);
      if (ov > most && !meet(A, B)) { most = ov; best = i; }
    }
    if (best < 0) break;
    join(best);
  }
  // A text that lines up with nothing (an address, a reference) doesn't get a column to itself:
  // it goes in the closest column beside it that is empty in its row.
  if (mode !== 'many') for (;;) {
    let best = -1, least = Infinity;
    for (let i = 0; i + 1 < cols.length; i++) {
      const A = cols[i], B = cols[i + 1], d = B.x1 - A.x2;
      if (Math.min(A.rows.size, B.rows.size) === 1 && Math.max(A.rows.size, B.rows.size) > 1 && d < least && !meet(A, B)) { least = d; best = i; }
    }
    if (best < 0) break;
    join(best);
  }
  return cols;
}
// The lines between the columns: in the middle of the widest white space that keeps the cells of the two
// columns apart. Rows with many cells count most: an address or a note may run across a line, a table row shouldn't.
function between(cols, lines) {
  const xs = [];
  for (let i = 0; i + 1 < cols.length; i++) {
    const at = [], weight = c => lines[c.r].cells.length - 1 || .05;
    let cost = 0, best = Infinity, room = 0, x = 0; // cost: the cells that are not wholly on their own side of x
    for (const c of cols[i].cells) { at.push([c.x2, -weight(c)]); cost += weight(c); }
    for (const c of cols[i + 1].cells) at.push([c.x, weight(c)]);
    at.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k + 1 < at.length; k++) {
      cost += at[k][1]; const w = at[k + 1][0] - at[k][0];
      if (w > .5 && (cost < best - .01 || (cost < best + .01 && w > room))) { best = cost; room = w; x = at[k][0] + w / 2; }
    }
    if (x && (!xs.length || x - xs[xs.length - 1] > 3)) xs.push(x);
  }
  return xs.map(v => ({ x: v, own: false }));
}
// Pages laid out alike share their columns, so an amount stays in the same column all the way down.
function alike(a, b) {
  const multi = lines => lines.filter(l => l.cells.length > 1).flatMap(l => l.cells), A = multi(a), B = multi(b);
  if (!B.length) return true; // only running text: any columns will do
  const al = clusters(A.map(c => c.x)), ar = clusters(A.map(c => c.x2)), bl = clusters(B.map(c => c.x)), br = clusters(B.map(c => c.x2)), small = Math.min(al.length + ar.length, bl.length + br.length);
  if (small >= 2 && (al.filter(e => near(bl, e.v)).length + ar.filter(e => near(br, e.v)).length) / small >= .6) return true;
  return B.filter(c => near(al, c.x) || near(ar, c.x2)).length / B.length >= .7; // the last few rows of a long table
}
// The whole layout: { pages, mode, groups: [{ pages, xs }], force: Map(line → 'up' | 'own'), style }
function layOut(data, mode) {
  data.mode = MODES[mode] ? mode : 'auto'; data.groups = [];
  for (const p of data.pages) cutPage(p.lines, data.mode);
  let last = null;
  for (const p of data.pages) { if (last && p.w === last.w && alike(last.lines, p.lines)) data.groups[data.groups.length - 1].pages.push(p); else data.groups.push({ pages: [p] }); last = p; }
  for (const g of data.groups) { const lines = g.pages.flatMap(p => p.lines); g.xs = between(findColumns(lines, data.mode), lines); }
  data.style = numberStyle(data.pages.flatMap(p => p.lines.flatMap(l => [...l.cells.map(c => c.s), ...l.words.map(w => w.s)])));
  return data;
}

// ---------- rows ----------
const columnAt = (g, x) => { let i = 0; while (i < g.xs.length && g.xs[i].x <= x) i++; return i; };
// The cells of a line, cut where a line the visitor placed goes through them. A text by itself across the page
// (a heading, a note under the table) is only cut if the lines run between its words, as they do in a table row.
// The lines found automatically cut too, where two cells stand so close that they were read as one: the words on
// the two sides must then stand on the edges of their columns.
function pieces(ln, g) {
  const out = [], single = ln.cells.length === 1;
  for (const c of ln.cells) {
    const crossed = g.xs.filter(b => b.x > c.x + .5 && b.x < c.x2 - .5), ws = c.words, cuts = new Set(); // cuts: the words that begin a new cell
    const end = k => ws[k].x + ws[k].w, through = b => ws.some((w, k) => w.x + .5 < b.x && end(k) - .5 > b.x), on = (v, e) => e !== null && Math.abs(v - e) <= 1.5;
    const free = !single || !crossed.some(through);
    for (const b of crossed) {
      if (b.own) { const k = ws.findIndex(w => w.x + w.w / 2 > b.x); if (free && k > 0) cuts.add(k); continue; }
      if (!g.cols || (single && crossed.length < 2)) continue;
      const i = g.xs.indexOf(b), L = g.cols[i], R = g.cols[i + 1], stop = i + 1 < g.xs.length ? g.xs[i + 1].x : Infinity;
      for (let k = 1; k < ws.length; k++) {
        let last = k; while (last + 1 < ws.length && end(last + 1) < stop) last++;
        const left = on(end(k - 1), L.r), right = on(ws[k].x, R.l) || on(end(last), R.r);
        if (end(k - 1) <= b.x + .5 && ws[k].x >= b.x - .5 ? left || right : left && right) { cuts.add(k); break; }
      }
    }
    if (!cuts.size) { out.push(c); continue; }
    const at = [0, ...[...cuts].sort((x, y) => x - y), ws.length];
    for (let k = 0; k + 1 < at.length; k++) out.push(toCell(ws.slice(at[k], at[k + 1])));
  }
  return out;
}
// What the columns look like between the lines: the edges most cells share, how far the texts reach, and the
// usual distance between rows. Texts that run over a line and start at the same place go to the same side of it.
function measure(g) {
  const common = vals => { const c = clusters(vals).sort((a, b) => b.n - a.n)[0]; return c ? c.v : null; };
  let all; g.cols = null; g.lean = [];
  for (let round = 0; round < 2; round++) { // the second time with the edges known, so cells that were read as one are cut
    all = []; const cols = Array.from({ length: g.xs.length + 1 }, () => ({ l: [], r: [] }));
    for (const p of g.pages) for (const ln of p.lines) { const ps = pieces(ln, g); for (const c of ps) { all.push({ c, multi: ps.length > 1 }); const a = columnAt(g, c.x + .5); if (a === columnAt(g, c.x2 - .5)) { cols[a].l.push(c.x); cols[a].r.push(c.x2); } } }
    g.cols = cols.map(c => ({ l: common(c.l), r: common(c.r), reach: 0 }));
  }
  g.lefts = clusters(all.filter(e => e.multi).map(e => e.c.x)); g.rights = clusters(all.filter(e => e.multi).map(e => e.c.x2));
  const pitch = []; for (const p of g.pages) p.lines.forEach((ln, i) => { const up = p.lines[i - 1]; if (up && ln.cells.length > 1 && up.cells.length > 1) pitch.push(ln.y - up.y); });
  g.pitch = pitch.sort((a, b) => a - b)[pitch.length >> 1] || 0;
  for (const { c } of all) { // g.lean: { v: the edge they share, right: whether it is the right one, i: the line, L and R: how much of them is on each side }
    const i = columnAt(g, c.x + .5); if (columnAt(g, c.x2 - .5) !== i + 1) continue;
    const right = toRight(c, g), v = right ? c.x2 : c.x, L = g.xs[i].x - c.x, R = c.x2 - g.xs[i].x;
    const same = g.lean.find(e => e.right === right && e.i === i && Math.abs(e.v - v) <= EDGE);
    if (same) { same.L += L; same.R += R; } else g.lean.push({ v, right, i, L, R });
  }
  for (const { c } of all) { const k = g.cols[columnOf(c, g)]; k.reach = Math.max(k.reach, c.x2); }
}
// Numbers line up on the right, and so do labels that share their right edge and not their left (Subtotal, VAT, Total).
const toRight = (c, g) => { if (PLAIN_NUMBER.test(bareNumber(c.s))) return true; const l = near(g.lefts, c.x), r = near(g.rights, c.x2); return !!r && (!l || r.n > l.n); };
function columnOf(c, g) {
  const a = columnAt(g, c.x + .5), b = columnAt(g, c.x2 - .5), right = toRight(c, g), v = right ? c.x2 : c.x, on = e => e !== null && Math.abs(e - v) <= EDGE;
  if (on(right ? g.cols[b].r : g.cols[a].l)) return right ? b : a;
  const lean = g.lean.find(e => e.right === right && on(e.v) && (right ? e.i + 1 === b : e.i === a));
  // a text belongs where it starts and a number where it ends, unless only a small part of it is there
  if (lean) return lean.i + (right ? (lean.R < lean.L * .4 ? 0 : 1) : (lean.L < lean.R * .4 ? 1 : 0));
  return a >= b || !right ? a : b;
}
// The rows of one page: [{ cells: [{ s, sure } | null], lines }]. A text too long for its column runs on in the
// next line. Such a line holds that one text only, starts where the text above it starts, and is either closer to
// it than the rows are to each other or begins with a word there was no room for.
function rowsOf(p, g, data) {
  const out = [], loose = p.scan ? 2 : 1; let host = null, last = null; // host: the row that may run on { row, cells, y, gap: the space above its first line, 0 if it can't tell }
  for (const ln of p.lines) {
    const above = last ? ln.y - last.y : 0; last = ln;
    const parts = pieces(ln, g), cells = Array(g.xs.length + 1).fill(null), force = data.force.get(ln);
    const to = parts.map(c => columnOf(c, g));
    parts.forEach((c, k) => {
      // "Many columns": two texts in one column are kept apart when the column after it is empty in this row
      if (data.mode === 'many' && k && to[k] <= to[k - 1] && to[k - 1] < g.xs.length && !(to[k + 1] <= to[k - 1] + 1)) to[k] = to[k - 1] + 1;
      const i = to[k], sure = c.words.every(w => w.sure !== false);
      cells[i] = cells[i] ? { s: cells[i].s + ' ' + c.s, sure: cells[i].sure && sure } : { s: c.s, sure };
    });
    const add = row => { cells.forEach((c, i) => { if (c) row.cells[i] = row.cells[i] ? { s: row.cells[i].s + ' ' + c.s, sure: row.cells[i].sure && c.sure } : c; }); row.lines.push(ln); host = { row, cells: parts, y: ln.y, gap: host ? host.gap : 0 }; };
    if (force === 'up' && out.length) { add(out[out.length - 1]); continue; }
    const only = parts.length === 1 ? parts[0] : null;
    if (force !== 'own' && data.mode !== 'many' && host && only && ln.y - host.y <= ln.h * 1.7 && /\p{L}/u.test(only.s) && !/:\s*$/.test(only.s)) {
      const i = columnOf(only, g), at = host.row.cells[i], start = host.cells.find(c => Math.abs(c.x - only.x) <= 2 * loose && Math.abs(c.h - only.h) <= only.h * .15 * loose);
      if (start && at && /\p{L}/u.test(at.s)) {
        const noRoom = start.x2 + only.h * .25 + only.words[0].w > g.cols[i].reach, tight = ln.y - host.y < Math.min(g.pitch, host.gap) * .8;
        if (data.mode === 'few' || noRoom || tight) { add(host.row); continue; }
      }
    }
    const row = { cells, lines: [ln] }; out.push(row);
    host = parts.length > 1 ? { row, cells: parts, y: ln.y, gap: parts.length > 2 ? above : 0 } : null;
  }
  return out;
}

// ---------- the workbook ----------
const groupOf = (data, p) => data.groups.find(g => g.pages.includes(p));
function build(data) {
  const all = [];
  data.groups.forEach(measure);
  data.pages.forEach((p, k) => { if (k) all.push([]); for (const r of rowsOf(p, groupOf(data, p), data)) all.push(r.cells.map(c => (c ? c.s : null))); }); // an empty row between pages
  const ws = XLSX.utils.aoa_to_sheet(all.map(row => row.map(v => {
    if (v === null) return null;
    const n = toNumber(v, data.style); if (typeof n !== 'number') return v;
    const d = decimals(v, n); return d === null ? n : { t: 'n', v: n, z: '#,##0' + (d ? '.' + '0'.repeat(d) : '') };
  })));
  // column widths from the longest text in each column
  const n = all.reduce((m, r) => Math.max(m, r.length), 0);
  ws['!cols'] = Array.from({ length: n }, (_, c) => ({ wch: Math.min(60, all.reduce((m, r) => Math.max(m, (r[c] || '').length + 1), 6)) }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'PDF');
  data.made = { r: all.length, c: n };
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
async function convert(file, pdf, title, progress, mode) {
  await app().lib('xlsx');
  const pages = await readPages(file, pdf, progress), scans = pages.filter(p => p.scan).length;
  if (!pages.some(p => p.lines.length)) throw new Error(T('xl.noText'));
  const data = layOut({ pages, force: new Map() }, mode), blob = build(data);
  progress(1);
  return [{ name: title + '.xlsx', blob, adjust: data, made: data.made, ...(scans ? { noteKey: 'xl.scan', noteVars: { n: scans } } : {}) }];
}

// ---------- the window: the page with its lines, and the sheet ----------
const ICON = {
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14M12 19V9m-4 4 4-4 4 4"/></svg>',
  own: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 9V3M9.5 5.5 12 3l2.5 2.5M12 15v6m-2.5-2.5L12 21l2.5-2.5"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>'
};
const letter = i => { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }; // 0 → A, 26 → AA
// file: the PDF, data: from convert(). changed(blob) keeps the result up to date; save(blob) returns true when saved.
async function open({ file, data, changed, save }) {
  await app().lib('xlsx');
  const d = document.createElement('dialog'); d.className = 'xl'; d.setAttribute('aria-labelledby', 'xlName');
  d.innerHTML = `
    <header class="xl-bar">
      <div class="xl-name"><h2 id="xlName">${esc(T('xl.win'))}</h2><span>${esc(file.name)}</span></div>
      <fieldset class="xl-seg"><legend>${esc(T('xl.title'))}</legend>${['few', 'auto', 'many'].map(m => `<label title="${esc(T(`xl.${m}D`))}"><input type="radio" name="xlMode" value="${m}"><span>${esc(T('xl.' + m))}</span></label>`).join('')}</fieldset>
      <div class="xl-acts"><button type="button" class="btn ghost" data-a="undo">${esc(T('xl.undo'))}</button><button type="button" class="btn" data-a="close">${esc(T('vw.close'))}</button><button type="button" class="btn primary" data-a="save" autofocus>${esc(T('xl.save'))}</button></div>
    </header>
    <div class="xl-panes">
      <section class="xl-pdf" aria-label="PDF">
        <div class="xl-tools"><p>${esc(T('xl.help'))}</p><button type="button" class="btn sm" data-a="add">${esc(T('xl.add'))}</button></div>
        <div class="xl-scroll"><div class="xl-page"><div class="xl-ruler"></div><div class="xl-paper"><div class="xl-mark" hidden></div><div class="xl-ghost" hidden></div><div class="xl-lines"></div></div></div></div>
        <div class="xl-foot"><span class="xl-turn"><button type="button" class="xl-ico" data-a="prev" aria-label="${esc(T('ed.prev'))}">${ICON.prev}</button><span id="xlPage" aria-live="polite"></span><button type="button" class="xl-ico" data-a="next" aria-label="${esc(T('ed.next'))}">${ICON.next}</button></span><span class="xl-for"></span></div>
      </section>
      <section class="xl-sheet" aria-label="Excel"><div class="xl-table"></div><p class="xl-note" hidden>${esc(T('xl.unsure'))}</p></section>
    </div>`;
  document.body.appendChild(d); d.showModal();
  const $ = s => d.querySelector(s), paper = $('.xl-paper'), layer = $('.xl-lines'), rulerBox = $('.xl-ruler');
  let at = 0, sel = -1, past = [], dirty = false, pdf = null, drawing = 0, drawn = 0, frame = 0;
  const page = () => data.pages[at], group = () => groupOf(data, page());

  // every change can be undone, also a change of mode
  const remember = () => { past.push({ mode: data.mode, groups: data.groups.map(g => ({ pages: g.pages, xs: g.xs.map(b => ({ ...b })) })), force: new Map(data.force) }); if (past.length > 100) past.shift(); dirty = true; };
  const undo = () => {
    const s = past.pop(); if (!s) return;
    if (s.mode !== data.mode) { for (const p of data.pages) cutPage(p.lines, s.mode); data.mode = s.mode; }
    data.groups = s.groups; data.force = s.force; dirty = true; sel = -1; refresh();
  };

  // ----- the sheet -----
  function sheet() {
    const g = group(); measure(g);
    const rows = rowsOf(page(), g, data), lang = document.documentElement.lang || 'en'; let unsure = false;
    const cell = c => {
      if (!c) return '<td></td>';
      const n = toNumber(c.s, data.style), num = typeof n === 'number', k = num ? decimals(c.s, n) : null;
      if (!c.sure) unsure = true;
      return `<td class="${num ? 'num' : ''}${c.sure ? '' : ' unsure'}" title="${esc(c.s)}">${esc(num ? n.toLocaleString(lang, k === null ? { useGrouping: false, maximumFractionDigits: 10 } : { minimumFractionDigits: k, maximumFractionDigits: k }) : c.s)}</td>`;
    };
    $('.xl-table').innerHTML = rows.length ? `<table><thead><tr><th></th>${Array.from({ length: g.xs.length + 1 }, (_, i) => `<th scope="col">${letter(i)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) =>
      `<tr data-r="${i}"><th scope="row"><span>${i + 1}</span>${i ? `<button type="button" class="xl-ico" data-row="up" aria-label="${esc(T('xl.up'))}" title="${esc(T('xl.up'))}">${ICON.up}</button>` : ''}${r.lines.length > 1 ? `<button type="button" class="xl-ico" data-row="own" aria-label="${esc(T('xl.own'))}" title="${esc(T('xl.own'))}">${ICON.own}</button>` : ''}</th>${r.cells.map(cell).join('')}</tr>`).join('')}</tbody></table>` : `<p class="xl-none">${esc(T('xl.empty'))}</p>`;
    $('.xl-table').rows = rows; $('.xl-note').hidden = !unsure; $('.xl-mark').hidden = true;
  }
  const sheetSoon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; sheet(); }); };
  $('.xl-table').addEventListener('click', e => {
    const b = e.target.closest('[data-row]'); if (!b) return;
    const i = +b.closest('tr').dataset.r, r = $('.xl-table').rows[i]; remember();
    if (b.dataset.row === 'up') data.force.set(r.lines[0], 'up'); else r.lines.slice(1).forEach(l => data.force.set(l, 'own'));
    buttons(); sheet();
    const next = d.querySelector(`tr[data-r="${b.dataset.row === 'up' ? i - 1 : i}"] [data-row]`); if (next) next.focus({ preventScroll: true });
  });
  // pointing at a row shows where on the page it comes from
  $('.xl-table').addEventListener('pointerover', e => {
    const tr = e.target.closest('tr[data-r]'), m = $('.xl-mark'); m.hidden = !tr; if (!tr) return;
    const ls = $('.xl-table').rows[+tr.dataset.r].lines, p = page(), y1 = Math.min(...ls.map(l => l.y - l.h)), y2 = Math.max(...ls.map(l => l.y + l.h * .3));
    m.style.top = y1 / p.h * 100 + '%'; m.style.height = (y2 - y1) / p.h * 100 + '%';
  });
  $('.xl-table').addEventListener('pointerleave', () => { $('.xl-mark').hidden = true; });

  // ----- the lines -----
  const pct = x => x / page().w * 100 + '%';
  function place() {
    const g = group(), w = page().w, xs = g.xs.map(b => b.x);
    [...layer.children].forEach((el, i) => { el.style.left = pct(xs[i]); el.setAttribute('aria-valuenow', Math.round(xs[i])); el.classList.toggle('sel', i === sel); });
    [...rulerBox.children].forEach((el, i) => { const a = i ? xs[i - 1] : 0, b = i < xs.length ? xs[i] : w; el.style.left = pct(a); el.style.width = pct(b - a); });
  }
  function lines() {
    const g = group();
    layer.innerHTML = g.xs.map((b, i) => `<div class="xl-line" role="slider" tabindex="0" data-i="${i}" aria-valuemin="0" aria-valuemax="${Math.round(page().w)}" aria-label="${esc(T('xl.line', { a: letter(i), b: letter(i + 1) }))}"><button type="button" class="xl-del" tabindex="-1" aria-label="${esc(T('xl.del'))}" title="${esc(T('xl.del'))}">${ICON.x}</button></div>`).join('');
    rulerBox.innerHTML = Array.from({ length: g.xs.length + 1 }, (_, i) => `<span>${letter(i)}</span>`).join('');
    place();
  }
  const pointAt = e => { const r = paper.getBoundingClientRect(); return (e.clientX - r.left) / r.width * page().w; };
  const moveTo = (i, x) => { const xs = group().xs, lo = i ? xs[i - 1].x + 5 : 3, hi = i + 1 < xs.length ? xs[i + 1].x - 5 : page().w - 3; xs[i] = { x: Math.min(hi, Math.max(lo, x)), own: true }; place(); sheetSoon(); };
  const remove = i => { remember(); group().xs.splice(i, 1); sel = -1; lines(); buttons(); sheet(); const l = layer.children[Math.min(i, layer.children.length - 1)]; if (l) l.focus({ preventScroll: true }); };
  function add(x) {
    const xs = group().xs; if (x < 3 || x > page().w - 3 || xs.some(b => Math.abs(b.x - x) < 5)) return;
    remember(); sel = columnAt(group(), x); xs.splice(sel, 0, { x, own: true }); lines(); buttons(); sheet();
    layer.children[sel].focus({ preventScroll: true });
  }
  layer.addEventListener('focusin', e => { const l = e.target.closest('.xl-line'); if (l) { sel = +l.dataset.i; place(); } });
  layer.addEventListener('pointerdown', e => {
    const l = e.target.closest('.xl-line'); if (!l || e.target.closest('.xl-del') || e.button) return;
    const i = +l.dataset.i, off = group().xs[i].x - pointAt(e), x0 = e.clientX; let moved = false;
    l.setPointerCapture(e.pointerId); l.focus({ preventScroll: true }); e.preventDefault();
    const move = ev => { if (!moved) { if (Math.abs(ev.clientX - x0) < 2) return; moved = true; remember(); buttons(); l.classList.add('drag'); } moveTo(i, pointAt(ev) + off); };
    const end = () => { l.removeEventListener('pointermove', move); l.classList.remove('drag'); if (moved) sheet(); };
    l.addEventListener('pointermove', move); l.addEventListener('pointerup', end, { once: true }); l.addEventListener('pointercancel', end, { once: true });
  });
  layer.addEventListener('keydown', e => {
    const l = e.target.closest('.xl-line'); if (!l) return; const i = +l.dataset.i, step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); if (!e.repeat) { remember(); buttons(); } moveTo(i, group().xs[i].x + (e.key === 'ArrowLeft' ? -step : step)); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(i); }
  });
  paper.addEventListener('click', e => { const x = e.target.closest('.xl-del'); if (x) remove(+x.parentNode.dataset.i); else if (!e.target.closest('.xl-line')) add(pointAt(e)); });
  paper.addEventListener('pointermove', e => { const g = $('.xl-ghost'), on = e.pointerType === 'mouse' && !e.buttons && !e.target.closest('.xl-line'); g.hidden = !on; if (on) g.style.left = pct(pointAt(e)); });
  paper.addEventListener('pointerleave', () => { $('.xl-ghost').hidden = true; });

  // ----- the page -----
  async function paint() {
    const mine = ++drawing; drawn = paper.clientWidth;
    const p = page(), pg = await pdf.getPage(p.n), k = Math.min(window.devicePixelRatio || 1, 2) * paper.clientWidth / p.w, vp = pg.getViewport({ scale: k });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const ctx = c.getContext('2d'), cos = Math.cos(p.turn), sin = Math.sin(p.turn), cx = vp.width / 2, cy = vp.height / 2;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: ctx, viewport: vp, transform: p.turn ? [cos, -sin, sin, cos, cx - cos * cx - sin * cy, cy + sin * cx - cos * cy] : null }).promise;
    if (mine !== drawing || !d.open) return;
    const old = paper.querySelector('canvas'); if (old) old.remove(); paper.prepend(c);
  }
  function buttons() {
    const g = group(), all = data.pages.length, on = g.pages.length;
    $('[data-a="undo"]').disabled = !past.length; $('[data-a="prev"]').disabled = !at; $('[data-a="next"]').disabled = at >= all - 1;
    $('.xl-turn').hidden = all < 2; $('#xlPage').textContent = T('xl.page', { n: at + 1, total: all });
    d.querySelectorAll('[name="xlMode"]').forEach(r => { r.checked = r.value === data.mode; });
    const range = on > 1 ? `${g.pages[0].n}–${g.pages[on - 1].n}` : g.pages[0].n;
    $('.xl-for').innerHTML = all > 1 ? esc(on === all ? T('xl.forAll') : T('xl.for', { n: range })) + (data.groups.length > 1 ? ` <button type="button" class="xl-link" data-a="all">${esc(T('xl.all'))}</button>` : '') : '';
  }
  function refresh() { paper.style.aspectRatio = `${page().w} / ${page().h}`; lines(); buttons(); sheet(); }
  function turn(by) { at = Math.min(data.pages.length - 1, Math.max(0, at + by)); sel = -1; $('.xl-scroll').scrollTop = 0; $('.xl-table').scrollTop = 0; const old = paper.querySelector('canvas'); if (old) old.remove(); refresh(); paint().catch(() => {}); }
  // the same lines on every page: one group, cut as this one
  const everywhere = () => { remember(); data.groups = [{ pages: data.pages, xs: group().xs.map(b => ({ ...b })) }]; refresh(); };
  // a new line in the middle of the widest column, for those who can't point at the page
  const addWide = () => { const xs = [0, ...group().xs.map(b => b.x), page().w]; let i = 1; for (let k = 1; k < xs.length; k++) if (xs[k] - xs[k - 1] > xs[i] - xs[i - 1]) i = k; add((xs[i] + xs[i - 1]) / 2); };
  d.addEventListener('change', e => { if (e.target.name === 'xlMode') { remember(); layOut(data, e.target.value); sel = -1; refresh(); } });
  d.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
    if (a === 'undo') undo(); else if (a === 'prev') turn(-1); else if (a === 'next') turn(1); else if (a === 'all') everywhere(); else if (a === 'add') addWide();
    else if (a === 'close') d.close();
    else if (a === 'save') { b.disabled = true; dirty = false; try { if (await save(build(data))) d.close(); } finally { b.disabled = false; } }
  });
  d.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); } });
  const resize = new ResizeObserver(() => { clearTimeout(resize.t); resize.t = setTimeout(() => { if (pdf && d.open && Math.abs(paper.clientWidth - drawn) > 1) paint().catch(() => {}); }, 150); });
  d.addEventListener('close', () => { resize.disconnect(); if (dirty) changed(build(data)); if (pdf) pdf.loadingTask.destroy(); d.remove(); });
  refresh();
  try { pdf = await app().pdfjsDoc(file); await paint(); resize.observe(paper); } catch (e) { console.warn('The page picture is missing', e); }
}

window.LVExcel = { convert, open };
})();
