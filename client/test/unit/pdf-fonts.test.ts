/**
 * The PDF's bundled fonts.
 *
 * Every renderer embeds the fonts into the document (pdfFonts.js), so a PDF
 * never fetches one. These tests pin what that rests on: the bundled files are
 * the ones the manifest hashes, the manifest covers exactly the families the
 * PDF can draw, the embedded rules survive the Browsershot guard untouched,
 * a missing or altered file fails the render instead of printing a fallback
 * face, and both production renderers pass the fonts in.
 */

import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { FORM_FONTS } from '../../lib/forms/form-typography.js'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml, pdfContentSecurityPolicy } from '../../lib/forms/pdf/buildPdfHtml.js'
import { makeHtmlBrowsershotSafe } from '../../lib/forms/pdf/browsershotSafeHtml.js'
import { PDF_FONT_FAMILIES, PDF_FONT_FILES } from '../../lib/forms/pdf/pdfFontManifest.generated.js'
import { BASE_PDF_FONT_FAMILIES, PDF_FONT_SPECS } from '../../lib/forms/pdf/pdfFontSpecs.js'
import {
  PdfFontError,
  createPdfFontLoader,
  pdfFontDataUri,
  pdfFontFaceCss,
  pdfFontFamiliesFor,
  pdfFontFiles,
  withSystemFontFallback,
} from '../../lib/forms/pdf/pdfFonts.js'

const FONT_DIR = join(process.cwd(), 'public/fonts/pdf')
const readFont = (file: string) => readFileSync(join(FONT_DIR, file))
const t = (key: string, params: Record<string, unknown> = {}) => (
  key === 'editor.preview.pdf.page_counter' ? `${params.page} / ${params.total}` : key
)
const form = (overrides: object = {}) => ({
  title: 'Fonts',
  properties: [{ id: 'a', type: 'text', name: 'שם מלא' }],
  ...overrides,
})

const allFiles = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? allFiles(path) : [relative(FONT_DIR, path)]
})

describe('the bundled font files', () => {
  it('are exactly the files the manifest hashes, byte for byte', () => {
    const woff2 = allFiles(FONT_DIR).filter(file => file.endsWith('.woff2')).sort()
    expect(woff2).toEqual(Object.keys(PDF_FONT_FILES).sort())
    for (const [file, { sha256, bytes }] of Object.entries(PDF_FONT_FILES)) {
      const data = readFont(file)
      expect(data.byteLength, file).toBe(bytes)
      expect(createHash('sha256').update(data).digest('hex'), file).toBe(sha256)
      // A woff2 file, not an HTML error page saved under its name.
      expect(data.subarray(0, 4).toString('latin1'), file).toBe('wOF2')
    }
  })

  it('cover every family and weight the PDF can draw, each with its licence', () => {
    expect(Object.keys(PDF_FONT_FAMILIES)).toEqual(PDF_FONT_SPECS.map(spec => spec.family))
    for (const spec of PDF_FONT_SPECS) {
      const family = PDF_FONT_FAMILIES[spec.family]
      expect(family.weights, spec.family).toBe(spec.weights)
      expect(family.faces.length, spec.family).toBeGreaterThan(0)
      const dir = family.faces[0].file.split('/')[0]
      expect(family.faces.every(face => face.file.startsWith(`${dir}/`)), spec.family).toBe(true)
      expect(readFileSync(join(FONT_DIR, dir, 'OFL.txt'), 'utf8'), spec.family).toContain('SIL OPEN FONT LICENSE Version 1.1')
    }
    for (const font of FORM_FONTS) {
      expect(PDF_FONT_FAMILIES[font.family], font.family).toBeDefined()
    }
  })

  it('include the Hebrew subset of every family that has one', () => {
    const hebrew = (family: string) => PDF_FONT_FAMILIES[family].faces.some(face => face.unicodeRange.includes('U+0590-05FF'))
    for (const family of ['Rubik', 'Heebo', ...FORM_FONTS.filter(font => font.value !== null && font.family !== 'Inter').map(font => font.family)]) {
      expect(hebrew(family), family).toBe(true)
    }
  })
})

describe('the embedded @font-face rules', () => {
  const css = (families: string[]) => pdfFontFaceCss(
    families,
    Object.fromEntries(pdfFontFiles(families).map(file => [file, `data:font/woff2;base64,${readFont(file).toString('base64')}`])),
  )

  it('pass through the Browsershot guard unchanged, for every family', () => {
    for (const family of Object.keys(PDF_FONT_FAMILIES)) {
      const rules = css([family])
      expect(makeHtmlBrowsershotSafe(rules), family).toBe(rules)
      expect(rules, family).not.toContain('</')
      expect(rules.match(/@font-face/g), family).toHaveLength(PDF_FONT_FAMILIES[family].faces.length)
    }
  })

  it('are the base families, plus the form\'s own font once', () => {
    const base = BASE_PDF_FONT_FAMILIES.map(spec => spec.family)
    expect(pdfFontFamiliesFor(buildPdfDocument(form()))).toEqual(base)
    expect(pdfFontFamiliesFor(buildPdfDocument(form({ font_family: 'David Libre' })))).toEqual([...base, 'David Libre'])
    expect(pdfFontFamiliesFor(buildPdfDocument(form({ font_family: 'Heebo' })))).toEqual(base)
    expect(() => pdfFontFamiliesFor({ font: { family: 'Comic Sans' } })).toThrow(PdfFontError)
  })

  it('reproduce the same bytes for the same document', async () => {
    const doc = buildPdfDocument(form({ font_family: 'Frank Ruhl Libre' }))
    const first = await createPdfFontLoader(readFont)(doc)
    const second = await createPdfFontLoader(readFont)(doc)
    expect(second).toBe(first)
    expect(first).toBe(css(pdfFontFamiliesFor(doc)))
  })
})

describe('loading the fonts', () => {
  it('refuses a file that is not the bundled one', async () => {
    const file = Object.keys(PDF_FONT_FILES)[0]
    await expect(pdfFontDataUri(file, new TextEncoder().encode('<!doctype html><html></html>'))).rejects.toThrow(PdfFontError)
    const altered = Uint8Array.from(readFont(file))
    altered[altered.length - 1] ^= 1
    await expect(pdfFontDataUri(file, altered)).rejects.toThrow(/does not match the bundled font/)
    await expect(pdfFontDataUri('rubik/v1/nope.woff2', readFont(file))).rejects.toThrow(/is not bundled/)
  })

  it('fails the document when a file cannot be read, and retries it next time', async () => {
    let fail = true
    const reads: string[] = []
    const load = createPdfFontLoader(async (file: string) => {
      reads.push(file)
      if (fail && file.startsWith('inter/')) throw new Error('ENOENT')
      return readFont(file)
    })
    const doc = buildPdfDocument(form())
    await expect(load(doc)).rejects.toThrow('ENOENT')
    fail = false
    await expect(load(doc)).resolves.toContain("font-family:'Inter'")
    const interReads = reads.filter(file => file.startsWith('inter/'))
    expect(interReads.length).toBeGreaterThan(PDF_FONT_FAMILIES.Inter.faces.length)
    // A file read once is not read again.
    const before = reads.length
    await load(doc)
    expect(reads.length).toBe(before)
  })

  it('lets the browser print in system fonts when a file cannot be fetched or no longer matches', async () => {
    const failures: unknown[] = []
    const loader = (mode: 'cdn-down' | 'altered' | 'ok') => withSystemFontFallback(createPdfFontLoader(async (file: string) => {
      if (mode === 'cdn-down') throw new TypeError('Failed to fetch')
      const bytes = Uint8Array.from(readFont(file))
      if (mode === 'altered') bytes[bytes.length - 1] ^= 1
      return bytes
    }), error => failures.push(error))
    const doc = buildPdfDocument(form())

    await expect(loader('cdn-down')(doc)).resolves.toBe('')
    await expect(loader('altered')(doc)).resolves.toBe('')
    expect(failures).toHaveLength(2)
    expect(String(failures[0])).toMatch(/Failed to fetch/)
    expect(failures[1]).toBeInstanceOf(PdfFontError)
    // The document still builds, with no embedded faces.
    expect(buildPdfHtml(doc, { t, fontFaceCss: '' })).not.toContain('@font-face')

    // With the files in reach it embeds them as before, and reports nothing.
    await expect(loader('ok')(doc)).resolves.toContain('@font-face')
    expect(failures).toHaveLength(2)
  })

  it('still prints when reporting the font failure throws', async () => {
    const load = withSystemFontFallback(async () => { throw new Error('down') }, () => { throw new Error('reporter down') })
    await expect(load(buildPdfDocument(form()))).resolves.toBe('')
  })
})

describe('the document', () => {
  it('embeds its fonts and links to no font service', async () => {
    const doc = buildPdfDocument(form())
    const fontFaceCss = await createPdfFontLoader(readFont)(doc)
    for (const html of [
      buildPdfHtml(doc, { t, fontFaceCss }),
      buildPdfHtml(doc, { t, fontFaceCss, printWhenReady: true }),
    ]) {
      expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|<link\b/i)
      expect(html).toContain(`<style>${fontFaceCss}</style>`)
      expect(html.indexOf(fontFaceCss)).toBeLessThan(html.indexOf('.pdf-document'))
    }
  })

  it('allows fonts only as data: URLs and styles only inline', () => {
    const policy = pdfContentSecurityPolicy('')
    expect(policy).toContain("style-src 'unsafe-inline';")
    expect(policy).toContain('font-src data:;')
    expect(policy).not.toMatch(/google/)
  })

  it('refuses font CSS that could close its style element', () => {
    expect(() => buildPdfHtml(buildPdfDocument(form()), { t, fontFaceCss: '</style><script>x</script>' })).toThrow(/plain CSS/)
  })

  it('is given its fonts by both production renderers', () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
    for (const path of ['composables/usePdfExport.js', 'server/routes/__pdf/render.post.ts']) {
      const source = read(path)
      const calls = source.match(/buildPdfHtml\([^)]*\)/g) || []
      expect(calls.length, path).toBeGreaterThan(0)
      for (const call of calls) expect(call, path).toContain('fontFaceCss')
    }
    expect(existsSync(join(process.cwd(), 'server/routes/__pdf/render.post.ts'))).toBe(true)
  })
})
