import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, degrees, rgb } from 'pdf-lib'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { composePdfDocuments, inspectPdfBytes } from '../../server/utils/pdfDocument.js'
import { documentTemplate, documentZone, sourcePdf } from '../utils/pdf-document-fixtures'

const t = (key: string) => key.split('.').pop() || key
let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
})

afterAll(async () => {
  await browser?.close()
})

async function openOverlay(form, options = {}) {
  const page = await browser.newPage()
  // Synthetic documents only; fonts are deliberately local fallbacks. This
  // test must not send document data to any network service.
  await page.route('**/*', route => route.abort())
  await page.setContent(buildPdfHtml(buildPdfDocument(form, options), { t }), { waitUntil: 'load' })
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-pdf-document-ready'))
  return page
}

describe('document overlays printed by Chromium', () => {
  it.each([false, true])('prints exact mixed page sizes, blank pages and no regular form pages (RTL %s)', async isRtl => {
    const sizes = [{ width: 300, height: 400 }, { width: 720, height: 360 }, { width: 200, height: 200 }]
    const page = await openOverlay({
      id: 42,
      title: 'Synthetic document',
      properties: [{ id: 'answer', type: 'text', name: 'Name' }],
      document_template: documentTemplate({ pages: sizes, zones: [documentZone('answer', { page: 2 })] }),
    }, { isRtl, submission: { id: 9, data: { answer: isRtl ? 'שלום עולם' : 'Mapped answer' } } })
    expect(await page.getAttribute('html', 'data-pdf-document-ready')).toBe('ready')
    const pdf = await page.pdf({
      preferCSSPageSize: true, omitBackground: true, printBackground: true,
      margin: { top: 0, bottom: 0, left: 0, right: 0 },
    })
    const parsed = await inspectPdfBytes(pdf)
    expect(parsed.pages).toHaveLength(3)
    parsed.pages.forEach((size, index) => {
      expect(size.width).toBeCloseTo(sizes[index].width, 0)
      expect(size.height).toBeCloseTo(sizes[index].height, 0)
    })
    const independentlyParsed = await getDocument({ data: new Uint8Array(pdf), isEvalSupported: false }).promise
    const printedPage = await independentlyParsed.getPage(2)
    const text = await printedPage.getTextContent()
    const items = text.items.filter(item => 'str' in item && item.str.trim()) as Array<{ transform: number[], width: number }>
    expect(items.length).toBeGreaterThan(0)
    if (isRtl) {
      expect(Math.abs(Math.max(...items.map(item => item.transform[4] + item.width)) - 648)).toBeLessThan(2)
    } else {
      expect(Math.abs(Math.min(...items.map(item => item.transform[4])) - 72)).toBeLessThan(2)
    }
    await independentlyParsed.destroy()
    await page.close()
  })

  it.each([0, 90, 180, 270])('preserves a colored original below a real transparent overlay (/Rotate %s)', async rotation => {
    const source = await sourcePdf([rotation])
    const { pages } = await inspectPdfBytes(source)
    const page = await openOverlay({
      id: 42,
      title: 'Synthetic original',
      properties: [{ id: 'answer', type: 'text', name: 'Answer' }],
      document_template: documentTemplate({ pages, zones: [documentZone('answer', { x: 0.1, y: 0.15 })] }),
    }, { submission: { id: 9, data: { answer: 'OVERLAY ANSWER' } } })
    expect(await page.getAttribute('html', 'data-pdf-document-ready')).toBe('ready')
    const overlay = await page.pdf({ preferCSSPageSize: true, omitBackground: true, printBackground: true })
    const composed = await composePdfDocuments(source, overlay)
    const parsed = await getDocument({ data: new Uint8Array(composed), isEvalSupported: false, useSystemFonts: true }).promise
    expect(parsed.numPages).toBe(1)
    const pdfPage = await parsed.getPage(1)
    const text = await pdfPage.getTextContent()
    const extracted = text.items.map(item => 'str' in item ? item.str : '').join('').replace(/\s/g, '')
    expect(extracted).toContain('ORIGINAL-1')
    expect(extracted).toContain('OVERLAYANSWER')

    const viewport = pdfPage.getViewport({ scale: 1 })
    const canvas = parsed.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await pdfPage.render({ canvasContext: canvas.context, viewport }).promise
    // A white Chromium page background would cover the original everywhere.
    // Assert a real pixel, not just the presence of the original content stream.
    const pixel = [...canvas.context.getImageData(10, 10, 1, 1).data]
    ;[204, 242, 230].forEach((channel, index) => {
      expect(Math.abs(pixel[index] - channel)).toBeLessThanOrEqual(1)
    })
    expect(pixel[3]).toBe(255)
    parsed.canvasFactory.destroy(canvas)
    await parsed.destroy()
    await page.close()
  })

  it('appends evidence after all original pages and preserves its own A4 paper size', async () => {
    const source = await sourcePdf([90, 0])
    const { pages } = await inspectPdfBytes(source)
    const page = await openOverlay({
      id: 42, title: 'Synthetic evidence', properties: [],
      pdf_settings: { include_signature_certificate: true },
      document_template: documentTemplate({ pages }),
    }, {
      submission: { id: 9 },
      signatureEvidence: { signed_at: '2026-09-21T12:00:00Z', document_hash: 'a'.repeat(64), reference: 'SUB-9' },
    })
    const overlay = await page.pdf({ preferCSSPageSize: true, omitBackground: true, printBackground: true })
    const overlayDoc = await PDFDocument.load(overlay)
    expect(overlayDoc.getPageCount()).toBe(3)
    const completed = await PDFDocument.load(await composePdfDocuments(source, overlay))
    expect(completed.getPageCount()).toBe(3)
    expect(completed.getPages()[0].getRotation().angle).toBe(90)
    expect(completed.getPages()[2].getWidth()).toBeCloseTo(595.28, 0)
    expect(completed.getPages()[2].getHeight()).toBeCloseTo(841.89, 0)
    await page.close()
  })

  it('explicitly reports real text overflow so the driver cannot silently clip the answer', async () => {
    const page = await openOverlay({
      id: 42, title: 'Overflow', properties: [{ id: 'answer', type: 'text', name: 'Answer' }],
      document_template: documentTemplate({
        zones: [documentZone('answer', { width: 0.1, height: 0.03 })],
      }),
    }, { submission: { id: 9, data: { answer: 'This answer cannot fit its authored document zone.' } } })
    expect(await page.getAttribute('html', 'data-pdf-document-ready')).toBe('error')
    expect(await page.getAttribute('html', 'data-pdf-document-error')).toBe('zone-overflow')
    expect(await page.locator('[data-pdf-zone-overflow]').count()).toBe(1)
    expect(await page.locator('.pdf-document-zone').textContent()).toBe('This answer cannot fit its authored document zone.')
    await page.close()
  })

  it('uses the CropBox intersection for the overlay on an unusual source page', async () => {
    const source = await PDFDocument.create()
    const original = source.addPage([400, 500])
    original.setCropBox(-100, 100, 600, 600)
    original.setRotation(degrees(270))
    original.drawRectangle({ x: 0, y: 0, width: 400, height: 500, color: rgb(0.8, 0.95, 0.9) })
    const bytes = await source.save()
    const { pages } = await inspectPdfBytes(bytes)
    const page = await openOverlay({
      id: 42, title: 'Crop intersection', properties: [],
      document_template: documentTemplate({ pages }),
    })
    const overlay = await page.pdf({ preferCSSPageSize: true, omitBackground: true, printBackground: true })
    const completed = await inspectPdfBytes(await composePdfDocuments(bytes, overlay))
    expect(completed.pages).toEqual([{ width: 400, height: 400 }])
    await page.close()
  })
})
