// Formy PDF feature — a submission copy must not carry blank-form artifacts.
//
// The user-visible requirement is "a PDF copy of the submitted form, with no
// asterisks or other things that are irrelevant to a PDF": a filled-in copy is
// a record, not something to fill in again. Both PDF renderers read the same
// document model, so the suppression is asserted at the model level (where it
// is decided) and at the HTML level (where it is drawn).

import { describe, it, expect } from 'vitest'

import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'

const form = {
  title: 'Rental application',
  properties: [
    { id: 'name', name: 'Full name', type: 'text', required: true },
    { id: 'notes', name: 'Notes', type: 'text', multi_lines: true, required: true },
    { id: 'sign', name: 'Signature', type: 'signature', required: true },
    { id: 'when', name: 'Move-in date', type: 'date', required: true },
  ],
}

const t = (key, params = {}) => (key === 'editor.preview.pdf.page_counter'
  ? `Page ${params.page} of ${params.total}`
  : key)

const flatten = (doc) => doc.pages.flat()

describe('submission PDF blocks', () => {
  it('drops the required marker on every submission block', () => {
    const doc = buildPdfDocument(form, { submission: { id: 7, data: { name: 'Jane' } } })

    const required = flatten(doc).filter(block => block.required)
    expect(required).toEqual([])
  })

  it('keeps the required marker on a blank-form copy', () => {
    const doc = buildPdfDocument(form, {})

    expect(flatten(doc).some(block => block.required)).toBe(true)
  })

  it('flags submission blocks so renderers can branch on them', () => {
    const doc = buildPdfDocument(form, { submission: { id: 7, data: { name: 'Jane' } } })

    expect(flatten(doc).every(block => block.isSubmission === true)).toBe(true)
  })

  it('reads the flat row shape the submissions listing returns', () => {
    // The dashboard list endpoint flattens answers onto the row (keyed by field
    // id) rather than nesting them under `data`, and that's the object the row
    // action hands to the PDF pipeline.
    const doc = buildPdfDocument(form, { submission: { id: 7, created_at: '2026-07-29 10:49:00', name: 'Jane' } })

    expect(flatten(doc).find(block => block.name === 'Full name')?.answer).toBe('Jane')
  })

  it('replaces unanswered fill-in affordances with a "not answered" marker', () => {
    const doc = buildPdfDocument(form, { submission: { id: 7, data: { name: 'Jane' } } })
    const html = buildPdfHtml(doc, { t })
    const body = html.slice(html.indexOf('<body>'))

    // `notes`, `sign` and `when` went unanswered: none of them should print a
    // writing line, an empty date box, or the signature date skeleton. `notes`
    // is a multi-line field, so it renders inside `.pdf-block__lines` — what
    // must not appear is a blank rule to write on.
    expect(body).toContain('pdf-block__empty')
    expect(body).not.toContain('____ / ____ / ________')
    expect(body).not.toContain('<span class="pdf-block__line"></span>')
  })

  it('still draws fill-in affordances on a blank-form copy', () => {
    const html = buildPdfHtml(buildPdfDocument(form, {}), { t })
    const body = html.slice(html.indexOf('<body>'))

    expect(body).toContain('____ / ____ / ________')
    expect(body).not.toContain('pdf-block__empty')
  })

  it.each(['http://api.formy.test', 'https://api.formy.test', ''])(
    'renders serialized PNG signatures as images with the %s origin',
    (origin) => {
      const source = `${origin}/signed/signature.png?expires=1788624000&signature=test`
      const doc = buildPdfDocument(form, {
        submission: {
          id: 7,
          data: { sign: [{ file_name: 'sign_8ef92c13-165e-4208-a45d-48d2de2ed943.png', file_url: source }] },
        },
      })
      const html = buildPdfHtml(doc, { t })
      const body = html.slice(html.indexOf('<body>'))

      expect(body).toContain('class="pdf-block__signature-image"')
      expect(body).toContain(`src="${source.replaceAll('&', '&amp;')}"`)
      expect(body).not.toContain('class="pdf-block__signature-file"')
    },
  )

  it.each([
    { file_name: 'signature.png', file_url: 'javascript:alert(1)' },
    { file_name: 'signed-document.pdf', file_url: 'http://api.formy.test/document.pdf' },
    { file_name: 'signature.png', file_url: '/signed/signature.png', mime_type: 'application/pdf' },
  ])('keeps the filename fallback for unsupported signature files: $file_name $file_url', (file) => {
    const doc = buildPdfDocument(form, { submission: { id: 7, data: { sign: [file] } } })
    const html = buildPdfHtml(doc, { t })
    const body = html.slice(html.indexOf('<body>'))

    expect(body).not.toContain('class="pdf-block__signature-image"')
    expect(body).toContain('class="pdf-block__signature-file"')
    expect(body).toContain(file.file_name)
  })
})
