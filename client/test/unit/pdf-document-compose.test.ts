import { Buffer } from 'node:buffer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, PDFHexString, PDFName, degrees } from 'pdf-lib'
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  composePdfDocuments,
  decodePdfBase64,
  inspectPdfBytes,
  PDF_COMPOSED_MAX_BYTES,
  PDF_COMPOSED_MAX_PAGES,
  PDF_OVERLAY_MAX_BYTES,
  PdfDocumentError,
} from '../../server/utils/pdfDocument.js'
import { DOCUMENT_PDF_MAX_BYTES } from '../../lib/forms/pdf/documentTemplate.js'
import { overlayPdf, sourcePdf } from '../utils/pdf-document-fixtures'

afterEach(() => vi.restoreAllMocks())

async function readPdf(bytes: Uint8Array) {
  return getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true }).promise
}

describe('PDF bytes and canonical base64', () => {
  it('decodes without changing the original bytes', async () => {
    const source = await sourcePdf()
    expect(decodePdfBase64(Buffer.from(source).toString('base64'))).toEqual(Buffer.from(source))
  })

  it.each(['', null, 'YQ', 'YQ=\n=', 'AB==', 'AA===', '__8=', 'AA=A', 'data:application/pdf;base64,AAAA'])(
    'rejects malformed or noncanonical base64: %s', value => {
      expect(() => decodePdfBase64(value)).toThrow(PdfDocumentError)
    },
  )

  it('bounds the encoded length before decoding, and the exact byte length after decoding', () => {
    expect(() => decodePdfBase64('A'.repeat(16), 3)).toThrow(/size limit/)
    expect(() => decodePdfBase64('AAAA', 2)).toThrow(/size limit/)
  })
})

describe('authoritative PDF inspection', () => {
  it.each([0, 90, 180, 270, -90, 450])('reports visible CropBox points after rotation %s', async rotation => {
    const bytes = await sourcePdf([rotation])
    const inspected = await inspectPdfBytes(bytes)
    const swapped = Math.abs(rotation % 180) === 90
    expect(inspected.pages).toEqual([{ width: swapped ? 400 : 300, height: swapped ? 300 : 400 }])
    expect(inspected.geometry[0].box).toEqual({ x: 110, y: 150, width: 300, height: 400 })
  })

  it('uses the visible intersection when CropBox extends beyond MediaBox', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([400, 500])
    page.setCropBox(-100, 100, 600, 600)
    const result = await inspectPdfBytes(await doc.save())
    expect(result.pages).toEqual([{ width: 400, height: 400 }])
    expect(result.geometry[0].box).toEqual({ x: 0, y: 100, width: 400, height: 400 })
  })

  it.each([
    'not a PDF',
    '%PDF-1.7\nthis is not a PDF\n%%EOF',
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj',
  ])('returns a safe parse error for malformed bytes', async contents => {
    await expect(inspectPdfBytes(Buffer.from(contents))).rejects.toMatchObject({
      statusCode: 422, code: 'PDF_DOCUMENT_INVALID', message: 'The PDF could not be read.',
    })
  })

  it('rejects encryption without claiming to decrypt or verify anything', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({
      Filter: 'Standard', V: 1, R: 2, O: PDFHexString.of('0'.repeat(64)),
      U: PDFHexString.of('0'.repeat(64)), P: -4,
    }))
    await expect(inspectPdfBytes(await doc.save())).rejects.toMatchObject({ statusCode: 422, code: 'PDF_DOCUMENT_INVALID' })
  })

  it.each([
    { Type: 'Sig', Contents: PDFHexString.of('ab') },
    { Type: 'DocTimeStamp' },
    { FT: 'Sig' },
    { ByteRange: [0, 10, 20, 30] },
    { SigFlags: 1 },
    { DocMDP: {} },
    { SubFilter: 'ETSI.CAdES.detached' },
  ])('rejects signature dictionaries, including compressed and unreferenced objects (%j)', async signature => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.context.register(doc.context.obj(signature))
    await expect(inspectPdfBytes(await doc.save({ useObjectStreams: true }))).rejects.toMatchObject({
      code: 'PDF_DOCUMENT_SIGNED', statusCode: 422,
    })
  })

  it('rejects nested direct signature dictionaries, not only marker strings', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.catalog.set(PDFName.of('Custom'), doc.context.obj({ nested: { FT: 'Sig' } }))
    await expect(inspectPdfBytes(await doc.save())).rejects.toMatchObject({ code: 'PDF_DOCUMENT_SIGNED' })
  })

  it('does not mistake explanatory page text for a cryptographic signature', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText('The tokens /ByteRange and /Sig are ordinary text here.')
    await expect(inspectPdfBytes(await doc.save())).resolves.toMatchObject({ pages: [{ width: 595.28, height: 841.89 }] })
  })

  it('rejects AcroForm fields and orphan widgets instead of flattening them destructively', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage()
    doc.getForm().createTextField('interactive').addToPage(page)
    await expect(inspectPdfBytes(await doc.save())).rejects.toMatchObject({ code: 'PDF_DOCUMENT_INTERACTIVE' })
    const orphan = await PDFDocument.create()
    orphan.addPage()
    orphan.context.register(orphan.context.obj({ Subtype: 'Widget' }))
    await expect(inspectPdfBytes(await orphan.save())).rejects.toMatchObject({ code: 'PDF_DOCUMENT_INTERACTIVE' })
  })

  it.each([{ OpenAction: {} }, { AA: {} }, { S: 'JavaScript' }, { Type: 'EmbeddedFile' }])(
    'rejects active or embedded content without executing it (%j)', async attributes => {
      const doc = await PDFDocument.create()
      doc.addPage()
      doc.context.register(doc.context.obj(attributes))
      await expect(inspectPdfBytes(await doc.save())).rejects.toMatchObject({ code: 'PDF_DOCUMENT_ACTIVE_CONTENT' })
    },
  )

  it('rejects zero pages and more than thirty source pages', async () => {
    const empty = await PDFDocument.create()
    await expect(inspectPdfBytes(await empty.save({ addDefaultPage: false }))).rejects.toMatchObject({ code: 'PDF_DOCUMENT_EMPTY' })
    await expect(inspectPdfBytes(await sourcePdf(Array(31).fill(0)))).rejects.toMatchObject({ code: 'PDF_DOCUMENT_PAGE_LIMIT' })
  })

  it.each([[71, 400], [300, 2001], [0, 400]])('rejects unreasonable page dimensions %j', async (width, height) => {
    const doc = await PDFDocument.create()
    doc.addPage([width, height])
    await expect(inspectPdfBytes(await doc.save())).rejects.toMatchObject({ statusCode: 422 })
  })

  it.each([
    ['CropBox', [200, 200, 100, 400]],
    ['MediaBox', [0, 0, 300]],
    ['Rotate', 45],
    ['UserUnit', 2],
  ])('rejects unsupported or malformed page geometry %s', async (key, value) => {
    const doc = await PDFDocument.create()
    doc.addPage().node.set(PDFName.of(key as string), doc.context.obj(value))
    await expect(inspectPdfBytes(await doc.save())).rejects.toMatchObject({ statusCode: 422 })
  })

  it('rejects a cyclic page tree before traversing it', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage()
    const root = doc.catalog.Pages()
    root.set(PDFName.of('Kids'), doc.context.obj([doc.catalog.get(PDFName.of('Pages'))]))
    page.node.set(PDFName.of('Parent'), page.ref)
    const bytes = await doc.save({ addDefaultPage: false, updateFieldAppearances: false })
    await expect(inspectPdfBytes(bytes)).rejects.toMatchObject({ statusCode: 422 })
  })

  it('rejects oversize byte buffers before parsing', async () => {
    await expect(inspectPdfBytes(new Uint8Array(DOCUMENT_PDF_MAX_BYTES + 1))).rejects.toMatchObject({ statusCode: 413 })
  })
})

describe('original-content-preserving composition', () => {
  it.each([0, 90, 180, 270])('places the answer at the same visible coordinates for /Rotate %s', async rotation => {
    const bytes = await sourcePdf([rotation])
    const untouched = Buffer.from(bytes)
    const { pages } = await inspectPdfBytes(bytes)
    const result = await composePdfDocuments(bytes, await overlayPdf(pages, { evidence: true }))
    expect(Buffer.from(bytes)).toEqual(untouched)

    const parsed = await readPdf(result)
    expect(parsed.numPages).toBe(2)
    const page = await parsed.getPage(1)
    expect(page.rotate).toBe(rotation)
    expect(page.view).toEqual([110, 150, 410, 550])
    const text = await page.getTextContent()
    expect(text.items.map(item => 'str' in item && item.str)).toContain('ORIGINAL-1')
    const answer = text.items.find(item => 'str' in item && item.str === 'ANSWER-1') as { transform: number[] }
    expect(answer).toBeDefined()
    const display = Util.transform(page.getViewport({ scale: 1 }).transform, answer.transform)
    expect(display[4]).toBeCloseTo(25, 4)
    expect(display[5]).toBeCloseTo(42, 4)
    expect(display[0]).toBeCloseTo(12, 4)
    expect(display[1]).toBeCloseTo(0, 4)
    const evidence = await (await parsed.getPage(2)).getTextContent()
    expect(evidence.items.map(item => 'str' in item && item.str)).toContain('COMPLETION EVIDENCE')
    await parsed.destroy()
  })

  it.each([0, 90, 180, 270])('handles nonzero negative MediaBox and CropBox origins for /Rotate %s', async rotation => {
    const bytes = await sourcePdf([rotation], { cropX: -120, cropY: -80, negativeMedia: true })
    const { pages } = await inspectPdfBytes(bytes)
    const result = await composePdfDocuments(bytes, await overlayPdf(pages))
    const parsed = await readPdf(result)
    const page = await parsed.getPage(1)
    const content = await page.getTextContent()
    const answer = content.items.find(item => 'str' in item && item.str === 'ANSWER-1') as { transform: number[] }
    const display = Util.transform(page.getViewport({ scale: 1 }).transform, answer.transform)
    expect(display[4]).toBeCloseTo(25, 4)
    expect(display[5]).toBeCloseTo(42, 4)
    await parsed.destroy()
  })

  it('preserves every page, including completely blank overlay pages', async () => {
    const bytes = await sourcePdf([0, 90, 180, 270])
    const { pages } = await inspectPdfBytes(bytes)
    const result = await composePdfDocuments(bytes, await overlayPdf(pages, { blank: true }))
    const parsed = await readPdf(result)
    expect(parsed.numPages).toBe(4)
    for (let index = 1; index <= 4; index++) {
      const content = await (await parsed.getPage(index)).getTextContent()
      expect(content.items.map(item => 'str' in item && item.str)).toContain(`ORIGINAL-${index}`)
    }
    await parsed.destroy()
  })

  it('composes a 100-page annual-report source', async () => {
    const source = await sourcePdf(Array(100).fill(0))
    const { pages } = await inspectPdfBytes(source, { maxPages: 100 })
    const result = await composePdfDocuments(source, await overlayPdf(pages, { blank: true }))
    const parsed = await readPdf(result)
    expect(parsed.numPages).toBe(100)
    await parsed.destroy()
  })

  it('refuses a source above the annual-report stored page limit', async () => {
    const source = await sourcePdf(Array(101).fill(0))
    const { pages } = await inspectPdfBytes(source, { maxPages: 101 })
    await expect(composePdfDocuments(source, await overlayPdf(pages, { blank: true })))
      .rejects.toMatchObject({ code: 'PDF_DOCUMENT_PAGE_LIMIT' })
  })

  it('also normalizes a rotated overlay with an offset CropBox', async () => {
    const source = await sourcePdf([270])
    const overlay = await PDFDocument.create()
    const page = overlay.addPage([700, 800])
    page.setCropBox(50, 60, 300, 400)
    page.setRotation(degrees(90))
    page.drawText('ROTATED OVERLAY', { x: 100, y: 85, size: 12 })
    const composed = await readPdf(await composePdfDocuments(source, await overlay.save()))
    const target = await composed.getPage(1)
    const text = await target.getTextContent()
    const answer = text.items.find(item => 'str' in item && item.str === 'ROTATED OVERLAY') as { transform: number[] }
    const display = Util.transform(target.getViewport({ scale: 1 }).transform, answer.transform)
    expect(display[4]).toBeCloseTo(25, 4)
    expect(display[5]).toBeCloseTo(50, 4)
    await composed.destroy()
  })

  it('rejects missing pages and dimension mismatches instead of omitting answers', async () => {
    const source = await sourcePdf([0, 90])
    await expect(composePdfDocuments(source, await overlayPdf([{ width: 300, height: 400 }])))
      .rejects.toMatchObject({ code: 'PDF_DOCUMENT_PAGE_MISMATCH' })
    await expect(composePdfDocuments(source, await overlayPdf([{ width: 310, height: 400 }, { width: 400, height: 300 }])))
      .rejects.toMatchObject({ code: 'PDF_DOCUMENT_PAGE_MISMATCH' })
  })

  it('accepts only small print-engine rounding differences', async () => {
    const source = await sourcePdf()
    await expect(composePdfDocuments(source, await overlayPdf([{ width: 300.24, height: 399.76 }]))).resolves.toBeInstanceOf(Buffer)
  })

  it('caps overlay bytes, output pages and final bytes', async () => {
    const source = await sourcePdf()
    await expect(composePdfDocuments(source, new Uint8Array(PDF_OVERLAY_MAX_BYTES + 1))).rejects.toMatchObject({ statusCode: 413 })
    const tooMany = await overlayPdf(Array(PDF_COMPOSED_MAX_PAGES + 1).fill({ width: 300, height: 400 }), { blank: true })
    await expect(composePdfDocuments(source, tooMany)).rejects.toMatchObject({ code: 'PDF_DOCUMENT_PAGE_LIMIT' })
    const overlay = await overlayPdf([{ width: 300, height: 400 }])
    vi.spyOn(PDFDocument.prototype, 'save').mockResolvedValueOnce(new Uint8Array(PDF_COMPOSED_MAX_BYTES + 1))
    await expect(composePdfDocuments(source, overlay)).rejects.toMatchObject({ statusCode: 413 })
  })
})
