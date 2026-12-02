// @vitest-environment jsdom
/*
| Formy — measured pagination, the pure parts.
|
| The browser-backed companion (`test/browser/pdf-pagination.test.ts`) proves the
| whole pipeline against real Chromium layout. This file pins the logic that does
| not need a browser, so a mistake in the packing maths fails in the fast suite
| rather than only in the one CI step that installs a browser.
|
| Context: the estimate this replaced charged every rich-text block a flat 1.6
| rows. A customer's 4-page form printed as 6 sheets, with a near-blank sheet 2
| and a clause cut in half on sheet 4.
*/

import { describe, it, expect } from 'vitest'

import {
  PDF_PAGE_COUNTER_ATTR,
  PDF_PAGE_TOKEN,
  PDF_ROW_TOLERANCE_PX,
  PDF_SHEETS_ATTR,
  PDF_TOTAL_TOKEN,
  groupRowsByOffset,
  packCertificateUnits,
  packRowsIntoPages,
  pdfCertificatePages,
  pdfCertificateSheets,
  pdfContentPages,
  readPdfLayout,
  renumberPdfFooters,
  repaginatePdfCertificate,
  stripModuleExports,
  sheetsForSplitRow,
} from '../../lib/forms/pdf/measuredPagination.js'

const rows = (...heights: Array<number | { height: number; run?: string; hardBreakAfter?: boolean }>) =>
  heights.map((h) => (typeof h === 'number' ? { height: h, run: '0' } : { run: '0', ...h }))

describe('groupRowsByOffset', () => {
  it('groups items that share a top offset into one visual row', () => {
    const grouped = groupRowsByOffset([
      { top: 0, height: 40 },
      { top: 0, height: 56 },
      { top: 70, height: 30 },
    ])

    expect(grouped).toHaveLength(2)
    // A row is as tall as its tallest item — that is what the page pays for.
    expect(grouped[0]).toMatchObject({ top: 0, height: 56, start: 0, end: 2 })
    expect(grouped[1]).toMatchObject({ top: 70, height: 30, start: 2, end: 3 })
  })

  it('absorbs sub-pixel grid rounding', () => {
    const grouped = groupRowsByOffset([
      { top: 100, height: 20 },
      { top: 100 + PDF_ROW_TOLERANCE_PX / 2, height: 20 },
    ])

    expect(grouped).toHaveLength(1)
  })

  it('does not merge rows a whole pixel-tolerance apart', () => {
    const grouped = groupRowsByOffset([
      { top: 100, height: 20 },
      { top: 100 + PDF_ROW_TOLERANCE_PX, height: 20 },
    ])

    expect(grouped).toHaveLength(2)
  })

  it('returns nothing for nothing', () => {
    expect(groupRowsByOffset([])).toEqual([])
  })
})

describe('packRowsIntoPages', () => {
  const budgets = { firstPageBudget: 100, laterPageBudget: 200, rowGap: 10 }

  it('charges page one less, because page one carries the header', () => {
    const packed = packRowsIntoPages(rows(60, 60, 60), budgets)

    // 60 fits page one; 60 + gap + 60 fits a later page.
    expect(packed.map((p) => [p.start, p.end])).toEqual([[0, 1], [1, 3]])
  })

  it('charges the row gap to every row but the first on a page', () => {
    // Without the gap these three would fit one later page exactly (3 * 60 <
    // 200 is false, so use a case where the gap is what tips it).
    const packed = packRowsIntoPages(rows(95, 95), { firstPageBudget: 200, laterPageBudget: 200, rowGap: 20 })

    expect(packed).toHaveLength(2)
  })

  it('never leaves a page empty, even when the first row already exceeds it', () => {
    const packed = packRowsIntoPages(rows(500), budgets)

    expect(packed).toHaveLength(1)
    expect(packed[0]).toMatchObject({ start: 0, end: 1, overflows: true })
  })

  it('reports how many sheets an over-tall block will be cut into', () => {
    // 100 of budget on page one, then 200 per continuation sheet:
    // 500 = 100 + 200 + 200 → 3 sheets exactly.
    expect(packRowsIntoPages(rows(500), budgets)[0].sheets).toBe(3)
    // 101 spills a single pixel onto a second sheet.
    expect(packRowsIntoPages(rows(101), budgets)[0].sheets).toBe(2)
    // Exactly the budget is one sheet and does not overflow at all.
    expect(packRowsIntoPages(rows(100), budgets)[0]).toMatchObject({ overflows: false, sheets: 1 })
  })

  it('reports one sheet for every page that fits', () => {
    const packed = packRowsIntoPages(rows(60, 190, 190), budgets)

    packed.forEach((page) => {
      expect(page.sheets).toBe(1)
      expect(page.overflows).toBe(false)
    })
  })

  it('closes the page after an author page break', () => {
    const packed = packRowsIntoPages(
      rows(20, { height: 20, hardBreakAfter: true }, 20),
      { firstPageBudget: 1000, laterPageBudget: 1000, rowGap: 0 },
    )

    expect(packed.map((p) => [p.start, p.end])).toEqual([[0, 2], [2, 3]])
  })

  it('drops a page break in the last row rather than emitting a blank sheet', () => {
    const packed = packRowsIntoPages(
      rows(20, { height: 20, hardBreakAfter: true }),
      { firstPageBudget: 1000, laterPageBudget: 1000, rowGap: 0 },
    )

    expect(packed).toHaveLength(1)
  })

  it('returns nothing for nothing', () => {
    expect(packRowsIntoPages([], budgets)).toEqual([])
  })
})

/* ─────────────────────────────────────────────────────────────── DOM parts ── */

function buildDocument(pageCount: number, { sheets = {} as Record<number, number> } = {}) {
  document.documentElement.setAttribute(
    PDF_PAGE_COUNTER_ATTR,
    `עמוד ${PDF_PAGE_TOKEN} מתוך ${PDF_TOTAL_TOKEN}`,
  )
  const root = document.createElement('div')
  root.className = 'pdf-document'
  for (let i = 0; i < pageCount; i += 1) {
    const page = document.createElement('div')
    page.className = 'pdf-page'
    if (sheets[i] > 1) page.setAttribute(PDF_SHEETS_ATTR, String(sheets[i]))
    const label = document.createElement('span')
    label.className = 'pdf-page__footer-pages'
    page.appendChild(label)
    root.appendChild(page)
  }
  document.body.replaceChildren(root)

  return root
}

const labels = (root: HTMLElement) =>
  [...root.querySelectorAll('.pdf-page__footer-pages')].map((el) => el.textContent)

function appendCertificate(root: HTMLElement) {
  const certificate = document.createElement('div')
  certificate.className = 'pdf-page pdf-page--certificate'
  const label = document.createElement('span')
  label.className = 'pdf-page__footer-pages'
  label.textContent = 'תעודת חתימה'
  certificate.appendChild(label)
  root.appendChild(certificate)

  return certificate
}

// A laid-out page as the browser reports it: `min-height` is one A4 sheet and
// `width` is the laid-out width the painted rect is compared against.
const fakeView = (minHeight: string, width = '800px') =>
  ({ getComputedStyle: () => ({ minHeight, width }) }) as unknown as Window

describe('renumberPdfFooters', () => {
  it('numbers plain pages 1..N', () => {
    const root = buildDocument(3)
    renumberPdfFooters(root, 3, document)

    expect(labels(root)).toEqual(['עמוד 1 מתוך 3', 'עמוד 2 מתוך 3', 'עמוד 3 מתוך 3'])
  })

  it('counts in sheets once a page declares it will be cut', () => {
    // Page 2 prints on three sheets, so the document is five sheets long and
    // page 3's footer lands on sheet 5 — not on sheet 3.
    const root = buildDocument(3, { sheets: { 1: 3 } })
    renumberPdfFooters(root, 3, document)

    expect(labels(root)).toEqual(['עמוד 1 מתוך 5', 'עמוד 4 מתוך 5', 'עמוד 5 מתוך 5'])
  })

  it('counts the certificate as the last page of the file', () => {
    // A phone's PDF viewer counts every page in the file. Leaving the
    // certificate out had the footer say "עמוד 1 מתוך 2" beside "1 מתוך 3".
    const root = buildDocument(2)
    const certificate = appendCertificate(root)

    expect(pdfContentPages(root)).toHaveLength(2)

    renumberPdfFooters(root, 2, document)
    expect(labels(root)).toEqual(['עמוד 1 מתוך 3', 'עמוד 2 מתוך 3', 'עמוד 3 מתוך 3'])
    expect(certificate.querySelector('.pdf-page__footer-pages')?.textContent).toBe('עמוד 3 מתוך 3')
  })

  it('adds every sheet a long certificate prints on, after split content pages', () => {
    // Page 2 prints on two sheets and the certificate on two more.
    const root = buildDocument(2, { sheets: { 1: 2 } })
    const certificate = appendCertificate(root)
    certificate.getBoundingClientRect = () => ({ width: 800, height: 1500 }) as DOMRect
    const owner = { documentElement: document.documentElement, defaultView: fakeView('1000px') }

    renumberPdfFooters(root, 2, owner as unknown as Document)
    expect(labels(root)).toEqual(['עמוד 1 מתוך 5', 'עמוד 3 מתוך 5', 'עמוד 5 מתוך 5'])
  })

  it('does nothing when the document carries no counter template', () => {
    const root = buildDocument(2)
    document.documentElement.removeAttribute(PDF_PAGE_COUNTER_ATTR)

    renumberPdfFooters(root, 2, document)
    expect(labels(root)).toEqual(['', ''])
  })
})

describe('pdfCertificateSheets', () => {
  const certificateOf = (height: number, width = 800) => {
    const root = buildDocument(1)
    const certificate = appendCertificate(root)
    certificate.getBoundingClientRect = () => ({ width, height }) as DOMRect

    return root
  }

  it('is zero for a document without a certificate', () => {
    expect(pdfCertificateSheets(buildDocument(2), fakeView('1000px'))).toBe(0)
  })

  it('counts one sheet when nothing can be measured', () => {
    // jsdom lays nothing out, and the build-time count assumes one sheet too.
    expect(pdfCertificateSheets(certificateOf(0), window)).toBe(1)
    expect(pdfCertificateSheets(certificateOf(1500), null)).toBe(1)
  })

  it('is one sheet while the certificate fits its page', () => {
    expect(pdfCertificateSheets(certificateOf(1000), fakeView('1000px'))).toBe(1)
    // Sub-pixel rounding past the page height is not another sheet.
    expect(pdfCertificateSheets(certificateOf(1003), fakeView('1000px'))).toBe(1)
  })

  it('counts each further sheet a long chain or audit trail runs onto', () => {
    expect(pdfCertificateSheets(certificateOf(1500), fakeView('1000px'))).toBe(2)
    expect(pdfCertificateSheets(certificateOf(2100), fakeView('1000px'))).toBe(3)
  })

  it('measures in laid-out pixels inside a scaled preview', () => {
    // Painted at half size: 1050 painted px are 2100 laid-out px.
    expect(pdfCertificateSheets(certificateOf(1050, 400), fakeView('1000px'))).toBe(3)
  })
})

describe('readPdfLayout', () => {
  it('refuses to measure a document that is not laid out', () => {
    // jsdom reports every rect as zero. Measuring it anyway would collapse the
    // whole document onto page one, which is worse than keeping the estimate.
    const root = buildDocument(2)
    const body = document.createElement('div')
    body.className = 'pdf-page__body'
    root.querySelector('.pdf-page')!.appendChild(body)

    expect(readPdfLayout(root, window)).toBeNull()
  })

  it('returns null when there is nothing to measure', () => {
    const root = document.createElement('div')
    expect(readPdfLayout(root, window)).toBeNull()
  })

  it('measures a block inside a box-less track by what the block lays out', () => {
    // The read-only preview (the letterhead preview, batch fill) wraps every
    // block in a `display: contents` track. Its own rect is all zeros; read
    // as-is, every row is 0px tall and a long form packs onto one page.
    const rect = (top: number, height: number, width = 700) => () =>
      ({ top, bottom: top + height, height, width, left: 0, right: width, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    const root = buildDocument(1)
    const page = root.querySelector('.pdf-page') as HTMLElement
    Object.assign(page.style, { width: '794px', minHeight: '1122.5px', paddingTop: '68px', paddingBottom: '68px' })
    page.getBoundingClientRect = rect(0, 1122.5, 794)
    const body = document.createElement('div')
    body.className = 'pdf-page__body'
    body.getBoundingClientRect = rect(68, 900)
    page.appendChild(body)
    for (let i = 0; i < 6; i += 1) {
      const track = document.createElement('div')
      track.className = 'pdf-block-track'
      track.style.display = 'contents'
      track.getBoundingClientRect = rect(0, 0, 0)
      const block = document.createElement('div')
      block.className = 'pdf-block'
      block.getBoundingClientRect = rect(68 + i * 300, 280)
      track.appendChild(block)
      body.appendChild(track)
    }

    const layout = readPdfLayout(root, window)

    expect(layout?.rows.map((row) => Math.round(row.height))).toEqual([280, 280, 280, 280, 280, 280])
    expect(packRowsIntoPages(layout!.rows, layout!.budgets)).toHaveLength(2)
  })
})

describe('stripModuleExports', () => {
  it('turns the module into a classic script for the file:// print surfaces', () => {
    // Browsershot renders from a file:// temp file, where `type="module"` is
    // blocked, so the inlined copy has to parse as a classic script.
    const stripped = stripModuleExports('export const A = 1\nexport function b() {}\nconst c = 2\n')

    expect(stripped).toBe('const A = 1\nfunction b() {}\nconst c = 2\n')
  })

  it('leaves the word "export" inside a string alone', () => {
    expect(stripModuleExports('const label = "export this"')).toBe('const label = "export this"')
  })
})

/*
  A4 at 96dpi, with the real `pdf.css` chrome. These are the numbers a printed
  page actually has, not round ones — the whole point of the module is that
  guessed constants are what caused the original bug.
*/
const A4 = {
  pageHeight: 1122.5,
  deferredCost: 68 + 43.7 + 4, // bottom padding + footer + safety
}
const STANDALONE_BUDGET = A4.pageHeight - 68 - A4.deferredCost // 938.8

describe('how many sheets an over-tall block really takes', () => {
  /*
    Measured in Chromium: one full-width RTL rich-text block of N characters,
    printed to A4, counting the pages in the resulting file. The naive model —
    charging every continuation sheet the standalone page budget — matches the
    first three rows and then runs a sheet ahead, because a continuation sheet
    does not re-pay the page's padding or its footer. `box-decoration-break`
    defaults to `slice`.

    Getting this wrong is not cosmetic: the number is printed into the exported
    document's own footer.
  */
  const measured: Array<[number, number]> = [
    [911, 1],
    [1804, 2],
    [2417, 3],
    [3012, 3],
    [3905, 4],
    [4816, 5],
    [6006, 6],
  ]

  it.each(measured)('a %ipx block prints on %i sheets', (height, expected) => {
    expect(sheetsForSplitRow(height, { budget: STANDALONE_BUDGET, ...A4 })).toBe(expected)
  })

  it('never reports a split for a row that fits', () => {
    expect(sheetsForSplitRow(STANDALONE_BUDGET, { budget: STANDALONE_BUDGET, ...A4 })).toBe(1)
    expect(sheetsForSplitRow(1, { budget: STANDALONE_BUDGET, ...A4 })).toBe(1)
  })

  it('falls back to a standalone page per sheet when geometry is unknown', () => {
    // Over-counts, deliberately: erring toward more sheets can only split
    // earlier, never promise a sheet that does not exist.
    const noGeometry = { budget: 1000, laterPageBudget: 1000 }
    expect(sheetsForSplitRow(2000, noGeometry)).toBe(2)
    expect(sheetsForSplitRow(2001, noGeometry)).toBe(3)
    expect(sheetsForSplitRow(2000, { budget: 1000, laterPageBudget: 0 })).toBe(1)
  })

  it('grows by one sheet per full page of extra height, not faster', () => {
    // The compounding error in the naive model showed up exactly here.
    let previous = sheetsForSplitRow(1500, { budget: STANDALONE_BUDGET, ...A4 })
    for (let height = 1500; height < 12_000; height += A4.pageHeight) {
      const next = sheetsForSplitRow(height + A4.pageHeight, { budget: STANDALONE_BUDGET, ...A4 })
      expect(next - previous).toBe(1)
      previous = next
    }
  })

  it('reaches packRowsIntoPages, so the page carries the corrected count', () => {
    const [page] = packRowsIntoPages([{ height: 3012 }], {
      firstPageBudget: STANDALONE_BUDGET,
      laterPageBudget: STANDALONE_BUDGET,
      ...A4,
    })

    expect(page.overflows).toBe(true)
    expect(page.sheets).toBe(3)
  })
})

/* ──────────────────────────────────────────────────── the signature record ── */

/*
  The record was built as one page and left to the browser when it ran past
  A4. A stamp row, a letterhead and a phone's two-line user agent did that to
  an ordinary one-signer record: its closing note and footer were cut onto a
  third sheet, at the very top, with no letterhead. A round of several signers
  over their stamps (each signature about 10 cm wide) can need several sheets.
*/

describe('packCertificateUnits', () => {
  const unit = (top: number, bottom: number, lead = 0, trail = 0) => ({ top, bottom, lead, trail })

  it('keeps a record that fits on its one sheet', () => {
    const sheets = packCertificateUnits([unit(0, 100), unit(100, 250)], { firstSheetBudget: 300, laterSheetBudget: 400 })

    expect(sheets).toEqual([{ start: 0, end: 2, overflows: false }])
  })

  it('opens a sheet where the next piece would run past the budget, and charges what opens it', () => {
    const sheets = packCertificateUnits(
      [unit(0, 100), unit(100, 250), unit(270, 350, 20), unit(350, 500)],
      { firstSheetBudget: 300, laterSheetBudget: 260 },
    )

    // Sheet two: the third piece's own 20px margin, then 270..500 = 250px.
    expect(sheets).toEqual([
      { start: 0, end: 2, overflows: false },
      { start: 2, end: 4, overflows: false },
    ])
    expect(packCertificateUnits(
      [unit(0, 100), unit(100, 250), unit(270, 350, 40), unit(350, 500)],
      { firstSheetBudget: 300, laterSheetBudget: 260 },
    )).toHaveLength(3)
  })

  it('gives a piece taller than any sheet a sheet of its own, and says so', () => {
    const sheets = packCertificateUnits([unit(0, 100), unit(100, 900), unit(900, 950)], { firstSheetBudget: 300, laterSheetBudget: 400 })

    expect(sheets).toEqual([
      { start: 0, end: 1, overflows: false },
      { start: 1, end: 2, overflows: true },
      { start: 2, end: 3, overflows: false },
    ])
  })

  it('returns nothing for nothing', () => {
    expect(packCertificateUnits([], { firstSheetBudget: 300, laterSheetBudget: 400 })).toEqual([])
  })
})

describe('a signature record taller than its sheet', () => {
  // A block-flow stand-in for the browser: children stack top to bottom with
  // their margins, a leaf is as tall as its data-h, a page at least data-min.
  // The letterhead's head and foot are absolutely placed, so they take no room.
  function layOut(node: HTMLElement, top: number): number {
    const data = node.dataset
    let bottom: number
    if (data.h !== undefined) {
      bottom = top + Number(data.h)
    } else {
      let y = top + Number(data.pt || 0)
      for (const child of [...node.children] as HTMLElement[]) {
        y += Number(child.dataset.mt || 0)
        y = layOut(child, y)
        y += Number(child.dataset.mb || 0)
      }
      bottom = Math.max(y + Number(data.pb || 0), top + Number(data.min || 0))
    }
    node.getBoundingClientRect = () => ({ top, bottom, height: bottom - top, width: 800, left: 0, right: 800, x: 0, y: top }) as DOMRect
    return bottom
  }

  const layOutRecord = (root: HTMLElement) => {
    let y = 0
    for (const page of pdfCertificatePages(root) as HTMLElement[]) y = layOut(page, y)
  }

  const view = {
    getComputedStyle: (node: HTMLElement) => {
      const data = node.dataset || {}
      const px = (value?: string) => `${value || 0}px`
      return {
        minHeight: px(data.min),
        width: '800px',
        paddingTop: px(data.pt),
        paddingBottom: px(data.pb),
        marginTop: px(data.mt),
        marginBottom: px(data.mb),
      }
    },
  } as unknown as Window

  const el = (tag: string, className: string, data: Record<string, string | number> = {}, children: Element[] = [], text = '') => {
    const node = document.createElement(tag)
    node.className = className
    Object.entries(data).forEach(([key, value]) => { node.dataset[key] = String(value) })
    if (text) node.textContent = text
    children.forEach((child) => node.appendChild(child))
    return node
  }

  // The signing chain heads itself like the fingerprint; the audit trail has a label of its own.
  const section = (heading: string, items: Element[], note?: Element, label = 'pdf-certificate__audit-label') => el('div', 'pdf-certificate__audit', { mt: 18 }, [
    el('p', label, { h: 20, mb: 8 }, [], heading),
    el('ol', 'pdf-certificate__audit-list', { pt: 1 }, items),
    ...(note ? [note] : []),
  ])

  // Shaped like `renderCertificatePage`, on a letterhead's paper: a 1000px
  // sheet with 100px and 80px margins, so 776px of body on a later sheet.
  function record({ facts = 9, steps = 0, stepHeight = 160, events = 6 } = {}) {
    const root = buildDocument(2)
    const body = el('div', 'pdf-page__body pdf-certificate__body', {}, [
      el('p', 'pdf-certificate__intro', { h: 30, mb: 18 }, [], 'intro'),
      el('dl', 'pdf-certificate__grid', { pt: 1 }, Array.from({ length: facts }, (_, i) => el('div', 'pdf-certificate__row', { h: 36 }, [], `fact ${i + 1}`))),
      el('div', 'pdf-certificate__hash', { h: 90, mt: 18 }, [], 'hash'),
      ...(steps
        ? [section('chain', Array.from({ length: steps }, (_, i) => el('li', 'pdf-certificate__audit-item', { h: stepHeight }, [], `step ${i + 1}`)), undefined, 'pdf-certificate__hash-label')]
        : []),
      section(
        'audit',
        Array.from({ length: events }, (_, i) => el('li', 'pdf-certificate__audit-item', { h: 24 }, [], `event ${i + 1}`)),
        el('p', 'pdf-certificate__audit-note', { h: 20, mt: 8 }, [], 'audit note'),
      ),
      el('p', 'pdf-certificate__legal', { h: 40, mt: 18 }, [], 'legal'),
    ])
    root.appendChild(el('section', 'pdf-page pdf-page--certificate pdf-page--letterhead', { min: 1000, pt: 100, pb: 80, pdfContinued: '(המשך)' }, [
      el('div', 'pdf-letterhead pdf-letterhead--head', { h: 0, pdfPageChrome: 'head' }, [], 'letterhead'),
      el('div', 'pdf-page__meta', { h: 20, mb: 10 }, [], 'meta'),
      el('div', 'pdf-page__header', { h: 40, mb: 22 }, [], 'title'),
      body,
      el('div', 'pdf-page__footer', { h: 20, mt: 20 }, [el('span', 'pdf-page__footer-pages')]),
      el('div', 'pdf-letterhead pdf-letterhead--foot', { h: 0, pdfPageChrome: 'foot' }, [], 'contact'),
    ]))
    layOutRecord(root)
    return root
  }

  const pages = (root: HTMLElement) => pdfCertificatePages(root) as HTMLElement[]
  const texts = (scope: ParentNode, selector: string) => [...scope.querySelectorAll(selector)].map((node) => node.textContent)
  const owner = { documentElement: document.documentElement, defaultView: view } as unknown as Document

  it('leaves a record that fits its sheet alone', () => {
    const root = record({ facts: 6 })

    expect(repaginatePdfCertificate(root, view)).toBe(false)
    expect(pages(root)).toHaveLength(1)
  })

  it('deals it onto whole sheets, each with the letterhead and the footer', () => {
    const root = record()
    const before = texts(root, '.pdf-certificate__body *')

    expect(repaginatePdfCertificate(root, view)).toBe(true)
    layOutRecord(root)

    const [first, second] = pages(root)
    expect(pages(root)).toHaveLength(2)
    pages(root).forEach((page) => {
      expect(page.querySelector('[data-pdf-page-chrome="head"]')).not.toBeNull()
      expect(page.querySelector('[data-pdf-page-chrome="foot"]')).not.toBeNull()
      expect(page.querySelector('.pdf-page__footer')).not.toBeNull()
      expect(page.classList.contains('pdf-page--letterhead')).toBe(true)
      // Nothing runs past its sheet any more.
      expect(page.getBoundingClientRect().height).toBe(1000)
    })
    // The strip and the title open the record once.
    expect(first.querySelector('.pdf-page__header')).not.toBeNull()
    expect(second.querySelector('.pdf-page__header')).toBeNull()
    // The audit trail moved whole, and the closing note kept it company.
    expect(texts(second, '.pdf-certificate__body > *')).toEqual(['auditevent 1event 2event 3event 4event 5event 6audit note', 'legal'])
    // Nothing lost, nothing doubled, nothing reordered.
    expect(pages(root).flatMap((page) => texts(page, '.pdf-certificate__body *'))).toEqual(before)
  })

  it('never splits a signer\'s step, and repeats the chain\'s heading where it continues', () => {
    const root = record({ steps: 6, stepHeight: 160 })

    expect(repaginatePdfCertificate(root, view)).toBe(true)
    layOutRecord(root)

    pages(root).forEach((page) => expect(page.getBoundingClientRect().height).toBe(1000))
    // Every step printed once, whole, in order.
    expect(pages(root).flatMap((page) => texts(page, 'li')).filter((text) => text?.startsWith('step')))
      .toEqual(['step 1', 'step 2', 'step 3', 'step 4', 'step 5', 'step 6'])
    // Each sheet that carries steps names the chain above them, and a sheet
    // that carries it on says so, as a continued block does on a form page.
    const carrying = pages(root).filter((page) => texts(page, 'li').some((text) => text?.startsWith('step')))
    const headings = carrying.map((page) => {
      const chain = [...page.querySelectorAll('.pdf-certificate__audit')].find((node) => node.textContent?.includes('step'))
      return chain?.firstElementChild?.textContent
    })
    expect(headings).toEqual(['chain', ...carrying.slice(1).map(() => 'chain(המשך)')])
    expect(carrying.length).toBeGreaterThan(1)
    expect(pages(root).length).toBeGreaterThan(2)
  })

  it('numbers every sheet of the record as the end of the file', () => {
    const root = record({ steps: 6, stepHeight: 160 })
    repaginatePdfCertificate(root, view)
    layOutRecord(root)

    renumberPdfFooters(root, 2, owner)
    const total = 2 + pages(root).length
    expect(labels(root)).toEqual(Array.from({ length: total }, (_, i) => `עמוד ${i + 1} מתוך ${total}`))
    expect(pdfCertificateSheets(root, view)).toBe(pages(root).length)
  })

  it('does it once: a record already on its sheets is left alone', () => {
    const root = record({ steps: 6, stepHeight: 160 })
    repaginatePdfCertificate(root, view)
    layOutRecord(root)
    const count = pages(root).length

    expect(repaginatePdfCertificate(root, view)).toBe(false)
    expect(pages(root)).toHaveLength(count)
  })

  it('leaves a record it cannot measure as it was built', () => {
    const root = record()
    // jsdom lays nothing out: every rect is zero.
    pages(root).forEach((page) => { delete (page as Partial<HTMLElement>).getBoundingClientRect })

    expect(repaginatePdfCertificate(root, window)).toBe(false)
    expect(pages(root)).toHaveLength(1)
  })
})
