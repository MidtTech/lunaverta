// LunaVerta: reads an e-mail that has been saved as a file, on the device. Two kinds of file:
//   .eml  the message as it was sent (MIME): Apple Mail, Thunderbird, Gmail's "Download message" and many others
//   .msg  Outlook's own file: a compound file of numbered properties
// Both give the same thing: who it is from and to, when, the subject, the text (as HTML and/or plain text)
// and the attached files. page() then writes the mail as plain HTML for the PDF writer in app.js.
// Nothing is uploaded, and nothing the mail points to on the internet is fetched.
(() => {
'use strict';
const app = () => window.LVApp;

// ---------- bytes and text ----------
const latin = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
const toBytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
// Text in the character set the mail names. Without a name: UTF-8 when the bytes are valid UTF-8, otherwise Western European.
function text(bytes, charset) {
  const cs = String(charset || '').trim().replace(/^["']|["']$/g, '').toLowerCase();
  if (cs && !/^(us-)?ascii$/.test(cs)) { try { return new TextDecoder(cs).decode(bytes); } catch (e) { /* a name the browser does not know */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
}
const b64 = s => { s = s.replace(/[^A-Za-z0-9+/]/g, ''); try { return atob(s); } catch (e) { try { return atob(s.slice(0, s.length - s.length % 4)); } catch (x) { return ''; } } };
const qp = s => s.replace(/[ \t]+(\r?\n)/g, '$1').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- .eml: a MIME message ----------
function headers(raw) {
  const h = {};
  for (const line of raw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([!-9;-~]+)[ \t]*:[ \t]?(.*)$/.exec(line); if (!m) continue;
    const k = m[1].toLowerCase(); (h[k] = h[k] || []).push(m[2]);
  }
  return h;
}
// "=?utf-8?B?…?=" and "=?iso-8859-1?Q?…?=" in a header. Words next to each other are joined before they are read,
// because one letter (an æ in UTF-8) can be split between two of them.
function words(v) {
  if (v == null) return '';
  let s = /[\x80-\xff]/.test(v) ? text(toBytes(v)) : v; // 8-bit text straight in a header
  const one = '=\\?[^?\\s]+\\?[bBqQ]\\?[^?\\s]*\\?=';
  s = s.replace(new RegExp(`(${one})\\s+(?=${one})`, 'g'), '$1');
  return s.replace(new RegExp(`(?:${one})+`, 'g'), run => {
    let out = '', buf = '', cs = null;
    const flush = () => { if (buf) out += text(toBytes(buf), cs); buf = ''; };
    for (const m of run.matchAll(/=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g)) {
      const charset = m[1].split('*')[0].toLowerCase(); if (charset !== cs) { flush(); cs = charset; }
      buf += m[2].toLowerCase() === 'b' ? b64(m[3]) : qp(m[3].replace(/_/g, ' '));
    }
    flush(); return out;
  }).replace(/\s+/g, ' ').trim();
}
// "text/html; charset=utf-8; name*0*=utf-8''tilbud%20…": the value and its named parts
function params(v) {
  const out = { value: '', p: {} }; if (!v) return out;
  const parts = v.match(/(?:[^;"]|"(?:[^"\\]|\\.)*")+/g) || [], cont = {};
  out.value = (parts.shift() || '').trim().toLowerCase();
  for (const part of parts) {
    const m = /^\s*([^=\s]+)\s*=\s*([\s\S]*?)\s*$/.exec(part); if (!m) continue;
    let val = m[2]; if (val[0] === '"') val = val.slice(1, val.endsWith('"') && val.length > 1 ? -1 : undefined).replace(/\\(.)/g, '$1');
    const k = /^(.*?)(?:\*(\d+))?(\*)?$/.exec(m[1].toLowerCase());
    if (k[2] !== undefined || k[3]) (cont[k[1]] = cont[k[1]] || []).push([+(k[2] || 0), val, !!k[3]]);
    else out.p[k[1]] = words(val);
  }
  for (const k in cont) { // a long or non-English name sent in numbered pieces
    let cs = '', bin = '';
    cont[k].sort((a, b) => a[0] - b[0]).forEach(([, val, coded], i) => {
      if (coded && i === 0) { const q = /^([^']*)'[^']*'([\s\S]*)$/.exec(val); if (q) { cs = q[1]; val = q[2]; } }
      bin += coded ? val.replace(/%([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))) : val;
    });
    out.p[k] = cs || /[\x80-\xff]/.test(bin) ? text(toBytes(bin), cs) : bin;
  }
  return out;
}
function entity(raw) {
  const cut = /\r?\n\r?\n/.exec(raw), blank = /^\r?\n/.test(raw);
  const head = blank ? '' : cut ? raw.slice(0, cut.index) : raw, body = blank ? raw.replace(/^\r?\n/, '') : cut ? raw.slice(cut.index + cut[0].length) : '';
  const h = headers(head);
  return { h, body, ct: params((h['content-type'] || ['text/plain'])[0]), cd: params((h['content-disposition'] || [''])[0]), enc: ((h['content-transfer-encoding'] || [''])[0] || '').trim().toLowerCase() };
}
const payload = p => (p.enc === 'base64' ? b64(p.body) : p.enc === 'quoted-printable' ? qp(p.body) : p.body);
// "format=flowed" plain text: a line that ends in a space goes on in the next line
const flowed = s => s.split(/\r?\n/).reduce((out, line) => {
  const quote = /^>*/.exec(line)[0], t = line.slice(quote.length).replace(/^ /, ''), last = out[out.length - 1];
  if (last && last.soft && last.quote === quote) { last.t += t; last.soft = / $/.test(t) && t !== '-- '; } else out.push({ quote, t, soft: / $/.test(t) && t !== '-- ' });
  return out;
}, []).map(l => l.quote + (l.quote ? ' ' : '') + l.t).join('\n');
const addresses = v => words(v).replace(/"([^"]*)"/g, '$1').replace(/\s+/g, ' ').trim();
const parseDate = v => { const d = new Date(String(v || '').replace(/\([^)]*\)/g, '').trim()); return isNaN(d) ? null : d; };

function walk(p, mail, depth) {
  const type = p.ct.value || 'text/plain';
  if (type.startsWith('multipart/') && p.ct.p.boundary && depth < 12) {
    const delim = '--' + p.ct.p.boundary, parts = []; let cur = null;
    for (const line of p.body.split(/\r?\n/)) {
      if (line.startsWith(delim) && /^(--)?[ \t]*$/.test(line.slice(delim.length))) {
        if (cur) parts.push(cur.join('\r\n'));
        if (line.slice(delim.length).startsWith('--')) { cur = null; break; }
        cur = []; continue;
      }
      if (cur) cur.push(line);
    }
    if (cur) parts.push(cur.join('\r\n')); // the closing line is missing: the last part still counts
    parts.forEach(raw => walk(entity(raw), mail, depth + 1));
    return;
  }
  const name = p.cd.p.filename || p.ct.p.name || '', cid = ((p.h['content-id'] || [''])[0].match(/<?([^<>\s]+)>?/) || [])[1] || '';
  if (type === 'message/rfc822') { // a forwarded mail, attached whole
    const bin = payload(p), cut = bin.search(/\r?\n\r?\n/), sub = words((headers(cut < 0 ? bin : bin.slice(0, cut)).subject || [''])[0]);
    mail.attachments.push({ name: name || (sub || 'mail') + '.eml', type, bytes: toBytes(bin), cid: '' });
    return;
  }
  if ((type === 'text/plain' || type === 'text/html') && p.cd.value !== 'attachment' && !name) {
    let s = text(toBytes(payload(p)), p.ct.p.charset);
    if (type === 'text/html') { if (mail.html == null) mail.html = s; }
    else { if (/^flowed$/i.test(p.ct.p.format || '')) s = flowed(s); if (mail.text == null) mail.text = s; }
    return;
  }
  if (/^application\/(pkcs7-signature|x-pkcs7-signature|pgp-signature)$/.test(type) || (type === 'text/calendar' && !name)) return; // a digital signature is not a file to read
  mail.attachments.push({ name: name || 'file' + (mail.attachments.length + 1) + ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'application/pdf': '.pdf', 'text/plain': '.txt', 'text/html': '.html' }[type] || ''), type, bytes: toBytes(payload(p)), cid });
}
function readEml(bytes) {
  const p = entity(latin(bytes).replace(/^(?:\xEF\xBB\xBF)?(?:From [^\r\n]*\r?\n)?/, ''));
  const H = k => (p.h[k] || []).join(', ');
  if (!p.h.from && !p.h.subject && !p.h.date && !p.h.to && !p.h['content-type'] && !p.h.received) return null; // not a mail
  const mail = { subject: words(H('subject')), from: addresses(H('from')), to: addresses(H('to')), cc: addresses(H('cc')), bcc: addresses(H('bcc')), date: parseDate(H('date')), dateText: H('date'), html: null, text: null, attachments: [] };
  walk(p, mail, 0);
  return mail;
}

// ---------- .msg: Outlook's file ----------
const CODEPAGE = { 65001: 'utf-8', 20127: 'utf-8', 28591: 'windows-1252', 28592: 'iso-8859-2', 28605: 'iso-8859-15', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 20866: 'koi8-r', 50220: 'iso-2022-jp' };
const codepage = n => CODEPAGE[n] || (n >= 1250 && n <= 1258 ? 'windows-' + n : 'windows-1252');
const utf16 = b => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) { const c = b[i] | (b[i + 1] << 8); if (c) s += String.fromCharCode(c); } return s; };
// Compressed RTF (Outlook's "LZFu"): a 4096-byte window that starts out holding common RTF words
const LZ_START = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';
function unpackRtf(b) {
  if (!b || b.length < 16) return '';
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), size = dv.getUint32(0, true), raw = dv.getUint32(4, true), kind = dv.getUint32(8, true);
  if (kind === 0x414c454d) return latin(b.subarray(16, 16 + raw)); // stored as it is
  if (kind !== 0x75465a4c) return '';
  const win = new Uint8Array(4096), out = new Uint8Array(raw); let w = LZ_START.length, i = 16, n = 0;
  for (let k = 0; k < w; k++) win[k] = LZ_START.charCodeAt(k);
  const end = Math.min(b.length, size + 4), put = c => { if (n < raw) out[n++] = c; win[w] = c; w = (w + 1) & 4095; };
  while (i < end) {
    let flags = b[i++];
    for (let bit = 0; bit < 8 && i < end; bit++, flags >>= 1) {
      if (!(flags & 1)) { put(b[i++]); continue; }
      const ref = (b[i] << 8) | b[i + 1]; i += 2; let at = ref >> 4;
      if (at === w) return latin(out.subarray(0, n)); // the end mark
      for (let len = (ref & 15) + 2; len > 0; len--) { put(win[at]); at = (at + 1) & 4095; }
    }
  }
  return latin(out.subarray(0, n));
}
// Outlook keeps an HTML mail inside RTF: the HTML's own tags in {\*\htmltag …} groups, the words between them as
// ordinary text, and what only RTF readers need between \htmlrtf and \htmlrtf0. This takes the HTML back out.
function htmlFromRtf(rtf) {
  if (!/\\fromhtml1\b/.test(rtf)) return null;
  const cp = codepage(+((/\\ansicpg(\d+)/.exec(rtf) || [])[1] || 1252)), out = []; let run = [];
  const flush = () => { if (run.length) { out.push(text(new Uint8Array(run), cp)); run = []; } }, put = s => { flush(); out.push(s); };
  const stack = []; let st = { skip: false, tag: false, off: false, uc: 1, star: false }, i = 0, drop = 0;
  const on = () => !st.skip && (st.tag || !st.off);
  const SKIP = /^(fonttbl|colortbl|stylesheet|info|generator|pict|object|mhtmltag|datastore|themedata|colorschememapping|latentstyles|listtable|listoverridetable|rsidtbl|xmlnstbl|mmathPr|filetbl|revtbl|header|footer|footnote)$/;
  const CHAR = { lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', bullet: '\u2022', endash: '\u2013', emdash: '\u2014', tab: '\t', line: '\r\n', par: '\r\n' };
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') { stack.push(st); st = { ...st, star: false }; i++; continue; }
    if (c === '}') { flush(); st = stack.pop() || st; i++; continue; }
    if (c === '\r' || c === '\n') { i++; continue; } // a line break in the RTF itself means nothing
    if (c !== '\\') { i++; if (drop) drop--; else if (on()) put(c); continue; }
    const nx = rtf[i + 1];
    if (nx === "'") { const v = parseInt(rtf.substr(i + 2, 2), 16); i += 4; if (drop) drop--; else if (on() && !isNaN(v)) run.push(v); continue; }
    if (nx === '\\' || nx === '{' || nx === '}') { i += 2; if (drop) drop--; else if (on()) put(nx); continue; }
    if (nx === '*') { st.star = true; i += 2; continue; }
    if (nx === '~') { i += 2; if (on()) put('\u00a0'); continue; }
    if (nx === '\r' || nx === '\n') { i += 2; if (on()) put('\r\n'); continue; }
    const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.substr(i, 48));
    if (!m) { i += 2; continue; } // \- \_ \| and the like
    i += m[0].length;
    const word = m[1], num = m[2];
    if (word === 'htmltag') { st.tag = true; st.skip = false; }
    else if (word === 'htmlrtf') st.off = num !== '0';
    else if (word === 'u') { if (on()) { const v = +num; put(String.fromCharCode(v < 0 ? v + 65536 : v)); } drop = st.uc; }
    else if (word === 'uc') st.uc = +num || 0;
    else if (word === 'bin') i += +num || 0;
    else if (SKIP.test(word) || (st.star && !st.tag)) st.skip = true;
    else if (CHAR[word] && on()) put(CHAR[word]);
    st.star = false;
  }
  flush();
  const html = out.join('');
  return /<\w/.test(html) ? html : null;
}

async function readMsg(bytes) {
  await app().lib('xlsx');
  const cfb = window.XLSX.CFB.read(bytes, { type: 'array' }), files = {};
  cfb.FullPaths.forEach((p, i) => { const e = cfb.FileIndex[i]; if (e && e.type === 2) files[p.replace(/^[^/]*\//, '').toUpperCase()] = e.content; });
  const u8 = c => (c instanceof Uint8Array ? c : new Uint8Array(c || []));
  // the short values (numbers, dates, yes/no) of a message, a recipient or an attached file
  const fixed = (c, skip) => {
    const b = u8(c), out = {}; if (b.length < skip) return out;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let o = skip; o + 16 <= b.length; o += 16) out[dv.getUint16(o + 2, true).toString(16).toUpperCase().padStart(4, '0')] = { type: dv.getUint16(o, true), lo: dv.getUint32(o + 8, true), hi: dv.getUint32(o + 12, true) };
    return out;
  };
  const when = v => (v && v.type === 0x40 && (v.hi || v.lo) ? new Date((v.hi * 4294967296 + v.lo) / 10000 - 11644473600000) : null);
  const groups = (prefix, name) => [...new Set(Object.keys(files).map(k => (k.startsWith(prefix) ? new RegExp('^(__' + name + '_VERSION1\\.0_#[0-9A-F]{8})/').exec(k.slice(prefix.length)) : null)).filter(Boolean).map(m => m[1]))].sort();
  const message = (prefix, top, depth) => {
    const props = fixed(files[prefix + '__PROPERTIES_VERSION1.0'], top ? 32 : 24), cp = codepage((props['3FDE'] || props['3FFD'] || {}).lo);
    const at = pre => {
      const str = id => { const u = files[pre + '__SUBSTG1.0_' + id + '001F'], a = files[pre + '__SUBSTG1.0_' + id + '001E']; return (u ? utf16(u8(u)) : a ? text(u8(a), cp) : '').replace(/\0+$/, ''); };
      const bin = id => { const c = files[pre + '__SUBSTG1.0_' + id + '0102']; return c ? u8(c) : null; };
      return { str, bin };
    };
    const { str, bin } = at(prefix), head = headers(str('007D'));
    const mail = { subject: str('0037'), from: '', to: '', cc: '', bcc: '', date: when(props['0039']) || when(props['0E06']) || parseDate((head.date || [''])[0]), dateText: (head.date || [''])[0], html: null, text: str('1000') || null, attachments: [] };
    // who it is from: the name, and an address that is an e-mail address (inside a company Outlook stores an internal path instead)
    const name = str('0042') || str('0C1A'), addr = [str('5D02'), str('0065'), str('5D01'), str('0C1F')].find(a => /@/.test(a)) || '';
    mail.from = name && addr && name.toLowerCase() !== addr.toLowerCase() ? `${name} <${addr}>` : name || addr || addresses((head.from || [''])[0]);
    const lists = { 1: [], 2: [], 3: [] };
    for (const g of groups(prefix, 'RECIP')) {
      const r = at(prefix + g + '/'), kind = (fixed(files[prefix + g + '/__PROPERTIES_VERSION1.0'], 8)['0C15'] || {}).lo || 1;
      const n = r.str('3001'), a = [r.str('39FE'), r.str('3003')].find(x => /@/.test(x)) || '';
      const who = n && a && n.toLowerCase() !== a.toLowerCase() && n.replace(/^'|'$/g, '').toLowerCase() !== a.toLowerCase() ? `${n} <${a}>` : a || n;
      const list = lists[kind] || lists[1]; if (who && !list.includes(who)) list.push(who);
    }
    mail.to = lists[1].join(', ') || str('0E04'); mail.cc = lists[2].join(', ') || str('0E03'); mail.bcc = lists[3].join(', ') || str('0E02');
    // the text as HTML: stored as it is, or packed inside the RTF copy
    const h = files[prefix + '__SUBSTG1.0_1013001F'] ? str('1013') : bin('1013');
    if (typeof h === 'string') mail.html = h || null;
    else if (h) mail.html = text(h, (/charset\s*=\s*["']?([\w-]+)/i.exec(latin(h.subarray(0, 4096))) || [])[1] || cp);
    if (!mail.html) { try { mail.html = htmlFromRtf(unpackRtf(bin('1009'))); } catch (e) { mail.html = null; } }
    for (const g of groups(prefix, 'ATTACH')) {
      const pre = prefix + g + '/', a = at(pre), ap = fixed(files[pre + '__PROPERTIES_VERSION1.0'], 8), inner = pre + '__SUBSTG1.0_3701000D/';
      const fname = a.str('3707') || a.str('3704') || a.str('3001');
      if (files[inner + '__PROPERTIES_VERSION1.0']) { // another mail attached to this one
        if (depth < 4) { const sub = message(inner, false, depth + 1); mail.attachments.push({ name: (fname || sub.subject || 'mail').replace(/\.msg$/i, '') + '.msg', type: 'application/vnd.ms-outlook', mail: sub, cid: '' }); }
        continue;
      }
      const data = a.bin('3701'); if (!data) continue;
      mail.attachments.push({ name: fname || 'file' + (mail.attachments.length + 1), type: a.str('370E'), bytes: data, cid: a.str('3712'), hidden: !!((ap['7FFE'] || {}).lo & 1) });
    }
    return mail;
  };
  if (!files['__PROPERTIES_VERSION1.0']) return null; // a compound file, but not a mail
  return message('', true, 0);
}

// The mail in the file: null when the file is not a mail.
async function read(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const mail = b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 ? await readMsg(b) : readEml(b);
  if (!mail) return null;
  // A signed mail is kept by Outlook as one attached file that holds the whole mail (text, files and the signature).
  // When that file can be read as it is, its text and files take its place.
  mail.attachments = mail.attachments.flatMap(a => {
    if (!a.bytes || !(/^multipart\//i.test(a.type || '') || /^smime\.p7m$/i.test(a.name || ''))) return [a];
    const p = entity(latin(a.bytes)); if (!p.ct.value.startsWith('multipart/') || !p.ct.p.boundary) return [a];
    const inner = { html: null, text: null, attachments: [] }; walk(p, inner, 0);
    if (!mail.html && inner.html) mail.html = inner.html; if (!mail.text && inner.text) mail.text = inner.text;
    return inner.attachments;
  });
  // a picture the text shows in its place is part of the text, not an attached file
  const shown = String(mail.html || '').toLowerCase();
  for (const a of mail.attachments) a.inline = !!(a.cid && mail.html && shown.includes('cid:' + a.cid.toLowerCase()));
  return mail;
}

// ---------- the mail as plain HTML for the PDF writer ----------
const BLOCK = /^(P|DIV|TABLE|UL|OL|LI|BLOCKQUOTE|PRE|H[1-6]|HR|SECTION|ARTICLE|HEADER|FOOTER|CENTER|ADDRESS|FIELDSET|DL|DD|DT|FIGURE|ASIDE|NAV|MAIN|TBODY|THEAD|TFOOT|TR|TD|TH)$/;
const imageType = a => (/^image\//i.test(a.type || '') ? a.type.toLowerCase() : ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }[(/\.(\w+)$/.exec(a.name || '') || [])[1]?.toLowerCase()] || ''));
function bodyHtml(mail) {
  if (!mail.html) {
    // plain text: an empty line starts a new paragraph, the lines stay as they are
    return String(mail.text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => p.replace(/^\n+|\s+$/g, '')).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
  }
  const doc = new DOMParser().parseFromString(mail.html, 'text/html'), body = doc.body;
  body.querySelectorAll('script,style,title,meta,link,base,object,embed,iframe,form,input,button,select,textarea,svg,video,audio,noscript,template').forEach(n => n.remove());
  const notes = []; { const tw = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT); while (tw.nextNode()) notes.push(tw.currentNode); } notes.forEach(n => n.remove());
  // what the sender hid (the line some mail programs show as a preview)
  body.querySelectorAll('[style]').forEach(el => { if (/display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all|max-height\s*:\s*0(px)?\s*(;|$)/i.test(el.getAttribute('style'))) el.remove(); });
  // pictures: only those that came inside the mail. A picture on the internet is not fetched (many are there to see who opens the mail).
  body.querySelectorAll('img').forEach(img => {
    const src = (img.getAttribute('src') || '').trim(), m = /^cid:(.+)$/i.exec(src); let url = '';
    if (m) {
      let id = m[1]; try { id = decodeURIComponent(id); } catch (e) { /* as written */ }
      const a = mail.attachments.find(x => x.cid && x.bytes && x.cid.toLowerCase() === id.toLowerCase() && imageType(x));
      if (a) url = `data:${imageType(a)};base64,${btoa(latin(a.bytes))}`;
    } else if (/^data:image\/(png|jpe?g|gif|webp|bmp);/i.test(src)) url = src;
    const tiny = [img.getAttribute('width'), img.getAttribute('height')].some(v => v !== null && +v <= 3);
    if (url && !tiny) { [...img.attributes].forEach(at => img.removeAttribute(at.name)); img.setAttribute('src', url); } else img.remove();
  });
  // a table without lines only places things beside each other: its cells become ordinary blocks. A table with lines stays a table.
  const lined = t => +t.getAttribute('border') > 0 || [...t.querySelectorAll('td,th')].some(c => /border(-(top|right|bottom|left))?\s*:(?![^;]*\b(none|hidden)\b)[^;]*\b(solid|dashed|dotted|double|inset|outset)\b/i.test(c.getAttribute('style') || ''));
  [...body.querySelectorAll('table')].reverse().forEach(t => {
    if (lined(t) && !t.querySelector('table')) return;
    const box = doc.createElement('div');
    for (const row of t.rows) for (const cell of [...row.cells]) { const d = doc.createElement('div'); while (cell.firstChild) d.appendChild(cell.firstChild); box.appendChild(d); }
    t.replaceWith(box);
  });
  // an inline element (a <span>, a <font>) around whole blocks is taken away, so the blocks stand on their own
  for (let again = true, n = 0; again && n < 20; n++) { again = false; body.querySelectorAll('*').forEach(el => { if (!BLOCK.test(el.tagName) && el.tagName !== 'BODY' && [...el.children].some(c => BLOCK.test(c.tagName))) { el.replaceWith(...el.childNodes); again = true; } }); }
  // Mail programs write one block per line (Gmail a <div>, Outlook a <p> without space around it). Lines that follow
  // each other become one paragraph, and an empty line ends it, so the PDF reads like the mail.
  const isLine = el => (el.tagName === 'DIV' || (el.tagName === 'P' && (/\bMso/.test(el.className) || /margin(-top|-bottom)?\s*:\s*0/i.test(el.getAttribute('style') || '')))) && ![...el.querySelectorAll('*')].some(c => BLOCK.test(c.tagName));
  const says = nodes => nodes.some(n => (n.textContent || '').replace(/\u00a0/g, ' ').trim() || (n.nodeType === 1 && (n.tagName === 'IMG' || n.querySelector('img'))));
  const tidy = el => {
    let para = null;
    const line = nodes => {
      if (!says(nodes)) { nodes.forEach(n => n.remove && n.remove()); para = null; return; }
      if (!para) { para = doc.createElement('p'); el.insertBefore(para, nodes[0]); } else para.appendChild(doc.createElement('br'));
      nodes.forEach(n => para.appendChild(n));
    };
    let loose = [];
    const end = () => { if (loose.length) { line(loose); loose = []; } };
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 1 && BLOCK.test(n.tagName)) {
        end();
        if (isLine(n)) { const kids = [...n.childNodes]; if (kids.length && says(kids)) { kids.forEach(k => el.insertBefore(k, n)); line(kids); } else para = null; n.remove(); continue; }
        para = null;
        if (!/^(P|PRE|H[1-6]|HR|TABLE|UL|OL)$/.test(n.tagName)) tidy(n);
      } else if (n.nodeType === 1 || n.nodeType === 3) loose.push(n); else n.remove();
    }
    end();
  };
  tidy(body);
  body.querySelectorAll('a[href]').forEach(a => { if (!/^(https?:|mailto:|tel:)/i.test(a.getAttribute('href').trim())) a.removeAttribute('href'); });
  return body.innerHTML;
}
// names: what the page's language calls From, To and so on; files: the attached files with whether each is in the PDF
function page(mail, names, files, lang) {
  let date = mail.dateText || '';
  // the date the way the reader's own country writes it, when the browser is set to the page's language (English: British unless the browser says otherwise)
  const own = String(navigator.language || ''), place = lang && own.toLowerCase().startsWith(lang) ? own : lang === 'en' ? 'en-GB' : lang;
  if (mail.date) { try { date = mail.date.toLocaleString(place || undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }); } catch (e) { date = mail.date.toString(); } }
  const colon = lang === 'fr' ? '\u00a0:' : ':'; // French puts a space before the colon
  const row = (label, value) => (value ? `<b>${esc(label)}${colon}</b> ${esc(value)}<br>` : '');
  const inPdf = files.filter(f => f.ok).map(f => f.name), left = files.filter(f => !f.ok).map(f => f.name);
  const attached = [inPdf.join(', '), left.length ? `${names.notIn}${colon} ${left.join(', ')}` : ''].filter(Boolean).join('. ');
  return `<h2>${esc(mail.subject || names.noSubject)}</h2>\n<p>${row(names.from, mail.from)}${row(names.to, mail.to)}${row(names.cc, mail.cc)}${row(names.bcc, mail.bcc)}${row(names.date, date)}${row(names.att, attached)}</p>\n<hr>\n${bodyHtml(mail)}`;
}

window.LVMail = { read, page, unpackRtf, htmlFromRtf };
})();
