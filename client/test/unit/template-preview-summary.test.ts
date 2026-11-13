import { describe, expect, it } from 'vitest'
import { COMPACT_PREVIEW_MIN_FIELDS, templatePreviewSummary } from '../../lib/templates/preview-summary'

const fields = (count: number, type = 'text') => Array.from({ length: count }, (_, index) => ({ id: `f${index}`, type }))

describe('template preview summary', () => {
  it('clips a long classic form and counts only visible questions', () => {
    const summary = templatePreviewSummary({
      properties: [
        { type: 'nf-text' },
        ...fields(COMPACT_PREVIEW_MIN_FIELDS + 1),
        { type: 'text', hidden: true },
        { type: 'nf-divider' },
        { type: 'signature' },
      ],
    })
    expect(summary).toEqual({ fieldCount: COMPACT_PREVIEW_MIN_FIELDS + 2, firstPageFieldCount: COMPACT_PREVIEW_MIN_FIELDS + 2, collapsible: true })
  })

  it('shows a short form whole', () => {
    expect(templatePreviewSummary({ properties: fields(COMPACT_PREVIEW_MIN_FIELDS) }).collapsible).toBe(false)
  })

  it('judges a multi-page form by the page the visitor actually sees first', () => {
    const summary = templatePreviewSummary({
      properties: [...fields(3), { type: 'nf-page-break' }, ...fields(40)],
    })
    expect(summary).toEqual({ fieldCount: 43, firstPageFieldCount: 3, collapsible: false })
  })

  it('leaves a focused form in its own one-question frame', () => {
    expect(templatePreviewSummary({ presentation_style: 'focused', properties: fields(30) }).collapsible).toBe(false)
  })

  it.each([null, undefined, {}, { properties: 'broken' }])('tolerates a missing structure: %s', (form) => {
    expect(templatePreviewSummary(form as never)).toEqual({ fieldCount: 0, firstPageFieldCount: 0, collapsible: false })
  })
})
