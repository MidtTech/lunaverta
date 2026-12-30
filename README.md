# LunaVerta

**Convert and edit files without uploading them.** A free PDF editor and file converter that runs entirely in your browser: [lunaverta.com](https://lunaverta.com)

![LunaVerta: try the tools on a sample quote, choose a file, pick what it should become, save the result](media/demo.gif)

Most online converters send your file to their server, process it there and send it back. LunaVerta doesn't have a server that receives files. Everything happens in your browser, on your own device, so contracts, payslips, ID cards and medical letters never leave it. No account, no cookies, no tracking, no ads, and it keeps working offline.

Available in English, Danish, Swedish, Norwegian, German, Spanish and French.

## What it does

- **Edit PDFs:** correct or delete existing text in the PDF's own font, move paragraphs (even to another page), add text, fill in and create forms, sign, stamp, annotate, reorder, rotate and delete pages.
- **Remove sensitive information for real:** suggestions for prices, ID numbers (CPR, personnummer, Steuer-ID, DNI, NIR and more), account and card numbers, e-mails, phone numbers, addresses and dates. Marked text is deleted from the file, not covered by a black box.
- **Convert:** HEIC, JPG, PNG, WebP, AVIF and other images; PDF to Word, Excel, JPG, PNG and text; Word, PowerPoint, Excel and Publisher (.pub) to PDF; saved e-mails (.eml and Outlook .msg) to one PDF with their attached files; CSV/JSON to Excel; video to GIF or MP3; compress phone videos.
- **PDF to Excel you can check:** the page and the sheet side by side, with lines between the columns that you can move, add and remove. Scanned PDFs are read with OCR in the same go.
- **Install it as an app** (Chrome, Edge): it opens PDFs straight from Windows in a reader with text you can select and search, and saves edits back to the same file.
- **Quotes:** put a percentage on the prices of a quote, for all lines or line by line, with subtotal, VAT and total worked out again.
- **55 tools in all,** including merge, split, compress, protect (AES-256), unlock, OCR in seven languages, compare two PDFs, scan paper with your phone, booklet printing, a large drawing (A1, A2) split over A4 sheets in its own scale, header and footer, metadata, QR codes, and removing GPS location from photos without re-encoding.

## Don't take our word for it

The privacy claim is the whole point, so it should be easy to check:

1. **Go offline.** Load the page, turn off Wi-Fi, and convert a file. It still works.
2. **Watch the network.** Open the developer tools (F12), go to the Network tab and convert a file. You'll see LunaVerta's own files load, never your file go out.
3. **Read the policy.** Every page ships a strict Content Security Policy (`connect-src 'self' blob: data:`): the browser itself refuses to send data to any other host.
4. **Read the code.** It's all here. There is no backend: `docs/` is the whole website, served as static files by GitHub Pages. The pages themselves are made from `src/` and `scripts/` when the site is published.

## How it works

A static site with no server code: plain HTML, CSS and JavaScript, no framework and no build step beyond generating the pages and minifying. The heavy lifting is done by self-hosted open-source libraries loaded only when a tool needs them:

| Job | Library |
| --- | --- |
| Reading and drawing PDFs | PDF.js |
| Changing PDFs (edit, merge, forms, redaction) | pdf-lib, plus LunaVerta's own content-stream editor |
| Encryption, repair | qpdf compiled to WebAssembly |
| OCR | Tesseract.js |
| Word, Excel | Mammoth, docx-preview, SheetJS |
| HEIC photos | libheif (WebAssembly) |
| Video | WebCodecs with MP4Box.js and mp4-muxer |
| MP3 | lamejs |

A service worker keeps the app and its libraries for offline use. Settings, signatures and templates are stored only in the browser's local storage, and unsaved work in the PDF editor is kept in the browser's IndexedDB until it is saved or discarded, so a closed tab doesn't lose it.

## Run it locally

```
npm install
npm run build        # copies the libraries into docs/ and writes every page
                     # (npm run pages writes only the pages)
npm run serve        # http://localhost:8080
```

Service workers only run on `localhost` or HTTPS, so open it through the server rather than as a file.

### Host it yourself

LunaVerta is a folder of static files. To run it on your own server or intranet, run `npm run build` and serve the `docs/` folder with any web server over HTTPS. There is no backend, database or configuration.

### Project layout

```
docs/                 the website (GitHub Pages). The pages, sitemap and .min files in it
                      are made by the build and are not kept in git
  assets/app.js       converters and the main interface
  assets/editor.js    the PDF editor and Remove sensitive
  assets/pdf-prices.js  Add % to prices (part of the editor, fetched when it is first opened)
  assets/pdf-text.js  reads and rewrites the text in a PDF page's own drawing commands
  assets/viewer.js    the PDF reader the installed app opens files in
  assets/pdf-excel.js PDF to Excel: finds the rows and columns, and the window to adjust them
  assets/mail.js      reads saved e-mails (.eml and Outlook .msg) for E-mail to PDF; fetched when a mail is chosen
  assets/strings*.js  interface texts, one file per language (strings.js is English);
                      a page loads its own language only
src/template.html     the page template
src/static/           hand-written pages (privacy, licenses, 404) and the service worker
.github/workflows/    builds and publishes the site on every push to main
scripts/
  build-pages.mjs     writes the front page and one page per tool in every language,
                      the guides, sitemap.xml, llms.txt and llms-full.txt
  site-content.mjs    tool list and English/Danish page texts
  lang/*.mjs          page texts for each extra language (sv, no, de, es, fr)
  guides*.mjs         the guides, adapted to each country (guides-local.mjs: guides in one language only)
  business.mjs        the "For business" page in every language
  tool-keywords.mjs   other words people search tools by (for the tool search)
  demo.mjs            the made-up quote on the front page that shows what the tools do
  make-share-images.mjs  the share images in docs/og (run after renaming a tool or guide, or changing the look)
  vendor.mjs          copies the libraries from node_modules into docs/vendor
tests/smoke.mjs       end-to-end tests in a real browser
tests/quotes.mjs      supplier quotes in 35 layouts, each with its sums worked out, for the price tests
```

## Tests

```
npx playwright install chromium   # once
npm run lint
npm test
```

`npm run lint` is a static check of the site's code, the build scripts and the tests (ESLint, `eslint.config.mjs`): a name that is used but never defined, a variable that is left over, a key written twice. It says nothing about style.

`tests/smoke.mjs` serves `docs/` and drives a real browser through the important paths: every page loads, conversions produce valid files, redaction really deletes text, OCR reads each language, signatures land on every page, price markup adds up, every language has every text, and the site fits a phone. Run only some of them with `ONLY=<words from a test name> npm test`. `BROWSER=webkit npm test` or `BROWSER=firefox npm test` runs them in another engine.

"Add % to prices" is tested on made-up supplier documents in 35 layouts (`tests/quotes.mjs`): freight and fees between the lines and the VAT, sums in a footer across the page, amounts without a mark between the thousands, discounts, prices per 100, lines without VAT, German and English papers. Each document carries its own arithmetic, in whole øre and independent of the site's code, and every number in the saved PDF is compared with it. `PRICES=10 ONLY="supplier document" npm test` runs every layout with ten sets of random amounts as well.

## Contributing

Bug reports, translations and fixes are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

## Licence

LunaVerta is free software under the [GNU Affero General Public License v3.0](LICENSE). You may use, study, change and share it. If you run a modified version as a website, you must offer its source code to its users too.

The bundled libraries and fonts keep their own licences (MIT, Apache 2.0, BSD, ISC, LGPL 3.0, SIL OFL); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [lunaverta.com/licenses.html](https://lunaverta.com/licenses.html).

Copyright © 2026 [Midt-Tech](https://midttech.com/), Aarhus, Denmark (CVR 34256276).
