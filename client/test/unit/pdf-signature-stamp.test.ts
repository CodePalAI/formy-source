// The PDF of a signature drawn over a company stamp ("חתימה וחותמת").
//
// The stamp and the signature print together in one larger box, a blank form
// leaves room to stamp and sign by hand, and the signing record names each
// stamp: who applied it, where it came from and the hash of the stored file.
// A plan without stamps prints plain signatures.

import { describe, expect, it } from 'vitest'

import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'

const t = (key: string, params: Record<string, unknown> = {}) => {
  if (key === 'editor.preview.pdf.page_counter') return `Page ${params.page} of ${params.total}`
  return key
}

const bodyOf = (html: string) => html.slice(html.indexOf('<body>'))

const STAMP_HASH = 'a'.repeat(64)
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const SIGNED_URL = 'https://api.formy.test/forms/assets/sign_composite.png?signature=abc'

const form = (signatureStamp: string | undefined, features: Record<string, unknown> | undefined = undefined) => ({
  title: 'Supplier order',
  slug: 'supplier-order-abc12345',
  ...(features ? { features } : {}),
  properties: [
    { id: 'company', type: 'text', name: 'Company' },
    { id: 'sign', type: 'signature', name: 'Signature and stamp', ...(signatureStamp ? { signature_stamp: signatureStamp } : {}) },
  ],
})

const submission = (stamped: boolean) => ({
  id: 7,
  data: {
    company: 'Example Ltd',
    sign: [{ file_name: 'sign_composite.png', file_url: SIGNED_URL }],
    created_at: '2026-11-10 10:15:00',
  },
  meta: stamped ? { signature_stamps: { sign: { source: 'maker', applied_at: '2026-11-10T08:15:00Z' } } } : {},
})

const evidence = (extra: Record<string, unknown> = {}) => ({
  signed_at: '2026-11-10T08:15:00Z',
  submitted_at: '2026-11-10T08:15:00Z',
  document_hash: 'deadbeef',
  hash_algorithm: 'sha256',
  ip_address: '203.0.113.9',
  user_agent: 'Mozilla/5.0',
  reference: 'REF-1',
  ...extra,
})

describe('the stamp box', () => {
  it('prints a response signed over a stamp as one image in the stamp box', () => {
    const doc = buildPdfDocument(form('required'), { submission: submission(true), isSubmission: true })
    const html = bodyOf(buildPdfHtml(doc, { t }))

    expect(html).toContain('pdf-block__signature--stamped')
    expect(html).toContain('pdf-block__stamp-box')
    expect(html).toContain('class="pdf-block__stamp-image"')
    expect(html).toContain(SIGNED_URL.replace(/&/g, '&amp;'))
    // The caption names the stamp, and a response has no blank date to fill in.
    expect(html).toContain('editor.preview.pdf.stamp_caption')
    expect(html).not.toContain('____ / ____ / ________')
    // Never the small plain signature as well.
    expect(html).not.toContain('pdf-block__signature-image')
  })

  it('follows what the signer did, not what the field asks today', () => {
    // Signed without a stamp on a field where the stamp was optional.
    const plain = bodyOf(buildPdfHtml(buildPdfDocument(form('optional'), { submission: submission(false), isSubmission: true }), { t }))
    expect(plain).toContain('pdf-block__signature-image')
    expect(plain).not.toContain('pdf-block__stamp-box')

    // Signed over a stamp, on a field that has since turned the stamp off.
    const stamped = bodyOf(buildPdfHtml(buildPdfDocument(form(undefined), { submission: submission(true), isSubmission: true }), { t }))
    expect(stamped).toContain('pdf-block__stamp-box')
  })

  it('leaves room to stamp and sign by hand on a blank form', () => {
    const html = bodyOf(buildPdfHtml(buildPdfDocument(form('optional'), { isSubmission: false }), { t }))
    expect(html).toContain('pdf-block__stamp-box--blank')
    expect(html).toContain('editor.preview.pdf.stamp_area')
    expect(html).toContain('____ / ____ / ________')
  })

  it('prints a plain signature line when the plan no longer includes stamps', () => {
    const html = bodyOf(buildPdfHtml(buildPdfDocument(form('required', { file_upload: false }), { isSubmission: false }), { t }))
    expect(html).not.toContain('pdf-block__stamp-box')
    expect(html).toContain('pdf-block__signature-line')
  })
})

describe('the stamp on the signing record', () => {
  const stamped = (entries: unknown[]) => buildPdfDocument(form('required'), {
    submission: submission(true),
    isSubmission: true,
    signatureEvidence: evidence({ stamps: entries }),
  })

  it('lists each stamp among the signing facts, with its copy, source and hash', () => {
    const html = bodyOf(buildPdfHtml(stamped([{
      field_name: 'Signature and stamp',
      source: 'photo',
      applied_at: '2026-11-10T08:15:04Z',
      stamp_sha256: STAMP_HASH.toUpperCase(),
      image: PNG,
    }]), { t }))
    const certificate = html.slice(html.indexOf('pdf-page--certificate'))
    const grid = certificate.slice(certificate.indexOf('pdf-certificate__grid'), certificate.indexOf('</dl>'))

    expect(grid).toContain('editor.preview.pdf.certificate.stamps.row_label')
    expect(grid).toContain(`<img src="${PNG}" alt="" />`)
    expect(grid).toContain('Signature and stamp')
    expect(grid).toContain('editor.preview.pdf.certificate.stamps.applied_by_signer')
    expect(grid).toContain('editor.preview.pdf.certificate.stamps.source_photo')
    expect(grid).toContain(`<span class="pdf-certificate__stamp-hash" dir="ltr">SHA-256 <span class="pdf-certificate__stamp-digest">${STAMP_HASH}</span></span>`)
    // When it was placed is the stamp line of the audit trail, not a second time in the row.
    expect(grid.slice(grid.indexOf('stamps.row_label'))).not.toContain('2026')
  })

  it('prints nothing about stamps for a response without one', () => {
    const html = bodyOf(buildPdfHtml(stamped([]), { t }))
    expect(html).not.toContain('certificate.stamps.row_label')
    expect(html).not.toContain('pdf-certificate__stamp')
  })

  it('drops an entry without a valid hash and any copy that is not a PNG data URL', () => {
    const html = bodyOf(buildPdfHtml(stamped([
      { field_name: 'Forged', source: 'maker', stamp_sha256: 'not-a-hash', image: PNG },
      { field_name: 'Kept', source: 'svg', stamp_sha256: STAMP_HASH, image: 'https://evil.example/stamp.png' },
    ]), { t }))

    expect(html).not.toContain('Forged')
    expect(html).toContain('Kept')
    expect(html).not.toContain('evil.example')
    // An unknown source is left out rather than guessed.
    expect(html).not.toContain('stamps.source_')
  })

  it('says which signer in a round signed over a stamp', () => {
    const doc = buildPdfDocument(form('required'), {
      submission: submission(true),
      isSubmission: true,
      signatureEvidence: evidence({
        participants: [{
          name: 'Dana Cohen',
          email: 'dana@example.test',
          action: 'sign',
          decision: 'approved',
          decided_at: '2026-11-11T09:30:00Z',
          stamp: { source: 'remembered', applied_at: '2026-11-11T09:30:02Z', stamp_sha256: STAMP_HASH },
        }],
      }),
    })
    const html = bodyOf(buildPdfHtml(doc, { t }))
    const chain = html.slice(html.indexOf('Dana Cohen'))

    expect(chain).toContain('editor.preview.pdf.certificate.stamps.chain_line')
    expect(chain).not.toContain('editor.preview.pdf.certificate.stamps.chain_line_typed')
    expect(chain).toContain('editor.preview.pdf.certificate.stamps.source_remembered')
    expect(chain).toContain(`SHA-256 <span class="pdf-certificate__stamp-digest">${STAMP_HASH}</span>`)
  })

  it('prints a typed name over the stored stamp, and says it was typed', () => {
    const participant = (image: string) => ({
      name: 'Dana Cohen',
      email: 'dana@example.test',
      action: 'sign',
      decision: 'approved',
      decided_at: '2026-11-11T09:30:00Z',
      signature: 'typed:Dana Cohen',
      signature_kind: 'typed',
      stamp: { source: 'maker', applied_at: '2026-11-11T09:30:02Z', stamp_sha256: STAMP_HASH, typed: true, image },
    })
    const render = (image: string) => {
      const doc = buildPdfDocument(form('required'), {
        submission: submission(true),
        isSubmission: true,
        signatureEvidence: evidence({ participants: [participant(image)] }),
      })
      const html = bodyOf(buildPdfHtml(doc, { t }))
      return html.slice(html.indexOf('Dana Cohen'))
    }

    const chain = render(PNG)
    expect(chain).toContain('editor.preview.pdf.certificate.stamps.chain_line_typed')
    expect(chain).toContain(`<span class="pdf-certificate__typed-stamp"><img src="${PNG}" alt="" />`)
    expect(chain).toContain('pdf-certificate__typed-stamp-name')

    // Anything but a PNG data URL is not printed; the typed name still is.
    const refused = render('https://evil.example/stamp.png')
    expect(refused).not.toContain('evil.example')
    expect(refused).not.toContain('pdf-certificate__typed-stamp')
    expect(refused).toContain('editor.preview.pdf.certificate.stamps.chain_line_typed')
  })
})
