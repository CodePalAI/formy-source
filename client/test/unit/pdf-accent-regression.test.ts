/**
 * Formy PDF feature — zero-impact guard for the opt-in brand accent.
 *
 * Every form that existed before this feature has a `color` (the column is
 * NOT NULL, defaulting to #3B82F6) and no `pdf_settings.accent_from_brand`.
 * Those forms must keep producing byte-identical PDFs, which in practice
 * means: the document root carries no `style` attribute at all, so the
 * stylesheet's own `--pdf-accent` wins exactly as it did before.
 *
 * These tests run the real path — form -> buildPdfDocument -> buildPdfHtml —
 * rather than a hand-built document, because the regression this guards
 * against is a wiring mistake, not a maths mistake.
 */

import { describe, it, expect } from 'vitest'

import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml, PDF_PRINT_STYLES } from '../../lib/forms/pdf/buildPdfHtml.js'
import { PDF_DEFAULT_ACCENT } from '../../lib/forms/pdf/pdfAccent.js'

const t = (key) => key

const formWith = (overrides = {}) => ({
  title: 'Existing form',
  slug: 'existing-form-abc12345',
  color: '#3B82F6',
  properties: [{ id: 'a', type: 'text', name: 'Full name' }],
  ...overrides,
})

const render = (form) => buildPdfHtml(buildPdfDocument(form), { t })

// The one line the whole guarantee rests on.
const rootTag = (html) => {
  const match = html.match(/<div class="pdf-document"[^>]*>/)
  expect(match, 'rendered HTML must contain a .pdf-document root').not.toBeNull()
  return match[0]
}

describe('an existing form is untouched by the accent feature', () => {
  const untouched = [
    ['no pdf_settings at all', {}],
    ['pdf_settings null', { pdf_settings: null }],
    ['pdf_settings an empty object', { pdf_settings: {} }],
    // Laravel casts an empty JSON object to `[]` on the way out.
    ['pdf_settings an empty array', { pdf_settings: [] }],
    ['other pdf_settings, but not ours', { pdf_settings: { enabled: true, attach_to_owner_email: true } }],
    ['the accent explicitly declined', { pdf_settings: { accent_from_brand: false } }],
  ]

  for (const [label, overrides] of untouched) {
    it(`emits no style attribute with ${label}`, () => {
      expect(rootTag(render(formWith(overrides)))).toBe('<div class="pdf-document" dir="ltr">')
    })
  }

  it('emits no style attribute even for a vivid brand colour', () => {
    for (const color of ['#ff0000', '#FDE047', '#000000', '#ffffff']) {
      expect(rootTag(render(formWith({ color })))).not.toContain('style=')
    }
  })

  it('never leaks the brand colour anywhere into the document body', () => {
    const html = render(formWith({ color: '#abcdef' }))
    expect(html.slice(html.indexOf('<body>'))).not.toContain('#abcdef')
  })

  it('produces identical output regardless of brand colour', () => {
    const red = render(formWith({ color: '#ff0000' }))
    const blue = render(formWith({ color: '#3B82F6' }))
    expect(red).toBe(blue)
  })

  it('still resolves the accent to the historical black in the model', () => {
    expect(buildPdfDocument(formWith()).accent).toMatchObject({
      accent: PDF_DEFAULT_ACCENT,
      branded: false,
    })
  })
})

describe('an opted-in form paints with its brand colour', () => {
  const optedIn = (color = '#3B82F6') => formWith({ color, pdf_settings: { accent_from_brand: true } })

  it('binds both custom properties on the document root', () => {
    const tag = rootTag(render(optedIn()))
    expect(tag).toContain('--pdf-accent:#3b82f6')
    expect(tag).toContain('--pdf-accent-ink:')
  })

  it('keeps the dir attribute and class intact alongside the style', () => {
    const tag = rootTag(render(optedIn()))
    expect(tag).toContain('class="pdf-document"')
    expect(tag).toContain('dir="ltr"')
  })

  it('carries RTL through unchanged', () => {
    const html = buildPdfHtml(buildPdfDocument(optedIn(), { isRtl: true }), { t })
    expect(rootTag(html)).toContain('dir="rtl"')
    expect(rootTag(html)).toContain('--pdf-accent:#3b82f6')
  })

  it('refuses a colour that would break out of the style attribute', () => {
    const tag = rootTag(render(optedIn('#fff;} body{display:none}')))
    expect(tag).toBe('<div class="pdf-document" dir="ltr">')
  })

  it('emits a quote-free, brace-free style value', () => {
    for (const color of ['#3B82F6', '#FDE047', '#22c55e']) {
      const style = rootTag(render(optedIn(color))).match(/style="([^"]*)"/)[1]
      expect(style).toMatch(/^--pdf-accent:#[0-9a-f]{6};--pdf-accent-ink:#[0-9a-f]{6}$/)
    }
  })
})

describe('the print stylesheet still supplies the defaults', () => {
  it('defines both accent variables, so an unstyled root renders as before', () => {
    expect(PDF_PRINT_STYLES).toContain(`--pdf-accent:${PDF_DEFAULT_ACCENT}`)
    expect(PDF_PRINT_STYLES).toContain('--pdf-accent-ink:')
  })
})
