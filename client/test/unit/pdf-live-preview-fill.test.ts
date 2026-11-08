// Formy PDF feature — the builder's live fill (אינטרנט preview → PDF preview).
//
// Whatever the author types into the web preview inside the form editor has to
// show up on the PDF page beside it. The document model already knew how to
// draw answers, but only as a *submission copy*: answers implied "this is a
// record of something already submitted", which strips the required asterisks,
// replaces every unanswered field with a "not answered" marker and stamps a
// submitted-at badge on the page.
//
// A live fill is the opposite: it is still a blank printable form — writing
// lines, date boxes, asterisks and all — that happens to carry the values typed
// so far. `isSubmission: false` is the switch that separates the two, and these
// tests pin both sides of it.

import { describe, it, expect } from 'vitest'

import { buildPdfDocument, buildPdfBlocks, countAnsweredBlocks } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'

const form = {
  title: 'טופס בקשה',
  properties: [
    { id: 'name', name: 'שם מלא', type: 'text', required: true },
    { id: 'city', name: 'עיר', type: 'text', required: true },
    { id: 'when', name: 'תאריך', type: 'date', required: true },
    {
      id: 'topic',
      name: 'נושא',
      type: 'select',
      required: true,
      select: { options: [{ name: 'דיור', value: 'דיור' }, { name: 'תחבורה', value: 'תחבורה' }] },
    },
  ],
}

const t = (key, params = {}) => (key === 'editor.preview.pdf.page_counter'
  ? `Page ${params.page} of ${params.total}`
  : key)

const flatten = (doc) => doc.pages.flat()
const blockNamed = (doc, name) => flatten(doc).find(block => block.name === name)
const body = (html) => html.slice(html.indexOf('<body>'))

/** What `FormEditorPreview` passes while the author is filling the web preview. */
const livePreview = (answers) => ({
  isRtl: true,
  submission: { data: answers },
  isSubmission: false,
})

describe('live preview fill → PDF document', () => {
  it('draws the typed answers', () => {
    const doc = buildPdfDocument(form, livePreview({ name: 'ישראל ישראלי', topic: 'דיור' }))

    expect(blockNamed(doc, 'שם מלא')?.answer).toBe('ישראל ישראלי')
    expect(blockNamed(doc, 'נושא')?.answer).toBe('דיור')
  })

  it('keeps the page a blank printable form, not a submission copy', () => {
    const doc = buildPdfDocument(form, livePreview({ name: 'ישראל ישראלי' }))

    expect(doc.isSubmission).toBe(false)
    expect(doc.submittedAt).toBe(null)
    expect(doc.submissionId).toBe(null)
    expect(flatten(doc).every(block => block.isSubmission === false)).toBe(true)
  })

  it('keeps the required markers the author is still authoring', () => {
    const doc = buildPdfDocument(form, livePreview({ name: 'ישראל ישראלי' }))

    // Every field on this form is required, and a half-filled preview must not
    // make the asterisks blink out of existence.
    expect(flatten(doc).filter(block => block.required)).toHaveLength(form.properties.length)
  })

  it('ignores submission metadata that is not ours to print', () => {
    // A live fill has no id and no submitted-at, but the option is explicit
    // rather than inferred — make sure passing both cannot leak a stamp.
    const doc = buildPdfDocument(form, {
      submission: { id: 42, created_at: '2026-07-29 10:49:00', data: { name: 'ישראל ישראלי' } },
      isSubmission: false,
    })

    expect(doc.submissionId).toBe(null)
    expect(doc.submittedAt).toBe(null)
    expect(blockNamed(doc, 'שם מלא')?.answer).toBe('ישראל ישראלי')
  })

  it('leaves the default (inferred) behaviour alone', () => {
    const submissionCopy = buildPdfDocument(form, { submission: { id: 7, data: { name: 'ישראל ישראלי' } } })
    expect(submissionCopy.isSubmission).toBe(true)
    expect(submissionCopy.submissionId).toBe(7)
    expect(flatten(submissionCopy).some(block => block.required)).toBe(false)

    const blankForm = buildPdfDocument(form, {})
    expect(blankForm.isSubmission).toBe(false)
    expect(flatten(blankForm).some(block => block.required)).toBe(true)
  })

  it('honours an explicit isSubmission on buildPdfBlocks too', () => {
    // The server-side pipeline builds blocks directly; the override has to mean
    // the same thing at both entry points.
    const blocks = buildPdfBlocks(form, { submission: { data: { name: 'ישראל ישראלי' } }, isSubmission: false })
    expect(blocks.every(block => block.isSubmission === false)).toBe(true)
    expect(blocks.find(block => block.name === 'שם מלא')?.answer).toBe('ישראל ישראלי')
  })
})

describe('live preview fill → rendered page', () => {
  it('prints the typed value on the writing line and leaves the rest fillable', () => {
    const html = buildPdfHtml(buildPdfDocument(form, livePreview({ name: 'ישראל ישראלי' })), { t })
    const rendered = body(html)

    expect(rendered).toContain('ישראל ישראלי')
    // Unanswered fields keep their fill-in affordances: the date boxes stay,
    // and no field is stamped "not answered".
    expect(rendered).toContain('pdf-block__date-cell')
    expect(rendered).not.toContain('pdf-block__empty')
    // And no submission chrome on a form that was never submitted.
    expect(rendered).not.toContain('pdf-page__meta-badge')
  })

  it('lets the UA resolve the direction of a Hebrew answer', () => {
    // Hebrew answers sit inside an RTL page, Latin/numeric ones inside the same
    // paragraph. `dir="auto"` is what stops "ישראל 42" from reordering, so the
    // value must never be printed as bare text.
    const html = buildPdfHtml(buildPdfDocument(form, livePreview({ name: 'ישראל ישראלי' })), { t })

    expect(body(html)).toContain('<span dir="auto">ישראל ישראלי</span>')
  })

  it('ticks the chosen option box instead of listing the raw value', () => {
    const html = buildPdfHtml(buildPdfDocument(form, livePreview({ topic: 'תחבורה' })), { t })
    const rendered = body(html)

    expect(rendered).toContain('pdf-block__choice-mark--checked')
    // The unchosen option is still drawn as an empty mark to tick by hand.
    expect(rendered).toContain('<span class="pdf-block__choice-mark pdf-block__choice-mark--radio"></span><span dir="auto">דיור</span>')
  })

  it('renders an untouched preview exactly like a plain blank form', () => {
    // Nothing filled in ⇒ `FormEditorPreview` passes no submission at all, so
    // the PDF tab has to be byte-identical to what it drew before this feature.
    const withFeature = buildPdfHtml(
      buildPdfDocument(form, { isRtl: true, submission: null, isSubmission: false }),
      { t },
    )
    const before = buildPdfHtml(buildPdfDocument(form, { isRtl: true }), { t })

    expect(withFeature).toBe(before)
  })
})

// The notice above the PDF page ("you filled N fields") and the blank-vs-filled
// download prompt both claim to describe the page in front of the author. The
// answer map they are mirrored from is not that page: several classes of field
// are dropped before anything is drawn, so the count has to come from the built
// document rather than from the map.
describe('countAnsweredBlocks', () => {
  const mixedForm = {
    title: 'טופס',
    properties: [
      { id: 'printed', name: 'שם', type: 'text' },
      { id: 'web', name: 'הערה לאתר', type: 'text', pdf_display_mode: 'web_only' },
      { id: 'secret', name: 'מקור', type: 'text', hidden: true },
      { id: 'upload', name: 'קובץ', type: 'files' },
      { id: 'empty_list', name: 'תחומים', type: 'multi_select', multi_select: { options: [{ name: 'א', value: 'א' }] } },
      { id: 'grid', name: 'טבלה', type: 'matrix', rows: ['שורה א'], columns: ['כן', 'לא'] },
    ],
  }

  const countFor = (answers) => countAnsweredBlocks(
    buildPdfDocument(mixedForm, { isRtl: true, submission: { data: answers }, isSubmission: false }),
  )

  it('counts only fields the page actually prints', () => {
    expect(countFor({ printed: 'דנה' })).toBe(1)
  })

  it('ignores answers to fields that never reach the page', () => {
    // web_only is an explicit author opt-out and hidden fields are plumbing the
    // respondent never saw. A notice over a page that renders blank would be a
    // lie.
    expect(countFor({ web: 'לא להדפסה' })).toBe(0)
    expect(countFor({ secret: 'utm' })).toBe(0)
    expect(countFor({ web: 'x', secret: 'y', printed: 'דנה' })).toBe(1)
  })

  // An upload has nothing to draw on a blank form, but once one is captured it
  // is a real part of the record the respondent is emailed back — the count has
  // to follow the page, and the page now prints it.
  it('counts an upload once it carries a file', () => {
    expect(countFor({ upload: [] })).toBe(0)
    expect(countFor({ upload: [{ file_name: 'a.pdf' }] })).toBe(1)
    expect(countFor({ upload: [{ file_name: 'a.jpg' }], printed: 'דנה' })).toBe(2)
  })

  it('ignores values that leave no mark on paper', () => {
    // A checkbox group cleared back to `[]` and a matrix cleared to `{}` are
    // "answers" in the data but print nothing.
    expect(countFor({ empty_list: [] })).toBe(0)
    expect(countFor({ printed: '' })).toBe(0)
    expect(countFor({ empty_list: ['א'] })).toBe(1)
  })

  it('ignores a container whose contents are all empty', () => {
    // Unticking a selected matrix cell writes `{ row: null }` rather than
    // dropping the key, so counting keys would report a fill over a matrix the
    // renderer draws exactly as blank.
    expect(countFor({ grid: {} })).toBe(0)
    expect(countFor({ grid: { 'שורה א': null } })).toBe(0)
    expect(countFor({ grid: { 'שורה א': '' } })).toBe(0)
    expect(countFor({ grid: { 'שורה א': 'כן' } })).toBe(1)
  })

  it('survives a missing or malformed document', () => {
    expect(countAnsweredBlocks(null)).toBe(0)
    expect(countAnsweredBlocks(undefined)).toBe(0)
    expect(countAnsweredBlocks({})).toBe(0)
    expect(countAnsweredBlocks({ pages: [null, undefined] })).toBe(0)
  })
})

// A live fill is a blank form that carries answers, so it sits astride a
// distinction the layout engine draws with `isSubmission`: a *blank* block is
// budgeted for the space someone needs to write into, while a block printing an
// answer is budgeted for the answer it actually prints. Keying that off
// `isSubmission` rather than off the answer meant a long typed answer was
// charged a flat three writing lines and ran off the bottom of the sheet.
describe('live preview fill → layout follows the content, not the provenance', () => {
  const essayForm = {
    title: 'טופס בקשה',
    properties: [
      { id: 'story', name: 'תיאור המקרה', type: 'text', multi_lines: true, required: true },
    ],
  }

  const longAnswer = Array.from({ length: 90 }, (_, i) => `שורה מספר ${i + 1}`).join('\n')

  it('paginates a long typed answer instead of overflowing one page', () => {
    const doc = buildPdfDocument(essayForm, livePreview({ story: longAnswer }))

    expect(doc.pages.length).toBeGreaterThan(1)
  })

  it('budgets a live fill exactly like the submission copy of the same answer', () => {
    const live = buildPdfDocument(essayForm, livePreview({ story: longAnswer }))
    const submitted = buildPdfDocument(essayForm, {
      isRtl: true,
      submission: { data: { story: longAnswer } },
    })

    expect(live.pages.length).toBe(submitted.pages.length)
  })

  it('splits the long answer across pages rather than truncating it', () => {
    const doc = buildPdfDocument(essayForm, livePreview({ story: longAnswer }))
    const printed = flatten(doc)
      .filter(block => block.renderType === 'textarea')
      .map(block => block.answer)
      .join('\n')

    expect(printed).toContain('שורה מספר 1')
    expect(printed).toContain('שורה מספר 90')
  })

  it('still gives an unanswered field its full writing area', () => {
    const blank = buildPdfDocument(essayForm, livePreview({}))
    const other = buildPdfDocument(essayForm, { isRtl: true })

    expect(blank.pages.length).toBe(other.pages.length)
    expect(flatten(blank).find(b => b.renderType === 'textarea')?.answer ?? '').toBe('')
  })
})

// One answer split across N sheets is still one answer. `isSplittableTextarea`
// now fires for live fills, so the paginated document repeats a long textarea
// once per page — and the notice counts what the document contains.
describe('countAnsweredBlocks → a split answer counts once', () => {
  it('does not count a page-split textarea once per page', () => {
    const essayForm = {
      title: 'טופס',
      properties: [{ id: 'story', name: 'סיפור', type: 'text', multi_lines: true }],
    }
    const answer = Array.from({ length: 90 }, (_, i) => `שורה ${i + 1}`).join('\n')
    const doc = buildPdfDocument(essayForm, livePreview({ story: answer }))

    expect(doc.pages.length).toBeGreaterThan(1)
    expect(countAnsweredBlocks(doc)).toBe(1)
  })
})
