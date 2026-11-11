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
  packRowsIntoPages,
  pdfCertificateSheets,
  pdfContentPages,
  readPdfLayout,
  renumberPdfFooters,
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
