// Formy PDF letterhead and paper: what the document model decides and what the
// printed HTML draws for it. The browser-backed companion
// (`test/browser/pdf-pagination.test.ts`) proves the margins against real
// Chromium layout; this file pins the decisions.

import { describe, it, expect } from 'vitest'

import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { hasBrowsershotUnsafeContent } from '../../lib/forms/pdf/browsershotSafeHtml.js'
import { PDF_DEFAULT_ACCENT } from '../../lib/forms/pdf/pdfAccent.js'
import { COMPOSED_FOOTER_MARGIN_MM, COMPOSED_HEADER_MARGIN_MM } from '../../lib/forms/letterhead.js'
import { documentTemplate, documentZone } from '../utils/pdf-document-fixtures'

const t = (key: string, params: Record<string, unknown> = {}) => {
  if (key === 'editor.preview.pdf.page_counter') return `עמוד ${params.page} מתוך ${params.total}`
  return key
}

const LOGO = 'https://cdn.example.test/logo.png'
const ARTWORK = 'https://cdn.example.test/letterhead.png'

const field = (index: number) => ({ id: `f${index}`, type: 'text', name: `שדה ${index}`, hidden: false, width: 'full' })

function form(overrides: Record<string, unknown> = {}, fieldCount = 3) {
  return {
    id: 7,
    title: 'טופס הצטרפות',
    layout_rtl: true,
    color: '#3B82F6',
    logo_picture: LOGO,
    properties: Array.from({ length: fieldCount }, (_, i) => field(i + 1)),
    ...overrides,
  }
}

const composed = (overrides: Record<string, unknown> = {}) => ({
  mode: 'composed',
  logo: true,
  name: 'ארגון הדוגמה',
  contact: 'רחוב הדוגמה 1, תל אביב · 03-0000000 · office@example.test',
  rule: true,
  align: 'start',
  ...overrides,
})

const artwork = (overrides: Record<string, unknown> = {}) => ({
  mode: 'artwork',
  image: ARTWORK,
  source: 'image',
  margin_top: 52,
  margin_bottom: 30,
  margin_side: 20,
  ...overrides,
})

const withPdf = (pdf: Record<string, unknown>, overrides: Record<string, unknown> = {}, fieldCount = 3) =>
  form({ pdf_settings: pdf, ...overrides }, fieldCount)

// The rendered pages, without the inlined stylesheet and pagination script,
// which mention the same class names.
const bodyOf = (html: string) => {
  const body = html.slice(html.indexOf('<body>'))
  const script = body.indexOf('<script>')
  return script === -1 ? body : body.slice(0, script)
}

const sectionTags = (html: string) => [...bodyOf(html).matchAll(/<section [^>]*>/g)].map(m => m[0])

describe('the document model', () => {
  it('leaves a form without a letterhead or paper exactly as it was', () => {
    const doc = buildPdfDocument(form(), { isRtl: true })
    expect(doc.letterhead).toBeNull()
    expect(doc.paper).toBeNull()
    expect(doc.logo).toBe(LOGO)

    for (const tag of sectionTags(buildPdfHtml(doc, { t }))) {
      expect(tag).not.toContain('style=')
      expect(tag).not.toContain('pdf-page--letterhead')
    }
  })

  it('reserves the composed header and footer and moves the logo into the header', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: composed() }), { isRtl: true })
    expect(doc.letterhead).toMatchObject({
      mode: 'composed',
      logo: LOGO,
      name: 'ארגון הדוגמה',
      hasHeader: true,
      hasFooter: true,
      marginTop: COMPOSED_HEADER_MARGIN_MM,
      marginBottom: COMPOSED_FOOTER_MARGIN_MM,
    })
    // Printed once, in the letterhead, not again under it on page one.
    expect(doc.logo).toBe('')
  })

  it('keeps the page-one logo when the letterhead leaves it out', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: composed({ logo: false }) }), { isRtl: true })
    expect(doc.letterhead.logo).toBe('')
    expect(doc.logo).toBe(LOGO)
  })

  it('prints nothing for a composed letterhead with nothing in it', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: composed({ logo: false, name: '', contact: '  ' }) }), { isRtl: true })
    expect(doc.letterhead).toBeNull()
    expect(doc.logo).toBe(LOGO)
  })

  it('draws the rule in ink, the form colour, or the opted-in brand accent', () => {
    const ink = buildPdfDocument(withPdf({ letterhead: composed() }), { isRtl: true })
    expect(ink.letterhead.ruleColor).toBe(PDF_DEFAULT_ACCENT)

    const own = buildPdfDocument(withPdf({ letterhead: composed() }, { color: '#0F766E' }), { isRtl: true })
    expect(own.letterhead.ruleColor).toMatch(/^#[0-9a-f]{6}$/)
    expect(own.letterhead.ruleColor).not.toBe(PDF_DEFAULT_ACCENT)

    const branded = buildPdfDocument(withPdf({ letterhead: composed(), accent_from_brand: true }, { color: '#0F766E' }), { isRtl: true })
    expect(branded.letterhead.ruleColor).toBe(branded.accent.accent)
  })

  it('uses artwork margins and drops the page-one logo under artwork', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: artwork() }), { isRtl: true })
    expect(doc.letterhead).toEqual({ mode: 'artwork', image: ARTWORK, marginTop: 52, marginBottom: 30, marginSide: 20 })
    expect(doc.logo).toBe('')
  })

  it('first guesses fewer blocks a page when the letterhead takes room from every page', () => {
    const plain = buildPdfDocument(form({}, 60), { isRtl: true })
    const lettered = buildPdfDocument(withPdf({ letterhead: artwork({ margin_top: 80, margin_bottom: 60 }) }, {}, 60), { isRtl: true })
    expect(lettered.pages[0].length).toBeLessThan(plain.pages[0].length)
  })

  it('never puts a letterhead on an uploaded document', () => {
    const doc = buildPdfDocument({
      ...withPdf({ letterhead: composed(), paper_from_background: true }, { settings: { page_background: { type: 'color', color: '#1E3A8A' } } }, 1),
      document_template: documentTemplate({ zones: [documentZone('f1')] }),
    }, { isRtl: true })
    expect(doc.letterhead).toBeNull()
    expect(doc.paper).toBeNull()
  })

  it('tints the paper from the page background only when asked, and never under a letterhead', () => {
    const background = { settings: { page_background: { type: 'color', color: '#1E3A8A' } } }
    expect(buildPdfDocument(withPdf({}, background), { isRtl: true }).paper).toBeNull()

    const asked = buildPdfDocument(withPdf({ paper_from_background: true }, background), { isRtl: true })
    expect(asked.paper).toEqual({ color: expect.stringMatching(/^#[0-9a-f]{6}$/), image: null })

    const lettered = buildPdfDocument(withPdf({ paper_from_background: true, letterhead: composed() }, background), { isRtl: true })
    expect(lettered.paper).toBeNull()
  })
})

describe('the printed HTML', () => {
  it('draws a composed letterhead on every page and on the signature record', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: composed({ align: 'center' }) }), { isRtl: true })
    const html = buildPdfHtml({ ...doc, signatureEvidence: { signedAt: '2026-01-15T10:00:00Z' } }, { t })
    const body = bodyOf(html)

    const sections = sectionTags(html)
    expect(sections.length).toBe(doc.pages.length + 1)
    for (const tag of sections) {
      expect(tag).toContain('pdf-page--letterhead')
      expect(tag).toContain(`--pdf-page-padding-top:${COMPOSED_HEADER_MARGIN_MM}mm`)
      expect(tag).toContain(`--pdf-page-padding-bottom:${COMPOSED_FOOTER_MARGIN_MM}mm`)
    }
    expect(body.match(/data-pdf-page-chrome="head"/g)).toHaveLength(sections.length)
    expect(body.match(/data-pdf-page-chrome="foot"/g)).toHaveLength(sections.length)
    expect(body).toContain('pdf-letterhead--center')
    expect(body).toContain(`<img class="pdf-letterhead__logo" src="${LOGO}" alt="" />`)
    expect(body).toContain('<span class="pdf-letterhead__name" dir="auto">ארגון הדוגמה</span>')
    expect(body).toContain('--pdf-letterhead-rule:#111111')
    // Page one carries no second logo.
    expect(body).not.toContain('pdf-page__logo')
    expect(hasBrowsershotUnsafeContent(html)).toBe(false)
  })

  it('escapes the letterhead text', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: composed({ name: '<img src=x onerror=alert(1)>', contact: '"><script>alert(1)</script>' }) }), { isRtl: true })
    const body = bodyOf(buildPdfHtml(doc, { t }))
    expect(body).not.toContain('<img src=x')
    expect(body).not.toContain('<script>alert')
    expect(body).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('omits the band a composed letterhead has nothing for', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: composed({ contact: '' }) }), { isRtl: true })
    const html = buildPdfHtml(doc, { t })
    expect(bodyOf(html)).toContain('data-pdf-page-chrome="head"')
    expect(bodyOf(html)).not.toContain('data-pdf-page-chrome="foot"')
    expect(sectionTags(html)[0]).toContain('--pdf-page-padding-bottom:18mm')
  })

  it('prints artwork as the page background, and waits for it', () => {
    const doc = buildPdfDocument(withPdf({ letterhead: artwork() }), { isRtl: true })
    const html = buildPdfHtml(doc, { t })
    const [first] = sectionTags(html)
    expect(first).toContain('pdf-page--letterhead')
    expect(first).toContain(`background-image:url(&quot;${ARTWORK}&quot;)`)
    expect(first).toContain('background-size:210mm 297mm')
    expect(first).toContain('--pdf-page-padding-top:52mm')
    expect(first).toContain('--pdf-page-padding-inline:20mm')
    expect(bodyOf(html)).not.toContain('data-pdf-page-chrome')
    // A hidden copy puts the artwork in `document.images`, which the
    // pagination script (and so the print) waits for.
    expect(bodyOf(html)).toContain(`<img class="pdf-letterhead-preload" src="${ARTWORK}" alt="" hidden />`)
    expect(hasBrowsershotUnsafeContent(html)).toBe(false)
  })

  it('tints the paper of every page from the page background', () => {
    const doc = buildPdfDocument(withPdf({ paper_from_background: true }, {
      settings: { page_background: { type: 'gradient', from: '#0F172A', to: '#1E3A8A', angle: 160 } },
    }), { isRtl: true })
    const html = buildPdfHtml({ ...doc, signatureEvidence: { signedAt: '2026-01-15T10:00:00Z' } }, { t })
    for (const tag of sectionTags(html)) {
      expect(tag).toContain('pdf-page--paper')
      expect(tag).toMatch(/background-color:#[0-9a-f]{6};background-image:linear-gradient\(160deg, #[0-9a-f]{6}, #[0-9a-f]{6}\)/)
    }
  })
})
