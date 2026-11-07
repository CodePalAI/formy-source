// Live editor PDF preview — renders the same document model as the export
// pipeline, so the branding (logo / cover) and rich-text field help must
// actually reach the DOM, not just the exported HTML string.

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

import PdfDocumentRenderer from '../../components/open/forms/components/form-components/PdfDocumentRenderer.vue'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { formatPdfTimestamp } from '../../lib/forms/pdf/timestamps.js'
import aiRichText from '../fixtures/ai-rich-text.json'

// `useI18n` is auto-imported in the app but the i18n module is disabled in the
// test environment, so stub it the way the other nuxt component specs do.
const i18nStub = () => ({ locale: { __v_isRef: true, value: 'en' }, t: (key: string) => key })

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

const mountRenderer = (document) => mount(PdfDocumentRenderer, {
  props: { document },
})

describe('PdfDocumentRenderer', () => {
  it('preserves the AI table in printable text blocks and field help', () => {
    const wrapper = mountRenderer(buildPdfDocument({
      title: 'הצעת מחיר',
      language: 'he',
      properties: [
        { id: 'quote', type: 'nf-text', name: 'פירוט', content: aiRichText.html },
        { id: 'name', type: 'text', name: 'שם', help: aiRichText.html },
      ],
    }))

    for (const selector of ['.pdf-block__static', '.pdf-block__help']) {
      const rows = wrapper.find(selector).findAll('tr').map(row =>
        row.findAll('th, td').map(cell => cell.text()),
      )
      expect(rows).toEqual(aiRichText.rows)
    }
    wrapper.unmount()
  })

  it('renders the form logo and cover above the title', () => {
    const wrapper = mountRenderer(buildPdfDocument({
      title: 'Service report',
      slug: 'gilip6',
      logo_picture: 'https://cdn.formy.test/logo.png',
      cover_picture: 'https://cdn.formy.test/cover.jpg',
      properties: [],
    }))

    const logo = wrapper.find('.pdf-page__logo')
    const cover = wrapper.find('.pdf-page__cover')
    expect(logo.exists()).toBe(true)
    expect(logo.attributes('src')).toBe('https://cdn.formy.test/logo.png')
    expect(cover.exists()).toBe(true)
    expect(cover.attributes('src')).toBe('https://cdn.formy.test/cover.jpg')
    expect(wrapper.find('.pdf-page__brand').exists()).toBe(true)
  })

  it('omits the branding wrapper when the form has no logo or cover', () => {
    const wrapper = mountRenderer(buildPdfDocument({ title: 'Plain', properties: [] }))
    expect(wrapper.find('.pdf-page__brand').exists()).toBe(false)
  })

  it('renders rich-text field help as markup instead of literal tags', () => {
    const wrapper = mountRenderer(buildPdfDocument({
      title: 'Service report',
      properties: [{
        id: 'reason',
        type: 'text',
        name: 'Reason',
        help: '<p>Explain <strong>why</strong>.</p>',
      }],
    }))

    const help = wrapper.find('.pdf-block__help')
    expect(help.exists()).toBe(true)
    expect(help.find('strong').text()).toBe('why')
    expect(help.text()).not.toContain('<p>')
  })

  it('keeps web-hidden plumbing fields off the printed page', () => {
    const wrapper = mountRenderer(buildPdfDocument({
      properties: [
        { id: 'visible', type: 'text', name: 'Visible field' },
        { id: 'utm', type: 'text', name: 'Campaign', hidden: true },
      ],
    }))

    expect(wrapper.text()).toContain('Visible field')
    expect(wrapper.text()).not.toContain('Campaign')
  })
})

// Bidirectional text: the live preview must isolate the same runs the export
// pipeline does, otherwise the editor shows a different document than the PDF.
describe('PdfDocumentRenderer bidirectional text', () => {
  const hebrewForm = (properties) => buildPdfDocument({
    title: 'טופס בדיקה',
    language: 'he',
    properties,
  })

  it.each([false, true])('isolates the zoned submission timestamp at the render boundary (RTL: %s)', isRtl => {
    const createdAt = '2024-01-15T10:00:00Z'
    const wrapper = mountRenderer(buildPdfDocument(
      { title: 'Submission', properties: [] },
      { isRtl, submission: { id: 1, created_at: createdAt, data: {} } },
    ))
    const stamp = wrapper.get('.pdf-page__meta-submitted')
    expect(stamp.element.tagName).toBe('SPAN')
    expect(stamp.attributes('dir')).toBe('auto')
    expect(stamp.text()).toBe(formatPdfTimestamp(createdAt, isRtl))
    expect(stamp.text()).not.toMatch(/[\u2066-\u2069]/)
    wrapper.unmount()
  })

  it('isolates field labels so mixed-direction text keeps its punctuation', () => {
    const wrapper = mountRenderer(hebrewForm([
      { id: 'a', type: 'text', name: 'Model no. (v2)' },
    ]))
    const label = wrapper.find('.pdf-block__label span[dir="auto"]')
    expect(label.exists()).toBe(true)
    expect(label.text()).toBe('Model no. (v2)')
  })

  it('isolates matrix headers with an inner span, never on the <th>', () => {
    const wrapper = mountRenderer(hebrewForm([
      { id: 'm', type: 'matrix', name: 'מטריצה', rows: ['Row A (1)'], columns: ['Yes!'] },
    ]))
    const th = wrapper.find('.pdf-block__matrix th[scope="row"]')
    expect(th.exists()).toBe(true)
    expect(th.attributes('dir')).toBeUndefined()
    expect(th.find('span[dir="auto"]').text()).toBe('Row A (1)')
  })

  it('does not force LTR on the signature date label', () => {
    const wrapper = mountRenderer(hebrewForm([
      { id: 's', type: 'signature', name: 'חתימה' },
    ]))
    const caption = wrapper.find('.pdf-block__signature-caption-date')
    expect(caption.exists()).toBe(true)
    // Only the printed skeleton is LTR; the localized label is not.
    expect(caption.find('span[dir="ltr"]').text()).toBe('____ / ____ / ________')
    expect(caption.attributes('dir')).toBeUndefined()
  })

  // Formy has no `textarea` field type: a multi-line input is `type: 'text'`
  // with `multi_lines: true`. Rendered as an inline `label ______` row, a
  // newline in the answer grew the answer box and pulled the writing rule off
  // its label — the ragged rows this whole layout pass exists to remove.
  it('stacks a multi-line field instead of running it along an inline rule', () => {
    const wrapper = mountRenderer(hebrewForm([
      { id: 'r', type: 'text', name: 'סיבת הקריאה', multi_lines: true },
    ]))

    const block = wrapper.find('.pdf-block')
    expect(block.classes()).toContain('pdf-block--span-12')
    expect(block.find('.pdf-block__label--stacked').exists()).toBe(true)
    expect(block.find('.pdf-block__row').exists()).toBe(false)
    // A blank printable form gets writing lines under the label.
    expect(block.findAll('.pdf-block__lines .pdf-block__line')).toHaveLength(3)
  })

  it('resolves direction per line of a multi-line answer', () => {
    const wrapper = mountRenderer(buildPdfDocument({
      title: 'טופס',
      language: 'he',
      properties: [{ id: 'r', type: 'text', name: 'סיכום', multi_lines: true }],
    }, { isRtl: true, submission: { id: 1, data: { r: 'שורה ראשונה\nsecond line\nשורה שלישית' } } }))

    const lines = wrapper.findAll('.pdf-block__answer-line')
    expect(lines).toHaveLength(3)
    expect(lines.map(l => l.text())).toEqual(['שורה ראשונה', 'second line', 'שורה שלישית'])
    lines.forEach(line => expect(line.attributes('dir')).toBe('auto'))
  })

  it('keeps a single-line answer in one isolating span', () => {
    const wrapper = mountRenderer(buildPdfDocument({
      title: 'טופס',
      language: 'he',
      properties: [{ id: 'n', type: 'text', name: 'שם' }],
    }, { isRtl: true, submission: { id: 1, data: { n: 'ישראל ישראלי' } } }))

    expect(wrapper.find('.pdf-block__answer-line').exists()).toBe(false)
    expect(wrapper.find('.pdf-block__line--filled span[dir="auto"]').text()).toBe('ישראל ישראלי')
  })

  it('packs plain inline fields two to a grid row', () => {
    const wrapper = mountRenderer(hebrewForm([
      { id: 'a', type: 'text', name: 'שם' },
      { id: 'b', type: 'text', name: 'טלפון' },
      { id: 'c', type: 'text', name: 'תפקיד' },
    ]))

    const blocks = wrapper.findAll('.pdf-block')
    expect(blocks).toHaveLength(3)
    blocks.forEach(block => expect(block.classes()).toContain('pdf-block--span-6'))
  })

  // In editable mode the selectable `.pdf-block-track` wrapper — not the inner
  // `.pdf-block` — is the grid item, so the span has to move onto the track or
  // the editor preview paginates differently from the export.
  it('moves the grid span onto the track when the preview is editable', () => {
    const wrapper = mount(PdfDocumentRenderer, {
      props: {
        editable: true,
        document: hebrewForm([
          { id: 'a', type: 'text', name: 'שם' },
          { id: 'b', type: 'text', name: 'סיכום', multi_lines: true },
        ]),
      },
    })

    const tracks = wrapper.findAll('.pdf-block-track')
    expect(tracks[0].classes()).toContain('pdf-block-track--span-6')
    expect(tracks[1].classes()).toContain('pdf-block-track--span-12')
    // The inner block must not also carry a span, or the two would fight.
    wrapper.findAll('.pdf-block').forEach((block) => {
      expect(block.classes().some(c => c.startsWith('pdf-block--span-'))).toBe(false)
    })
  })

  it('gives a label too wide for its cell its own line above the rule', () => {
    const wrapper = mountRenderer(hebrewForm([
      {
        id: 'w',
        type: 'text',
        name: 'תיאור העבודה, חומרים, ציוד וכלים שנעשה בהם שימוש',
        pdf_width: '1/2',
      },
    ]))

    const label = wrapper.find('.pdf-block__label')
    expect(label.classes()).toContain('pdf-block__label--wrap')
  })
})

// The builder's live fill: values typed into the אינטרנט preview are drawn onto
// the PDF page beside it. The page must stay a blank printable form everywhere
// the author hasn't typed — this is the on-screen half of that contract (the
// export pipeline's half lives in test/unit/pdf-live-preview-fill.test.ts).
describe('PdfDocumentRenderer live preview fill', () => {
  const filledForm = (answers) => buildPdfDocument({
    title: 'טופס בקשה',
    language: 'he',
    properties: [
      { id: 'name', type: 'text', name: 'שם מלא', required: true },
      { id: 'city', type: 'text', name: 'עיר', required: true },
      { id: 'when', type: 'date', name: 'תאריך' },
      {
        id: 'topic',
        type: 'select',
        name: 'נושא',
        select: { options: [{ name: 'דיור', value: 'דיור' }, { name: 'תחבורה', value: 'תחבורה' }] },
      },
    ],
  }, { isRtl: true, submission: { data: answers }, isSubmission: false })

  it('draws a Hebrew answer on its writing line, direction left to the UA', () => {
    const wrapper = mountRenderer(filledForm({ name: 'ישראל ישראלי' }))
    const line = wrapper.findAll('.pdf-block__line').at(0)

    expect(line.classes()).toContain('pdf-block__line--filled')
    // `dir="auto"` is what keeps "ישראל 42" from reordering inside the RTL page.
    expect(line.find('span[dir="auto"]').text()).toBe('ישראל ישראלי')
  })

  it('leaves untouched fields fillable instead of marking them unanswered', () => {
    const wrapper = mountRenderer(filledForm({ name: 'ישראל ישראלי' }))

    expect(wrapper.find('.pdf-block__empty').exists()).toBe(false)
    // The empty second line is still a line to write on.
    const city = wrapper.findAll('.pdf-block__line').at(1)
    expect(city.classes()).not.toContain('pdf-block__line--filled')
    expect(city.text()).toBe('')
    // ...and the date keeps its D/M/Y boxes.
    expect(wrapper.findAll('.pdf-block__date-cell')).toHaveLength(3)
  })

  it('keeps the required markers and the blank-form chrome', () => {
    const wrapper = mountRenderer(filledForm({ name: 'ישראל ישראלי' }))

    expect(wrapper.findAll('.pdf-block__required')).toHaveLength(2)
    expect(wrapper.find('.pdf-page__meta-badge').exists()).toBe(false)
  })

  it('ticks the chosen option and leaves the others blank', () => {
    const wrapper = mountRenderer(filledForm({ topic: 'תחבורה' }))
    const marks = wrapper.findAll('.pdf-block__choice-mark')

    expect(marks).toHaveLength(2)
    expect(marks[0].classes()).not.toContain('pdf-block__choice-mark--checked')
    expect(marks[1].classes()).toContain('pdf-block__choice-mark--checked')
  })
})
