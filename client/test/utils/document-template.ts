import { createHash } from 'node:crypto'
import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib'

export async function documentFixture() {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const first = pdf.addPage([612, 792])
  first.drawText('Original agreement - page one', { x: 40, y: 730, font, size: 18 })
  const externalLink = pdf.context.register(pdf.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [30, 720, 350, 760],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://document-link.example.test/never-follow') },
  }))
  first.node.set(PDFName.of('Annots'), pdf.context.obj([externalLink]))
  const rotated = pdf.addPage([200, 300])
  rotated.setRotation(degrees(90))
  rotated.drawText('Rotated page two', { x: 20, y: 240, font, size: 12 })
  const bytes = await pdf.save()
  return {
    bytes,
    template: {
      version: 1,
      source_id: '03fc462e-daaa-4000-8000-000000000001',
      source_form_id: 12,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      revision_hash: 'a'.repeat(64),
      source_url: 'https://formy.example.test/source.pdf?signature=fixture',
      file_name: 'synthetic-agreement.pdf',
      byte_length: bytes.length,
      pages: [{ width: 612, height: 792 }, { width: 300, height: 200 }],
      zones: [] as Array<Record<string, unknown>>,
    },
  }
}
