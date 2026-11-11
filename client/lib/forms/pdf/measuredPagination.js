/**
 * Measured pagination — where an A4 page actually ends.
 *
 * `PdfDocumentModel.paginate()` decides page breaks from a table of hard-coded
 * per-block "weights". A constant cannot describe the height of wrapped prose,
 * because that depends on the text, the column it wraps inside and the font
 * that finally loaded, so the estimate drifts in both directions: a 2,200
 * character rich-text block was charged the same 1.6 rows as a one-line note
 * while really standing nine rows tall. Under-charging pushes a `.pdf-page`
 * past its 297mm `min-height`, and because `@page` has no margin there is no
 * slack to absorb it — the page spills onto a second sheet holding little more
 * than padding. That is the "my 4-page form printed as 6, and page 2 is blank"
 * report.
 *
 * So we stop guessing. Once the document is on screen the browser has already
 * done the layout; this module reads the result back and repacks the pages
 * against the real budget. The estimate stays as the first paint and the no-JS
 * fallback, and improving it (see `layoutWeight`) only shortens the correction.
 *
 * Measuring never needs the pages taken apart: a row is never split across a
 * page, so grouping each page's own grid children by their offset and
 * concatenating page by page reconstructs the document's complete row list.
 * Block heights do not depend on which page a block sits on — every page shares
 * one 12-column grid of identical width — so the rows can then be repacked
 * freely.
 *
 * ── Why this file looks the way it does ──────────────────────────────────────
 * `buildPdfHtml.js` inlines this source verbatim into the printable document
 * (via Vite's `?raw`) so the print iframe and server-side Browsershot repaginate
 * themselves with exactly the code the editor preview imports — one
 * implementation, no chance of drift. That inlining is why the file must have
 * **no imports** and why `stripModuleExports()` exists. Keep it self-contained.
 */

// Marks the printable document as one that should repaginate itself. The Nuxt
// app never sets it, so importing this module in the editor is inert.
export const PDF_AUTOPAGINATE_ATTR = 'data-pdf-autopaginate'

// Set on <html> once repagination has settled (or provably cannot run).
// Browsershot and the print iframe wait for it so they never capture the
// half-corrected document.
export const PDF_PAGINATED_ATTR = 'data-pdf-paginated'

// The value that attribute settles on. Exported because the server-side driver
// (`api/app/Services/Pdf/BrowsershotPdfDriver.php`) has to spell this contract
// out in PHP, and `test/unit/pdf-ready-signal-contract.test.ts` compares the two
// so a rename here cannot silently strand it.
export const PDF_PAGINATED_READY = 'ready'

// Sentinels in the page-counter template, filled in after repagination renumbers
// the footers. Deliberately unlike anything a translator would type.
export const PDF_PAGE_TOKEN = '{{__PDF_PAGE__}}'
export const PDF_TOTAL_TOKEN = '{{__PDF_TOTAL__}}'
export const PDF_PAGE_COUNTER_ATTR = 'data-pdf-page-counter'

// Which vertical run a page belongs to. Author-placed page breaks split the
// document into runs; a run never shares a page with its neighbour.
export const PDF_RUN_ATTR = 'data-pdf-run'

/**
 * How many printed sheets a single page element occupies.
 *
 * Always absent (implicitly 1) except on a page holding a block taller than A4,
 * which the browser splits across sheets. The footer numbering and the editor
 * preview's "this block is taller than a page" hint both read it.
 */
export const PDF_SHEETS_ATTR = 'data-pdf-sheets'

// Grid children sitting within this many pixels of each other share a row.
// Generous enough for sub-pixel grid rounding, far below the ~20px shortest row.
export const PDF_ROW_TOLERANCE_PX = 2

// Held back from every page budget. Screen layout and the print engine's
// fragmentation agree to well under a pixel, but `.pdf-block` carries
// `break-inside: avoid`: one pixel of overshoot does not clip a hairline, it
// throws a whole block onto the next sheet. ~1mm buys certainty for a cost of
// 0.4% of the page.
export const PDF_PAGE_SAFETY_PX = 4

/**
 * Strip `export` keywords so this module can be served as a classic `<script>`.
 *
 * Browsershot renders from a temp file on disk, served over a `file:` URL,
 * where a `type="module"` script is blocked by CORS, so the inlined copy has
 * to be a classic script.
 * The transform is safe precisely because the file has no imports and no
 * `export {…}` / `export default` forms — every export is a declaration.
 */
export function stripModuleExports(source) {
  return String(source).replace(/^export\s+/gm, '')
}

/**
 * Group measured items into the visual grid rows the browser laid out.
 *
 * Items must be in document order, which makes their offsets non-decreasing, so
 * a row ends as soon as an item starts lower than the row it is being compared
 * against.
 */
export function groupRowsByOffset(items, tolerance = PDF_ROW_TOLERANCE_PX) {
  const rows = []
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    const row = rows[rows.length - 1]
    if (row && Math.abs(item.top - row.top) < tolerance) {
      row.height = Math.max(row.height, item.height)
      row.end = i + 1
    } else {
      rows.push({ top: item.top, height: item.height, start: i, end: i + 1 })
    }
  }
  return rows
}

/**
 * How many printed sheets an over-tall page will actually occupy.
 *
 * A `.pdf-page` that does not fit is fragmented by the browser, and the
 * fragments are *not* copies of the page — `box-decoration-break` defaults to
 * `slice`, so the page's own chrome is paid once across the whole split, not
 * once per sheet:
 *
 *   - `padding-block-start` lands on the first fragment only;
 *   - `padding-block-end` and the footer land on the last fragment only;
 *   - a fragment in the middle carries none of it and gets the whole sheet.
 *
 * So a continuation sheet holds materially more than a standalone page does.
 * Charging every sheet the standalone budget over-counts by ~16-20% and
 * compounds, which put the exported footer a sheet or two ahead of reality on
 * long blocks — "עמוד 6 מתוך 7" on a six-sheet file.
 *
 * @param {number} height   Row height in px.
 * @param {number} budget   This page's standalone body budget.
 * @param {number} laterPageBudget  A standalone continuation page's budget,
 *   used only when page geometry is unavailable.
 * @param {number} pageHeight  Full page box height in px.
 * @param {number} deferredCost  Page chrome the first fragment does not pay:
 *   bottom padding + footer + safety margin.
 */
export function sheetsForSplitRow(height, {
  budget,
  laterPageBudget = 0,
  pageHeight = 0,
  deferredCost = 0,
}) {
  if (!(height > budget)) return 1

  // Without page geometry, fall back to charging each continuation sheet a
  // standalone page. That over-counts, but it degrades toward "more sheets
  // than there are", which is the safe direction: it can only make us split
  // earlier, never promise a page that does not exist.
  if (!(pageHeight > 0)) {
    return laterPageBudget > 0 ? 1 + Math.ceil((height - budget) / laterPageBudget) : 1
  }

  const firstSheet = budget + deferredCost
  const lastSheet = pageHeight - deferredCost
  if (height <= firstSheet + lastSheet) return 2

  return 2 + Math.ceil((height - firstSheet - lastSheet) / pageHeight)
}

/**
 * Pack rows into pages against a real pixel budget.
 *
 * Returns `[{ start, end }]` index ranges into the row list. A row taller than a
 * whole page is given its own page and reported as `overflows` so the caller can
 * let the browser split it rather than bounce it whole onto the next sheet.
 * Such a page also carries `sheets` — how many printed sheets that split will
 * actually take — because a preview that shows one tall page but prints three
 * is the same lie this module exists to remove, just one level down.
 *
 * Only page one pays for the header, which is why the budget is asked for per
 * page rather than fixed.
 */
export function packRowsIntoPages(rows, {
  firstPageBudget,
  laterPageBudget,
  rowGap = 0,
  pageHeight = 0,
  deferredCost = 0,
}) {
  const pages = []
  if (!rows.length) return pages

  let start = 0
  let used = 0

  const budgetAt = (pageIndex) => (pageIndex === 0 ? firstPageBudget : laterPageBudget)
  const close = (end) => {
    const budget = budgetAt(pages.length)
    const overflows = end - start === 1 && rows[start].height > budget
    const sheets = overflows
      ? sheetsForSplitRow(rows[start].height, { budget, laterPageBudget, pageHeight, deferredCost })
      : 1
    pages.push({ start, end, overflows, sheets })
    start = end
    used = 0
  }

  for (let i = 0; i < rows.length; i += 1) {
    const isFirstOnPage = i === start
    const cost = rows[i].height + (isFirstOnPage ? 0 : rowGap)

    if (!isFirstOnPage && used + cost > budgetAt(pages.length)) {
      close(i)
      used = rows[i].height
    } else {
      used += cost
    }

    // An author-placed page break closes the page after the row it lands in.
    // A break in the very last row would only add a blank sheet, so it is
    // dropped — the same rule the estimate applies.
    if (rows[i].hardBreakAfter && i < rows.length - 1) close(i + 1)
  }

  if (start < rows.length) close(rows.length)
  return pages
}

/* ────────────────────────────────────────────────────────────── DOM reading ── */

/** Content pages, in order. The signature certificate is not one of them. */
export function pdfContentPages(root) {
  if (!root || !root.querySelectorAll) return []
  const pages = []
  const all = root.querySelectorAll('.pdf-page')
  for (let i = 0; i < all.length; i += 1) {
    if (!all[i].classList.contains('pdf-page--certificate')) pages.push(all[i])
  }
  return pages
}

/**
 * The signature certificate's pages, in order. It is built as one page and
 * `repaginatePdfCertificate` deals it onto more when it is taller than a sheet.
 */
export function pdfCertificatePages(root) {
  if (!root || !root.querySelectorAll) return []
  const pages = []
  const all = root.querySelectorAll('.pdf-page--certificate')
  for (let i = 0; i < all.length; i += 1) pages.push(all[i])
  return pages
}

function certificatePageSheets(page, view) {
  if (!view || !view.getComputedStyle) return 1

  const pageHeight = parseFloat(view.getComputedStyle(page).minHeight) || 0
  const height = page.getBoundingClientRect().height / layoutScale(page, view)
  if (!(pageHeight > 0) || !(height > 0)) return 1

  return Math.max(1, Math.ceil((height - PDF_PAGE_SAFETY_PX) / pageHeight))
}

/**
 * How many sheets the signature certificate prints on, or 0 without one.
 *
 * It is not a content page, but it is in the file, so it is in the count.
 * Leaving it out had a two-page form's footer read "עמוד 1 מתוך 2" while the
 * phone's PDF viewer showed "1 מתוך 3". A long approval chain or audit trail
 * can run it past one sheet, which only the layout can tell; when nothing can
 * be measured each of its pages counts as the one sheet it nearly always is.
 */
export function pdfCertificateSheets(root, view) {
  const pages = pdfCertificatePages(root)
  let sheets = 0
  for (let i = 0; i < pages.length; i += 1) sheets += certificatePageSheets(pages[i], view)
  return sheets
}

/**
 * Ratio between painted and laid-out pixels.
 *
 * The editor preview scales the sheet to fit its panel. `getBoundingClientRect()`
 * reports painted pixels and `getComputedStyle()` reports laid-out ones, so
 * every rect has to be divided by this before it can be compared against a
 * budget derived from the stylesheet.
 */
function layoutScale(el, view) {
  const width = parseFloat(view.getComputedStyle(el).width)
  const painted = el.getBoundingClientRect().width
  if (!width || !painted) return 1
  const scale = painted / width
  return scale > 0.01 ? scale : 1
}

/**
 * Where a block sits on the page.
 *
 * The read-only Vue preview wraps every block in a `display: contents` track,
 * which generates no box: its rect is all zeros, and measuring that would pack
 * the whole document onto one ever-taller page. The blocks inside the track are
 * what was laid out, so their union is the row it stands for.
 */
function blockRect(el, view) {
  const rect = el.getBoundingClientRect()
  if (rect.height > 0 || rect.width > 0 || !el.children || !el.children.length) return rect
  if (view.getComputedStyle(el).display !== 'contents') return rect
  let top = Infinity
  let bottom = -Infinity
  for (let i = 0; i < el.children.length; i += 1) {
    const inner = blockRect(el.children[i], view)
    if (!(inner.height > 0) && !(inner.width > 0)) continue
    if (inner.top < top) top = inner.top
    if (inner.bottom > bottom) bottom = inner.bottom
  }
  if (top === Infinity) return rect
  return { top, bottom, height: bottom - top }
}

/**
 * Read the laid-out document: its rows, and how much room a page has for them.
 *
 * Returns `null` when there is nothing measurable, which is the caller's cue to
 * leave the estimated layout alone.
 */
export function readPdfLayout(root, view) {
  const win = view || (typeof window !== 'undefined' ? window : null)
  if (!win) return null

  const pages = pdfContentPages(root)
  if (!pages.length) return null

  const firstBody = pages[0].querySelector('.pdf-page__body')
  if (!firstBody) return null

  const scale = layoutScale(pages[0], win)
  const px = (el) => el.getBoundingClientRect()

  // A hidden or not-yet-laid-out container reports every rect as zero. Packing
  // zero-height rows would silently collapse the whole document onto page one,
  // so treat it as "nothing measurable" and keep the estimated layout.
  const firstRect = px(pages[0])
  if (!(firstRect.height > 0) || !(firstRect.width > 0)) return null

  const pageStyle = win.getComputedStyle(pages[0])
  const pageHeight = parseFloat(pageStyle.minHeight) || 0
  const padTop = parseFloat(pageStyle.paddingTop) || 0
  const padBottom = parseFloat(pageStyle.paddingBottom) || 0
  const rowGap = parseFloat(win.getComputedStyle(firstBody).rowGap) || 0
  if (!pageHeight) return null

  // The footer is laid out after the body and pushed down by its own margin;
  // both come out of the body's budget.
  let footerCost = 0
  const footer = pages[0].querySelector('.pdf-page__footer')
  if (footer) {
    footerCost = px(footer).height / scale + (parseFloat(win.getComputedStyle(footer).marginTop) || 0)
  }

  // Everything page one spends above the body — the meta strip, branding, title,
  // description and the rule under them.
  const headerCost = Math.max(0, (px(firstBody).top - px(pages[0]).top) / scale - padTop)

  const free = pageHeight - padTop - padBottom - footerCost - PDF_PAGE_SAFETY_PX
  const budgets = {
    firstPageBudget: free - headerCost,
    laterPageBudget: free,
    rowGap,
    // Carried through for `sheetsForSplitRow`: the chrome a split page pays
    // only on its last fragment, and the full box a middle fragment gets.
    pageHeight,
    deferredCost: padBottom + footerCost + PDF_PAGE_SAFETY_PX,
  }
  if (!(budgets.laterPageBudget > 0)) return null

  // A row never straddles a page, so each page's own rows concatenate into the
  // document's full row list — no need to take the document apart to measure it.
  const rows = []
  for (let p = 0; p < pages.length; p += 1) {
    const body = pages[p].querySelector('.pdf-page__body')
    if (!body) continue
    const run = pages[p].getAttribute(PDF_RUN_ATTR) || '0'
    const bodyTop = px(body).top
    const measured = []
    for (let c = 0; c < body.children.length; c += 1) {
      const el = body.children[c]
      const rect = blockRect(el, win)
      measured.push({ el, top: (rect.top - bodyTop) / scale, height: rect.height / scale })
    }
    const pageRows = groupRowsByOffset(measured)
    for (let r = 0; r < pageRows.length; r += 1) {
      const row = pageRows[r]
      rows.push({
        run,
        height: row.height,
        items: measured.slice(row.start, row.end).map((m) => m.el),
      })
    }
  }

  if (!rows.length) return null

  // Author-placed breaks are the only thing that forces a page, and a run change
  // is exactly where one sits. Deriving the break from the run rather than from
  // the current page boundaries is what makes repagination idempotent.
  for (let r = 0; r < rows.length - 1; r += 1) {
    rows[r].hardBreakAfter = rows[r].run !== rows[r + 1].run
  }

  return { pages, rows, budgets, scale }
}

/* ─────────────────────────────────────────────────────────── DOM rewriting ── */

/**
 * Rewrite the document so its pages match `packed`.
 *
 * Page one keeps the header it was built with; continuation pages are cloned
 * from a stripped copy of it, so branding, footer markup and RTL wiring stay
 * byte-identical to what the builder emitted.
 */
export function applyPdfPages(root, layout, packed) {
  const { pages, rows } = layout
  const first = pages[0]
  const doc = root.ownerDocument

  // Capture the continuation template before anything moves.
  const template = first.cloneNode(false)
  const templateBody = first.querySelector('.pdf-page__body').cloneNode(false)
  const footer = first.querySelector('.pdf-page__footer')
  // A letterhead's header and footer belong on every page, not only page one.
  const chromeHead = first.querySelector('[data-pdf-page-chrome="head"]')
  const chromeFoot = first.querySelector('[data-pdf-page-chrome="foot"]')
  if (chromeHead) template.appendChild(chromeHead.cloneNode(true))
  template.appendChild(templateBody)
  if (footer) template.appendChild(footer.cloneNode(true))
  if (chromeFoot) template.appendChild(chromeFoot.cloneNode(true))

  const built = []
  for (let p = 0; p < packed.length; p += 1) {
    const page = p === 0 ? first : template.cloneNode(true)
    const body = page.querySelector('.pdf-page__body')
    const contents = []
    for (let r = packed[p].start; r < packed[p].end; r += 1) {
      for (let i = 0; i < rows[r].items.length; i += 1) contents.push(rows[r].items[i])
    }
    body.replaceChildren.apply(body, contents)
    page.setAttribute(PDF_RUN_ATTR, rows[packed[p].start].run)

    // A row that cannot fit any page has to be allowed to break, or the
    // browser's `break-inside: avoid` bounces it whole and leaves a near-empty
    // sheet behind — the very failure this module exists to remove.
    page.classList.toggle('pdf-page--overflowing', !!packed[p].overflows)
    // How many sheets this page really prints on. Read by the footer numbering
    // and by the editor preview, which warns the author that the block is
    // taller than a page and will be cut by the printer.
    const sheets = packed[p].sheets > 1 ? packed[p].sheets : 1
    if (sheets > 1) page.setAttribute(PDF_SHEETS_ATTR, String(sheets))
    else page.removeAttribute(PDF_SHEETS_ATTR)
    built.push(page)
  }

  const certificate = root.querySelector('.pdf-page--certificate')
  for (let p = 0; p < pages.length; p += 1) {
    if (built.indexOf(pages[p]) === -1 && pages[p].parentNode) pages[p].parentNode.removeChild(pages[p])
  }
  for (let p = 0; p < built.length; p += 1) {
    if (certificate) root.insertBefore(built[p], certificate)
    else root.appendChild(built[p])
  }

  renumberPdfFooters(root, built.length, doc)
  return built
}

/**
 * Rewrite every footer's "page N of M" from the emitted template.
 *
 * `total` is the number of content page elements, but a page holding a block
 * taller than A4 prints on several sheets. Numbering by elements would tell a
 * reader "page 3 of 5" on the fifth sheet of a seven-sheet document, so the
 * counter is derived from sheets whenever any page declares more than one.
 * The signature certificate's sheets close the count, and its footer, printed
 * on its last sheet, is the last page.
 */
export function renumberPdfFooters(root, total, doc) {
  const owner = doc || root.ownerDocument
  const template = owner && owner.documentElement
    ? owner.documentElement.getAttribute(PDF_PAGE_COUNTER_ATTR)
    : null
  if (!template) return

  const pages = pdfContentPages(root)
  const sheetsOf = (page) => {
    const declared = parseInt(page.getAttribute(PDF_SHEETS_ATTR) || '1', 10)
    return declared > 1 ? declared : 1
  }

  let sheetTotal = 0
  for (let p = 0; p < pages.length; p += 1) sheetTotal += sheetsOf(pages[p])
  // `total` stays authoritative when nothing overflows, so a caller passing a
  // count that predates a DOM edit still gets the behaviour it asked for.
  if (sheetTotal === pages.length) sheetTotal = total

  const view = owner ? owner.defaultView : null
  const certificates = pdfCertificatePages(root)
  const certificateSheets = certificates.map((page) => certificatePageSheets(page, view))
  let fileTotal = sheetTotal
  for (let c = 0; c < certificateSheets.length; c += 1) fileTotal += certificateSheets[c]
  const counter = (sheet) => template
    .split(PDF_PAGE_TOKEN).join(String(sheet))
    .split(PDF_TOTAL_TOKEN).join(String(fileTotal))

  let sheet = 0
  for (let p = 0; p < pages.length; p += 1) {
    // The footer sits after the body, so on a split page the browser prints it
    // on the *last* sheet of that split. Number it accordingly.
    sheet += sheetsOf(pages[p])
    const label = pages[p].querySelector('.pdf-page__footer-pages')
    if (!label) continue
    label.textContent = counter(sheet)
  }

  // The certificate closes the file, so its pages are numbered back from the
  // end: its last page is the file's last page.
  let remaining = fileTotal
  for (let c = certificates.length - 1; c >= 0; c -= 1) {
    const certificateLabel = certificates[c].querySelector('.pdf-page__footer-pages')
    if (certificateLabel) certificateLabel.textContent = counter(remaining)
    remaining -= certificateSheets[c]
  }
}

/* ──────────────────────────────────────────────────── the signature record ── */

/**
 * Pack the signature record's pieces onto sheets.
 *
 * `units` are the pieces in reading order, measured in laid-out pixels against
 * the record's body as one long page: `top` and `bottom` are offsets, `lead` is
 * what a piece costs above itself when it opens a sheet (its own margin, or the
 * repeated heading of a section it continues) and `trail` its bottom margin.
 * Consecutive pieces keep the spacing they had, so a sheet holding pieces
 * `start..end` needs `lead(start) + bottom(end) - top(start) + trail(end)`.
 *
 * Returns `[{ start, end, overflows }]`. A piece taller than any sheet gets a
 * sheet to itself and is reported as `overflows`, so the browser may cut it.
 */
export function packCertificateUnits(units, { firstSheetBudget, laterSheetBudget }) {
  const sheets = []
  if (!units.length) return sheets

  const budgetAt = (index) => (index === 0 ? firstSheetBudget : laterSheetBudget)
  const span = (start, end) => units[start].lead + units[end - 1].bottom - units[start].top + units[end - 1].trail
  const close = (start, end) => {
    sheets.push({ start, end, overflows: end - start === 1 && span(start, end) > budgetAt(sheets.length) })
  }

  let start = 0
  for (let i = 1; i < units.length; i += 1) {
    if (span(start, i + 1) > budgetAt(sheets.length)) {
      close(start, i)
      start = i
    }
  }
  close(start, units.length)
  return sheets
}

const hasClass = (el, name) => !!(el && el.classList && el.classList.contains(name))

// The lists a record section may break between the entries of: the steps of a
// signing chain, the events of an audit trail, the facts of a grid.
const isEntryList = (el) => hasClass(el, 'pdf-certificate__audit-list') || hasClass(el, 'pdf-certificate__grid')

/**
 * Read the record as the pieces it may break between.
 *
 * It breaks between the facts of its grid and between whole sections (the
 * fingerprint, the signing chain, the audit trail). A section breaks inside
 * only when it is taller than a sheet by itself, and then only between its
 * entries, so a signer's step (the signature over the stamp and every line
 * about it) always prints whole. The introduction stays with the first fact,
 * a section's heading with its first entry, and the closing legal note with
 * whatever precedes it, so no sheet opens on the note alone.
 *
 * Returns `null` when the record cannot be measured.
 */
export function readPdfCertificate(certificate, view) {
  const win = view || (typeof window !== 'undefined' ? window : null)
  if (!win || !certificate || !certificate.querySelector) return null

  const body = certificate.querySelector('.pdf-page__body')
  if (!body) return null

  const box = certificate.getBoundingClientRect()
  if (!(box.height > 0) || !(box.width > 0)) return null

  const scale = layoutScale(certificate, win)
  const style = win.getComputedStyle(certificate)
  const pageHeight = parseFloat(style.minHeight) || 0
  if (!pageHeight) return null
  const padTop = parseFloat(style.paddingTop) || 0
  const padBottom = parseFloat(style.paddingBottom) || 0

  let footerCost = 0
  const footer = certificate.querySelector('.pdf-page__footer')
  if (footer) {
    footerCost = footer.getBoundingClientRect().height / scale + (parseFloat(win.getComputedStyle(footer).marginTop) || 0)
  }

  const bodyTop = body.getBoundingClientRect().top
  // The first sheet also carries the record's strip and title.
  const headerCost = Math.max(0, (bodyTop - box.top) / scale - padTop)
  const free = pageHeight - padTop - padBottom - footerCost - PDF_PAGE_SAFETY_PX
  const budgets = { firstSheetBudget: free - headerCost, laterSheetBudget: free }
  if (!(budgets.laterSheetBudget > 0)) return null

  const at = (el) => {
    const rect = el.getBoundingClientRect()
    return { top: (rect.top - bodyTop) / scale, bottom: (rect.bottom - bodyTop) / scale }
  }
  const margin = (el, side) => parseFloat(win.getComputedStyle(el)[side]) || 0

  const units = []
  const headings = new Map()
  const push = (parts, lead, glue) => {
    const last = parts[parts.length - 1].el
    units.push({
      parts,
      top: at(parts[0].el).top,
      bottom: at(last).bottom,
      lead,
      trail: margin(last, 'marginBottom'),
      glueNext: !!glue.next,
      gluePrev: !!glue.prev,
    })
  }

  for (let c = 0; c < body.children.length; c += 1) {
    const child = body.children[c]

    if (hasClass(child, 'pdf-certificate__grid') && child.children.length) {
      // The grid's own rule sits above its first fact, and above the first
      // fact of every sheet it continues on.
      const lead = margin(child, 'marginTop') + (at(child.children[0]).top - at(child).top)
      for (let r = 0; r < child.children.length; r += 1) {
        push([{ el: child.children[r], section: null, list: child }], lead, {})
      }
      continue
    }

    if (hasClass(child, 'pdf-certificate__audit')) {
      const whole = at(child)
      const lead = margin(child, 'marginTop')
      if (lead + whole.bottom - whole.top + margin(child, 'marginBottom') <= budgets.laterSheetBudget) {
        push([{ el: child, section: null, list: null }], lead, {})
        continue
      }

      const lines = []
      for (let k = 0; k < child.children.length; k += 1) {
        const part = child.children[k]
        if (isEntryList(part) && part.children.length) {
          for (let e = 0; e < part.children.length; e += 1) {
            lines.push({ el: part.children[e], section: child, list: part, entry: true })
          }
        } else {
          lines.push({ el: part, section: child, list: null, entry: false })
        }
      }
      let firstEntry = -1
      let lastEntry = -1
      for (let k = 0; k < lines.length; k += 1) {
        if (!lines[k].entry) continue
        if (firstEntry === -1) firstEntry = k
        lastEntry = k
      }
      const heading = []
      for (let k = 0; k < firstEntry; k += 1) heading.push(lines[k].el)
      headings.set(child, heading)
      // A sheet that continues the section repeats its heading above the entries.
      const reopen = lead + (firstEntry > 0 ? at(lines[firstEntry].el).top - whole.top : 0)
      for (let k = 0; k < lines.length; k += 1) {
        push([lines[k]], k === 0 ? lead : reopen, {
          next: firstEntry !== -1 && k < firstEntry,
          prev: lastEntry !== -1 && k > lastEntry,
        })
      }
      continue
    }

    push([{ el: child, section: null, list: null }], margin(child, 'marginTop'), {
      next: hasClass(child, 'pdf-certificate__intro'),
      prev: hasClass(child, 'pdf-certificate__legal') || hasClass(child, 'pdf-certificate__verify'),
    })
  }

  // Glued pieces travel together, unless together they could not fit any sheet.
  const merged = []
  for (let u = 0; u < units.length; u += 1) {
    const unit = units[u]
    const prev = merged[merged.length - 1]
    const fits = prev && prev.lead + unit.bottom - prev.top + unit.trail <= budgets.laterSheetBudget
    if (prev && (prev.glueNext || unit.gluePrev) && fits) {
      prev.parts = prev.parts.concat(unit.parts)
      prev.bottom = unit.bottom
      prev.trail = unit.trail
      prev.glueNext = unit.glueNext
      continue
    }
    merged.push(unit)
  }

  return { units: merged, budgets, headings }
}

/**
 * Rewrite the record so its pieces sit on `sheets`.
 *
 * The first page keeps its strip and title. Each further page is a copy of
 * the record's own page (its letterhead, paper and footer) holding the next
 * pieces, and a section that carries on from the sheet before repeats its
 * heading, marked as continued, the way a table repeats its header row.
 */
export function applyCertificateSheets(certificate, units, sheets, headings) {
  const body = certificate.querySelector('.pdf-page__body')
  const footer = certificate.querySelector('.pdf-page__footer')
  const chromeHead = certificate.querySelector('[data-pdf-page-chrome="head"]')
  const chromeFoot = certificate.querySelector('[data-pdf-page-chrome="foot"]')

  const template = certificate.cloneNode(false)
  if (chromeHead) template.appendChild(chromeHead.cloneNode(true))
  template.appendChild(body.cloneNode(false))
  if (footer) template.appendChild(footer.cloneNode(true))
  if (chromeFoot) template.appendChild(chromeFoot.cloneNode(true))

  // The word the document uses for a block that carries on, "(continued)".
  const continued = certificate.getAttribute('data-pdf-continued')

  const placed = new Set()
  const built = []
  for (let s = 0; s < sheets.length; s += 1) {
    const page = s === 0 ? certificate : template.cloneNode(true)
    const target = page.querySelector('.pdf-page__body')
    target.replaceChildren()

    const holders = new Map()
    const holderFor = (container, parent) => {
      let holder = holders.get(container)
      if (holder) return holder
      if (placed.has(container)) {
        holder = container.cloneNode(false)
        const heading = (headings && headings.get(container)) || []
        for (let h = 0; h < heading.length; h += 1) holder.appendChild(heading[h].cloneNode(true))
        const label = heading.length ? holder.firstElementChild : null
        if (continued && label) {
          const mark = label.ownerDocument.createElement('span')
          mark.className = 'pdf-block__label-continued'
          mark.textContent = continued
          label.appendChild(mark)
        }
      } else {
        holder = container
        holder.replaceChildren()
        placed.add(container)
      }
      parent.appendChild(holder)
      holders.set(container, holder)
      return holder
    }

    for (let u = sheets[s].start; u < sheets[s].end; u += 1) {
      const parts = units[u].parts
      for (let p = 0; p < parts.length; p += 1) {
        let parent = target
        if (parts[p].section) parent = holderFor(parts[p].section, parent)
        if (parts[p].list) parent = holderFor(parts[p].list, parent)
        parent.appendChild(parts[p].el)
      }
    }

    page.classList.toggle('pdf-page--overflowing', !!sheets[s].overflows)
    built.push(page)
  }

  let anchor = certificate
  for (let s = 1; s < built.length; s += 1) {
    anchor.parentNode.insertBefore(built[s], anchor.nextSibling)
    anchor = built[s]
  }
  return built
}

/**
 * Deal a signature record taller than a sheet onto whole sheets.
 *
 * Left to the browser, an over-tall record is simply cut: the rest lands at
 * the very top of the next sheet with no margin and no letterhead, and the
 * footer follows it mid-sheet. A stamp, a letterhead, a phone's long user
 * agent or a round of several stamped signatures each make that likely.
 * Returns whether the record changed.
 */
export function repaginatePdfCertificate(root, view) {
  const win = view || (typeof window !== 'undefined' ? window : null)
  const pages = pdfCertificatePages(root)
  // None, or already dealt onto sheets.
  if (!win || pages.length !== 1) return false
  if (certificatePageSheets(pages[0], win) <= 1) return false

  const record = readPdfCertificate(pages[0], win)
  if (!record) return false
  const sheets = packCertificateUnits(record.units, record.budgets)
  if (sheets.length < 2) return false

  applyCertificateSheets(pages[0], record.units, sheets, record.headings)
  return true
}

/**
 * Measure the rendered document and repack its pages. Returns the page count,
 * or `null` when there was nothing to correct.
 */
export function repaginatePdfDocument(root, view) {
  const layout = readPdfLayout(root, view)
  if (!layout) return null
  const packed = packRowsIntoPages(layout.rows, layout.budgets)
  if (!packed.length) return null
  applyPdfPages(root, layout, packed)
  if (repaginatePdfCertificate(root, view)) renumberPdfFooters(root, packed.length, root.ownerDocument)
  return packed.length
}

/* ──────────────────────────────────────────────────────────────── bootstrap ── */

/**
 * Repaginate a standalone printable document once it can be measured honestly.
 *
 * Wrapping and therefore pagination move when the Hebrew webfont swaps in or a
 * logo finally decides its height, so measuring has to wait for both. The
 * timeout is deliberate: a document that renders with a fallback face is worth
 * far more than one that never prints.
 */
export function bootPdfAutoPagination(view) {
  const win = view || (typeof window !== 'undefined' ? window : null)
  if (!win || !win.document) return
  const doc = win.document
  if (!doc.documentElement.hasAttribute(PDF_AUTOPAGINATE_ATTR)) return

  let settled = false
  const finish = () => {
    if (settled) return
    settled = true
    try {
      const root = doc.querySelector('.pdf-document')
      if (root) repaginatePdfDocument(root, win)
    } catch (error) {
      // The estimated layout is a usable document. Never withhold it.
      if (win.console && win.console.warn) win.console.warn('PDF repagination skipped:', error)
    }
    doc.documentElement.setAttribute(PDF_PAGINATED_ATTR, PDF_PAGINATED_READY)
  }

  const cap = win.setTimeout(finish, 5000)
  let pending = 1
  const step = () => {
    pending -= 1
    if (pending > 0) return
    win.clearTimeout(cap)
    finish()
  }

  const images = doc.images || []
  for (let i = 0; i < images.length; i += 1) {
    if (images[i].complete) continue
    pending += 1
    images[i].addEventListener('load', step)
    images[i].addEventListener('error', step)
  }
  if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
    pending += 1
    doc.fonts.ready.then(step, step)
  }
  step()
}

// Runs only inside the standalone printable document, which opts in via the
// attribute above. Importing this module anywhere else does nothing.
if (typeof document !== 'undefined' && document.documentElement && document.documentElement.hasAttribute(PDF_AUTOPAGINATE_ATTR)) {
  bootPdfAutoPagination(typeof window !== 'undefined' ? window : undefined)
}
