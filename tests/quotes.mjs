// Quotes, order confirmations and invoices the way suppliers lay them out, each with its arithmetic kept beside it.
// A test puts a percentage on the prices with LunaVerta and then asks this file what every number on the page
// must be afterwards. The sums here are worked out on their own, in whole øre, and share no code with the site.
//
//   const q = await quote(spec);            // { pdf, rows }  rows: what is printed, row by row
//   const want = await quote(spec, plan);   // the same document after the plan: { pct, basis: 'markup' | 'dg', each: [pct per line], asLine }
//
// A spec says which lines there are and how the supplier has set the page up (see FAMILIES at the bottom).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

// ---------- whole-øre arithmetic ----------
const half = (num, den) => { // num / den, halves away from zero, in whole numbers
  const neg = (num < 0n) !== (den < 0n), n = num < 0n ? -num : num, d = den < 0n ? -den : den, q = (2n * n + d) / (2n * d);
  return neg ? -q : q;
};
const B = v => BigInt(Math.round(v));
// a unit price (øre) with a percentage on it: plain markup (cost × 1.08) or contribution margin (cost ÷ 0.92)
function priced(unit, pct, basis) {
  const p = B(pct * 100); // hundredths of a per cent
  if (!pct) return unit;
  if (basis === 'dg' && pct > 0) return pct < 100 ? Number(half(BigInt(unit) * 10000n, 10000n - p)) : unit;
  return Number(half(BigInt(unit) * (10000n + p), 10000n));
}
// what a percentage adds to an amount: pct % of it, or with contribution margin pct ÷ (100 − pct) of it
const added = (amt, pct, basis) => { const p = B(pct * 100); return Number(basis === 'dg' && pct > 0 ? half(BigInt(amt) * p, 10000n - p) : half(BigInt(amt) * p, 10000n)); };
// quantity (thousandths) × unit price (øre) × (1 − discount) ÷ per
const amount = (qty, unit, disc = 0, per = 1) => Number(half(B(qty * 1000) * BigInt(unit) * (10000n - B(disc * 100)), 1000n * 10000n * BigInt(per)));
const share = (base, pct) => Number(half(BigInt(base) * B(pct * 100), 10000n)); // pct % of an amount
const within = (gross, pct) => Number(half(BigInt(gross) * B(pct * 100), 10000n + B(pct * 100))); // the VAT inside an amount that includes it

// ---------- how numbers are written ----------
function money(ore, f) {
  const neg = ore < 0, a = Math.abs(ore), whole = String(Math.floor(a / 100)), part = String(a % 100).padStart(2, '0');
  const dec = f.dec === '.' ? '.' : ',', th = f.th === undefined ? (dec === ',' ? '.' : ',') : f.th;
  const int = th ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, th) : whole;
  const s = int + dec + part;
  return neg ? (f.negAfter ? s + '-' : '-' + s) : s;
}
const count = (q, f) => String(q).replace('.', f.dec === '.' ? '.' : ',');
const pctText = (p, f, style = 'plain') => style === 'two' ? money(Math.round(p * 100), { ...f, th: '' }) + ' %' : style === 'twoTight' ? money(Math.round(p * 100), { ...f, th: '' }) + '%' : style === 'tight' ? count(p, f) + '%' : count(p, f) + ' %';

// ---------- the model: every amount of the document ----------
export function work(spec, plan) {
  const basis = (plan && plan.basis) || 'markup', asLine = !!(plan && plan.asLine);
  const lines = spec.lines.map((l, i) => {
    const pct = l.fee || !plan ? 0 : plan.each && plan.each[i] != null ? plan.each[i] : plan.pct || 0;
    const unit = asLine ? l.unit : priced(l.unit, pct, basis);
    // with a net price printed beside the list price, a reader checks quantity × net price: so that is the amount
    const net = l.showNet ? Number(half(BigInt(unit) * (10000n - B((l.disc || 0) * 100)), 10000n)) : null;
    // rows under the line: the amount before the discount, the discount, and the net amount the line ends on
    const gross = l.discRow ? amount(l.qty, unit, 0, l.per || 1) : null, off = l.discRow ? -share(gross, l.discRow) : 0;
    const amt = l.discRow ? gross + off : net != null ? amount(l.qty, net, 0, l.per || 1) : amount(l.qty, unit, l.disc || 0, l.per || 1);
    // "as its own line": the prices stay, and one line carries what the percentage adds
    const extra = asLine && pct ? added(amt, pct, basis) : 0;
    const lineVat = spec.vat && spec.vat.perLine ? share(amt, spec.vat.rate) : 0; // VAT worked out on each line
    return { ...l, unit, amt, net, gross, off, extra, lineVat };
  });
  const add = lines.reduce((s, l) => s + l.extra, 0);
  const L = lines.reduce((s, l) => s + l.amt, 0) + add;
  const disc = spec.discount ? -share(L, spec.discount.pct) : 0;
  const fees = (spec.fees || []).map(x => ({ ...x }));
  const base = L + disc + fees.filter(x => !x.afterTotal).reduce((s, x) => s + x.amount, 0);
  const v = spec.vat || { mode: 'none' };
  const free = lines.filter(l => l.vatFree).reduce((s, l) => s + l.amt + l.extra, 0); // lines that carry no VAT (with their share of the extra line)
  const vatBase = v.mode === 'excl' ? base - free - fees.filter(x => x.noVat && !x.afterTotal).reduce((s, x) => s + x.amount, 0) : base;
  const vat = v.perLine ? lines.reduce((s, l) => s + l.lineVat, 0) : v.mode === 'excl' ? share(vatBase, v.rate) + (plan ? 0 : v.off || 0) : v.mode === 'incl' ? within(base, v.rate) : 0;
  const total = v.mode === 'excl' ? base + vat : base;
  let due = total + fees.filter(x => x.afterTotal).reduce((s, x) => s + x.amount, 0), round = 0;
  if (spec.rounding) { const step = spec.rounding; const r = Number(half(BigInt(due), BigInt(step))) * step; round = r - due; due = r; }
  return { lines, add, L, disc, fees, base, free, vatBase, vat, total, round, due };
}

// ---------- the page ----------
// Returns the PDF and, for every printed row that holds numbers, the numbers in reading order.
export async function quote(spec, plan) {
  const f = { dec: spec.dec || ',', th: spec.th, negAfter: spec.negAfter }, m = work(spec, plan), cur = spec.cur === undefined ? '' : spec.cur, pre = spec.pre || '';
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, left = 50, right = 545, size = spec.size || 9.5, lead = spec.lead || 17;
  const rows = [];
  let page, y, pageNo = 0;
  const put = (text, x, o = {}) => { const fnt = o.bold ? bold : font, w = fnt.widthOfTextAtSize(text, o.size || size); page.drawText(text, { x: o.right ? x - w : x, y, size: o.size || size, font: fnt, color: o.white ? rgb(1, 1, 1) : rgb(.08, .09, .17) }); };
  const note = nums => { if (nums.length) rows.push({ page: pageNo, y: Math.round(y * 10) / 10, nums }); };
  const cols = spec.cols || ['no', 'desc', 'qty', 'unit', 'price', 'amount'];
  // where each column sits: text columns from the left, number columns by their right edge
  const X = { no: left, desc: cols.includes('no') ? 118 : left, qty: 335, unit: 345, price: 432, disc: 478, net: 478, vatpct: 478, amount: right };
  if (cols.includes('disc') && cols.includes('net')) { X.price = 400; X.disc = 440; X.net = 490; }
  if (cols.includes('incl')) Object.assign(X, { qty: 300, unit: 306, price: 362, vatpct: 392, amount: 448, vatamt: 492 }); // a wide table: amount, VAT and amount with VAT
  const HEAD = spec.head || { no: 'Varenr.', desc: 'Beskrivelse', qty: 'Antal', unit: 'Enhed', price: 'Pris', disc: 'Rabat', net: 'Nettopris', vatpct: 'Moms %', vatamt: 'Moms', incl: 'Inkl. moms', amount: 'Beløb' };
  const rightCol = c => ['qty', 'price', 'disc', 'net', 'vatpct', 'vatamt', 'incl', 'amount'].includes(c);
  const head = () => { for (const c of cols) put(HEAD[c], c === 'incl' ? right : X[c], { bold: true, right: rightCol(c) }); y -= lead; };
  const newPage = first => {
    page = doc.addPage([W, H]); pageNo++; y = H - 60;
    put(spec.supplier || 'Nordlys Materialer A/S', left, { bold: true, size: 16 }); put(spec.title || 'TILBUD', right, { bold: true, size: 13, right: true }); y -= 26;
    if (first) {
      for (const t of spec.address || ['Eksempel Byg & Montage ApS', 'Att.: Martin Eksempel', 'Demovej 12, 8000 Aarhus C', 'CVR 12345678 · Tlf. 86 12 34 56']) { put(t, left); y -= 13; }
      y += 39; for (const t of spec.meta || ['Dato: 30.10.2026', 'Tilbudsnr.: 2026-1042', 'Kundenr.: 104220', 'Side 1 af 1']) { put(t, 380); y -= 13; }
      y -= 26;
    } else y -= 14;
    head();
  };
  newPage(true);
  const perPage = spec.perPage || 99;
  let carried = 0;
  m.lines.forEach((l, i) => {
    if (i && i % perPage === 0) { // a full page: the sum so far is carried over to the next one
      y -= 6; put(spec.carryOut || 'Transport', X.price, { right: true }); put(money(carried, f), right, { right: true }); note([money(carried, f)]);
      newPage(false);
      put(spec.carryIn || 'Overført', X.price, { right: true }); put(money(carried, f), right, { right: true }); note([money(carried, f)]); y -= lead;
    }
    const nums = [];
    for (const c of cols) {
      if (c === 'no') put(l.no || String(101204 + i * 1013), X.no);
      else if (c === 'desc') put(l.desc || 'Vare ' + (i + 1), X.desc);
      else if (c === 'qty') { const t = spec.qty2 ? money(Math.round(l.qty * 100), { ...f, th: '' }) : count(l.qty, f); put(t, X.qty, { right: true }); nums.push(t); }
      else if (c === 'unit') put(l.per > 1 ? 'pr. ' + l.per : l.unitName || 'stk', X.unit);
      else if (c === 'price') { const t = pre + money(l.unit, f) + cur; put(t, X.price, { right: true }); nums.push(money(l.unit, f)); }
      else if (c === 'disc') { if (l.disc) { const t = pctText(l.disc, f, spec.pctStyle === 'two' ? 'two' : 'plain'); put(t, X.disc, { right: true }); nums.push(t.replace(/\s*%/, '')); } }
      else if (c === 'net') { if (l.net != null) { put(money(l.net, f), X.net, { right: true }); nums.push(money(l.net, f)); } }
      else if (c === 'vatamt') { put(money(l.lineVat, f), X.vatamt, { right: true }); nums.push(money(l.lineVat, f)); }
      else if (c === 'incl') { put(money(l.amt + l.lineVat, f), right, { right: true }); nums.push(money(l.amt + l.lineVat, f)); }
      else if (c === 'vatpct') { const t = pctText(spec.vat.rate, f, 'plain'); put(t, X.vatpct, { right: true }); nums.push(t.replace(/\s*%/, '')); }
      else if (c === 'amount') { const a = l.discRow ? l.gross : l.amt, t = pre + money(a, f) + cur; put(t, cols.includes('incl') ? X.amount : right, { right: true }); nums.push(money(a, f)); }
    }
    note(nums); carried += l.amt; y -= lead;
    if (l.discRow) { // "Rabat 20 %  −427,20" and "Netto  1.708,80" under the line
      const p = pctText(l.discRow, f, 'two'); put('Rabat', X.desc + 12); put(p, X.price, { right: true }); put(money(l.off, f), right, { right: true }); note([p.replace(/\s*%/, ''), money(l.off, f)]); y -= lead - 3;
      put('Nettopris', X.desc + 12); put(money(l.amt, f), right, { right: true }); note([money(l.amt, f)]); y -= lead;
    }
    if (l.text) { put(l.text, X.desc, { size: size - 1 }); y -= lead - 3; }
  });
  // "as its own line": one line with what the percentage adds, above the sums
  // (the site puts that line where there is room on the supplier's page, so its place is not part of what is compared:
  // the rows keep the places they have in the original, and the amount of the line is handed back as `add`)
  y -= 14;

  // ----- the sums -----
  const v = spec.vat || { mode: 'none' }, lab = { sub: 'Subtotal', base: 'I alt ekskl. moms', vat: 'Moms', total: 'Total inkl. moms', due: 'At betale', ...(spec.labels || {}) };
  const rate = v.mode === 'none' ? '' : pctText(v.rate, f, v.pctStyle || 'plain');
  const vatLabel = v.label != null ? v.label.replace('{p}', rate) : `${lab.vat} ${rate}`;
  const sums = [];
  if (!spec.noSub) sums.push({ label: lab.sub, vals: [m.L] });
  if (spec.discount) sums.push({ label: (spec.discount.label || 'Rabat {p}').replace('{p}', pctText(spec.discount.pct, f)), vals: [m.disc], pct: /\{p\}/.test(spec.discount.label || 'Rabat {p}') ? count(spec.discount.pct, f) : null });
  for (const x of m.fees.filter(x => !x.afterTotal && !x.late)) sums.push({ label: x.label, vals: [x.amount] });
  if (spec.split) { sums.push({ label: 'Momsfrit beløb', vals: [m.free] }); sums.push({ label: 'Momspligtigt beløb', vals: [m.vatBase] }); }
  if (spec.showBase || (spec.showBase !== false && (m.fees.some(x => !x.afterTotal) || spec.discount) && v.mode === 'excl')) sums.push({ label: lab.base, vals: [m.base] });
  if (v.mode === 'excl' && !spec.hideVat) sums.push({ label: vatLabel, vals: v.showBase ? [m.vatBase, m.vat] : [m.vat], vat: true, mid: v.showBase ? (v.mid || 'af') : null });
  for (const x of m.fees.filter(x => x.late)) sums.push({ label: x.label, vals: [x.amount] });
  if (!spec.noTotal) sums.push({ label: lab.total, vals: [m.total], bold: true });
  if (v.mode === 'incl') sums.push({ label: vatLabel, vals: [m.vat], vat: true });
  for (const x of m.fees.filter(x => x.afterTotal)) sums.push({ label: x.label, vals: [x.amount] });
  if (spec.rounding) sums.push({ label: 'Øreafrunding', vals: [m.round] });
  if (spec.rounding || m.fees.some(x => x.afterTotal)) sums.push({ label: lab.due, vals: [m.due], bold: true });
  const pctIn = s => (s.match(/(\d+(?:[.,]\d+)?)\s*%/) || [])[1];
  if (spec.layout === 'across') {
    // a footer across the page: the names in one row and the amounts in the row under them
    const n = sums.length, w = (right - left) / n;
    y -= 4; sums.forEach((s, i) => put(s.label, left + w * (i + 1), { bold: true, right: true, size: size - 1 })); y -= lead - 2;
    const nums = [];
    sums.forEach((s, i) => { const t = money(s.vals.at(-1), f); put(t, left + w * (i + 1), { right: true, bold: s.bold }); nums.push(t); });
    note(nums); y -= lead;
  } else {
    const lx = spec.sumsLeft ? left : 330;
    for (const s of sums) {
      const nums = [], p = pctIn(s.label);
      if (p) nums.push(p);
      put(s.label, lx, { bold: s.bold });
      if (s.mid) { const t = money(s.vals[0], f); put(s.mid + ' ' + t, lx + font.widthOfTextAtSize(s.label + '  ', size)); nums.push(t); }
      const t = pre + money(s.vals.at(-1), f) + cur; put(t, right, { right: true, bold: s.bold }); nums.push(money(s.vals.at(-1), f));
      note(nums); y -= lead;
    }
  }
  if (spec.vatTable) {
    // the VAT set out once more in a table of its own under the sums, as Business Central and others print it:
    // per cent, amount of the lines, what the VAT is worked out on, the VAT, the amount with VAT; and the same in an "I alt" row
    y -= 14; const cx = [left, 170, 270, 370, 460, right], names = ['Moms-id', 'Moms %', 'Linjebeløb', 'Momsgrundlag', 'Momsbeløb', 'Beløb inkl. moms'];
    names.forEach((n, i) => put(n, cx[i], { bold: true, right: i > 0, size: size - 1 })); y -= lead - 2;
    for (const first of ['MOMS25', 'I alt']) {
      put(first, left); if (first !== 'I alt') put(count(v.rate, f), cx[1], { right: true });
      const vals = [m.base, m.vatBase, m.vat, m.total].map(x => money(x, f)); vals.forEach((t, i) => put(t, cx[i + 2], { right: true }));
      note(vals); y -= lead - 2;
    }
  }
  y -= 20;
  for (const t of spec.foot || ['Betalingsbetingelser: netto 14 dage. Ved for sen betaling tilskrives rente 1,5 % pr. måned.', 'Bank: reg. 1234 konto 5678901234 · Tilbuddet gælder til 15.11.2026.']) { put(t, left, { size: size - 1 }); y -= 12; }
  return { pdf: Buffer.from(await doc.save()), rows, model: m, add: m.add ? money(m.add, f) : '' };
}

// ---------- reading a saved PDF back: the numbers on each row ----------
export async function printed(buf) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const d = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise, out = [];
  for (let n = 1; n <= d.numPages; n++) {
    const items = (await (await d.getPage(n)).getTextContent()).items.filter(i => i.str && i.str.trim());
    const rows = [];
    for (const i of items) { const y = i.transform[5]; let r = rows.find(r => Math.abs(r.y - y) < 2.5); if (!r) rows.push(r = { y, items: [] }); r.items.push(i); }
    for (const r of rows) out.push({ page: n, y: r.y, text: r.items.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(' ').replace(/\s+/g, ' ') });
  }
  return out;
}
// Is every number that should be on a row there, in order, as a number of its own (not part of a longer one)?
export function compare(want, got) {
  const bad = [];
  for (const w of want.rows) {
    const row = got.filter(g => g.page === w.page && Math.abs(g.y - w.y) < 3).map(g => g.text).join(' ');
    let at = 0, ok = true;
    for (const n of w.nums) {
      const re = new RegExp('(?<![\\d.,\\u00a0])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\d]|[.,]\\d)', 'g'); re.lastIndex = at;
      const hit = re.exec(row);
      if (!hit) { ok = false; break; }
      at = hit.index + hit[0].length;
    }
    if (!ok) bad.push(`page ${w.page}: wanted ${w.nums.join(' | ')}   got "${row}"`);
  }
  return bad;
}

// ---------- one document through the site ----------
// Opens the quote in the PDF editor that `page` shows, puts the plan's percentage on the prices, saves, and
// returns what is wrong in the saved PDF (nothing, if every number is what it must be). plan.each: a % per line.
export async function checkQuote(page, spec, plan) {
  const { readFile } = await import('node:fs/promises');
  const orig = await quote(spec), want = await quote(spec, plan);
  await page.setInputFiles('#fileInput', { name: 'quote.pdf', mimeType: 'application/pdf', buffer: orig.pdf });
  await page.waitForSelector('#edMarkup', { timeout: 30000 }); await page.click('#edMarkup');
  await page.waitForSelector('.mk-review #mkRvYes', { timeout: 30000 });
  const read = (await page.innerText('.mk-rv-sum')).replace(/\s+/g, ' '); await page.click('#mkRvYes');
  await page.waitForSelector('.mk-dialog #mkAll');
  await page.check(`.mk-dialog input[name="mkBasis"][value="${plan.basis || 'markup'}"]`); if (plan.asLine) await page.check('.mk-dialog input[name="mkMode"][value="line"]');
  await page.fill('#mkAll', String(plan.pct || 0).replace('.', ',')); await page.click('#mkAllGo');
  if (plan.each) {
    const n = await page.locator('.mk-dialog [data-i]').count();
    if (n !== plan.each.length) return { bad: [`the window lists ${n} lines, the quote has ${plan.each.length}`], read, warn: '' };
    for (const [i, p] of plan.each.entries()) await page.fill(`.mk-dialog [data-i="${i}"]`, String(p).replace('.', ','));
  }
  const warn = await page.evaluate(() => { const w = document.querySelector('#mkWarn'); return w.hidden ? '' : w.textContent; });
  await page.click('.mk-dialog button[value="ok"]'); await page.waitForSelector('.mk-dialog', { state: 'detached' });
  await page.waitForTimeout(250);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#edSave')]);
  const buf = await readFile(await dl.path()), got = await printed(buf), before = await printed(orig.pdf);
  const bad = compare(want, got), at = (list, r) => list.filter(g => g.page === r.page && Math.abs(g.y - r.y) < 3).map(g => g.text).join(' ');
  // "as its own line": one new line with what the percentage adds
  if (plan.asLine && want.add && !got.some(g => /till[æa]g|surcharge|zuschlag|markup/i.test(g.text) && g.text.includes(want.add))) bad.push(`no line with the added ${want.add}`);
  // every row that holds no amount of the quote must be as it was, and so must the words and other numbers of the rows that do
  for (const r of before) if (!want.rows.some(w => w.page === r.page && Math.abs(w.y - r.y) < 3)) { const now = at(got, r); if (now !== r.text && !(plan.asLine && now.startsWith(r.text))) bad.push(`changed though it should not be: "${r.text}" → "${now}"`); }
  const strip = (text, nums) => { let t = text, from = 0; for (const n of nums) { const i = t.indexOf(n, from); if (i < 0) return null; t = t.slice(0, i) + '#' + t.slice(i + n.length); from = i + 1; } return t.replace(/\s+/g, ' '); };
  if (!plan.asLine) for (const [i, w] of want.rows.entries()) { const o = orig.rows[i], a = strip(at(before, o), o.nums), z = strip(at(got, w), w.nums); if (a !== null && z !== null && a !== z) bad.push(`words or other numbers changed: "${a}" → "${z}"`); }
  if (warn) bad.push('a warning though the document can be read: ' + warn);
  return { bad, read, warn, pdf: buf, orig: orig.pdf };
}

// ---------- the layouts ----------
const L4 = [
  { desc: 'Konstruktionslægte 45 x 95 mm', qty: 24, unit: 8900 }, { desc: 'OSB/3 plade 12 mm', qty: 10, unit: 18950 },
  { desc: 'Montageskruer 5 x 80 mm', qty: 4, unit: 16900, unitName: 'pk' }, { desc: 'Isolering 95 mm', qty: 8, unit: 34900, unitName: 'pk' }
];
const BIG = [
  { desc: 'Tagsten, sort engoberet', qty: 1450, unit: 1295 }, { desc: 'Rygningssten', qty: 38, unit: 8450 }, { desc: 'Undertag 1,5 x 50 m', qty: 6, unit: 129500, unitName: 'rl' },
  { desc: 'Taglægte T1 38 x 73 mm', qty: 412.5, unit: 1175, unitName: 'm' }, { desc: 'Skruer 4,5 x 60 mm', qty: 2400, unit: 18900, per: 1000 }
];
export const FAMILIES = {
  // the plain quote: subtotal, VAT with its rate, total
  plain: { lines: L4, vat: { mode: 'excl', rate: 25 }, cur: ' kr.' },
  // freight and a fee between the lines' sum and the VAT, which is worked out on all of it
  fees: { lines: L4, fees: [{ label: 'Fragt', amount: 45000 }, { label: 'Miljøgebyr', amount: 2500 }], vat: { mode: 'excl', rate: 25, pctStyle: 'two' }, labels: { sub: 'Varebeløb', base: 'Momsgrundlag', total: 'Total DKK' } },
  // amounts without a full stop between the thousands, as many ERP systems print them
  noDots: { lines: BIG, th: '', fees: [{ label: 'Fragt', amount: 89500 }], vat: { mode: 'excl', rate: 25 }, labels: { sub: 'Varer i alt', base: 'Netto', vat: 'Moms', total: 'I alt' } },
  // a space between the thousands
  spaces: { lines: BIG, th: ' ', vat: { mode: 'excl', rate: 25 }, labels: { sub: 'Sum ekskl. moms', total: 'Sum inkl. moms' } },
  // the sums in a footer across the page: names in one row, amounts under them
  across: { lines: BIG, layout: 'across', fees: [{ label: 'Fragt', amount: 65000 }, { label: 'Gebyr', amount: 4900 }], vat: { mode: 'excl', rate: 25, label: 'Moms {p}' }, labels: { sub: 'Varebeløb', base: 'Momsgrl.', total: 'Total DKK' } },
  // the VAT row names what it is worked out on: "25 % moms af 12.820,00"
  vatOf: { lines: L4, fees: [{ label: 'Levering', amount: 39500 }], showBase: false, vat: { mode: 'excl', rate: 25, label: '{p} moms', showBase: true }, labels: { sub: 'Varer', total: 'At betale DKK' } },
  // "Momsbeløb" in one word, and no rate written anywhere
  vatWord: { lines: L4, vat: { mode: 'excl', rate: 25, label: 'Momsbeløb' }, labels: { sub: 'Nettobeløb', total: 'Fakturabeløb' } },
  // the names of the sums start at the left margin
  sumsLeft: { lines: L4, sumsLeft: true, vat: { mode: 'excl', rate: 25, label: '{p} moms' }, labels: { sub: 'I alt ekskl. moms', total: 'I alt inkl. moms' } },
  // a discount in per cent on each line, and the net price beside it
  lineDisc: { lines: L4.map((l, i) => ({ ...l, disc: [20, 0, 12.5, 35][i], showNet: true })), cols: ['no', 'desc', 'qty', 'unit', 'price', 'disc', 'net', 'amount'], vat: { mode: 'excl', rate: 25 } },
  // prices per 100 and per 1000, and a quantity with decimals
  per: { lines: BIG, vat: { mode: 'excl', rate: 25 } },
  // a discount on the whole order, in per cent
  orderDisc: { lines: L4, discount: { pct: 5 }, fees: [{ label: 'Fragt', amount: 35000 }], vat: { mode: 'excl', rate: 25 }, labels: { base: 'Netto' } },
  // a German supplier, read on the Danish site: 19 % and other words
  german: { lines: L4, head: { no: 'Art.-Nr.', desc: 'Bezeichnung', qty: 'Menge', unit: 'Einheit', price: 'Preis', amount: 'Betrag' }, title: 'ANGEBOT', fees: [{ label: 'Fracht', amount: 12000 }], vat: { mode: 'excl', rate: 19, label: 'MwSt. {p}' }, labels: { sub: 'Zwischensumme', base: 'Nettobetrag', total: 'Gesamtbetrag' }, foot: ['Zahlbar innerhalb von 30 Tagen netto.'] },
  // English number format and 20 % VAT
  english: { lines: L4, dec: '.', head: { no: 'Item', desc: 'Description', qty: 'Qty', unit: 'Unit', price: 'Price', amount: 'Amount' }, title: 'QUOTE', vat: { mode: 'excl', rate: 20, label: 'VAT {p}', pctStyle: 'tight' }, labels: { sub: 'Subtotal', total: 'Total' }, foot: ['Payment within 30 days.'] },
  // prices that include VAT: "heraf moms" under the total
  inclusive: { lines: L4, noSub: true, vat: { mode: 'incl', rate: 25, label: 'Heraf moms {p}' }, labels: { total: 'I alt inkl. moms' } },
  // no VAT on the page at all
  noVat: { lines: L4, vat: { mode: 'none' }, labels: { sub: 'Subtotal', total: 'Total ekskl. moms' }, noSub: true },
  // a long order over two pages, with the sum carried over
  twoPages: { lines: [...BIG, ...L4, ...BIG.map(l => ({ ...l, desc: l.desc + ' (2)' })), ...L4.map(l => ({ ...l, desc: l.desc + ' (2)' }))], perPage: 11, lead: 30, fees: [{ label: 'Fragt', amount: 125000 }], vat: { mode: 'excl', rate: 25 } },
  // rounded to whole kroner at the end
  rounded: { lines: L4, vat: { mode: 'excl', rate: 25 }, rounding: 100, labels: { total: 'Total', due: 'At betale' } },
  // a payment on account under the total
  prepaid: { lines: L4, fees: [{ label: 'Forudbetalt', amount: -200000, afterTotal: true }], vat: { mode: 'excl', rate: 25 }, labels: { due: 'Rest at betale' } },
  // only VAT and total: no line with the sum before VAT
  noSub: { lines: L4, noSub: true, vat: { mode: 'excl', rate: 25 }, labels: { total: 'Total' } },
  // a VAT percentage on every line as well
  vatCol: { lines: L4, cols: ['no', 'desc', 'qty', 'price', 'vatpct', 'amount'], vat: { mode: 'excl', rate: 25, label: 'Moms' }, labels: { sub: 'Beløb ekskl. moms', total: 'Beløb inkl. moms' } },
  // sizes with two decimals in the descriptions: they are not prices
  measures: { lines: [{ desc: 'Gipsplade 12,50 x 900,00 mm', qty: 40, unit: 6450 }, { desc: 'Fugemasse 0,31 l grå', qty: 12, unit: 4995 }, { desc: 'Tagpap 1,00 x 10,00 m', qty: 6, unit: 38900, unitName: 'rl' }, { desc: 'Stålrør 48,30 mm', qty: 18.5, unit: 11275, unitName: 'm' }], vat: { mode: 'excl', rate: 25 } },
  // quantities printed with two decimals, like the prices: the names over the columns tell them apart
  qty2: { lines: L4, qty2: true, vat: { mode: 'excl', rate: 25 } },
  // the same with column names that say nothing: the quantity is the one to the left
  qty2Plain: { lines: L4, qty2: true, head: { no: 'Nr.', desc: 'Tekst', qty: 'A', unit: 'E', price: 'B', amount: 'C' }, vat: { mode: 'excl', rate: 25 } },
  // freight without VAT: the VAT is worked out on the goods alone
  feeNoVat: { lines: L4, fees: [{ label: 'Fragt (momsfri)', amount: 52500, noVat: true }], vat: { mode: 'excl', rate: 25 }, showBase: false, labels: { sub: 'Varer', total: 'I alt' } },
  // freight that stands under the VAT but is part of what the VAT is worked out on
  feeLate: { lines: L4, fees: [{ label: 'Fragt', amount: 48000, late: true }], vat: { mode: 'excl', rate: 25 }, showBase: false },
  // some lines carry no VAT; the two parts are named under the lines
  vatFree: { lines: L4.map((l, i) => ({ ...l, vatFree: i === 2 })), split: true, noSub: true, vat: { mode: 'excl', rate: 25, label: 'Moms {p}' }, labels: { total: 'Total DKK' } },
  // the discount of a line on rows of its own under it
  discRows: { lines: L4.map((l, i) => ({ ...l, discRow: [20, 0, 15, 0][i] || undefined })), lead: 16, vat: { mode: 'excl', rate: 25 } },
  // goods taken back: a minus quantity
  returned: { lines: [...L4, { desc: 'Retur: OSB/3 plade 12 mm', qty: -2, unit: 18950 }], vat: { mode: 'excl', rate: 25 } },
  // "kr." in front of every amount
  krFirst: { lines: L4, pre: 'kr. ', vat: { mode: 'excl', rate: 25 } },
  // the VAT set out once more in a table under the sums (Business Central), and "25,00% moms" written tight
  vatSpec: { lines: L4, vatTable: true, vat: { mode: 'excl', rate: 25, label: '{p} moms', pctStyle: 'twoTight' }, labels: { sub: 'Total DKK ekskl. moms', total: 'Total DKK inkl. moms' } },
  // VAT on every line, and the amount with VAT beside it; the VAT under the lines is those added up
  perLineVat: { lines: BIG.slice(0, 4), cols: ['no', 'desc', 'qty', 'unit', 'price', 'vatpct', 'amount', 'vatamt', 'incl'], size: 8.5, vat: { mode: 'excl', rate: 25, perLine: true, label: 'Moms i alt' }, labels: { sub: 'I alt ekskl. moms', total: 'I alt inkl. moms' } },
  // a credit note: everything with a minus
  credit: { lines: L4.map(l => ({ ...l, qty: -l.qty })), title: 'KREDITNOTA', vat: { mode: 'excl', rate: 25 }, labels: { total: 'Til gode' } },
  // the VAT has no name and no rate beside it: it is known by being 25 % of the sum above it
  vatUnnamed: { lines: L4, fees: [{ label: 'Fragt', amount: 30000 }], vat: { mode: 'excl', rate: 25, label: 'Afgift' }, labels: { sub: 'Varer', base: 'Sum', total: 'At betale' } },
  // the supplier's VAT is three øre off its rate
  vatOff: { lines: L4, vat: { mode: 'excl', rate: 25, off: 3 } },
  // a total with VAT, but no VAT amount of its own
  noVatRow: { lines: L4, noSub: false, vat: { mode: 'excl', rate: 25 }, hideVat: true, labels: { sub: 'I alt ekskl. moms', total: 'I alt inkl. 25 % moms' } }
};
// the same layout with other amounts: quantities, prices and fees drawn from a seed
export function vary(spec, seed) {
  let a = seed >>> 0; const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const pick = l => l[Math.floor(rnd() * l.length)];
  // with a net price column beside the amount there is room for six figures, not seven: as on a real page
  const tight = (spec.cols || []).includes('net') || (spec.cols || []).includes('incl');
  const lines = spec.lines.map(l => ({ ...l,
    qty: l.qty < 0 ? -pick([1, 2, 3, 5]) : spec.qty2 || rnd() < .75 ? pick([1, 2, 3, 4, 5, 6, 8, 10, 12, 24, 36, 48, 60, 100, 125, 250, 1200, 2400]) : pick([0.5, 1.5, 2.5, 7.25, 12.5, 37.5, 412.5, 0.125]),
    unit: Math.max(50, Math.round(pick(tight ? [1, 10, 100] : [1, 10, 100, 1000]) * (3 + rnd() * 997))) })).map(l => tight && Math.abs(l.qty) > 250 ? { ...l, qty: 250 } : l);
  const fees = (spec.fees || []).map(x => ({ ...x, amount: Math.sign(x.amount) * Math.round(500 + rnd() * 150000) }));
  return { ...spec, lines, fees, discount: spec.discount ? { ...spec.discount, pct: pick([2, 3, 5, 7.5, 10, 12.5]) } : undefined };
}

