import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib'
import { describe, expect, it } from 'vitest'

// public/files/car-sale-agreement-blank.pdf is a COMMITTED artefact rendered with a local
// Chrome from data/seo/car-sale-agreement-blank.html (the command is in that file's header).
// It is the printable blank of car-sale-agreement-form-template, offered on the template page
// to visitors who want to sign on paper, so its labels must stay the template's own fields,
// and the file must never drift from its source.
//
// If SOURCE_SHA256 no longer matches, the source changed:
//   1. confirm the wording still matches the template and makes no legal claim,
//   2. render the PDF again with the command in the HTML header,
//   3. commit both, and update SOURCE_SHA256 below.
// Never update the hash without rendering the file again.

const SOURCE_SHA256 = '23c89a868d6c77bb9c518c9cd1f82753815c7111786d14fef45f583f230d9487'
const slug = 'car-sale-agreement-form-template'

const read = (path: string) => readFileSync(new URL(path, import.meta.url))
const html = read('../../data/seo/car-sale-agreement-blank.html').toString('utf8')
const loadPdf = () => PDFDocument.load(read('../../public/files/car-sale-agreement-blank.pdf'))

type Field = { name: string, type: string, help?: string, select?: { options: { name: string }[] } }
const templateFields = (): Field[] => {
  const content = JSON.parse(read(`../../data/templates/content/${slug}.json`).toString('utf8'))
  return content.he.structure.properties.filter((field: Field) => field.type !== 'nf-text')
}

const pdfText = (value: unknown) =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined

describe('car-sale agreement printable blank PDF', () => {
  it('has not changed without the PDF being rendered again', () => {
    expect(createHash('sha256').update(html, 'utf8').digest('hex')).toBe(SOURCE_SHA256)
  })

  it('ships a real one-page A4 PDF that stays small', async () => {
    const bytes = read('../../public/files/car-sale-agreement-blank.pdf')
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(10_000)
    expect(bytes.length).toBeLessThan(250_000)
    const pdf = await loadPdf()
    expect(pdf.getPageCount()).toBe(1)
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595, -1)
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(842, -1)
  })

  it('is a tagged Hebrew document whose title is shown instead of the file name', async () => {
    const pdf = await loadPdf()
    expect(pdfText(pdf.catalog.get(PDFName.of('Lang')))).toBe('he')
    expect(pdf.catalog.has(PDFName.of('StructTreeRoot'))).toBe(true)
    const markInfo = pdf.catalog.lookup(PDFName.of('MarkInfo'), PDFDict)
    expect(markInfo.lookup(PDFName.of('Marked'), PDFBool).asBoolean()).toBe(true)
    const viewer = pdf.catalog.lookup(PDFName.of('ViewerPreferences'), PDFDict)
    expect(viewer.lookup(PDFName.of('DisplayDocTitle'), PDFBool).asBoolean()).toBe(true)
    expect(pdf.getTitle()).toContain('זיכרון דברים למכירת רכב')
  })

  it('prints every field of the template, verbatim and in the template order', () => {
    const fields = templateFields()
    expect(fields.length).toBeGreaterThan(20)
    let cursor = 0
    for (const field of fields) {
      const at = html.indexOf(field.name, cursor)
      expect(at, field.name).toBeGreaterThan(-1)
      cursor = at + field.name.length
    }
    for (const field of fields.filter(item => item.type === 'select')) {
      for (const option of field.select?.options ?? []) expect(html).toContain(`</span>${option.name}`)
    }
    for (const field of fields.filter(item => item.help)) expect(html).toContain(field.help)
  })

  it('is a standalone print source that makes no legal claim', () => {
    expect(html).toContain('<html lang="he" dir="rtl">')
    expect(html).toContain('../../public/fonts/rubik/Rubik-VariableFont_wght.woff2')
    expect(html).toContain('נוסח לדוגמה. אינו ייעוץ משפטי.')
    expect(html).not.toMatch(/<(script|form|img|link|iframe)\b/i)
    // The one absolute URL is the link back to the template's own page.
    expect(html.match(/https?:\/\/[^"\s<]+/g)).toEqual([`https://formy.co.il/templates/${slug}`])
    expect(html).not.toMatch(/מחייב|תקף|תקפה|בתוקף|חוקי|כשר|אושר|מאושר|ערבות|מבטיח/)
  })
})
