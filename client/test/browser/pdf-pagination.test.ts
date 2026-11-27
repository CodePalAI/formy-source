/*
| Formy — PDF pagination, measured against a real browser.
|
| The bug this exists to prevent: `layoutWeight()` charged every rich-text block
| a flat 1.6 rows regardless of how much prose it held. A customer's 4-page form
| — 37 rich-text blocks, up to 2,264 characters each — was predicted as 4 pages
| and printed as 6, with a near-blank sheet 2 and a paragraph cut in half on
| sheet 4. No unit test could have caught it: the height of wrapped text is a
| property of the browser, the font and the column width, not of our constants.
|
| So this test uses the browser. It renders fixture forms through the real
| pipeline (`buildPdfDocument` → `buildPdfHtml`), lets the embedded repagination
| script correct the layout, and then asserts the two things that were false
| before the fix:
|
|   1. no page is taller than A4, and
|   2. the page count we predict is the page count Chromium prints.
|
| It is deliberately not part of `npm run test`: it needs a Chromium binary.
| `npm run test:browser` runs it, and CI runs that after installing one.
*/

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { chromium, type Browser } from '@playwright/test'

import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { translateWith } from '../support/i18n'

const MM_PER_PX = 25.4 / 96
const A4_HEIGHT_MM = 297
// Chromium rounds the printed sheet; a rendered page is allowed to land a hair
// over 297mm without spilling. Anything beyond this is a real second sheet.
const OVERFLOW_TOLERANCE_MM = 0.6

const t = (key: string, params: Record<string, unknown> = {}) => {
  const table: Record<string, string> = {
    'editor.preview.pdf.page_counter': `עמוד ${params.page} מתוך ${params.total}`,
    'editor.preview.pdf.document_label': 'טופס',
    'editor.preview.pdf.untitled_form': 'טופס ללא שם',
    'editor.preview.pdf.empty': 'אין שדות',
    'editor.preview.pdf.continued': '(המשך)',
    'editor.preview.pdf.date_label': 'תאריך',
    'editor.preview.pdf.signature_caption': 'חתימה',
  }

  return table[key] ?? key
}

let blockId = 0
const nextId = () => `fixture-${(blockId += 1)}`

const richText = (content: string, width = 'full') => ({
  type: 'nf-text',
  content,
  align: 'right',
  name: `טקסט ${blockId + 1}`,
  hidden: false,
  width,
  id: nextId(),
  help: null,
  help_position: 'below_input',
})

const field = (type: string, name: string, width = 'full', extra: Record<string, unknown> = {}) => ({
  type,
  name,
  hidden: false,
  required: true,
  width,
  id: nextId(),
  help: null,
  help_position: 'below_input',
  ...extra,
})

const pageBreak = () => ({
  type: 'nf-page-break',
  name: 'מעבר עמוד',
  hidden: false,
  width: 'full',
  id: nextId(),
  help_position: 'below_input',
})

/** Hebrew filler of a requested length, wrapping at natural word boundaries. */
function hebrewProse(chars: number) {
  const words = [
    'הסטודנט', 'מתחייב', 'לשמור', 'על', 'שלמות', 'הנכס', 'ועל', 'תקינות', 'הציוד',
    'המצוי', 'ביחידת', 'המגורים', 'לרבות', 'ריהוט', 'מכשירי', 'חשמל', 'ומתקני',
    'התברואה', 'וכן', 'להשיב', 'אותם', 'בתום', 'תקופת', 'הרשות', 'במצב', 'תקין',
  ]
  let out = ''
  let i = 0
  while (out.length < chars) {
    out += (out ? ' ' : '') + words[i % words.length]
    i += 1
  }

  return out.slice(0, chars)
}

/**
 * A form shaped like the one that broke: long rich-text blocks of wildly
 * different lengths, side-by-side fields, choice lists and author page breaks.
 */
function bguShapedForm() {
  blockId = 0
  const properties: unknown[] = [
    richText('<h1>הסכם רשות</h1><p>טופס להסדרת אכסון סטודנט/ית במעונות.</p>'),
    field('text', 'שם ומשפחה של הסטודנט/ית:', '1/3', { max_char_limit: 120 }),
    field('text', 'תעודת זהות:', '1/3'),
    field('date', 'תאריך:', '1/3'),
  ]

  // 2,264 characters was the worst offender in the customer's form: charged
  // 1.6 rows, actually renders 9.5 — a third of a page inside a single block.
  const lengths = [2264, 180, 1112, 51, 911, 640, 1500, 96, 2000, 320, 780, 1300]
  lengths.forEach((length, index) => {
    properties.push(richText(`<p>${hebrewProse(length)}</p>`))
    if (index === 3) properties.push(pageBreak())
    if (index === 5) {
      properties.push(
        field('select', 'סוג היחידה:', 'full', {
          select: {
            options: [
              { name: 'יחידת מגורים לסטודנט יחיד', id: 'a' },
              { name: 'יחידת מגורים משותפת לשני סטודנטים', id: 'b' },
              { name: 'יחידת מגורים לזוג', id: 'c' },
            ],
          },
        }),
      )
      properties.push(
        field('multi_select', 'שירותים נלווים:', 'full', {
          multi_select: {
            options: [
              { name: 'חניה', id: 'a' },
              { name: 'אינטרנט', id: 'b' },
              { name: 'מכבסה', id: 'c' },
              { name: 'מחסן', id: 'd' },
              { name: 'ארונית', id: 'e' },
            ],
          },
        }),
      )
    }
    if (index === 8) properties.push(pageBreak())
  })

  properties.push(field('phone_number', 'טלפון נייד:', '1/3'))
  properties.push(field('email', 'דוא"ל:', '1/3'))
  properties.push(field('date', 'תאריך חתימה:', '1/3'))
  properties.push(field('signature', 'חתימת הסטודנט/ית:', 'full'))

  return {
    id: 90001,
    title: 'הסכם רשות לאכסון סטודנט במעונות',
    slug: 'bgu-shaped-fixture',
    description: 'טופס בדיקה שנבנה בצורת הטופס שהפיל את עימוד ה‑PDF.',
    properties,
    layout_rtl: true,
  }
}

/** Latin counterpart: same stress, different script metrics. */
function latinForm() {
  blockId = 1000
  const properties: unknown[] = [
    richText('<h1>Housing Agreement</h1><p>Please read every clause before signing.</p>'),
    field('text', 'Full name', '1/2', { max_char_limit: 120 }),
    field('text', 'Student ID', '1/2'),
  ]

  const paragraph =
    'The occupant undertakes to maintain the premises and all furnishings in good order, ' +
    'to report any malfunction promptly, and to return the unit at the end of the licence ' +
    'period in the condition in which it was received, reasonable wear excepted. '

  ;[6, 1, 4, 8, 2, 5].forEach((repeat, index) => {
    properties.push(richText(`<p>${paragraph.repeat(repeat)}</p>`))
    if (index === 2) properties.push(pageBreak())
  })

  properties.push(field('date', 'Date', '1/2'))
  properties.push(field('signature', 'Signature', '1/2'))

  return {
    id: 90002,
    title: 'Housing Agreement',
    slug: 'latin-fixture',
    description: 'Latin-script counterpart to the Hebrew pagination fixture.',
    properties,
    layout_rtl: false,
  }
}

/** A single block taller than a whole page must split, not overflow. */
/*
  `chars` matters more than it looks. At 9,000 characters the block spills onto
  exactly one continuation sheet, and the two competing models of a split page
  — "every sheet costs a whole standalone page" versus "a continuation sheet
  does not re-pay the page's padding or footer" — happen to agree there. They
  diverge from the second continuation sheet onwards, which is why the sizes
  below reach well past it.
*/
function oversizedBlockForm(chars = 9000, id = 90003) {
  blockId = 2000

  return {
    id,
    title: 'Oversized block',
    slug: `oversized-fixture-${chars}`,
    properties: [richText(`<p>${hebrewProse(chars)}</p>`)],
    layout_rtl: true,
  }
}

type Report = {
  predicted: number
  sheets: number
  printed: number
  heightsMm: number[]
  overflowing: number
  footers: string[]
  idempotent: { before: number; after: number }
}

let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

async function renderAndPrint(form: unknown, { isRtl }: { isRtl: boolean }): Promise<Report> {
  const doc = buildPdfDocument(form, { isRtl })
  const html = buildPdfHtml(doc, { t })

  const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    // The embedded script measures after `document.fonts.ready`; every export
    // surface waits on this same flag before it captures the document. A
    // function, not a string: the document's CSP refuses string evaluation.
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-pdf-paginated') === 'ready',
      null,
      { timeout: 20_000 },
    )

    const measured = await page.evaluate((mmPerPx) => {
      const pages = [...document.querySelectorAll('.pdf-page')]

      return {
        predicted: pages.length,
        // What the document says it will print on: a page holding a block
        // taller than A4 declares the sheets the printer will cut it into.
        sheets: pages.reduce((total, p) => total + Math.max(1, Number(p.getAttribute('data-pdf-sheets') || 1)), 0),
        heightsMm: pages.map((p) => +(p.getBoundingClientRect().height * mmPerPx).toFixed(2)),
        overflowing: pages.filter((p) => p.classList.contains('pdf-page--overflowing')).length,
        footers: pages.map((p) => p.querySelector('.pdf-page__footer-pages')?.textContent?.trim() || ''),
      }
    }, MM_PER_PX)

    // Re-running the packer over an already-corrected document must be a no-op:
    // the Vue preview re-measures whenever its panel resizes.
    const idempotent = await page.evaluate(() => {
      const root = document.querySelector('.pdf-document')
      const before = document.querySelectorAll('.pdf-page').length
      const repaginate = (window as unknown as Record<string, (r: unknown, w: unknown) => void>)
        .repaginatePdfDocument
      repaginate(root, window)

      return { before, after: document.querySelectorAll('.pdf-page').length }
    })

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    })
    const printed = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length

    return { ...measured, printed, idempotent }
  } finally {
    await page.close()
  }
}

describe('PDF pagination matches what the browser prints', () => {
  it('paginates a BGU-shaped Hebrew form exactly', async () => {
    const report = await renderAndPrint(bguShapedForm(), { isRtl: true })

    // The assertion that would have caught the customer's bug: the model said
    // 4, Chromium printed 6, and nothing in the suite noticed.
    expect(report.printed).toBe(report.predicted)

    // Each overflow used to spill a near-blank continuation sheet.
    report.heightsMm.forEach((height) => {
      expect(height).toBeLessThanOrEqual(A4_HEIGHT_MM + OVERFLOW_TOLERANCE_MM)
    })
    expect(report.overflowing).toBe(0)
    expect(report.sheets).toBe(report.predicted)

    // The footer has to agree with reality, or an author reading "עמוד 2 מתוך 4"
    // on a 6-sheet print has no way to tell which one is wrong.
    expect(report.footers.filter(Boolean)).toHaveLength(report.predicted)
    expect(report.footers[0]).toContain(String(report.predicted))

    expect(report.idempotent.after).toBe(report.idempotent.before)
  }, 120_000)

  it('paginates a Latin-script form exactly', async () => {
    const report = await renderAndPrint(latinForm(), { isRtl: false })

    expect(report.printed).toBe(report.predicted)
    report.heightsMm.forEach((height) => {
      expect(height).toBeLessThanOrEqual(A4_HEIGHT_MM + OVERFLOW_TOLERANCE_MM)
    })
    expect(report.overflowing).toBe(0)
    expect(report.sheets).toBe(report.predicted)
    expect(report.idempotent.after).toBe(report.idempotent.before)
  }, 120_000)

  it('counts the sheets a block taller than a page will be cut into', async () => {
    const report = await renderAndPrint(oversizedBlockForm(), { isRtl: true })

    // Nothing can move a block that is taller than a page onto a page where it
    // fits, so the printer cuts it. What must not happen is the document
    // claiming to be one page while three come out of the printer.
    expect(report.predicted).toBe(1)
    expect(report.overflowing).toBe(1)
    expect(report.sheets).toBeGreaterThan(1)
    expect(report.printed).toBe(report.sheets)

    // The footer prints on the last sheet of the split, and has to name it.
    expect(report.footers[0]).toContain(String(report.sheets))
  }, 120_000)

  /*
    The regression this exists for. Charging each continuation sheet a whole
    standalone page over-counts by the padding and footer it never pays, and
    the error compounds — so the count ran a sheet ahead at ~20,000 characters
    and two ahead beyond that. The number is printed into the delivered file's
    own footer, so being wrong here means shipping a document that misstates
    its own length.
  */
  it.each([20_000, 32_000])(
    'counts the sheets correctly for a %i character block, past one continuation sheet',
    async (chars) => {
      const report = await renderAndPrint(oversizedBlockForm(chars, 90_010 + chars), { isRtl: true })

      expect(report.predicted).toBe(1)
      expect(report.overflowing).toBe(1)
      // Deep enough to have middle fragments, where the two models disagree.
      expect(report.printed).toBeGreaterThan(2)
      expect(report.sheets).toBe(report.printed)
      expect(report.footers[0]).toContain(String(report.printed))
    },
    180_000,
  )

  it('keeps an author page break as a page boundary', async () => {
    const doc = buildPdfDocument(bguShapedForm(), { isRtl: true })
    const html = buildPdfHtml(doc, { t })

    const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } })
    try {
      await page.setContent(html, { waitUntil: 'load' })
      await page.waitForFunction(
        () => document.documentElement.getAttribute('data-pdf-paginated') === 'ready',
        null,
        { timeout: 20_000 },
      )

      const runs = await page.evaluate(() =>
        [...document.querySelectorAll('.pdf-page')].map((p) => p.getAttribute('data-pdf-run')),
      )

      // Two author breaks → three runs, and no page may mix two of them.
      expect(new Set(runs).size).toBe(3)
      runs.forEach((run) => expect(run).not.toBeNull())
      // Runs appear in order and never interleave.
      const order = runs.map(Number)
      expect(order).toEqual([...order].sort((a, b) => a - b))
    } finally {
      await page.close()
    }
  }, 120_000)
})

/*
  A letterhead is the organisation's paper: its header and footer have to be on
  every sheet, including the ones measured pagination adds after the first
  guess, and the form has to stay inside the margins the letterhead reserved.
*/
describe('a letterhead holds on every page', () => {
  // A 1×1 white PNG, served for the artwork URL below.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')
  const ARTWORK = 'https://cdn.example.test/letterhead.png'

  async function renderLettered(letterhead: Record<string, unknown>) {
    const doc = buildPdfDocument({ ...bguShapedForm(), pdf_settings: { letterhead } }, { isRtl: true })
    const html = buildPdfHtml({ ...doc, signatureEvidence: { signedAt: '2026-01-15T10:00:00Z' } }, { t })

    const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } })
    try {
      await page.route(ARTWORK, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }))
      await page.setContent(html, { waitUntil: 'load' })
      await page.waitForFunction(
        () => document.documentElement.getAttribute('data-pdf-paginated') === 'ready',
        null,
        { timeout: 20_000 },
      )

      const measured = await page.evaluate((mmPerPx) => [...document.querySelectorAll('.pdf-page')].map((p) => {
        const box = p.getBoundingClientRect()
        const first = p.querySelector('.pdf-page__meta') || p.querySelector('.pdf-page__body')
        const footer = p.querySelector('.pdf-page__footer')
        return {
          certificate: p.classList.contains('pdf-page--certificate'),
          head: !!p.querySelector('[data-pdf-page-chrome="head"]'),
          foot: !!p.querySelector('[data-pdf-page-chrome="foot"]'),
          background: getComputedStyle(p).backgroundImage,
          heightMm: box.height * mmPerPx,
          contentTopMm: first ? (first.getBoundingClientRect().top - box.top) * mmPerPx : null,
          contentBottomMm: footer ? (box.bottom - footer.getBoundingClientRect().bottom) * mmPerPx : null,
        }
      }), MM_PER_PX)

      const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } })
      const printed = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length

      return { measured, printed }
    } finally {
      await page.close()
    }
  }

  it('repeats a composed header and footer on every page and keeps the form clear of them', async () => {
    const { measured, printed } = await renderLettered({
      mode: 'composed',
      logo: false,
      name: 'ארגון הדוגמה',
      contact: 'רחוב הדוגמה 1, תל אביב · 03-0000000 · office@example.test',
      rule: true,
      align: 'start',
    })

    expect(measured.length).toBeGreaterThan(2)
    expect(measured.at(-1)?.certificate).toBe(true)
    expect(printed).toBe(measured.length)
    measured.forEach((page) => {
      expect(page.head && page.foot).toBe(true)
      expect(page.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + OVERFLOW_TOLERANCE_MM)
      expect(page.contentTopMm).toBeGreaterThanOrEqual(34 - 0.5)
      expect(page.contentBottomMm).toBeGreaterThanOrEqual(24 - 0.5)
    })
  }, 120_000)

  it('prints artwork behind every page and keeps the form inside its margins', async () => {
    const { measured, printed } = await renderLettered({
      mode: 'artwork', image: ARTWORK, source: 'image', margin_top: 60, margin_bottom: 40, margin_side: 22,
    })

    expect(printed).toBe(measured.length)
    measured.forEach((page) => {
      expect(page.head || page.foot).toBe(false)
      expect(page.background).toContain(ARTWORK)
      expect(page.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + OVERFLOW_TOLERANCE_MM)
      expect(page.contentTopMm).toBeGreaterThanOrEqual(60 - 0.5)
      expect(page.contentBottomMm).toBeGreaterThanOrEqual(40 - 0.5)
    })
  }, 120_000)
})

/*
  The signature record is a page of the same paper. Built as one page, it was
  left to the browser when it ran past A4: a stamp row, a letterhead and a
  phone's two-line user agent pushed an ordinary one-signer record's closing
  note and footer to the very top of a third sheet, with no letterhead. A round
  of several signers over their stamps prints each signature about 10 cm wide
  and needs several sheets. Every one has to be a whole page.
*/
describe('the signature record holds on whole sheets', () => {
  const he = (key: string, params: Record<string, unknown> = {}) => translateWith('he', key, params)
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
  const LETTERHEAD = {
    mode: 'composed',
    logo: false,
    name: 'ארגון לדוגמה',
    contact: 'רח\' הדוגמה 10, עיר לדוגמה · 03-0000000 · office@example.test',
    rule: true,
    align: 'start',
  }

  // A signature over a stamp, as the pad exports it: a transparent 5:2 sheet.
  let composite = ''

  beforeAll(async () => {
    const page = await browser.newPage()
    try {
      composite = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 1000
        canvas.height = 400
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
        ctx.strokeStyle = '#1d3f9a'
        ctx.lineWidth = 8
        ctx.strokeRect(290, 110, 420, 180)
        ctx.lineWidth = 3
        ctx.strokeRect(305, 125, 390, 150)
        ctx.fillStyle = '#1d3f9a'
        ctx.font = 'bold 40px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText('חברה לדוגמה בע"מ', 500, 190)
        ctx.font = '30px sans-serif'
        ctx.fillText('ח.פ. 00-000000-0', 500, 240)
        ctx.strokeStyle = '#111827'
        ctx.lineWidth = 7
        ctx.beginPath()
        ctx.moveTo(220, 300)
        ctx.bezierCurveTo(330, 60, 420, 360, 520, 180)
        ctx.bezierCurveTo(600, 40, 660, 330, 790, 150)
        ctx.stroke()
        return canvas.toDataURL('image/png')
      })
    } finally {
      await page.close()
    }
  }, 120_000)

  const stampedForm = () => ({
    title: 'אישור וחתימה',
    slug: 'approval-and-signature',
    pdf_settings: { letterhead: LETTERHEAD },
    properties: [
      field('text', 'שם מלא', '1/2'),
      field('text', 'תפקיד', '1/2'),
      field('text', 'שם החברה', '1/2'),
      field('date', 'תאריך', '1/2'),
      { ...field('signature', 'חתימת וחותמת החברה'), id: 'sign', signature_stamp: 'required' },
    ],
  })

  const events = (types: string[]) => ({
    event_count: types.length,
    chain_tip: 'c'.repeat(64),
    events: types.map((type, i) => ({ type, client_at: `2026-11-11T09:${String(10 + i).padStart(2, '0')}:00Z` })),
  })

  const evidence = (extra: Record<string, unknown> = {}) => ({
    signed_at: '2026-11-11T09:20:00Z',
    submitted_at: '2026-11-11T09:20:04Z',
    document_hash: 'd'.repeat(64),
    hash_algorithm: 'sha256',
    ip_address: '203.0.113.24',
    user_agent: IPHONE,
    reference: 'FRM-2026-0001',
    consent: { accepted: true, disclosure_version: 'v3', recorded_at: '2026-11-11T09:12:00Z' },
    stamps: [{ field_name: 'חתימת וחותמת החברה', source: 'photo', applied_at: '2026-11-11T09:16:00Z', stamp_sha256: 'b'.repeat(64), image: composite }],
    audit_trail: events(['form_opened', 'disclosure_shown', 'consent_accepted', 'stamp_applied', 'signature_drawn', 'submission_confirmed']),
    ...extra,
  })

  async function renderRecord(extra: Record<string, unknown> = {}) {
    const doc = buildPdfDocument(stampedForm(), {
      isRtl: true,
      isSubmission: true,
      submission: {
        id: 7,
        data: { sign: [{ file_name: 'sign_composite.png', file_url: composite }], created_at: '2026-11-11 09:20:04' },
        meta: { signature_stamps: { sign: { source: 'photo', applied_at: '2026-11-11T09:16:00Z' } } },
      },
      signatureEvidence: evidence(extra),
    })
    const html = buildPdfHtml(doc, { t: he })

    const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } })
    try {
      await page.setContent(html, { waitUntil: 'load' })
      await page.waitForFunction(
        () => document.documentElement.getAttribute('data-pdf-paginated') === 'ready',
        null,
        { timeout: 20_000 },
      )

      const measured = await page.evaluate((mmPerPx) => [...document.querySelectorAll('.pdf-page')].map((p) => {
        const box = p.getBoundingClientRect()
        const footer = p.querySelector('.pdf-page__footer')
        const footerTop = footer ? footer.getBoundingClientRect().top : box.bottom
        const body = p.querySelector('.pdf-certificate__body')
        const steps = [...p.querySelectorAll('.pdf-certificate__audit-item')]
          .filter((item) => item.querySelector('.pdf-certificate__audit-signature--stamped'))
          .map((item) => item.getBoundingClientRect())
        return {
          certificate: p.classList.contains('pdf-page--certificate'),
          head: !!p.querySelector('[data-pdf-page-chrome="head"]'),
          foot: !!p.querySelector('[data-pdf-page-chrome="foot"]'),
          heightMm: box.height * mmPerPx,
          contentBottomMm: footer ? (box.bottom - footer.getBoundingClientRect().bottom) * mmPerPx : null,
          label: p.querySelector('.pdf-page__footer-pages')?.textContent?.trim() || '',
          bodyChildren: body ? body.children.length : 0,
          legal: !!p.querySelector('.pdf-certificate__legal'),
          continued: [...p.querySelectorAll('.pdf-certificate__audit .pdf-block__label-continued')].map((mark) => mark.textContent),
          // A stamped step is whole when it sits between the sheet's top and its footer.
          stepsWhole: steps.every((rect) => rect.top >= box.top && rect.bottom <= footerTop),
          steps: steps.length,
        }
      }), MM_PER_PX)

      const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } })
      const printed = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length

      return { measured, printed }
    } finally {
      await page.close()
    }
  }

  const expectWholeSheets = ({ measured, printed }: Awaited<ReturnType<typeof renderRecord>>) => {
    expect(printed).toBe(measured.length)
    measured.forEach((page, i) => {
      expect(page.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + OVERFLOW_TOLERANCE_MM)
      expect(page.head && page.foot).toBe(true)
      expect(page.contentBottomMm).toBeGreaterThanOrEqual(24 - 0.5)
      expect(page.label).toBe(`עמוד ${i + 1} מתוך ${printed}`)
    })
    // The closing note never stands alone on a sheet.
    const closing = measured.find((page) => page.legal)
    expect(closing?.bodyChildren).toBeGreaterThan(1)
  }

  it('prints a stamped one-signer record from a phone on whole sheets of the letterhead', async () => {
    const report = await renderRecord()

    expectWholeSheets(report)
    expect(report.measured.filter((page) => page.certificate).length).toBeGreaterThanOrEqual(1)
    // Its sections moved whole, so none of them is marked as carried on.
    expect(report.measured.flatMap((page) => page.continued)).toEqual([])
  }, 120_000)

  it('gives a round of signers over their stamps as many whole sheets as it needs, never splitting a signer', async () => {
    const names = ['דנה כהן', 'יוסי לוי', 'מיכל אברהם', 'אורי מזרחי', 'נועה פרץ']
    const participants = names.map((name, i) => ({
      name,
      email: `signer${i + 1}@example.test`,
      action: 'sign',
      decision: 'approved',
      decided_at: `2026-11-1${2 + i}T10:00:00Z`,
      ip_address: `203.0.113.${40 + i}`,
      signature: composite,
      stamp: { source: i % 2 ? 'maker' : 'photo', applied_at: `2026-11-1${2 + i}T09:59:00Z`, stamp_sha256: String(i + 1).repeat(64) },
    }))
    const trail = ['form_opened', 'disclosure_shown', 'consent_accepted', 'stamp_applied', 'signature_drawn', 'submission_confirmed']
    const report = await renderRecord({
      participants,
      audit_trail: events([...trail, ...names.flatMap(() => ['page_viewed', 'stamp_applied', 'signature_drawn'])]),
    })

    expectWholeSheets(report)
    const record = report.measured.filter((page) => page.certificate)
    expect(record.length).toBeGreaterThanOrEqual(2)
    expect(record.reduce((total, page) => total + page.steps, 0)).toBe(names.length)
    record.forEach((page) => expect(page.stepsWhole).toBe(true))
    // The chain carries on under its own heading, marked as continued.
    expect(record[0].continued).toEqual([])
    expect(record.flatMap((page) => page.continued)).toContain('(המשך)')
  }, 120_000)
})
