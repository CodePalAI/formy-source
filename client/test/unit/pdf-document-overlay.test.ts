import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { hasBrowsershotUnsafeContent } from '../../lib/forms/pdf/browsershotSafeHtml.js'
import {
  DOCUMENT_PDF_STORED_MAX_BYTES,
  DOCUMENT_PDF_STORED_MAX_PAGES,
  InvalidDocumentTemplateError,
  validateDocumentTemplate,
} from '../../lib/forms/pdf/documentTemplate.js'
import { prepareDocumentOverlay } from '../../lib/forms/pdf/documentOverlayReady.js'
import { documentTemplate, documentZone } from '../utils/pdf-document-fixtures'

const t = (key: string) => ({
  'editor.preview.pdf.yes': 'כן',
  'editor.preview.pdf.no': 'לא',
}[key] || key)

function form(fields = [{ id: 'answer', type: 'text', name: 'Name' }], overrides = {}) {
  return {
    id: 42,
    title: 'מסמך מקורי',
    properties: fields,
    document_template: documentTemplate({
      zones: fields.map((field, index) => documentZone(field.id, {
        id: `eb4d834c-c7e5-43d7-aada-${String(index).padStart(12, '0')}`,
      })),
    }),
    ...overrides,
  }
}

function bodyOf(html: string) {
  return html.slice(html.indexOf('<body>'), html.indexOf('<script>'))
}

afterEach(() => vi.useRealTimers())

describe('document descriptor validation', () => {
  it('returns a URL-free copy with authoritative descriptor geometry intact', () => {
    const original = documentTemplate({ zones: [documentZone()], source_url: 'https://untrusted.test/file.pdf' })
    const result = validateDocumentTemplate(original, [{ id: 'answer', type: 'text' }])
    expect(result).not.toHaveProperty('source_url')
    expect(result.pages).toEqual(original.pages)
    expect(result.zones).toEqual(original.zones)
    expect(result.zones).not.toBe(original.zones)
  })

  it.each([
    { version: 2 }, { source_id: 'not-a-uuid' }, { source_form_id: '42' },
    { sha256: 'bad' }, { file_name: '' }, { byte_length: 0 },
    { byte_length: DOCUMENT_PDF_STORED_MAX_BYTES + 1 }, { pages: [] },
    { pages: [{ width: 72, height: Infinity }] }, { pages: [{ width: 2001, height: 72 }] },
    { pages: Array(DOCUMENT_PDF_STORED_MAX_PAGES + 1).fill({ width: 300, height: 400 }) }, { zones: null },
  ])('rejects an invalid source descriptor (%j)', override => {
    expect(() => validateDocumentTemplate(documentTemplate(override), [])).toThrow(InvalidDocumentTemplateError)
  })

  it.each([
    { id: 'not-a-uuid' }, { page: 0 }, { page: 2 }, { page: 1.5 },
    { x: -0.1 }, { y: 1 }, { width: 0 }, { height: -1 }, { height: 1 },
    { x: NaN }, { width: Infinity }, { font_size: 5 }, { font_size: 37 },
    { font_size: '12; color:red' }, { field_id: '' },
  ])('rejects nonfinite, out-of-bounds, or injectable placements (%j)', override => {
    expect(() => validateDocumentTemplate(documentTemplate({ zones: [documentZone('answer', override)] }), [{ id: 'answer', type: 'text' }]))
      .toThrow(InvalidDocumentTemplateError)
  })

  it('rejects duplicate zone IDs, including differently cased UUIDs', () => {
    const zone = documentZone()
    expect(() => validateDocumentTemplate(
      documentTemplate({ zones: [zone, { ...zone, id: zone.id.toUpperCase() }] }), [{ id: 'answer', type: 'text' }],
    )).toThrow(InvalidDocumentTemplateError)
  })

  it.each(['deleted', 'files', 'nf-text', 'repeater', 'payment', 'password'])('rejects a deleted or incompatible mapped type: %s', type => {
    const fields = type === 'deleted' ? [] : [{ id: 'answer', type }]
    expect(() => validateDocumentTemplate(documentTemplate({ zones: [documentZone()] }), fields)).toThrow(/missing or unsupported/)
  })

  it('does not map repeater children as top-level fields', () => {
    expect(() => validateDocumentTemplate(documentTemplate({ zones: [documentZone()] }), [
      { id: 'group', type: 'repeater', fields: [{ id: 'answer', type: 'text' }] },
    ])).toThrow(/missing or unsupported/)
  })
})

describe('transparent original-document overlay HTML', () => {
  it('preserves source page order and blank pages without any duplicate form page', () => {
    const template = documentTemplate({
      pages: [{ width: 300, height: 400 }, { width: 720, height: 360 }, { width: 200, height: 200 }],
      zones: [documentZone('answer', { page: 2 })],
    })
    const doc = buildPdfDocument(form(undefined, { document_template: template }))
    expect(doc.pages.map(page => page.map(block => block.id))).toEqual([[], ['answer'], []])
    const html = buildPdfHtml(doc, { t })
    const body = bodyOf(html)
    expect(body.match(/<section class="pdf-document-page"/g)).toHaveLength(3)
    expect(body).not.toContain('<section class="pdf-page"')
    expect(body).not.toContain('pdf-page__header')
    expect(body).not.toContain('pdf-page__footer')
    expect(html).not.toContain('data-pdf-autopaginate')
    expect(html).toContain('@page formy-document-1{size:300pt 400pt;margin:0;}')
    expect(html).toContain('@page formy-document-2{size:720pt 360pt;margin:0;}')
    expect(html).toContain('html,body,.pdf-document--overlay{background:transparent !important')
    expect(body).toContain('left:72pt;top:36pt;width:576pt;height:72pt;font-size:12pt;')
  })

  it('prints full multiline Hebrew/Latin answers, escaping content and preserving paragraph direction', () => {
    const doc = buildPdfDocument(form(), {
      isRtl: true,
      submission: { id: 9, data: { answer: 'Hello!\nשלום!\n<img src=x onerror=alert(1)>' } },
    })
    const html = buildPdfHtml(doc, { t })
    const body = bodyOf(html)
    expect(body).toContain('dir="rtl"')
    expect(body).toContain('class="pdf-block__answer-line" dir="auto">Hello!')
    expect(body).toContain('class="pdf-block__answer-line" dir="auto">שלום!')
    expect(body).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(body).not.toContain('<img src=x')
    const zoneStyles = html.match(/\.pdf-document-zone\{([^}]+)\}/)?.[1]
    expect(zoneStyles).toContain('overflow:visible')
    expect(zoneStyles).not.toContain('text-overflow:ellipsis')
    expect(hasBrowsershotUnsafeContent(html)).toBe(false)
  })

  it('uses the existing normalization for values, dates, choices and signature images', () => {
    const fields = [
      { id: 'email', type: 'email', name: 'Email' },
      { id: 'phone', type: 'phone_number', name: 'Phone' },
      { id: 'number', type: 'number', name: 'Number' },
      { id: 'url', type: 'url', name: 'URL' },
      { id: 'date', type: 'date', name: 'Date', with_time: true },
      { id: 'date-range', type: 'date', name: 'Range' },
      { id: 'select', type: 'select', name: 'Choice', select: { options: [{ value: 'one', name: 'אחת' }] } },
      { id: 'multi', type: 'multi_select', name: 'Choices', multi_select: { options: [{ value: 'a', name: 'א' }, { value: 'b', name: 'ב' }] } },
      { id: 'yes', type: 'checkbox', name: 'Yes' },
      { id: 'no', type: 'checkbox', name: 'No' },
      { id: 'signature', type: 'signature', name: 'Signature' },
    ]
    const doc = buildPdfDocument(form(fields), {
      isRtl: true,
      submission: {
        id: 9,
        data: {
          email: 'test@example.test', phone: '+972 50 123 4567', number: 0, url: 'https://example.test?a=1&b=2',
          date: '2026-09-01T12:30:00Z', 'date-range': ['2026-09-01', '2026-09-30'],
          select: 'one', multi: ['a', 'b'], yes: true, no: false,
          signature: [{ file_name: 'signature.png', file_url: 'https://api.formy.test/signature.png' }],
        },
      },
    })
    const body = bodyOf(buildPdfHtml(doc, { t }))
    for (const content of [
      '<span dir="ltr">test@example.test</span>', '+972 50 123 4567', '<span dir="ltr">0</span>',
      'https://example.test?a=1&amp;b=2', '01/09/2026 12:30', '01/09/2026 - 30/09/2026',
      'אחת', 'א, ב', '<span dir="auto">כן</span>', '<span dir="auto">לא</span>',
      'class="pdf-document-zone__signature" src="https://api.formy.test/signature.png"',
    ]) expect(body).toContain(content)
  })

  it('keeps unknown choice values rather than silently deleting a historic answer', () => {
    const doc = buildPdfDocument(form([{ id: 'answer', type: 'multi_select', name: 'Choice' }]), {
      submission: { id: 9, data: { answer: ['archived choice', 'second choice'] } },
    })
    expect(bodyOf(buildPdfHtml(doc, { t }))).toContain('archived choice, second choice')
  })

  it('keeps the public revision hash in submission metadata, not in document answers', () => {
    const revisionHash = 'f'.repeat(64)
    const sourceUrl = 'https://api.formy.test/private-source?signature=server-minted'
    const template = documentTemplate({
      revision_hash: revisionHash,
      source_url: sourceUrl,
      zones: [documentZone()],
    })
    const submitted = {
      id: 9,
      data: { answer: 'Mapped answer' },
      meta: { document_template_hash: revisionHash },
    }
    const original = structuredClone({ template, submitted })
    const doc = buildPdfDocument(form(undefined, { document_template: template }), { submission: submitted })
    const html = buildPdfHtml(doc, { t })
    expect(bodyOf(html)).toContain('Mapped answer')
    expect(html).not.toContain(revisionHash)
    expect(html).not.toContain(sourceUrl)
    expect(doc.pages.flat().map(block => block.id)).toEqual(['answer'])
    expect({ template, submitted }).toEqual(original)
  })

  it('preserves the established secret-answer masking rule', () => {
    const doc = buildPdfDocument(form([{ id: 'answer', type: 'text', name: 'Secret', secret_input: true }]), {
      submission: { id: 9, data: { answer: 'not-public' } },
    })
    const body = bodyOf(buildPdfHtml(doc, { t }))
    expect(body).not.toContain('not-public')
    expect(body).toContain('••••••••••')
  })

  it('leaves blank preview and unanswered signature placements truly blank', () => {
    const signatureForm = form([{ id: 'answer', type: 'signature', name: 'Sign here' }])
    for (const options of [{}, { submission: { id: 9, data: { answer: [] } } }]) {
      const body = bodyOf(buildPdfHtml(buildPdfDocument(signatureForm, options), { t }))
      expect(body).not.toContain('<img')
      expect(body).not.toContain('signature-line')
      expect(body).not.toContain('no_answer')
    }
  })

  it('errors for signatures or date values that cannot be represented rather than dropping them', () => {
    const signature = buildPdfDocument(form([{ id: 'answer', type: 'signature', name: 'Sign' }]), {
      submission: { id: 9, data: { answer: [{ file_name: 'not-an-image.pdf', file_url: 'https://api.formy.test/file.pdf' }] } },
    })
    expect(() => buildPdfHtml(signature, { t })).toThrow(/signature cannot be displayed/)
    const time = buildPdfDocument(form([{ id: 'answer', type: 'date', name: 'Time', time_only: true }]), {
      submission: { id: 9, data: { answer: 'not-a-time' } },
    })
    expect(() => buildPdfHtml(time, { t })).toThrow(/date cannot be displayed/)
  })

  it.each([{ hidden: true }, { pdf_display_mode: 'web_only' }])('fails closed for redacted/excluded mapped fields (%j)', flags => {
    expect(() => buildPdfDocument(form([{ id: 'answer', type: 'text', name: 'Internal', ...flags }]), {
      submission: { id: 9, data: { answer: 'private' } },
    })).toThrow(/excluded from the PDF/)
  })

  it.each([undefined, false, true, 1, '1', 0, '0'])('appends evidence only for an opted-in submission (setting %s)', include => {
    const settings = { pdf_settings: { include_signature_certificate: include } }
    const options = { submission: { id: 9 }, signatureEvidence: { signed_at: '2026-09-21T12:00:00Z', document_hash: 'b'.repeat(64) } }
    const doc = buildPdfDocument(form(undefined, settings), options)
    const body = bodyOf(buildPdfHtml(doc, { t }))
    const enabled = [true, 1, '1'].includes(include)
    expect(body.includes('<section class="pdf-page pdf-page--certificate">')).toBe(enabled)
    if (enabled) expect(body.indexOf('pdf-page--certificate')).toBeGreaterThan(body.indexOf('pdf-document-page'))
    const preview = buildPdfDocument(form(undefined, settings), { ...options, isSubmission: false })
    expect(bodyOf(buildPdfHtml(preview, { t }))).not.toContain('pdf-page--certificate')
  })

  it('names the evidence page in its footer rather than numbering an uploaded document', () => {
    // Formy adds no page numbers to an uploaded PDF, so its evidence page
    // has no count to continue.
    const doc = buildPdfDocument(form(undefined, { pdf_settings: { include_signature_certificate: true } }), {
      submission: { id: 9 },
      signatureEvidence: { signed_at: '2026-09-21T12:00:00Z', document_hash: 'b'.repeat(64) },
    })
    const body = bodyOf(buildPdfHtml(doc, { t }))

    expect(body).toContain('<span class="pdf-page__footer-pages">editor.preview.pdf.certificate.badge</span>')
    expect(body).not.toContain('editor.preview.pdf.page_counter')
  })

  it('leaves ordinary form output unchanged when document_template is null or absent', () => {
    const regular = { id: 42, title: 'Plain form', properties: [{ id: 'answer', type: 'text', name: 'Name' }] }
    const doc = buildPdfDocument(regular)
    const explicitNull = buildPdfDocument({ ...regular, document_template: null })
    expect(explicitNull).toEqual(doc)
    expect(buildPdfHtml(explicitNull, { t })).toBe(buildPdfHtml(doc, { t }))
  })

  it('inlines only trusted, parseable preflight code and keeps Browsershot-safe output', () => {
    const doc = buildPdfDocument(form(), { submission: { id: 9, data: { answer: 'view-source:report file:///report' } } })
    const html = buildPdfHtml(doc, { t })
    expect(hasBrowsershotUnsafeContent(html)).toBe(false)
    const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'))
    expect(script).not.toContain('view-source:report')
    expect(() => new Function(script)).not.toThrow()
  })
})

describe('document overlay readiness and visible overflow feedback', () => {
  function documentWithZone({ overflow = false, image = false } = {}) {
    const dom = new JSDOM(`<html><body><div data-pdf-document-zone="zone">${image ? '<img src="https://missing.test/signature.png">' : 'value'}</div></body></html>`)
    const zone = dom.window.document.querySelector('[data-pdf-document-zone]')
    Object.defineProperties(zone, {
      clientWidth: { value: 100 }, scrollWidth: { value: 100 },
      clientHeight: { value: 20 }, scrollHeight: { value: overflow ? 40 : 20 },
    })
    return dom
  }

  it('sets the existing settlement signal and a distinct successful overlay signal', async () => {
    const dom = documentWithZone()
    await prepareDocumentOverlay(dom.window.document)
    const root = dom.window.document.documentElement
    expect(root.getAttribute('data-pdf-document-ready')).toBe('ready')
    expect(root.getAttribute('data-pdf-paginated')).toBe('ready')
    expect(root.hasAttribute('data-pdf-document-error')).toBe(false)
    dom.window.close()
  })

  it('flags overflow instead of clipping or shrinking text silently', async () => {
    const dom = documentWithZone({ overflow: true })
    const result = await prepareDocumentOverlay(dom.window.document)
    expect(result).toEqual({ overflow: ['zone'] })
    expect(dom.window.document.documentElement.getAttribute('data-pdf-document-ready')).toBe('error')
    expect(dom.window.document.documentElement.getAttribute('data-pdf-document-error')).toBe('zone-overflow')
    expect(dom.window.document.querySelector('[data-pdf-zone-overflow]')).not.toBeNull()
    dom.window.close()
  })

  it('fails closed for an image that could not be loaded', async () => {
    const dom = documentWithZone({ image: true })
    Object.defineProperties(dom.window.document.images[0], { complete: { value: true }, naturalWidth: { value: 0 } })
    await prepareDocumentOverlay(dom.window.document)
    expect(dom.window.document.documentElement.getAttribute('data-pdf-document-error')).toBe('asset-error')
    expect(dom.window.document.documentElement.getAttribute('data-pdf-document-ready')).toBe('error')
    dom.window.close()
  })

  it('times out stalled assets explicitly, without declaring a successful overlay', async () => {
    vi.useFakeTimers()
    const dom = documentWithZone()
    Object.defineProperty(dom.window.document, 'fonts', { value: { ready: new Promise(() => {}) } })
    const pending = prepareDocumentOverlay(dom.window.document, 50)
    await vi.advanceTimersByTimeAsync(51)
    await pending
    expect(dom.window.document.documentElement.getAttribute('data-pdf-document-error')).toBe('asset-error')
    dom.window.close()
  })
})
