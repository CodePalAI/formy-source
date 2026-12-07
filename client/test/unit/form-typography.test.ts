/**
 * Form typography: the owner's text size and font.
 *
 * The guarantees that matter most are the quiet ones — a form that never
 * touched either setting renders, and prints, exactly as it did before they
 * existed — and that the four places that spell the scale out (this module,
 * the form root's stylesheet, css/tokens.css and the API) still agree.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DEFAULT_FORM_TEXT_SIZE,
  FORM_FONTS,
  FORM_TEXT_SCALE,
  FORM_TEXT_SIZES,
  curatedFormFont,
  formFontFamilyValue,
  formFontStylesheetUrl,
  formTextSizeAttr,
  formTextSizeStyle,
  normalizeFormTextSize,
  pdfFormFont,
} from '../../lib/forms/form-typography.js'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { PDF_FONT_FAMILIES } from '../../lib/forms/pdf/pdfFontManifest.generated.js'
import { createPdfFontLoader, pdfFontFamiliesFor } from '../../lib/forms/pdf/pdfFonts.js'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('text size', () => {
  it('defaults anything unknown to the regular size', () => {
    for (const value of [undefined, null, '', 'huge', 3, 'MD']) {
      expect(normalizeFormTextSize(value)).toBe(DEFAULT_FORM_TEXT_SIZE)
    }
    expect(normalizeFormTextSize('xl')).toBe('xl')
  })

  it('emits nothing for a form that never chose a size', () => {
    for (const form of [{}, { text_size: 'md' }, { text_size: null }, null]) {
      expect(formTextSizeStyle(form)).toEqual({})
      expect(formTextSizeAttr(form)).toBeUndefined()
    }
  })

  it('scales monotonically and only off the default', () => {
    const scales = FORM_TEXT_SIZES.map(size => FORM_TEXT_SCALE[size])
    expect([...scales].sort((a, b) => a - b)).toEqual(scales)
    expect(FORM_TEXT_SCALE.md).toBe(1)
    expect(formTextSizeStyle({ text_size: 'xl' })).toEqual({ '--form-text-scale': '1.3' })
    expect(formTextSizeAttr({ text_size: 'lg' })).toBe('lg')
  })

  it('agrees with the API on the allowed steps', () => {
    const model = read('../api/app/Models/Forms/Form.php')
    const match = model.match(/TEXT_SIZES = \[([^\]]+)\]/)
    expect(match).not.toBeNull()
    expect(match![1].split(',').map(v => v.trim().replace(/'/g, ''))).toEqual(FORM_TEXT_SIZES)
  })

  it('scales from the same base sizes css/tokens.css defines', () => {
    const tokens = read('css/tokens.css')
    const form = read('components/open/forms/OpenCompleteForm.vue')
    const scoped = form.slice(form.indexOf('.open-complete-form[data-text-size] {'))
    const scaled = [...scoped.matchAll(/(--text-[a-z0-9]+): calc\(([\d.]+rem) \* var\(--form-text-scale\)\)/g)]
    expect(scaled.length).toBeGreaterThanOrEqual(9)
    for (const [, token, base] of scaled) {
      const declared = tokens.match(new RegExp(`${token}:\\s*([\\d.]+rem)`))
      expect(declared?.[1], `${token} drifted from css/tokens.css`).toBe(base)
    }
  })
})

describe('font', () => {
  it('treats an empty font as the product default', () => {
    for (const value of [null, undefined, '']) {
      expect(curatedFormFont(value)?.family).toBe('Rubik')
      expect(formFontFamilyValue(value)).toBeNull()
      expect(formFontStylesheetUrl(value)).toBeNull()
      expect(pdfFormFont(value)).toBeNull()
    }
  })

  it('offers only faces with Hebrew, starting with the default', () => {
    expect(FORM_FONTS[0].value).toBeNull()
    expect(FORM_FONTS.map(font => font.family)).toEqual([
      'Rubik',
      'Heebo',
      'Assistant',
      'Noto Sans Hebrew',
      'IBM Plex Sans Hebrew',
      'Miriam Libre',
      'Fredoka',
      'Frank Ruhl Libre',
      'David Libre',
      'Noto Serif Hebrew',
    ])
  })

  it('gives every face a distinct key, and a fallback of its own kind', () => {
    expect(new Set(FORM_FONTS.map(font => font.key)).size).toBe(FORM_FONTS.length)
    for (const font of FORM_FONTS.filter(f => f.value !== null)) {
      expect(formFontFamilyValue(font.family)).toMatch(font.serif ? /serif$/ : /sans-serif$/)
    }
  })

  it('offers the AI exactly the faces the editor offers', () => {
    const model = read('../api/app/Models/Forms/Form.php')
    const match = model.match(/FONT_FAMILIES = \[([^\]]+)\]/)
    expect(match).not.toBeNull()
    expect(match![1].split(',').map(v => v.trim().replace(/'/g, ''))).toEqual(FORM_FONTS.map(font => font.family))
  })

  it('reads an explicit "Rubik" (what the AI writes for the default) as the default', () => {
    expect(curatedFormFont('Rubik')).toBe(FORM_FONTS[0])
    expect(formFontFamilyValue('Rubik')).toBeNull()
    expect(pdfFormFont('Rubik')).toBeNull()
  })

  it('gives a curated face a fallback stack and self-hosts every one of them', () => {
    expect(formFontFamilyValue('Assistant')).toMatch(/^"Assistant", Rubik/)
    expect(formFontFamilyValue('Frank Ruhl Libre')).toMatch(/serif$/)
    const fonts = read('css/fonts.css')
    for (const font of FORM_FONTS) {
      // Self-hosted, so no stylesheet request and no third-party origin.
      expect(formFontStylesheetUrl(font.family)).toBeNull()
      expect(fonts, `${font.family} is not declared in css/fonts.css`).toContain(`font-family: "${font.family}";`)
    }
    for (const [, path] of fonts.matchAll(/url\("(\/fonts\/[^"]+-(?:hebrew|latin)\.woff2)"\)/g)) {
      expect(() => read(`public${path}`), `${path} is missing`).not.toThrow()
    }
  })

  it('leaves a legacy free-text family exactly as it was', () => {
    expect(curatedFormFont('Open Sans')).toBeNull()
    expect(formFontFamilyValue('Open Sans')).toBe('Open Sans')
    expect(formFontStylesheetUrl('Open Sans'))
      .toBe('/_font-proxy/css?family=Open+Sans:wght@400,500,700,800,900&display=swap')
    expect(pdfFormFont('Open Sans')).toBeNull()
  })
})

describe('the PDF', () => {
  const t = (key: string) => key
  const formWith = (overrides = {}) => ({
    title: 'Form',
    slug: 'form-abc12345',
    color: '#3B82F6',
    properties: [{ id: 'a', type: 'text', name: 'Full name' }],
    ...overrides,
  })
  const render = (form: object) => buildPdfHtml(buildPdfDocument(form), { t })
  const rootTag = (html: string) => html.match(/<div class="pdf-document"[^>]*>/)![0]

  it('is unchanged for a form on the default font or a legacy one', () => {
    const before = render(formWith())
    expect(rootTag(before)).toBe('<div class="pdf-document" dir="ltr">')
    expect(render(formWith({ font_family: 'Open Sans' }))).toBe(before)
    expect(render(formWith({ text_size: 'xl' }))).toBe(before)
  })

  it('prints a curated font and embeds it', async () => {
    const doc = buildPdfDocument(formWith({ font_family: 'Assistant' }))
    const fontFaceCss = await createPdfFontLoader(file => readFileSync(join(process.cwd(), 'public/fonts/pdf', file)))(doc)
    const html = buildPdfHtml(doc, { t, fontFaceCss })
    expect(rootTag(html)).toContain("font-family:'Assistant', Rubik")
    expect(pdfFontFamiliesFor(doc)).toContain('Assistant')
    expect(html).toContain("@font-face{font-family:'Assistant';")
  })

  it('bundles only the weights a face has', () => {
    // David Libre ships 400, 500 and 700; Google Fonts fails the whole
    // request for a weight a static family lacks.
    expect(PDF_FONT_FAMILIES['David Libre'].weights).toBe('400;500;700')
    expect(PDF_FONT_FAMILIES['IBM Plex Sans Hebrew'].weights).toBe('400;500;600;700')
    expect(pdfFontFamiliesFor(buildPdfDocument(formWith({ font_family: 'Noto Serif Hebrew' })))).toContain('Noto Serif Hebrew')
  })

  it('combines the font with an opted-in accent in one style attribute', () => {
    const html = render(formWith({ font_family: 'Heebo', pdf_settings: { accent_from_brand: true } }))
    const tag = rootTag(html)
    expect(tag.match(/style=/g)).toHaveLength(1)
    expect(tag).toContain('--pdf-accent:')
    expect(tag).toContain("font-family:'Heebo'")
    // Heebo is already one of the document's own fonts.
    expect(pdfFontFamiliesFor(buildPdfDocument(formWith({ font_family: 'Heebo' }))).filter(f => f === 'Heebo')).toHaveLength(1)
  })
})
