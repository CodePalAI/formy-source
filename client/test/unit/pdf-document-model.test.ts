import { describe, it, expect } from 'vitest'
import {
  classifyFieldType,
  buildPdfBlock,
  buildPdfBlocks,
  paginate,
  formatAnswer,
  buildPdfDocument,
  firstPageOverheadWeight,
  PDF_PAGE_WEIGHT,
  normalizePaymentDetails,
  normalizeBarcodeValue,
  formatPaymentAmount,
  paymentStatusI18nKey,
  pdfBlockWidthClass,
  pdfBlockAlignClass,
  pdfBlockSpan,
  packGridRows,
  gridCellWidthPx,
  estimateTextWidthPx,
  resolveSignatureFileName,
  resolveSignatureImageSource,
  resolvePdfFileEntries,
  pdfFileDisplayName,
  PDF_MAX_EMBEDDED_IMAGES,
  pdfFileGalleryLayout,
  hasPrintableFileEntries,
  sanitizePdfImageUrl,
  layoutWeight,
} from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'

/**
 * PDF document model — pure-data contract tests.
 *
 * `buildPdfDocument` is the single source of truth for both the live preview
 * (PdfDocumentRenderer.vue) and the print/export pipeline (usePdfExport.js).
 * Drift in any of the helpers below silently breaks preview ≡ export parity,
 * so we pin the most important guarantees here.
 */
describe('PdfDocumentModel.classifyFieldType', () => {
  it('classifies textual field types as `text`', () => {
    expect(classifyFieldType('text')).toBe('text')
    expect(classifyFieldType('email')).toBe('text')
    expect(classifyFieldType('phone_number')).toBe('text')
    expect(classifyFieldType('url')).toBe('text')
    expect(classifyFieldType('number')).toBe('text')
  })

  it('separates rating from scale (different visual renderers)', () => {
    expect(classifyFieldType('rating')).toBe('rating')
    expect(classifyFieldType('scale')).toBe('scale')
    expect(classifyFieldType('slider')).toBe('scale')
  })

  it('treats a url field that collects files as a file field', () => {
    // The answer arrives as `{ file_url, file_name }` entries, exactly like a
    // `files` answer. Left as text, the PDF printed "[object Object]" where
    // the file name belonged.
    expect(classifyFieldType('url', { type: 'url', file_upload: true })).toBe('file')
    expect(classifyFieldType('url', { type: 'url' })).toBe('text')

    expect(formatAnswer({
      renderType: classifyFieldType('url', { type: 'url', file_upload: true }),
      answer: [{ file_url: 'https://api.test/signed', file_name: 'invoice.pdf' }],
    })).toBe('invoice.pdf')
  })

  it('maps OpenForm structural blocks to PDF render types', () => {
    expect(classifyFieldType('nf-page-break')).toBe('page_break')
    expect(classifyFieldType('nf-divider')).toBe('divider')
    expect(classifyFieldType('nf-text')).toBe('static')
    expect(classifyFieldType('nf-code')).toBe('code')
    expect(classifyFieldType('nf-image')).toBe('image')
    expect(classifyFieldType('nf-video')).toBe('video')
  })

  it('covers every input field type with a non-text renderer when applicable', () => {
    expect(classifyFieldType('rich_text')).toBe('textarea')
    expect(classifyFieldType('textarea')).toBe('textarea')
    expect(classifyFieldType('radio')).toBe('choice')
    expect(classifyFieldType('select')).toBe('choice')
    expect(classifyFieldType('multi_select')).toBe('choice')
    expect(classifyFieldType('toggle_switch')).toBe('checkbox')
    expect(classifyFieldType('signature')).toBe('signature')
    expect(classifyFieldType('files')).toBe('file')
    expect(classifyFieldType('barcode')).toBe('barcode')
    expect(classifyFieldType('qrcode')).toBe('barcode')
    expect(classifyFieldType('matrix')).toBe('matrix')
    expect(classifyFieldType('payment')).toBe('payment')
    expect(classifyFieldType('password')).toBe('text')
  })

  it('falls back to text for unknown / undefined types', () => {
    expect(classifyFieldType(undefined)).toBe('text')
    expect(classifyFieldType('mystery_type')).toBe('text')
  })
})

describe('PdfDocumentModel.normalizePaymentDetails', () => {
  it('extracts payment reference from a string answer and status from submission', () => {
    const details = normalizePaymentDetails('pi_12345', { payment_status: 'succeeded' })
    expect(details.reference).toBe('pi_12345')
    expect(details.status).toBe('succeeded')
  })

  it('extracts payment details from object payloads', () => {
    const details = normalizePaymentDetails({ payment_intent_id: 'pi_from_answer' }, {
      payment_intent: { status: 'processing' },
    })
    expect(details.reference).toBe('pi_from_answer')
    expect(details.status).toBe('processing')
  })

  it('extracts amount and currency from a Stripe-style payment intent', () => {
    const details = normalizePaymentDetails(null, {
      payment_intent: { id: 'pi_x', status: 'succeeded', amount: 4990, currency: 'usd' },
    })
    expect(details.reference).toBe('pi_x')
    expect(details.amount).toBe(4990)
    expect(details.currency).toBe('USD')
  })

  it('returns empty details when no printable payment data exists', () => {
    const details = normalizePaymentDetails(undefined, null)
    expect(details).toEqual({ reference: '', status: '', amount: null, currency: '' })
  })
})

describe('PdfDocumentModel.formatPaymentAmount', () => {
  it('divides smallest-unit amount by 100 for standard currencies', () => {
    expect(formatPaymentAmount(4990, 'USD', 'en-GB')).toMatch(/49\.90/)
  })

  it('keeps amount as-is for zero-decimal currencies (JPY)', () => {
    // JPY has no fractional part; Stripe stores it as the major unit.
    expect(formatPaymentAmount(4990, 'JPY', 'en-GB')).toMatch(/4,990/)
  })

  it('returns empty when amount is missing', () => {
    expect(formatPaymentAmount(null, 'USD')).toBe('')
    expect(formatPaymentAmount(undefined, 'USD')).toBe('')
  })

  it('falls back to "<value> <code>" when currency code is invalid', () => {
    // 'INVALID' is not a 3-letter ISO code so Intl.NumberFormat throws and
    // we fall back to the bare "<value> <code>" form.
    expect(formatPaymentAmount(100, 'INVALID', 'en-GB')).toMatch(/1\s*INVALID/)
  })
})

describe('PdfDocumentModel.paymentStatusI18nKey', () => {
  it('maps known statuses to namespaced i18n keys', () => {
    expect(paymentStatusI18nKey('succeeded')).toBe('editor.preview.pdf.payment_status.succeeded')
    expect(paymentStatusI18nKey('REQUIRES_ACTION')).toBe('editor.preview.pdf.payment_status.requires_action')
    expect(paymentStatusI18nKey('cancelled')).toBe('editor.preview.pdf.payment_status.canceled')
  })

  it('returns null for unknown statuses (caller renders raw)', () => {
    expect(paymentStatusI18nKey('mystery')).toBeNull()
    expect(paymentStatusI18nKey('')).toBeNull()
    expect(paymentStatusI18nKey(null)).toBeNull()
  })
})

describe('PdfDocumentModel.normalizeBarcodeValue', () => {
  it('returns plain scanned values as printable strings', () => {
    expect(normalizeBarcodeValue('QR-123')).toBe('QR-123')
    expect(normalizeBarcodeValue(987654321)).toBe('987654321')
  })

  it('extracts values from object and array payloads', () => {
    expect(normalizeBarcodeValue({ value: 'EAN-7788' })).toBe('EAN-7788')
    expect(normalizeBarcodeValue([{ foo: 'bar' }, { code: 'ZX-99' }])).toBe('ZX-99')
  })

  it('returns empty string for unsupported payloads', () => {
    expect(normalizeBarcodeValue(null)).toBe('')
    expect(normalizeBarcodeValue({ nested: { value: 'x' } })).toBe('')
  })
})

describe('PdfDocumentModel.buildPdfBlock', () => {
  it('returns null for falsy input', () => {
    expect(buildPdfBlock(null)).toBeNull()
    expect(buildPdfBlock(undefined)).toBeNull()
  })

  // Help text is an instruction for filling the field in. A blank form printed
  // to complete by hand needs it; a submission copy prints it under the answer
  // that already satisfied it, where it reads as an instruction to redo work.
  it('keeps help text on a blank printable form and drops it from a submission', () => {
    const field = { id: 'a', type: 'files', name: 'Photos', help: '<p>Attach photos of the work.</p>' }
    expect(buildPdfBlock(field).help).toBe('<p>Attach photos of the work.</p>')
    expect(buildPdfBlock(field, { isSubmission: true }).help).toBe('')
  })

  it('keeps help on blocks whose help is their content, not an instruction', () => {
    // nf-text falls back to `help` for the prose it exists to print, and a
    // section renders it as the heading's subtitle. Clearing either on a
    // submission would delete authored content rather than a stale prompt.
    for (const type of ['nf-text', 'nf-divider']) {
      const block = buildPdfBlock({ id: 'a', type, name: 'Section', help: '<p>Authored copy.</p>' }, { isSubmission: true })
      expect(block.help, `${type} lost its content`).toBe('<p>Authored copy.</p>')
    }
  })

  it('attaches the correct widthHint per renderType', () => {
    const longTextarea = buildPdfBlock({ id: 'a', type: 'textarea', name: 'Notes' })
    expect(longTextarea.widthHint).toBe('full')

    const inlineEmail = buildPdfBlock({ id: 'b', type: 'email', name: 'Email' })
    expect(inlineEmail.widthHint).toBe('inline')

    const inlineRating = buildPdfBlock({ id: 'c', type: 'rating', name: 'Stars' })
    expect(inlineRating.widthHint).toBe('inline')
  })

  it('derives widthFraction from pdf_width with fallback to web width', () => {
    // Default — no width hints anywhere → full row.
    const defaultBlock = buildPdfBlock({ id: 'a', type: 'text', name: 'A' })
    expect(defaultBlock.widthFraction).toBe(1)

    // pdf_width takes precedence over web width.
    const halfBlock = buildPdfBlock({ id: 'b', type: 'text', name: 'B', pdf_width: '1/2', width: 'full' })
    expect(halfBlock.widthFraction).toBe(0.5)
    // Fractional widths flip widthHint to 'inline' even on full-row types.
    expect(halfBlock.widthHint).toBe('inline')

    // Falls back to field.width when pdf_width is missing.
    const inheritedBlock = buildPdfBlock({ id: 'c', type: 'text', name: 'C', width: '1/3' })
    expect(inheritedBlock.widthFraction).toBeCloseTo(1 / 3, 3)
  })

  it('emits matching grid span classes via pdfBlockWidthClass', () => {
    const fullBlock = buildPdfBlock({ id: 'a', type: 'textarea', name: 'A' })
    expect(pdfBlockWidthClass(fullBlock)).toBe(' pdf-block--span-12')

    const halfBlock = buildPdfBlock({ id: 'b', type: 'text', name: 'B', pdf_width: '1/2' })
    expect(pdfBlockWidthClass(halfBlock)).toBe(' pdf-block--span-6')

    // An inline block the author never sized takes half the row, so two of
    // them pair up deterministically instead of by intrinsic content width.
    const inlineDefault = buildPdfBlock({ id: 'c', type: 'rating', name: 'C' })
    expect(pdfBlockWidthClass(inlineDefault)).toBe(' pdf-block--span-6')
  })

  it('maps every author-facing width onto a 12-column span', () => {
    const spanFor = (width: string) => pdfBlockSpan(buildPdfBlock({ id: 'x', type: 'text', name: 'X', pdf_width: width }))
    expect(spanFor('full')).toBe(12)
    expect(spanFor('3/4')).toBe(9)
    expect(spanFor('2/3')).toBe(8)
    expect(spanFor('1/2')).toBe(6)
    expect(spanFor('1/3')).toBe(4)
    expect(spanFor('1/4')).toBe(3)
  })

  it('normalizes string options to objects', () => {
    const block = buildPdfBlock({
      id: 'a',
      type: 'select',
      options: ['Red', 'Green'],
    })
    expect(block.options).toEqual([{ name: 'Red' }, { name: 'Green' }])
  })

  it('reads choice options from the type-keyed sub-object (OpnForm shape)', () => {
    // OpnForm stores select/multi_select options under field.<type>.options.
    // The PDF preview renderer must surface them so single-choice fields are
    // not drawn empty.
    const select = buildPdfBlock({
      id: 'a',
      type: 'select',
      select: { options: [{ name: 'אדום' }, { name: 'ירוק' }] },
    })
    expect(select.options).toEqual([{ name: 'אדום' }, { name: 'ירוק' }])

    const multi = buildPdfBlock({
      id: 'b',
      type: 'multi_select',
      multi_select: { options: ['One', 'Two'] },
    })
    expect(multi.options).toEqual([{ name: 'One' }, { name: 'Two' }])
  })

  it('resolves submission answers via id with nf_name fallback', () => {
    const submission = { id_a: 'by id', stable_b: 'by slug' }
    const resolveAnswer = (field) => {
      if (Object.prototype.hasOwnProperty.call(submission, field.id)) return submission[field.id]
      if (Object.prototype.hasOwnProperty.call(submission, field.nf_name)) return submission[field.nf_name]
      return undefined
    }
    expect(buildPdfBlock({ id: 'id_a', type: 'text' }, { resolveAnswer }).answer).toBe('by id')
    expect(buildPdfBlock({ id: 'missing', nf_name: 'stable_b', type: 'text' }, { resolveAnswer }).answer).toBe('by slug')
  })

  it('adds normalized printable payment/barcode metadata for submission rendering', () => {
    const payment = buildPdfBlock(
      { id: 'pay', type: 'payment' },
      {
        resolveAnswer: () => 'pi_payment_1',
        submission: {
          payment_intent: { id: 'pi_payment_1', status: 'succeeded', amount: 1999, currency: 'eur' },
        },
      },
    )
    expect(payment.paymentReference).toBe('pi_payment_1')
    expect(payment.paymentStatus).toBe('succeeded')
    expect(payment.paymentAmount).toBe(1999)
    expect(payment.paymentCurrency).toBe('EUR')

    const barcode = buildPdfBlock(
      { id: 'scan', type: 'barcode' },
      { resolveAnswer: () => { return { value: 'ABC-123' } } },
    )
    expect(barcode.barcodeValue).toBe('ABC-123')
  })

  it('keeps payment/barcode printable metadata empty for blank forms', () => {
    const payment = buildPdfBlock({ id: 'pay', type: 'payment' })
    expect(payment.paymentReference).toBe('')
    expect(payment.paymentStatus).toBe('')
    expect(payment.paymentAmount).toBeNull()
    expect(payment.paymentCurrency).toBe('')

    const barcode = buildPdfBlock({ id: 'scan', type: 'qrcode' })
    expect(barcode.barcodeValue).toBe('')
  })

  it('resolves image signature uploads but rejects PDF uploads as image sources', () => {
    expect(resolveSignatureImageSource([{
      file_name: 'signature.png',
      file_url: 'https://api.formy.test/signature.png?signature=abc',
    }])).toBe('https://api.formy.test/signature.png?signature=abc')

    expect(resolveSignatureImageSource([{
      file_name: 'signed-document.pdf',
      file_url: 'https://api.formy.test/signed-document.pdf?signature=abc',
    }])).toBe('')
    expect(resolveSignatureFileName([{
      file_name: 'signed-document.pdf',
      file_url: 'https://api.formy.test/signed-document.pdf?signature=abc',
    }])).toBe('signed-document.pdf')
  })
})

describe('PdfDocumentModel.resolveSignatureImageSource', () => {
  const filename = 'sign_8ef92c13-165e-4208-a45d-48d2de2ed943.png'
  const signedPath = '/signed/signature.png?expires=1788624000&signature=test'
  const urlSources = [
    `http://api.formy.test${signedPath}`,
    `https://api.formy.test${signedPath}`,
    signedPath,
  ]

  it.each([...urlSources, 'data:image/png;base64,iVBORw0KGgo='])(
    'resolves supported signature sources without changing the stored filename: %s',
    (source) => {
      const files = [{ file_name: filename, file_url: source }]

      expect(resolveSignatureImageSource(source)).toBe(source)
      expect(resolveSignatureImageSource(files)).toBe(source)
      expect(resolveSignatureImageSource({ files })).toBe(source)
      expect(resolveSignatureFileName(files)).toBe(filename)
    },
  )

  it('normalizes surrounding whitespace through the shared image URL policy', () => {
    const source = `HTTP://api.formy.test${signedPath}`
    expect(resolveSignatureImageSource(` \t${source}\n`)).toBe(source)
    expect(resolveSignatureImageSource(` \t${source}\n`)).toBe(sanitizePdfImageUrl(source))
  })

  it.each([
    'javascript:alert(1)',
    'blob:https://api.formy.test/signature',
    '//untrusted.test/signature.png',
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/png,not-base64',
    'signature.png',
    'ftp://api.formy.test/signature.png',
    'file:///tmp/signature.png',
  ])('rejects unsupported sources even when their uploaded filename is an image: %s', (source) => {
    expect(resolveSignatureImageSource([{ file_name: filename, file_url: source }])).toBe('')
  })

  it.each(urlSources)('preserves non-image upload classification for %s', (source) => {
    const document = [{ file_name: 'signed-document.pdf', file_url: source }]

    expect(resolveSignatureImageSource(document)).toBe('')
    expect(resolveSignatureFileName(document)).toBe('signed-document.pdf')
    expect(resolveSignatureImageSource([{
      file_name: filename,
      file_url: source,
      mime_type: 'application/pdf',
    }])).toBe('')
  })

  it('preserves the recursion boundary and empty-value handling', () => {
    const source = urlSources[0]
    const atLimit = { files: [{ file_name: filename, file_url: source }] }

    expect(resolveSignatureImageSource(atLimit)).toBe(source)
    expect(resolveSignatureImageSource({ files: atLimit })).toBe('')
    for (const value of [null, undefined, '', [], {}, false, 12]) {
      expect(resolveSignatureImageSource(value)).toBe('')
    }
  })
})

describe('PdfDocumentModel.buildPdfBlocks', () => {
  it('does not attach numeric prefixes to fields (numbering removed)', () => {
    const form = {
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 'b', type: 'nf-text', name: 'Heading' },
        { id: 'c', type: 'nf-divider' },
        { id: 'd', type: 'email', name: 'Email' },
        { id: 'e', type: 'textarea', name: 'Notes' },
      ],
    }
    const blocks = buildPdfBlocks(form)
    expect(blocks.every((b) => b.number === undefined)).toBe(true)
  })

  it('promotes a named divider to a section heading', () => {
    const form = {
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 's', type: 'nf-divider', name: 'Personal Info' },
        { id: 'b', type: 'text', name: 'Phone' },
      ],
    }
    const blocks = buildPdfBlocks(form)
    expect(blocks[1].renderType).toBe('section')
    expect(blocks[1].name).toBe('Personal Info')
  })

  it('leaves unnamed dividers as plain divider rules', () => {
    const blocks = buildPdfBlocks({
      properties: [
        { id: 's', type: 'nf-divider' },
      ],
    })
    expect(blocks[0].renderType).toBe('divider')
  })

  it('excludes PDF-incompatible field types (payment, video)', () => {
    // payment cells and embedded video can't be rendered or filled on
    // paper, so the PDF pipeline force-excludes them even when the author
    // left pdf_display_mode at the default.
    const blocks = buildPdfBlocks({
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 'c', type: 'payment', name: 'Pay' },
        { id: 'd', type: 'nf-video', video_block: 'https://example.com/v.mp4' },
        { id: 'e', type: 'email', name: 'Email' },
      ],
    })
    const ids = blocks.map((b) => b.id)
    expect(ids).toEqual(['a', 'e'])
  })

  it('excludes PDF-incompatible types even when author opted into pdf_only', () => {
    const blocks = buildPdfBlocks({
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 'b', type: 'payment', name: 'Pay', pdf_display_mode: 'pdf_only' },
      ],
    })
    expect(blocks.map((b) => b.id)).toEqual(['a'])
  })

  // A file upload cannot be filled on paper, so a blank printable form still
  // has nothing to draw for it — but a captured upload is part of the record
  // the respondent is emailed back, and dropping it deleted a whole section
  // of their own answers from the PDF.
  it('leaves an upload field out of a blank printable form', () => {
    const blocks = buildPdfBlocks({
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 'b', type: 'files', name: 'צירוף תמונות מהשטח' },
      ],
    })
    expect(blocks.map((b) => b.id)).toEqual(['a'])
  })

  it('prints an upload field once the submission carries one', () => {
    const blocks = buildPdfBlocks({
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 'b', type: 'files', name: 'צירוף תמונות מהשטח' },
      ],
    }, {
      submission: {
        data: {
          a: 'ישראל',
          b: [{ file_url: 'https://api.formy.test/f/abc?signature=x', file_name: 'site.jpg' }],
        },
      },
    })
    expect(blocks.map((b) => b.id)).toEqual(['a', 'b'])
    expect(blocks[1].renderType).toBe('file')
  })

  it('leaves an upload field out when the submission cleared it', () => {
    const blocks = buildPdfBlocks({
      properties: [
        { id: 'a', type: 'text', name: 'Name' },
        { id: 'b', type: 'files', name: 'צירוף תמונות מהשטח' },
      ],
    }, { submission: { data: { a: 'ישראל', b: [] } } })
    expect(blocks.map((b) => b.id)).toEqual(['a'])
  })

  it('honours web_only on an upload field that has a value', () => {
    const blocks = buildPdfBlocks({
      properties: [
        { id: 'b', type: 'files', name: 'צילומים', pdf_display_mode: 'web_only' },
      ],
    }, { submission: { data: { b: [{ file_url: 'https://api.formy.test/f/a', file_name: 'x.jpg' }] } } })
    expect(blocks).toEqual([])
  })
})

describe('PdfDocumentModel.paginate', () => {
  const block = (renderType, weightOverride) => ({
    id: Math.random().toString(),
    renderType,
    options: weightOverride ? Array.from({ length: weightOverride }) : [],
  })

  it('returns at least one (possibly empty) page even for an empty form', () => {
    expect(paginate([])).toEqual([[]])
  })

  it('breaks pages on `page_break` blocks (not rendering them)', () => {
    const blocks = [
      block('text'),
      { id: 'pb', renderType: 'page_break' },
      block('text'),
    ]
    const pages = paginate(blocks)
    expect(pages).toHaveLength(2)
    expect(pages[0].some((b) => b.renderType === 'page_break')).toBe(false)
  })

  it('respects the weight budget so a long form spills onto more pages', () => {
    // A blank textarea draws a stacked label over three writing rules, so it
    // is by far the tallest ordinary block. Enough of them must overflow onto
    // a second page rather than being crammed past the bottom margin.
    const blocks = Array.from({ length: 12 }, () => block('textarea'))
    const pages = paginate(blocks, PDF_PAGE_WEIGHT)
    expect(pages.length).toBeGreaterThan(1)
    pages.forEach((page) => expect(page.length).toBeLessThanOrEqual(8))
  })

  it('charges a grid row once, not once per block sharing it', () => {
    // Two half-width fields sit side by side, so a 12-field form occupies six
    // rows — a page that fits 12 inline fields must not be split into two.
    const halves = Array.from({ length: 12 }, (_, i) => ({
      id: `h${i}`,
      renderType: 'text',
      widthHint: 'inline',
      widthFraction: 0.5,
      options: [],
    }))
    expect(paginate(halves, PDF_PAGE_WEIGHT)).toHaveLength(1)
  })

  it('keeps a section heading glued to its first following field across page boundaries', () => {
    // Pack the page near full, then add a section heading that would overflow,
    // followed by a field. The heading should travel to the next page with it.
    const blocks = [
      block('textarea'),
      block('textarea'),
      { id: 'sec', renderType: 'section', name: 'New section' },
      block('text'), // overflows the budget below, but the heading travels with it
    ]
    // An explicit tight budget keeps this test about the orphan rule rather
    // than about whatever the A4 budget happens to be.
    const pages = paginate(blocks, 8)
    // The section heading must end up on the same page as the trailing text field.
    const sectionPageIndex = pages.findIndex((p) => p.some((b) => b.id === 'sec'))
    const textPageIndex = pages.findIndex((p) => p.some((b) => b.renderType === 'text'))
    expect(sectionPageIndex).toBe(textPageIndex)
  })
})

describe('PdfDocumentModel.formatAnswer', () => {
  it('returns empty string for missing/empty answers', () => {
    expect(formatAnswer({ answer: undefined })).toBe('')
    expect(formatAnswer({ answer: null })).toBe('')
    expect(formatAnswer({ answer: '' })).toBe('')
    expect(formatAnswer(null)).toBe('')
  })

  it('joins arrays with ", " for multi-select answers', () => {
    expect(formatAnswer({ answer: ['Red', 'Blue'] })).toBe('Red, Blue')
  })

  it('extracts file names from the OpenForm files object shape', () => {
    expect(formatAnswer({ answer: { files: [{ name: 'cv.pdf' }, { name: 'photo.jpg' }] } })).toBe('cv.pdf, photo.jpg')
  })

  it('returns empty for signature blocks (data URLs render as <img>, never as text)', () => {
    expect(formatAnswer({ renderType: 'signature', answer: 'data:image/png;base64,AAAA' })).toBe('')
  })

  it('extracts filenames from a file block array of strings, decoding URL paths', () => {
    expect(formatAnswer({
      renderType: 'file',
      answer: ['https://cdn.example/uploads/My%20Resume.pdf?token=abc', 'photo.jpg'],
    })).toBe('My Resume.pdf, photo.jpg')
  })

  it('coerces primitives to strings', () => {
    expect(formatAnswer({ answer: 42 })).toBe('42')
    expect(formatAnswer({ answer: true })).toBe('true')
  })
})

describe('PdfDocumentModel.buildPdfDocument', () => {
  it('produces an 8-char uppercase fingerprint from the form slug or id', () => {
    const fromSlug = buildPdfDocument({ slug: 'my-cool-form-abc12345', properties: [] })
    expect(fromSlug.fingerprint).toBe('ABC12345')

    const fromId = buildPdfDocument({ id: 'short-id', properties: [] })
    expect(fromId.fingerprint).toBe('SHORT-ID')
  })

  it('honours the isRtl flag and exposes paginated pages', () => {
    const doc = buildPdfDocument(
      { title: 'Title', properties: [{ id: 'a', type: 'text', name: 'Name' }] },
      { isRtl: true },
    )
    expect(doc.isRtl).toBe(true)
    expect(doc.title).toBe('Title')
    expect(doc.pages).toHaveLength(1)
    expect(doc.pages[0]).toHaveLength(1)
  })

  it('threads submission answers all the way through to the rendered blocks', () => {
    const doc = buildPdfDocument(
      { properties: [{ id: 'a', type: 'text', name: 'Name' }] },
      { submission: { a: 'Alice' } },
    )
    expect(doc.pages[0][0].answer).toBe('Alice')
  })

  it('renders the nested FormSubmissionResource payload used by the production PDF endpoint', () => {
    const signature = [{
      file_name: 'signature.png',
      file_url: 'https://api.formy.test/submissions/signature.png?signature=abc',
    }]
    const doc = buildPdfDocument(
      {
        properties: [
          { id: 'customer-name', type: 'text', name: 'Name' },
          { id: 'visit-date', type: 'date', name: 'Date' },
          { id: 'customer-email', type: 'email', name: 'Email' },
          { id: 'customer-signature', type: 'signature', name: 'Signature' },
        ],
      },
      {
        submission: {
          id: 161,
          submission_id: 'SUB-161',
          data: {
            'customer-name': 'Arbel Systems',
            'visit-date': '2026-07-30',
            'customer-email': 'customer@example.com',
            'customer-signature': signature,
            created_at: '2026-07-30 10:15:00',
          },
        },
      },
    )
    const blocks = doc.pages.flat()

    expect(blocks.find(block => block.id === 'customer-name')?.answer).toBe('Arbel Systems')
    expect(blocks.find(block => block.id === 'visit-date')?.answer).toBe('2026-07-30')
    expect(blocks.find(block => block.id === 'customer-email')?.answer).toBe('customer@example.com')
    expect(blocks.find(block => block.id === 'customer-signature')?.answer).toEqual(signature)
    expect(doc.submissionId).toBe(161)
    expect(doc.submittedAt).toBe('2026-07-30 10:15:00')
  })

  it('excludes payment fields from the PDF (incompatible with paper output)', () => {
    // Payment cells require interactive checkout UI; the PDF can't charge
    // a respondent so the field is force-excluded from the rendered doc
    // even when a submission carries payment metadata.
    const doc = buildPdfDocument(
      { properties: [{ id: 'pay', type: 'payment', name: 'Payment' }] },
      {
        submission: {
          payment_intent: { id: 'pi_e2e', status: 'succeeded', amount: 12345, currency: 'usd' },
        },
      },
    )
    expect(doc.pages[0]).toHaveLength(0)
  })

  it('marks the document as a submission and exposes submittedAt + submissionId metadata', () => {
    const doc = buildPdfDocument(
      { properties: [] },
      { submission: { id: 42, created_at: '2026-04-29T10:00:00Z' } },
    )
    expect(doc.isSubmission).toBe(true)
    expect(doc.submissionId).toBe(42)
    expect(doc.submittedAt).toBe('2026-04-29T10:00:00Z')
  })

  it('treats forms without a submission as blank-form exports', () => {
    const doc = buildPdfDocument({ properties: [] })
    expect(doc.isSubmission).toBe(false)
    expect(doc.submissionId).toBeNull()
    expect(doc.submittedAt).toBeNull()
  })

  it('normalizes the signature-evidence payload (snake_case → camelCase)', () => {
    const doc = buildPdfDocument(
      { properties: [] },
      {
        submission: { id: 7, created_at: '2026-04-29T10:00:00Z' },
        signatureEvidence: {
          signed_at: '2026-04-29T10:00:00Z',
          submitted_at: '2026-04-29T10:01:00Z',
          document_hash: 'f'.repeat(64),
          hash_algorithm: 'sha256',
          ip_address: '198.51.100.4',
          user_agent: 'Mozilla/5.0',
          reference: 'SUB-7',
        },
      },
    )
    expect(doc.signatureEvidence).toEqual({
      signedAt: '2026-04-29T10:00:00Z',
      submittedAt: '2026-04-29T10:01:00Z',
      documentHash: 'f'.repeat(64),
      hashAlgorithm: 'sha256',
      ipAddress: '198.51.100.4',
      userAgent: 'Mozilla/5.0',
      reference: 'SUB-7',
      consent: null,
      auditTrail: null,
      identity: null,
      // An unrouted submission has no approval chain; the certificate must
      // print nothing rather than an empty heading.
      participants: null,
      skippedSteps: null,
      // No company stamp was signed over, so the record lists none.
      stamps: null,
    })
  })

  it('normalizes the intent-to-sign consent record and the signing audit trail', () => {
    const doc = buildPdfDocument(
      { properties: [] },
      {
        submission: { id: 9, created_at: '2026-04-29T10:00:00Z' },
        signatureEvidence: {
          signed_at: '2026-04-29T10:00:00Z',
          document_hash: 'a'.repeat(64),
          consent: {
            accepted: true,
            disclosure_version: 'he-v1',
            disclosure_hash: 'b'.repeat(64),
            recorded_at: '2026-04-29T09:59:00Z',
          },
          audit_trail: {
            algorithm: 'sha256',
            event_count: 3,
            chain_tip: 'c'.repeat(64),
            events: [
              { seq: 0, type: 'form_opened', client_at: '2026-04-29T09:58:00Z', server_at: '2026-04-29T10:00:05Z' },
              { seq: 1, type: 'consent_accepted', client_at: '2026-04-29T09:59:00Z', server_at: '2026-04-29T10:00:05Z' },
              { seq: 2, type: 'signature_drawn', server_at: '2026-04-29T10:00:05Z' },
            ],
          },
          identity: {
            email: 'Signer@Example.com',
            method: 'email_otp',
            verified_at: '2026-04-29T09:57:00Z',
          },
        },
      },
    )

    expect(doc.signatureEvidence.consent).toEqual({
      accepted: true,
      version: 'he-v1',
      recordedAt: '2026-04-29T09:59:00Z',
      disclosureHash: 'b'.repeat(64),
    })
    expect(doc.signatureEvidence.auditTrail.eventCount).toBe(3)
    expect(doc.signatureEvidence.auditTrail.chainTip).toBe('c'.repeat(64))
    expect(doc.signatureEvidence.identity).toEqual({
      email: 'Signer@Example.com',
      method: 'email_otp',
      verifiedAt: '2026-04-29T09:57:00Z',
    })
    expect(doc.signatureEvidence.auditTrail.events).toEqual([
      { type: 'form_opened', at: '2026-04-29T09:58:00Z' },
      { type: 'consent_accepted', at: '2026-04-29T09:59:00Z' },
      // Falls back to server_at when the client did not stamp the event.
      { type: 'signature_drawn', at: '2026-04-29T10:00:05Z' },
    ])
  })

  it('ignores an unaccepted consent record', () => {
    const doc = buildPdfDocument(
      { properties: [] },
      {
        signatureEvidence: {
          document_hash: 'a'.repeat(64),
          consent: { accepted: false, disclosure_version: 'he-v1' },
        },
      },
    )
    expect(doc.signatureEvidence.consent).toBeNull()
  })

  it('builds a public verify URL from the base URL and reference', () => {
    const doc = buildPdfDocument(
      { properties: [] },
      {
        submission: { id: 9, created_at: '2026-04-29T10:00:00Z' },
        signatureEvidence: { signed_at: '2026-04-29T10:00:00Z', document_hash: 'a'.repeat(64), reference: 'SUB-9' },
        verifyBaseUrl: 'https://formy.co.il/',
      },
    )
    expect(doc.verifyUrl).toBe('https://formy.co.il/verify?ref=SUB-9')
  })

  it('leaves the verify URL null without a base URL or reference', () => {
    const noBase = buildPdfDocument(
      { properties: [] },
      { signatureEvidence: { document_hash: 'a'.repeat(64), reference: 'SUB-9' } },
    )
    expect(noBase.verifyUrl).toBeNull()

    const noRef = buildPdfDocument(
      { properties: [] },
      { signatureEvidence: { document_hash: 'a'.repeat(64) }, verifyBaseUrl: 'https://formy.co.il' },
    )
    expect(noRef.verifyUrl).toBeNull()
  })

  it('returns null signature evidence when there is nothing to certify', () => {
    expect(buildPdfDocument({ properties: [] }).signatureEvidence).toBeNull()
    // An evidence object with neither a signing time nor a content hash is
    // not certifiable, so it normalizes to null (no certificate page).
    const doc = buildPdfDocument(
      { properties: [] },
      { signatureEvidence: { ip_address: '198.51.100.4' } },
    )
    expect(doc.signatureEvidence).toBeNull()
  })

  it('defaults the hash algorithm to sha256 when omitted', () => {
    const doc = buildPdfDocument(
      { properties: [] },
      { signatureEvidence: { document_hash: 'a'.repeat(64) } },
    )
    expect(doc.signatureEvidence.hashAlgorithm).toBe('sha256')
  })

  it('normalizes bounded annual-report evidence without changing ordinary evidence', () => {
    const ordinary = buildPdfDocument(
      { properties: [] },
      { signatureEvidence: { signed_at: '2026-01-01T00:00:00Z', document_hash: 'a'.repeat(64) } },
    )
    expect(ordinary.signatureEvidence).not.toHaveProperty('annualReport')

    const events = Array.from({ length: 70 }, (_, i) => ({
      seq: i, type: 'request_created', actor: 'representative', at: '2026-01-01T00:00:00Z', ip: '203.0.113.1',
    }))
    const annual = buildPdfDocument(
      { properties: [] },
      {
        signatureEvidence: {
          signed_at: '2026-01-01T00:00:00Z',
          document_hash: 'b'.repeat(64),
          annual_report: {
            version: 1,
            reference: 'req-1',
            document: {
              file_name: 'report.pdf',
              sha256: 'c'.repeat(64),
              byte_length: 100,
              page_count: 12,
              created_at: '2026-01-01T00:00:00Z',
              created_by: { name: 'יוצר', email: 'creator@example.test' },
              created_ip: '203.0.113.2',
            },
            sender: { name: 'שולח', email: 'sender@example.test', office: 'משרד', sent_at: '2026-01-01T00:01:00Z', ip: '203.0.113.3' },
            signer: { name: 'חותם', email: 'signer@example.test' },
            initial_identification: { method: 'in_person', attested_at: '2026-01-01T00:02:00Z' },
            identity_verification: { methods: ['email_otp'], verified_at: '2026-01-01T00:03:00Z' },
            read_confirmation: { sha256: 'd'.repeat(64), confirmed_at: '2026-01-01T00:04:00Z' },
            event_log: { chain_tip: 'e'.repeat(64), events },
          },
        },
      },
    )

    expect(annual.signatureEvidence.annualReport.document.fileName).toBe('report.pdf')
    expect(annual.signatureEvidence.annualReport.eventLog.events).toHaveLength(60)
  })
})

describe('PdfDocumentModel form branding', () => {
  it('carries the form logo and cover onto the document', () => {
    const doc = buildPdfDocument({
      properties: [],
      logo_picture: 'https://cdn.formy.test/logo.png',
      cover_picture: 'https://cdn.formy.test/cover.jpg',
    })
    expect(doc.logo).toBe('https://cdn.formy.test/logo.png')
    expect(doc.cover).toBe('https://cdn.formy.test/cover.jpg')
  })

  it('defaults branding to empty strings when the form has none', () => {
    const doc = buildPdfDocument({ properties: [] })
    expect(doc.logo).toBe('')
    expect(doc.cover).toBe('')
  })

  it('only accepts http(s), root-relative and inline image sources', () => {
    expect(sanitizePdfImageUrl('https://cdn.test/a.png')).toBe('https://cdn.test/a.png')
    expect(sanitizePdfImageUrl('http://cdn.test/a.png')).toBe('http://cdn.test/a.png')
    expect(sanitizePdfImageUrl('/storage/a.png')).toBe('/storage/a.png')
    expect(sanitizePdfImageUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')

    expect(sanitizePdfImageUrl('javascript:alert(1)')).toBe('')
    expect(sanitizePdfImageUrl('//evil.test/a.png')).toBe('')
    expect(sanitizePdfImageUrl('data:text/html;base64,AAAA')).toBe('')
    expect(sanitizePdfImageUrl(null)).toBe('')
    expect(sanitizePdfImageUrl('   ')).toBe('')
  })

  it('drops a hostile logo instead of printing it', () => {
    const doc = buildPdfDocument({ properties: [], logo_picture: 'javascript:alert(1)' })
    expect(doc.logo).toBe('')
  })

  it('carries the author branding settings so the print honours the crop', () => {
    // The printed page used to ignore the focal point and brightness the web
    // form had always applied, so a cover cropped to a face on screen came out
    // centred on paper.
    const doc = buildPdfDocument({
      properties: [],
      cover_picture: 'https://cdn.formy.test/cover.jpg',
      logo_picture: 'https://cdn.formy.test/logo.png',
      cover_settings: { focal_point: { x: 15, y: 85 }, brightness: -30, height: 'tall', zoom: 150 },
      logo_settings: { size: 'large', align: 'start' },
    })
    expect(doc.coverSettings).toMatchObject({
      focal_point: { x: 15, y: 85 },
      brightness: -30,
      height: 'tall',
      zoom: 150,
    })
    expect(doc.logoSettings).toEqual({ size: 'large', align: 'start' })
  })

  it('normalizes branding settings a form has never set', () => {
    const doc = buildPdfDocument({ properties: [] })
    expect(doc.coverSettings).toEqual({
      focal_point: { x: 50, y: 50 },
      brightness: 0,
      height: 'medium',
      zoom: 100,
      overlay: 0,
    })
    expect(doc.logoSettings).toEqual({ size: 'medium', align: 'center' })
  })
})

describe('PdfDocumentModel first-page header overhead', () => {
  it('charges nothing for branding a form does not have', () => {
    expect(firstPageOverheadWeight({ title: 'T' }))
      .toBeLessThan(firstPageOverheadWeight({ title: 'T', cover: 'c' }))
  })

  it('charges a taller cover more, so a tall band still breaks the page in time', () => {
    // The overhead estimate is what keeps page one from overflowing. When the
    // band height became author-selectable, a fixed 34mm charge would have
    // under-counted every `tall` cover by 12mm of paper.
    const base = { title: 'T', cover: 'https://cdn.test/c.jpg' }
    const short = firstPageOverheadWeight({ ...base, coverSettings: { height: 'short' } })
    const medium = firstPageOverheadWeight({ ...base, coverSettings: { height: 'medium' } })
    const tall = firstPageOverheadWeight({ ...base, coverSettings: { height: 'tall' } })
    expect(short).toBeLessThan(medium)
    expect(medium).toBeLessThan(tall)
    // An unset cover_settings must charge exactly what the old fixed cap did.
    expect(firstPageOverheadWeight(base)).toBe(medium)
  })

  it('charges a larger logo more', () => {
    const base = { title: 'T', logo: 'https://cdn.test/l.png' }
    const small = firstPageOverheadWeight({ ...base, logoSettings: { size: 'small' } })
    const large = firstPageOverheadWeight({ ...base, logoSettings: { size: 'large' } })
    expect(small).toBeLessThan(large)
    expect(firstPageOverheadWeight(base))
      .toBe(firstPageOverheadWeight({ ...base, logoSettings: { size: 'medium' } }))
  })
})

describe('PdfDocumentModel hidden fields', () => {
  const hiddenForm = (extra = {}) => ({
    properties: [
      { id: 'visible', type: 'text', name: 'Visible' },
      { id: 'utm', type: 'text', name: 'Campaign', hidden: true, ...extra },
    ],
  })

  it('keeps web-hidden fields out of a blank printable form', () => {
    const names = buildPdfBlocks(hiddenForm()).map(b => b.name)
    expect(names).toEqual(['Visible'])
  })

  it('keeps a hidden field the author explicitly marked pdf_only', () => {
    const names = buildPdfBlocks(hiddenForm({ pdf_display_mode: 'pdf_only' })).map(b => b.name)
    expect(names).toEqual(['Visible', 'Campaign'])
  })

  it('redacts a hidden field that captured an answer, so the respondent copy cannot leak it', () => {
    const names = buildPdfBlocks(hiddenForm(), { submission: { utm: 'spring-sale' } }).map(b => b.name)
    expect(names).toEqual(['Visible'])
  })

  it('prints a hidden field with an answer once the author opts in per form', () => {
    const names = buildPdfBlocks(hiddenForm(), {
      submission: { utm: 'spring-sale' },
      includeHiddenFields: true,
    }).map(b => b.name)
    expect(names).toEqual(['Visible', 'Campaign'])
  })

  it('still omits an opted-in hidden field that captured no answer', () => {
    const names = buildPdfBlocks(hiddenForm(), { includeHiddenFields: true }).map(b => b.name)
    expect(names).toEqual(['Visible'])
  })
})

describe('PdfDocumentModel running numbers', () => {
  // "מספר רץ אוטומטי" hides the field because the server writes it; the
  // receipt exists to carry that number.
  const receiptForm = (extra = {}) => ({
    properties: [
      { id: 'payer', type: 'text', name: 'Payer' },
      { id: 'receipt', type: 'text', name: 'Receipt no.', hidden: true, generates_auto_increment_id: true, ...extra },
      { id: 'routing', type: 'text', name: 'Routing key', hidden: true },
    ],
  })

  it('prints the issued number on a response copy without include_hidden_fields', () => {
    const blocks = buildPdfBlocks(receiptForm(), { submission: { payer: 'Dana', receipt: '2027-0044', routing: 'r-1' } })
    expect(blocks.map(b => b.name)).toEqual(['Payer', 'Receipt no.'])
    expect(blocks.find(b => b.id === 'receipt')?.answer).toBe('2027-0044')
  })

  it('shows where the number goes on a blank form and in the builder preview', () => {
    expect(buildPdfBlocks(receiptForm()).map(b => b.name)).toEqual(['Payer', 'Receipt no.'])
    expect(buildPdfBlocks(receiptForm(), { submission: { payer: 'Dana' }, isSubmission: false }).map(b => b.name))
      .toEqual(['Payer', 'Receipt no.'])
  })

  it('prints nothing for a response that has no number yet', () => {
    expect(buildPdfBlocks(receiptForm(), { submission: { payer: 'Dana' } }).map(b => b.name)).toEqual(['Payer'])
  })

  it('leaves the number off when the owner chose web_only', () => {
    const blocks = buildPdfBlocks(receiptForm({ pdf_display_mode: 'web_only' }), { submission: { payer: 'Dana', receipt: '2027-0044' } })
    expect(blocks.map(b => b.name)).toEqual(['Payer'])
  })

  it('treats a generated UUID and a plain hidden text field as before', () => {
    const form = receiptForm({ generates_auto_increment_id: false, generates_uuid: true })
    expect(buildPdfBlocks(form, { submission: { payer: 'Dana', receipt: 'a1b2', routing: 'r-1' } }).map(b => b.name)).toEqual(['Payer'])
  })

  it('prints the number in the receipt HTML, as server/routes/__pdf/render.post.ts builds it', () => {
    const doc = buildPdfDocument(receiptForm({ auto_increment_prefix: '2027-' }), {
      submission: { id: 7, data: { payer: 'Dana', receipt: '2027-0044', routing: 'route-key-7781' } },
      includeHiddenFields: false,
    })
    const html = buildPdfHtml(doc, { t: (key: string) => key })
    const body = html.slice(html.indexOf('<body>'), html.indexOf('<script>'))
    expect(body).toContain('2027-0044')
    expect(body).not.toContain('route-key-7781')
  })
})

describe('PdfDocumentModel inline label overflow', () => {
  it('gives a long-labelled inline field its own row so the answer line survives', () => {
    const short = buildPdfBlock({ id: 'a', type: 'text', name: 'Full name' })
    expect(short.widthHint).toBe('inline')
    expect(short.labelLayout).toBe('inline')

    const long = buildPdfBlock({
      id: 'b',
      type: 'text',
      name: 'Description of the work, materials and tools that were used',
    })
    expect(long.widthHint).toBe('full')
    expect(pdfBlockWidthClass(long)).toBe(' pdf-block--span-12')
  })

  it('still honours an explicit fractional width for a long label', () => {
    const block = buildPdfBlock({
      id: 'c',
      type: 'text',
      name: 'Description of the work, materials and tools that were used',
      width: '1/2',
    })
    expect(block.widthHint).toBe('inline')
    expect(pdfBlockWidthClass(block)).toBe(' pdf-block--span-6')
    // The author pinned the width, so the label drops to its own line inside
    // that cell rather than stealing the row from its neighbour.
    expect(block.labelLayout).toBe('stacked')
  })

  it('measures the label rather than counting characters', () => {
    // Hebrew glyphs are narrower than Latin capitals, so a character count
    // cannot tell these two apart — they are the same length, yet only one of
    // them actually fits beside a usable writing rule in half a row.
    const hebrew = buildPdfBlock({ id: 'h', type: 'text', name: 'שם מלא של בעל הרכב והכתובת' })
    const latin = buildPdfBlock({ id: 'l', type: 'text', name: 'VEHICLE OWNERS LEGAL NAMES' })

    expect(hebrew.name.length).toBe(latin.name.length)
    expect(estimateTextWidthPx(hebrew.name, 11.5)).toBeLessThan(estimateTextWidthPx(latin.name, 11.5))
    expect(pdfBlockSpan(hebrew)).toBe(6)
    expect(pdfBlockSpan(latin)).toBe(12)
  })

  it('keeps a long label inline once it has the whole row to sit on', () => {
    const block = buildPdfBlock({
      id: 'd',
      type: 'text',
      name: 'Description of the work, materials and tools that were used',
    })
    // Widened to a full row, the label and its writing rule share one line.
    expect(block.labelLayout).toBe('inline')
  })
})

describe('PdfDocumentModel multi-line fields', () => {
  // Formy has no `textarea` field type: a multi-line text input is
  // `type: 'text'` + `multi_lines: true` (see BlockRenderer.vue). Classifying
  // it as a single-line input is what let a newline drag the writing rule away
  // from its label.
  it('classifies a multi-line text field as a textarea', () => {
    expect(classifyFieldType('text', { multi_lines: true })).toBe('textarea')
    expect(classifyFieldType('text', { multi_lines: false })).toBe('text')
    expect(classifyFieldType('text')).toBe('text')
  })

  it('gives a multi-line field a stacked, full-row block', () => {
    const block = buildPdfBlock({ id: 'a', type: 'text', name: 'סיבת הקריאה', multi_lines: true })

    expect(block.renderType).toBe('textarea')
    expect(block.widthHint).toBe('full')
    expect(block.labelLayout).toBe('stacked')
    expect(pdfBlockWidthClass(block)).toBe(' pdf-block--span-12')
  })

  it('never leaves a multi-line ANSWER on an inline writing rule', () => {
    // Even a field the author pinned to half width: the answer carries a
    // newline, so no cell width can hold it on one rule.
    const block = buildPdfBlock(
      { id: 'b', type: 'text', name: 'הערות', multi_lines: true, pdf_width: '1/2' },
      { answer: 'שורה ראשונה\nsecond line' },
    )

    expect(block.renderType).toBe('textarea')
    expect(block.labelLayout).toBe('stacked')
  })

  it('still lets an author pin a multi-line field to a narrower cell', () => {
    const block = buildPdfBlock({ id: 'c', type: 'text', name: 'הערות', multi_lines: true, pdf_width: '1/2' })
    expect(pdfBlockSpan(block)).toBe(6)
  })
})

describe('PdfDocumentModel.packGridRows', () => {
  const cell = (span: number) => ({ widthFraction: span / 12, widthHint: 'inline', renderType: 'text' })

  it('fills a row to 12 columns before starting the next', () => {
    const rows = packGridRows([cell(6), cell(6), cell(6)])
    expect(rows.map((r) => r.blocks.length)).toEqual([2, 1])
  })

  it('never splits a block across two rows', () => {
    const rows = packGridRows([cell(8), cell(6), cell(4)])
    expect(rows.map((r) => r.blocks.length)).toEqual([1, 2])
  })

  it('charges a row the height of its tallest block', () => {
    const rows = packGridRows([cell(6), cell(6), { renderType: 'textarea', widthHint: 'full', widthFraction: 1 }])
    // Two inline cells pair up; the full-width textarea claims its own row and
    // costs more than the row of short inputs above it.
    expect(rows).toHaveLength(2)
    expect(rows[0].blocks).toHaveLength(2)
    expect(rows[1].weight).toBeGreaterThan(rows[0].weight)
  })
})

describe('PdfDocumentModel grid geometry', () => {
  it('derives cell widths from the A4 content width and gutters', () => {
    expect(gridCellWidthPx(12)).toBeGreaterThan(gridCellWidthPx(6))
    // Two half cells plus one gutter must reconstruct the full row exactly,
    // otherwise the model and the CSS grid disagree about available width.
    expect(gridCellWidthPx(6) * 2 + 28).toBeCloseTo(gridCellWidthPx(12), 5)
  })

  it('grows the estimated text width with length and font size', () => {
    expect(estimateTextWidthPx('שלום', 12)).toBeGreaterThan(estimateTextWidthPx('שלו', 12))
    expect(estimateTextWidthPx('שלום', 24)).toBeCloseTo(estimateTextWidthPx('שלום', 12) * 2, 5)
    expect(estimateTextWidthPx('', 12)).toBe(0)
    expect(estimateTextWidthPx(null, 12)).toBe(0)
  })
})

describe('PdfDocumentModel layout-fidelity regressions', () => {
  const submissionForm = (properties, data) => buildPdfDocument(
    { title: 'דוח', language: 'he', properties },
    { submission: { data } },
  )

  it('levels a mixed row up to stacked so the writing rules stay aligned', () => {
    // A stacked cell draws its rule under the label, an inline one beside it.
    // Sharing a row leaves the two rules at different heights, which is the
    // ragged look this normalisation exists to prevent.
    const rows = packGridRows([
      { renderType: 'text', widthFraction: 0.5, labelLayout: 'stacked' },
      { renderType: 'text', widthFraction: 0.5, labelLayout: 'inline' },
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0].blocks.map((b) => b.labelLayout)).toEqual(['stacked', 'stacked'])
  })

  it('leaves an all-inline row alone', () => {
    const rows = packGridRows([
      { renderType: 'text', widthFraction: 0.5, labelLayout: 'inline' },
      { renderType: 'text', widthFraction: 0.5, labelLayout: 'inline' },
    ])
    expect(rows[0].blocks.map((b) => b.labelLayout)).toEqual(['inline', 'inline'])
  })

  it('spans dividers and sections across the full row whatever pdf_width says', () => {
    // `.pdf-block__divider` / `__section` are `grid-column: span 12` in the
    // stylesheet, so any narrower span the model computed would be a lie it
    // then paginated against.
    for (const renderType of ['divider', 'section']) {
      expect(pdfBlockSpan({ renderType, widthFraction: 0.5 })).toBe(12)
      expect(pdfBlockSpan({ renderType, widthFraction: 0.25 })).toBe(12)
    }
    expect(pdfBlockSpan({ renderType: 'text', widthFraction: 0.5 })).toBe(6)
  })

  it('charges a submitted multi-line answer for the lines it really occupies', () => {
    const short = { renderType: 'textarea', isSubmission: true, widthFraction: 1, answer: 'שורה אחת' }
    const long = { ...short, answer: Array.from({ length: 20 }, (_, i) => `שורה ${i}`).join('\n') }
    const [shortRow] = packGridRows([short])
    const [longRow] = packGridRows([long])
    expect(longRow.weight).toBeGreaterThan(shortRow.weight * 3)
  })

  it('paginates a form whose long answers no longer fit one page', () => {
    const properties = [
      { id: 'a', name: 'תיאור', type: 'text', multi_lines: true },
      { id: 'b', name: 'סיכום', type: 'text', multi_lines: true },
    ]
    const line = 'שורת תיאור מספר כלשהו של העבודה שבוצעה'
    const short = Object.fromEntries(properties.map((p) => [p.id, line]))
    const long = Object.fromEntries(properties.map((p) => [p.id, Array(30).fill(line).join('\n')]))
    expect(submissionForm(properties, short).pages).toHaveLength(1)
    expect(submissionForm(properties, long).pages.length).toBeGreaterThan(1)
  })

  it('splits an answer taller than one page at typed newlines, losing nothing', () => {
    const properties = [{ id: 'a', name: 'תיאור', type: 'text', multi_lines: true }]
    const lines = Array.from({ length: 90 }, (_, i) => `שורה מספר ${i}`)
    const doc = submissionForm(properties, { a: lines.join('\n') })
    const chunks = doc.pages.flat().filter((b) => b.renderType === 'textarea')

    expect(doc.pages.length).toBeGreaterThan(1)
    expect(chunks.length).toBe(doc.pages.length)
    // Every typed line survives, in order, and only the tail chunks are marked.
    expect(chunks.map((b) => formatAnswer(b)).join('\n').split('\n')).toEqual(lines)
    expect(chunks.map((b) => !!b.isContinuation)).toEqual(chunks.map((_, i) => i > 0))
  })

  it('never splits an answer that already fits', () => {
    const properties = [{ id: 'a', name: 'תיאור', type: 'text', multi_lines: true }]
    const doc = submissionForm(properties, { a: 'שורה\nשנייה\nשלישית' })
    const chunks = doc.pages.flat().filter((b) => b.renderType === 'textarea')
    expect(chunks).toHaveLength(1)
    expect(chunks[0].isContinuation).toBeUndefined()
  })

  it('measures wide glyphs at their real advance width', () => {
    // Emoji and CJK are roughly one em wide. Scoring them like Latin lowercase
    // made long labels look narrow enough to sit inline, then wrap anyway.
    const em = 12
    // One astral-plane emoji is one grapheme, not two UTF-16 units, and it is
    // a full em wide.
    expect(estimateTextWidthPx('😀', em)).toBeCloseTo(em, 5)
    for (const wide of ['漢字', '한국', 'ああ', 'ｱｲ'.normalize('NFKC')]) {
      expect(estimateTextWidthPx(wide, em)).toBeCloseTo(em * 2, 5)
      expect(estimateTextWidthPx(wide, em)).toBeGreaterThan(estimateTextWidthPx('ab', em))
    }
  })

  it('stacks a rating label that cannot share its cell with the stars', () => {
    // The star row is a flex list with a gap; ignoring the gap under-measured a
    // 10-star widget by ~40%, so the label was kept inline and then wrapped.
    const wide = buildPdfBlock(
      { id: 'r', name: 'עד כמה הייתם מרוצים מהשירות שקיבלתם', type: 'rating', rating_max_value: 10, pdf_width: '1/2' },
      {},
    )
    expect(wide.labelLayout).toBe('stacked')
    const narrow = buildPdfBlock({ id: 'r', name: 'ציון', type: 'rating', rating_max_value: 10, pdf_width: '1/2' }, {})
    expect(narrow.labelLayout).toBe('inline')
  })
})

describe('PdfDocumentModel oversized-answer pagination', () => {
  const doc = (answer, weightBudget) => buildPdfDocument(
    { title: 'דוח', language: 'he', properties: [{ id: 'n', name: 'תיאור', type: 'text', multi_lines: true }] },
    { submission: { data: { n: answer } }, isRtl: true, weightBudget },
  )
  const chunksOf = (d) => d.pages.flat().filter((b) => b.renderType === 'textarea')
  const rows = (s) => String(s).split(/\r\n|\r|\n/)

  it('fills the page an answer starts on instead of bouncing it to the next', () => {
    const properties = [
      { id: 'c', name: 'שם', type: 'text' },
      { id: 'n', name: 'תיאור', type: 'text', multi_lines: true },
    ]
    const built = buildPdfDocument({ title: 'דוח', language: 'he', properties }, {
      submission: { data: { c: 'ישראל', n: Array.from({ length: 70 }, (_, i) => `שורה ${i}`).join('\n') } },
      isRtl: true,
    })
    // The short field and the head of the answer belong on the same sheet.
    expect(built.pages[0].map((b) => b.renderType)).toContain('textarea')
    expect(built.pages[0].filter((b) => b.renderType === 'textarea')[0].isContinuation).toBe(false)
  })

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ])('keeps every %s line, in order and with its separator, across a split', (_name, sep) => {
    const lines = Array.from({ length: 200 }, (_, i) => `${i}:${'א'.repeat(40)}`)
    const chunks = chunksOf(doc(lines.join(sep)))
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.flatMap((b) => rows(formatAnswer(b)))).toEqual(lines)
    for (const b of chunks) {
      if (rows(formatAnswer(b)).length > 1) expect(formatAnswer(b)).toContain(sep)
    }
  })

  it('terminates on a single line taller than a page rather than looping', () => {
    const built = doc('א'.repeat(30000))
    expect(chunksOf(built)).toHaveLength(1)
    expect(formatAnswer(chunksOf(built)[0])).toHaveLength(30000)
  })

  it('terminates on a budget too small for even a label', () => {
    const built = doc(Array.from({ length: 50 }, (_, i) => `שורה ${i}`).join('\n'), 1)
    expect(built.pages.length).toBe(50)
    expect(chunksOf(built).flatMap((b) => rows(formatAnswer(b)))).toHaveLength(50)
  })

  it('leaves a blank answer and a short answer untouched', () => {
    for (const answer of ['', 'שלום', 'א\nב\n\n\n']) {
      const chunks = chunksOf(doc(answer))
      expect(chunks).toHaveLength(1)
      expect(chunks[0].isContinuation).toBeUndefined()
    }
  })
})

// A submitted upload reaches the PDF as `[{file_url, file_name}]` (see
// `FormSubmissionResource::transformDataByFieldTypes`). Photos have to end up
// *in* the document — the respondent's copy is the only place they will see
// them — while anything unprintable degrades to its filename rather than a
// broken image box.
describe('PdfDocumentModel.resolvePdfFileEntries', () => {
  const submitted = (fileName: string) => [{
    file_url: `https://api.formy.test/open/forms/1/submissions/file/${fileName}?expires=1&signature=abc`,
    file_name: fileName,
  }]

  it('embeds a submitted photo and keeps its filename as the caption', () => {
    const entries = resolvePdfFileEntries(submitted('site-photo.jpg'))
    expect(entries).toHaveLength(1)
    expect(entries[0].src).toContain('https://api.formy.test/')
    expect(entries[0].name).toBe('site-photo.jpg')
  })

  it('strips the storage uuid the API appends to an upload', () => {
    const stored = 'IMG_4821_0f8fad5b-d9cb-469f-a165-70867728950e.jpeg'
    expect(pdfFileDisplayName(stored)).toBe('IMG_4821.jpeg')
    expect(resolvePdfFileEntries(submitted(stored))[0].name).toBe('IMG_4821.jpeg')
  })

  it('lists a non-image upload by name instead of embedding it', () => {
    const entries = resolvePdfFileEntries(submitted('quote.pdf'))
    expect(entries[0].src).toBe('')
    expect(entries[0].name).toBe('quote.pdf')
  })

  it('trusts an explicit image mime type over the extension', () => {
    const entries = resolvePdfFileEntries([
      { file_url: 'https://cdn.example/scan', file_name: 'scan', mime_type: 'image/png' },
    ])
    expect(entries[0].src).toBe('https://cdn.example/scan')
  })

  // An upload comes from whoever filled the form. An SVG is a program the
  // renderer would execute, and a pathological one costs the owner the whole
  // PDF — it still appears, by name, like any other file the page can't draw.
  it('lists an uploaded SVG by name instead of executing it', () => {
    expect(resolvePdfFileEntries(submitted('logo.svg'))[0]).toEqual({ name: 'logo.svg', src: '' })
    expect(resolvePdfFileEntries([
      { file_url: 'https://cdn.example/x', file_name: 'x', mime_type: 'image/svg+xml' },
    ])[0].src).toBe('')
    expect(resolvePdfFileEntries('data:image/svg+xml;base64,AAAA')).toEqual([])
  })

  it('refuses a source the PDF must never load', () => {
    const entries = resolvePdfFileEntries([
      { file_url: 'javascript:alert(1)', file_name: 'evil.png' },
    ])
    expect(entries[0].src).toBe('')
    expect(entries[0].name).toBe('evil.png')
  })

  it('accepts the shapes the value travels in', () => {
    expect(resolvePdfFileEntries({ files: [{ file_name: 'a.pdf' }] })[0].name).toBe('a.pdf')
    expect(resolvePdfFileEntries('photo.jpg')[0].name).toBe('photo.jpg')
    expect(resolvePdfFileEntries('data:image/png;base64,AAAA')[0]).toEqual({
      name: '',
      src: 'data:image/png;base64,AAAA',
    })
  })

  it('treats a cleared upload as nothing to print', () => {
    for (const empty of [undefined, null, '', [], [null], {}]) {
      expect(hasPrintableFileEntries(empty)).toBe(false)
    }
    expect(hasPrintableFileEntries(submitted('a.jpg'))).toBe(true)
  })
})

describe('PdfDocumentModel.paginate — embedded photos', () => {
  const photos = (count: number) => Array.from({ length: count }, (_, i) => ({
    file_url: `https://api.formy.test/f/${i}.jpg`,
    file_name: `${i}.jpg`,
  }))

  const fileBlock = (count: number) => buildPdfBlock(
    { id: `photos-${count}-${Math.random()}`, type: 'files', name: 'תמונות' },
    { resolveAnswer: () => photos(count), isSubmission: true },
  )

  const pagesFor = (imagesPerBlock: number, blockCount: number) =>
    paginate(Array.from({ length: blockCount }, () => fileBlock(imagesPerBlock))).length

  // A gallery is several hundred px tall. Charging it the flat placeholder-card
  // height let the photos run off the bottom of the sheet onto a page the model
  // never counted.
  it('charges a gallery by its image rows, not the flat placeholder height', () => {
    expect(pagesFor(2, 3)).toBe(1)
    expect(pagesFor(3, 3)).toBeGreaterThan(1)
  })

  // The stylesheet caps each figure at an exact fraction of the width, so a
  // whole row costs what one photo costs.
  it('pairs photos per row rather than charging a row each', () => {
    expect(pagesFor(1, 3)).toBe(pagesFor(2, 3))
  })

  // A field report is often a dozen shots of the same site. Packing them
  // three-up keeps the set on one sheet instead of straggling onto a second.
  it('packs a photo-heavy gallery densely enough to stay on one sheet', () => {
    expect(pagesFor(9, 1)).toBe(1)
    expect(pagesFor(6, 1)).toBe(1)
  })

  it('still costs a placeholder card when there is nothing to embed', () => {
    const blank = buildPdfBlock({ id: 'f', type: 'files', name: 'תמונות' }, {})
    expect(paginate([blank])).toHaveLength(1)
  })
})


// Chromium hands the source image straight through into the PDF and Browsershot
// must download every one of them inside a 30s timeout, so an unbounded gallery
// risks an undeliverable attachment — or no PDF at all.
describe('PdfDocumentModel.resolvePdfFileEntries — embed budget', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => ({
    file_url: `https://api.formy.test/f/${i}.jpg`,
    file_name: `photo-${i}.jpg`,
  }))

  it('embeds up to the cap', () => {
    const entries = resolvePdfFileEntries(many(PDF_MAX_EMBEDDED_IMAGES))
    expect(entries.filter((e) => e.src)).toHaveLength(PDF_MAX_EMBEDDED_IMAGES)
  })

  it('lists the overflow by name instead of dropping or embedding it', () => {
    const total = PDF_MAX_EMBEDDED_IMAGES + 5
    const entries = resolvePdfFileEntries(many(total))
    expect(entries).toHaveLength(total)
    expect(entries.filter((e) => e.src)).toHaveLength(PDF_MAX_EMBEDDED_IMAGES)
    expect(entries.filter((e) => !e.src).every((e) => e.name !== '')).toBe(true)
  })

  it('does not spend the budget on files it was never going to embed', () => {
    const entries = resolvePdfFileEntries([
      { file_url: 'https://api.formy.test/f/a.pdf', file_name: 'a.pdf' },
      ...many(PDF_MAX_EMBEDDED_IMAGES),
    ])
    expect(entries.filter((e) => e.src)).toHaveLength(PDF_MAX_EMBEDDED_IMAGES)
  })
})


describe('PdfDocumentModel.pdfFileGalleryLayout', () => {
  it('leaves a lone photo full width', () => {
    expect(pdfFileGalleryLayout(1)).toEqual({ perRow: 2, rows: 1, modifier: '' })
  })

  it('splits a small set two-up and packs a large one three-up', () => {
    expect(pdfFileGalleryLayout(6).perRow).toBe(2)
    expect(pdfFileGalleryLayout(6).modifier).toContain('--split')
    expect(pdfFileGalleryLayout(7).perRow).toBe(3)
    expect(pdfFileGalleryLayout(7).modifier).toContain('--grid')
  })

  it('reports the row count the stylesheet will actually produce', () => {
    expect(pdfFileGalleryLayout(5).rows).toBe(3)
    expect(pdfFileGalleryLayout(9).rows).toBe(3)
    expect(pdfFileGalleryLayout(0).rows).toBe(0)
  })

  it('survives a value that is not a count', () => {
    expect(pdfFileGalleryLayout(undefined).rows).toBe(0)
    expect(pdfFileGalleryLayout(-3).rows).toBe(0)
  })
})

/**
 * A choice block is the only ordinary field whose printed height grows with
 * something the *author* wrote rather than with the answer. The estimate used
 * to cap it at eight options while the renderer drew all of them, so a long
 * "which department" list was charged about a sixth of its height and the page
 * it sat on ran off the bottom of the sheet instead of breaking.
 */
describe('PdfDocumentModel.paginate — long option lists', () => {
  const choice = (rawType, optionCount, extra = {}) => ({
    id: `${rawType}-${optionCount}-${Math.random()}`,
    renderType: 'choice',
    rawType,
    options: Array.from({ length: optionCount }, (_, i) => ({ name: `אפשרות ${i}` })),
    ...extra,
  })

  it('charges a long single-choice list more than a short one', () => {
    // The cap made these two identical, which is the whole bug.
    const short = paginate([choice('radio', 8), choice('radio', 8)], PDF_PAGE_WEIGHT)
    const long = paginate([choice('radio', 30), choice('radio', 30)], PDF_PAGE_WEIGHT)

    expect(short).toHaveLength(1)
    expect(long.length).toBeGreaterThan(short.length)
  })

  it('breaks the page before a department list that cannot share it', () => {
    // A 25-option radio is ~20 rows of a 24-row page, so a second one cannot
    // sit beside it. Previously both were charged 3.6 and shared a page that
    // printed roughly two and a half sheets of content.
    const pages = paginate([choice('radio', 25), choice('radio', 25)], PDF_PAGE_WEIGHT)

    expect(pages).toHaveLength(2)
    expect(pages[0]).toHaveLength(1)
  })

  it('gives a list taller than a whole page a page of its own', () => {
    // The renderer will not split a choice list, so this one still overflows -
    // but it no longer drags an unrelated field over the edge with it.
    const pages = paginate([choice('radio', 60), { id: 'after', renderType: 'text', options: [] }], PDF_PAGE_WEIGHT)

    expect(pages[0]).toHaveLength(1)
    expect(pages[0][0].rawType).toBe('radio')
  })

  it('charges a wrapping multi-select less than a stacked radio of the same length', () => {
    // `--single` stacks one option per line; everything else wraps, so the same
    // twenty options occupy about a third of the rows.
    const stacked = paginate([choice('radio', 20)], PDF_PAGE_WEIGHT)
    const wrapped = paginate([choice('multi_select', 20), choice('multi_select', 20)], PDF_PAGE_WEIGHT)

    expect(stacked).toHaveLength(1)
    // Two wrapped lists of the same length still share a single page.
    expect(wrapped).toHaveLength(1)
  })

  it('fits fewer wrapped options per row in a half-width block', () => {
    // Half as wide is half as many options per row, so twice the rows. A budget
    // between the two weights is what tells them apart: the same 24 options
    // fit beside a small field at full width and no longer do at half.
    const lead = { id: 'lead', renderType: 'text', options: [] }

    const full = paginate([lead, choice('multi_select', 24)], 9)
    const half = paginate([
      lead,
      choice('multi_select', 24, { widthHint: 'inline', widthFraction: 0.5 }),
      choice('multi_select', 24, { widthHint: 'inline', widthFraction: 0.5 }),
    ], 9)

    expect(full).toHaveLength(1)
    expect(half.length).toBeGreaterThan(1)
  })

  it('charges a matrix for every row it draws, not the first eight', () => {
    const matrix = (rows) => ({
      id: `m${rows}-${Math.random()}`,
      renderType: 'matrix',
      rows: Array.from({ length: rows }, (_, i) => `שורה ${i}`),
      options: [],
    })

    expect(paginate([matrix(8), matrix(8)], PDF_PAGE_WEIGHT)).toHaveLength(1)
    expect(paginate([matrix(30), matrix(30)], PDF_PAGE_WEIGHT).length).toBeGreaterThan(1)
  })

  it('still charges an empty choice list for its label alone', () => {
    expect(paginate([choice('radio', 0)], PDF_PAGE_WEIGHT)).toHaveLength(1)
  })
})

/**
 * The author's text alignment has to survive the trip into the PDF model, or
 * neither renderer can act on it. Before this it did not: `align` was written
 * by the editor, honoured by the web renderer, and dropped on the floor here.
 */
describe('PdfDocumentModel authored alignment', () => {
  it('carries alignment onto the blocks whose type exposes the control', () => {
    expect(buildPdfBlock({ id: 'a', type: 'nf-text', content: 'x', align: 'center' }).align).toBe('center')
    expect(buildPdfBlock({ id: 'b', type: 'nf-image', image_block: 'x.png', align: 'left' }).align).toBe('left')
    expect(buildPdfBlock({ id: 'c', type: 'nf-video', video_block: 'x', align: 'justify' }).align).toBe('justify')
  })

  it('drops a stale alignment left on a type with no control', () => {
    expect(buildPdfBlock({ id: 'd', type: 'text', name: 'Name', align: 'left' }).align).toBeNull()
    expect(buildPdfBlock({ id: 'e', type: 'nf-audio', align: 'left' }).align).toBeNull()
  })

  it('emits a class only for a block the author actually aligned', () => {
    expect(pdfBlockAlignClass({ align: 'center' })).toBe(' pdf-block--align-center')
    expect(pdfBlockAlignClass({ align: null })).toBe('')
    expect(pdfBlockAlignClass({})).toBe('')
    expect(pdfBlockAlignClass(null)).toBe('')
  })
})

// An image block prints uncaptioned (see `build-pdf-html.test.ts`), so the
// pagination model must stop reserving the strip the caption used to occupy.
// Left charging it, every form with a picture in it breaks its page early and
// prints a band of white the document never fills.
describe('PdfDocumentModel media block weight', () => {
  const imageBlock = (name) => ({
    renderType: 'image',
    rawType: 'nf-image',
    name,
    imageSrc: 'https://example.test/logo.png',
    widthHint: 'full',
  })

  it('charges an image the same height whatever its name is', () => {
    const unnamed = layoutWeight(imageBlock(''))

    expect(layoutWeight(imageBlock('תמונה'))).toBe(unnamed)
    // A name long enough to have wrapped onto three caption lines.
    expect(layoutWeight(imageBlock('חתימת אוניברסיטת בן-גוריון בנגב — קמפוס אילת '.repeat(3)))).toBe(unnamed)
  })

  it('still reserves the caption a video figure does draw', () => {
    // Guards the fix against being over-applied: the video branch keeps its
    // caption, so it must keep paying for it.
    const named = layoutWeight({ renderType: 'video', rawType: 'nf-video', name: 'סרטון הדרכה', widthHint: 'full' })
    const bare = layoutWeight({ renderType: 'video', rawType: 'nf-video', name: '', widthHint: 'full' })

    expect(named).toBeGreaterThan(bare)
  })
})

// The model is the single place both PDF engines read from, so a setting that
// never lands on the block can never reach paper no matter what the renderers
// do. These three used to stop here.
describe('PdfDocumentModel authored label and help settings', () => {
  it('carries the hidden-name intent instead of blanking the name', () => {
    const block = buildPdfBlock({ id: 'a', type: 'text', name: 'Full name', hide_field_name: true })

    // The name stays available for the editor's accessible field picker and
    // for media alt text; `hideName` is what stops it being printed.
    expect(block.name).toBe('Full name')
    expect(block.hideName).toBe(true)
  })

  it('leaves the label of an ordinary field showing', () => {
    expect(buildPdfBlock({ id: 'b', type: 'text', name: 'Full name' }).hideName).toBe(false)
  })

  it('carries an explicit above-input help position', () => {
    expect(buildPdfBlock({ id: 'c', type: 'text', name: 'N', help_position: 'above_input' }).helpPosition).toBe('above_input')
  })

  it('defaults every other help position to below the input', () => {
    expect(buildPdfBlock({ id: 'd', type: 'text', name: 'N' }).helpPosition).toBe('below_input')
    expect(buildPdfBlock({ id: 'e', type: 'text', name: 'N', help_position: 'below_input' }).helpPosition).toBe('below_input')
    expect(buildPdfBlock({ id: 'f', type: 'text', name: 'N', help_position: 'nonsense' }).helpPosition).toBe('below_input')
  })

  it('carries scale and slider endpoint captions', () => {
    const scale = buildPdfBlock({ id: 'g', type: 'scale', name: 'S', min_label: 'Low', max_label: 'High' })
    const slider = buildPdfBlock({ id: 'h', type: 'slider', name: 'S', min_label: 'Cheap', max_label: 'Costly' })

    expect([scale.minLabel, scale.maxLabel]).toEqual(['Low', 'High'])
    expect([slider.minLabel, slider.maxLabel]).toEqual(['Cheap', 'Costly'])
  })

  it('drops endpoint captions left on a type that has no scale', () => {
    const block = buildPdfBlock({ id: 'i', type: 'text', name: 'N', min_label: 'Low', max_label: 'High' })

    expect([block.minLabel, block.maxLabel]).toEqual(['', ''])
  })

  it('defaults endpoint captions to empty strings on a scale without them', () => {
    const block = buildPdfBlock({ id: 'j', type: 'scale', name: 'S' })

    expect([block.minLabel, block.maxLabel]).toEqual(['', ''])
  })
})
