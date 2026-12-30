// LunaVerta "Add % to prices": puts a percentage on the prices of a supplier's quote or order confirmation and
// works the sums out again. It is part of the PDF editor, in a file of its own that is fetched the first time
// the tool is opened: it is a quarter of the editor's code, and most people who correct a PDF never use it.
// It works on the PDF that is open in the editor, whose state and a few functions the editor hands over.
(() => {
'use strict';
const app = () => window.LVApp;
const T = (k, v) => app().T(k, v);
const esc = s => app().esc(s);
let E = null; // the editor's kit: state(), lineRuns, sampleColours, fontStyle, cssName, refreshAfterFind, docKeys, render, nextId
let S = null; // the editor's state for the PDF that is open
const use = kit => { E = kit; S = kit.state(); };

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
    const runs = E.lineRuns(tc.items);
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
    const col = E.sampleColours(c, 1, { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });
    S.edits.push({ key, pageId: P.pg.id, x: r.x, y: r.y, w: r.w, size: r.size, orig: r.str, text, font: E.fontStyle(P.page, r.fontName, P.tc.styles), cssName: E.cssName(P.page, r.fontName), ink: col.ink, bg: col.bg, align: r.align });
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
    E.refreshAfterFind();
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
  const keys = await E.docKeys(), all = mkRulesLoad(), freq = new Map();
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
  d.innerHTML = `<div class="mk-rv-top"><h2>${esc(T('mk.rvTitle'))}</h2><span class="mk-rv-hint" id="mkRvHint"></span></div>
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
    <h2>${esc(T('mk.title'))}${st.mine.length ? ` <span class="mk-mine">${esc(T('mk.mineN', { n: st.mine.length }))}</span>` : ''}</h2>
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
    for (const it of line.items) S.texts.push({ id: E.nextId(), pageId: line.P.pg.id, x: it.x, y: line.y, size: line.size, rot: 0, text: it.text });
    S.dirty = true; n++;
  }
  if (!n) { app().toast(T('mk.nothing')); return; }
  S.editing = false;
  if (S.view !== 'page') { S.view = 'page'; S.current = scan.blocks[0].P.pg.id; }
  E.render();
  app().toast(line ? (res.linePct === null ? T('mk.lineDoneMix') : T('mk.lineDone', { p: String(res.linePct).replace('.', scan.dec) })) : T('mk.done', { n }), true);
}

window.LVPrices = {
  open(kit) { use(kit); return openMarkup(); },
  // a unit price corrected by hand after the percentage went on
  follow(kit, edit) { use(kit); return mkFollow(edit); }
};
})();
