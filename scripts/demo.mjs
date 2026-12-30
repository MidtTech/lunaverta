// The made-up quote on the front page that visitors can try things on. No script: the choices are radio
// buttons, and the style sheet shows what each one does. The figures are worked out here, so they always add up.
// On a phone the quote is folded away under a button with its heading, so the tools come into view sooner.
import { TOOLS } from './site-content.mjs';

const DK = [89, 189.5, 169, 349], EU = [12.4, 26.5, 23.9, 48.75], QTY = [24, 10, 4, 8], CODES = ['101-204', '202-118', '303-410', '404-077'];
// The same quote as in docs/samples; the other languages have it in their own words.
const Q = {
  da: { loc: 'da-DK', cur: ['', ' kr.'], prices: DK, vat: 25, co: 'Nordlys Materialer', doc: 'TILBUD', cust: 'KUNDE', who: ['Eksempel Byg & Montage ApS', 'Att.: Martin Eksempel', 'Demovej 12, 8000 Aarhus C', 'martin@eksempel.invalid'],
    det: 'TILBUDSDETALJER', info: ['Dato: 30.10.2026', 'Gyldigt til: 15.11.2026', 'Tilbudsnr.: 2026-1042'], head: ['Varenr.', 'Beskrivelse', 'Antal', 'Enhedspris', 'Beløb'],
    items: ['Konstruktionslægte 45 x 95 mm', 'OSB/3 plade 12 mm', 'Montageskruer 5 x 80 mm', 'Isolering 95 mm'], units: ['stk', 'stk', 'pk', 'pk'], sub: 'Subtotal', tax: 'Moms', total: 'TOTAL INKL. MOMS', tot: 'Total',
    pay: 'BETALINGSBETINGELSER', terms: 'Netto 14 dage. Forfald: 13.11.2026', sign: 'Dato og underskrift', signed: 'Accepteret 02.11.2026' },
  en: { loc: 'en-US', cur: ['$', ''], prices: EU, vat: 20, co: 'Northlight Supplies', doc: 'QUOTE', cust: 'CUSTOMER', who: ['Example Build & Fit Ltd', 'Attn.: Martin Example', '12 Demo Street, London', 'martin@example.invalid'],
    det: 'QUOTE DETAILS', info: ['Date: 10/30/2026', 'Valid until: 11/15/2026', 'Quote no.: 2026-1042'], head: ['Item', 'Description', 'Qty', 'Unit price', 'Amount'],
    items: ['Timber batten 45 x 95 mm', 'OSB/3 board 12 mm', 'Assembly screws 5 x 80 mm', 'Insulation 95 mm'], units: ['pcs', 'pcs', 'packs', 'packs'], sub: 'Subtotal', tax: 'Tax', total: 'TOTAL', tot: 'Total',
    pay: 'PAYMENT TERMS', terms: 'Net 14 days. Due: 11/13/2026', sign: 'Date and signature', signed: 'Accepted 11/02/2026' },
  sv: { loc: 'sv-SE', cur: ['', ' kr'], prices: DK, vat: 25, co: 'Northlight Supplies', doc: 'OFFERT', cust: 'KUND', who: ['Exempel Bygg & Montage AB', 'Att.: Martin Exempel', 'Demogatan 12, 111 20 Stockholm', 'martin@example.invalid'],
    det: 'OFFERTDETALJER', info: ['Datum: 2026-10-30', 'Giltig till: 2026-11-15', 'Offertnr: 2026-1042'], head: ['Art.nr', 'Beskrivning', 'Antal', 'À-pris', 'Belopp'],
    items: ['Regel 45 x 95 mm', 'OSB/3-skiva 12 mm', 'Monteringsskruv 5 x 80 mm', 'Isolering 95 mm'], units: ['st', 'st', 'pkt', 'pkt'], sub: 'Delsumma', tax: 'Moms', total: 'TOTALT INKL. MOMS', tot: 'Totalt',
    pay: 'BETALNINGSVILLKOR', terms: '14 dagar netto. Förfaller: 2026-11-13', sign: 'Datum och underskrift', signed: 'Godkänt 2026-11-02' },
  no: { loc: 'nb-NO', cur: ['', ' kr'], prices: DK, vat: 25, co: 'Northlight Supplies', doc: 'TILBUD', cust: 'KUNDE', who: ['Eksempel Bygg & Montasje AS', 'Att.: Martin Eksempel', 'Demoveien 12, 0150 Oslo', 'martin@example.invalid'],
    det: 'TILBUDSDETALJER', info: ['Dato: 30.10.2026', 'Gyldig til: 15.11.2026', 'Tilbudsnr.: 2026-1042'], head: ['Varenr.', 'Beskrivelse', 'Antall', 'Enhetspris', 'Beløp'],
    items: ['Konstruksjonsvirke 45 x 95 mm', 'OSB/3-plate 12 mm', 'Monteringsskruer 5 x 80 mm', 'Isolasjon 95 mm'], units: ['stk', 'stk', 'pk', 'pk'], sub: 'Delsum', tax: 'Mva.', total: 'TOTALT INKL. MVA.', tot: 'Totalt',
    pay: 'BETALINGSBETINGELSER', terms: 'Netto 14 dager. Forfall: 13.11.2026', sign: 'Dato og signatur', signed: 'Akseptert 02.11.2026' },
  de: { loc: 'de-DE', cur: ['', ' €'], prices: EU, vat: 19, co: 'Northlight Supplies', doc: 'ANGEBOT', cust: 'KUNDE', who: ['Muster Bau & Montage GmbH', 'z. Hd. Martin Muster', 'Demostraße 12, 10115 Berlin', 'martin@example.invalid'],
    det: 'ANGEBOTSDATEN', info: ['Datum: 30.10.2026', 'Gültig bis: 15.11.2026', 'Angebotsnr.: 2026-1042'], head: ['Art.-Nr.', 'Beschreibung', 'Menge', 'Einzelpreis', 'Betrag'],
    items: ['Konstruktionsholz 45 x 95 mm', 'OSB/3-Platte 12 mm', 'Montageschrauben 5 x 80 mm', 'Dämmung 95 mm'], units: ['Stk.', 'Stk.', 'Pk.', 'Pk.'], sub: 'Zwischensumme', tax: 'MwSt.', total: 'GESAMT INKL. MWST.', tot: 'Gesamt',
    pay: 'ZAHLUNGSBEDINGUNGEN', terms: '14 Tage netto. Fällig: 13.11.2026', sign: 'Datum und Unterschrift', signed: 'Angenommen am 02.11.2026' },
  es: { loc: 'es-ES', cur: ['', ' €'], prices: EU, vat: 21, co: 'Northlight Supplies', doc: 'PRESUPUESTO', cust: 'CLIENTE', who: ['Ejemplo Obras y Montaje S.L.', 'A/A: Martín Ejemplo', 'Calle Demo 12, 28001 Madrid', 'martin@example.invalid'],
    det: 'DETALLES', info: ['Fecha: 30/10/2026', 'Válido hasta: 15/11/2026', 'N.º: 2026-1042'], head: ['Ref.', 'Descripción', 'Cant.', 'Precio ud.', 'Importe'],
    items: ['Listón estructural 45 x 95 mm', 'Tablero OSB/3 12 mm', 'Tornillos de montaje 5 x 80 mm', 'Aislamiento 95 mm'], units: ['ud.', 'ud.', 'paq.', 'paq.'], sub: 'Subtotal', tax: 'IVA', total: 'TOTAL CON IVA', tot: 'Total',
    pay: 'CONDICIONES DE PAGO', terms: '14 días netos. Vence: 13/11/2026', sign: 'Fecha y firma', signed: 'Aceptado el 02/11/2026' },
  fr: { loc: 'fr-FR', cur: ['', ' €'], prices: EU, vat: 20, co: 'Northlight Supplies', doc: 'DEVIS', cust: 'CLIENT', who: ['Exemple Bâtiment SARL', 'À l\'att. de Martin Exemple', '12 rue de la Démo, 75001 Paris', 'martin@example.invalid'],
    det: 'DÉTAILS DU DEVIS', info: ['Date : 30/10/2026', 'Valable jusqu\'au : 15/11/2026', 'N° : 2026-1042'], head: ['Réf.', 'Description', 'Qté', 'Prix unit.', 'Montant'],
    items: ['Bois de charpente 45 x 95 mm', 'Panneau OSB/3 12 mm', 'Vis de montage 5 x 80 mm', 'Isolant 95 mm'], units: ['pce', 'pce', 'pqt', 'pqt'], sub: 'Sous-total', tax: 'TVA', total: 'TOTAL TTC', tot: 'Total',
    pay: 'CONDITIONS DE PAIEMENT', terms: '14 jours nets. Échéance : 13/11/2026', sign: 'Date et signature', signed: 'Accepté le 02/11/2026' }
};
// What each choice is called, what it did, and the tool that does it to the visitor's own file.
const ACTS = [['plus', 'edit-pdf'], ['price', 'remove-prices'], ['cust', 'redact-pdf'], ['sign', 'sign-pdf'], ['xls', 'pdf-to-excel']];
const SAY = {
  da: { h: 'Prøv på et tilbud', plus: ['Læg 8 % på', '8 % er lagt på alle priser. Moms og total er regnet om.'], price: ['Fjern priser', 'Priserne er slettet fra filen, ikke bare dækket til.'], cust: ['Fjern kunden', 'Kundens oplysninger er slettet fra filen, ikke bare dækket til.'], sign: ['Skriv under', 'Underskriften ligger på siden sammen med datoen.'], xls: ['Lav til Excel', 'Beløbene er rigtige tal, som Excel kan regne med.'] },
  en: { h: 'Try it on a quote', plus: ['Add 8%', '8% is added to every price. Tax and total are worked out again.'], price: ['Remove prices', 'The prices are deleted from the file, not just covered up.'], cust: ['Remove customer', 'The customer\'s details are deleted from the file, not just covered up.'], sign: ['Sign', 'The signature sits on the page together with the date.'], xls: ['Turn into Excel', 'The amounts are real numbers that Excel can calculate with.'] },
  sv: { h: 'Prova på en offert', plus: ['Lägg på 8 %', '8 % är lagt på alla priser. Moms och totalt är omräknade.'], price: ['Ta bort priser', 'Priserna är borttagna ur filen, inte bara övertäckta.'], cust: ['Ta bort kunden', 'Kundens uppgifter är borttagna ur filen, inte bara övertäckta.'], sign: ['Skriv under', 'Underskriften ligger på sidan tillsammans med datumet.'], xls: ['Gör till Excel', 'Beloppen är riktiga tal som Excel kan räkna med.'] },
  no: { h: 'Prøv på et tilbud', plus: ['Legg på 8 %', '8 % er lagt på alle priser. Mva. og totalt er regnet på nytt.'], price: ['Fjern priser', 'Prisene er slettet fra filen, ikke bare dekket til.'], cust: ['Fjern kunden', 'Kundens opplysninger er slettet fra filen, ikke bare dekket til.'], sign: ['Signer', 'Signaturen ligger på siden sammen med datoen.'], xls: ['Gjør til Excel', 'Beløpene er ekte tall som Excel kan regne med.'] },
  de: { h: 'An einem Angebot ausprobieren', plus: ['8 % aufschlagen', 'Alle Preise sind um 8 % erhöht. MwSt. und Gesamtbetrag sind neu berechnet.'], price: ['Preise entfernen', 'Die Preise sind aus der Datei gelöscht, nicht nur überdeckt.'], cust: ['Kunde entfernen', 'Die Kundendaten sind aus der Datei gelöscht, nicht nur überdeckt.'], sign: ['Unterschreiben', 'Die Unterschrift steht mit dem Datum auf der Seite.'], xls: ['In Excel', 'Die Beträge sind echte Zahlen, mit denen Excel rechnen kann.'] },
  es: { h: 'Pruébalo con un presupuesto', plus: ['Sumar un 8 %', 'Todos los precios llevan un 8 % más. El IVA y el total están recalculados.'], price: ['Quitar precios', 'Los precios están borrados del archivo, no solo tapados.'], cust: ['Quitar cliente', 'Los datos del cliente están borrados del archivo, no solo tapados.'], sign: ['Firmar', 'La firma está en la página junto con la fecha.'], xls: ['Pasar a Excel', 'Los importes son números de verdad con los que Excel puede calcular.'] },
  fr: { h: 'Essayez sur un devis', plus: ['Ajouter 8 %', '8 % sont ajoutés à tous les prix. La TVA et le total sont recalculés.'], price: ['Retirer les prix', 'Les prix sont supprimés du fichier, pas seulement masqués.'], cust: ['Retirer le client', 'Les coordonnées du client sont supprimées du fichier, pas seulement masquées.'], sign: ['Signer', 'La signature est sur la page avec la date.'], xls: ['Vers Excel', 'Les montants sont de vrais nombres qu\'Excel peut calculer.'] }
};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), r2 = n => Math.round(n * 100 + 1e-6) / 100;
const sums = (prices, vat) => { const line = prices.map((p, i) => r2(p * QTY[i])), sub = r2(line.reduce((a, b) => a + b, 0)), tax = r2(sub * vat / 100); return { prices, line, sub, tax, total: r2(sub + tax) }; };

export function demoSection(lang, path) {
  const q = Q[lang], say = SAY[lang], a = sums(q.prices, q.vat), b = sums(q.prices.map(p => r2(p * 1.08)), q.vat);
  const nf = new Intl.NumberFormat(q.loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }), num = n => nf.format(n).replace(/[\u00a0\u202f]/g, '\u00a0'), money = n => (q.cur[0] + num(n) + q.cur[1]).replace(/ /g, '\u00a0');
  // an amount: as it was, and with 8 % on top
  const amt = (x, y) => `<span class="am"><i>${money(x)}</i><b>${money(y)}</b></span>`;
  const tool = id => TOOLS.find(t => t.id === id)[lang], pct = `${q.vat}${lang === 'en' ? '' : '\u00a0'}%`;
  const cell = (v, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${v}</td>`, row = (n, cells, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${n}</th>${cells.map((c, i) => cell(c, i > 2 && typeof c === 'string' && /\d/.test(c) ? 'n' : '')).join('')}</tr>`;
  const sheet = [row(1, q.head.map(esc), 'hd'), ...q.items.map((it, i) => row(i + 2, [CODES[i], esc(it), `${QTY[i]} ${q.units[i]}`, num(a.prices[i]), num(a.line[i])])),
    // the three sums: a long word ("Zwischensumme") runs out to the left over the empty cells beside it, as it does in a spreadsheet
    ...[[6, esc(q.sub), a.sub, ''], [7, `${esc(q.tax)} ${pct}`, a.tax, ''], [8, esc(q.tot), a.total, 'sum']].map(([n, label, v, cls]) => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${n}</th><td></td><td></td><td></td><td class="lb"><span>${label}</span></td><td class="n">${num(v)}</td></tr>`)];
  return `<section class="demo" aria-labelledby="h-demo">
      <button type="button" class="demo-open" aria-expanded="false" aria-controls="demo-body">${esc(say.h)}</button>
      <div class="demo-body" id="demo-body">
      <fieldset class="demo-acts"><legend id="h-demo" class="sr-only">${esc(say.h)}</legend>${ACTS.map(([k], i) => `<label><input type="radio" name="demo" value="${k}"${i ? '' : ' checked'}><span>${esc(say[k][0])}</span></label>`).join('')}</fieldset>
      <div class="demo-say">${ACTS.map(([k, id]) => `<p data-on="${k}">${esc(say[k][1])} <a href="${path(lang, TOOLS.find(t => t.id === id).slug[lang])}">${esc(tool(id).name)}</a></p>`).join('')}</div>
      <div class="q" data-nosnippet>
        <div class="q-top"><b>${esc(q.co)}</b><b>${esc(q.doc)}</b></div>
        <div class="q-who"><div><p class="q-h">${esc(q.cust)}</p>${q.who.map((x, i) => `<p><span class="cu">${i ? esc(x) : `<strong>${esc(x)}</strong>`}</span></p>`).join('')}</div><div class="q-info"><p class="q-h">${esc(q.det)}</p>${q.info.map(x => `<p>${esc(x)}</p>`).join('')}</div></div>
        <table><thead><tr>${q.head.map((h, i) => `<th scope="col" class="q${i}">${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${q.items.map((it, i) => `<tr><td class="q0">${CODES[i]}</td><td class="q1">${esc(it)}</td><td class="q2">${QTY[i]} ${q.units[i]}</td><td class="q3">${amt(a.prices[i], b.prices[i])}</td><td class="q4">${amt(a.line[i], b.line[i])}</td></tr>`).join('')}</tbody></table>
        <dl class="q-sum"><div><dt>${esc(q.sub)}</dt><dd>${amt(a.sub, b.sub)}</dd></div><div><dt>${esc(q.tax)} ${pct}</dt><dd>${amt(a.tax, b.tax)}</dd></div><div class="q-total"><dt>${esc(q.total)}</dt><dd>${amt(a.total, b.total)}</dd></div></dl>
        <div class="q-foot"><div><p class="q-h">${esc(q.pay)}</p><p>${esc(q.terms)}</p></div><div class="q-sign"><svg viewBox="0 0 190 56" aria-hidden="true"><path d="M10 40c8-14 18-32 22-30 5 3-12 30-8 32 5 2 12-18 18-18 5 0-3 14 2 14 6 0 9-15 14-14 4 1-2 13 3 13 7 0 10-24 18-30 6-4 8 2 3 9-6 9-15 17-13 21 3 5 17-13 23-13 4 0 0 9 4 9 6 0 9-10 14-9 4 1 0 8 5 8 9 0 21-9 32-12"/></svg><p><span class="no">${esc(q.sign)}</span><span class="yes">${esc(q.signed)}</span></p></div></div>
      </div>
      <div class="q-xls" data-nosnippet><table><thead><tr><th></th>${['A', 'B', 'C', 'D', 'E'].map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${sheet.join('')}</tbody></table></div>
      </div>
    </section>`;
}
