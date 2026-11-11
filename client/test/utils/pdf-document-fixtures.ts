import { PDFDocument, degrees, rgb } from 'pdf-lib'

export function documentTemplate(overrides = {}) {
  return {
    version: 1,
    source_id: 'bace078c-e993-46f0-b1ed-ae75d2d15664',
    source_form_id: 42,
    sha256: 'a'.repeat(64),
    file_name: 'synthetic.pdf',
    byte_length: 1024,
    pages: [{ width: 300, height: 400 }],
    zones: [],
    ...overrides,
  }
}

export function documentZone(fieldId = 'answer', overrides = {}) {
  return {
    id: 'eb4d834c-c7e5-43d7-aada-e018966aacb2',
    field_id: fieldId,
    page: 1,
    x: 0.1,
    y: 0.1,
    width: 0.8,
    height: 0.2,
    font_size: 12,
    ...overrides,
  }
}

export async function sourcePdf(rotations = [0], { cropX = 110, cropY = 150, negativeMedia = false } = {}) {
  const doc = await PDFDocument.create()
  rotations.forEach((rotation, index) => {
    const page = doc.addPage([700, 800])
    if (negativeMedia) page.setMediaBox(-200, -200, 900, 1000)
    page.setCropBox(cropX, cropY, 300, 400)
    page.setRotation(degrees(rotation))
    page.drawRectangle({ x: cropX, y: cropY, width: 300, height: 400, color: rgb(0.8, 0.95, 0.9) })
    page.drawText(`ORIGINAL-${index + 1}`, { x: cropX + 20, y: cropY + 100, size: 12 })
  })
  return doc.save({ addDefaultPage: false })
}

export async function overlayPdf(pages: Array<{ width: number, height: number }>, { blank = false, evidence = false } = {}) {
  const doc = await PDFDocument.create()
  pages.forEach((size, index) => {
    const page = doc.addPage([size.width, size.height])
    if (!blank) page.drawText(`ANSWER-${index + 1}`, { x: 25, y: size.height - 42, size: 12 })
  })
  if (evidence) {
    const page = doc.addPage([595.28, 841.89])
    page.drawText('COMPLETION EVIDENCE', { x: 40, y: 700 })
  }
  return doc.save({ addDefaultPage: false })
}
