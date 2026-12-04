import { describe, expect, it } from 'vitest'
import { hasSubmissionValue, submissionFields, submissionPreviewColumns, submissionTitle } from '../../lib/forms/submissionPresentation'

describe('submission presentation', () => {
  it('keeps every answer field, including removed fields, without layout blocks or duplicate ids', () => {
    const form = {
      properties: [
        { id: 'name', name: 'שם מלא', type: 'text' },
        { id: 'page', name: 'Page two', type: 'nf-page-break' },
        { id: 'choice', name: 'Choice', type: 'matrix', columns: [{ id: 'yes' }] },
      ],
      removed_properties: [{ id: 'old', name: 'Old', type: 'number' }, { id: 'name', type: 'text' }],
    }
    const columns = submissionFields(form)
    expect(columns.map(column => column.id)).toEqual(['name', 'choice', 'old'])
    expect(columns[1]).toMatchObject({ header: 'Choice', matrix_columns: [{ id: 'yes' }] })
    expect(columns[1]).not.toHaveProperty('columns')
    expect(columns[2].isRemoved).toBe(true)
    expect(form.properties[2].columns).toEqual([{ id: 'yes' }])
  })

  it('supports object-shaped field definitions and excluding removed fields', () => {
    expect(submissionFields({
      properties: { a: { id: 'a', type: 'text' } },
      removed_properties: [{ id: 'b', type: 'text' }],
    }, { includeRemoved: false }).map(column => column.id)).toEqual(['a'])
  })

  it('ignores malformed definitions rather than breaking the entire response list', () => {
    expect(submissionFields({
      properties: [null, {}, { id: 'number-type', type: 7 }, { id: 'array-type', type: [] }, { id: 'valid', type: 'text' }],
    }).map(column => column.id)).toEqual(['valid'])
  })

  it('limits the preview without removing fields from the full record', () => {
    const fields = Array.from({ length: 40 }, (_, index) => ({ id: `field-${index}`, type: 'text' }))
    const columns = [{ id: 'created_at' }, { id: 'meta.attribution.utm_source' }, { id: 'old', isRemoved: true }, ...fields]
    expect(submissionPreviewColumns(columns).map(column => column.id)).toEqual(['field-0', 'field-1', 'field-2'])
    expect(fields).toHaveLength(40)
  })

  it('distinguishes unanswered values from zero and unchecked answers', () => {
    for (const value of [null, undefined, '', [], {}]) expect(hasSubmissionValue(value)).toBe(false)
    for (const value of [0, false, '0', ['yes'], { option: false }]) expect(hasSubmissionValue(value)).toBe(true)
  })

  it('never renders an array or file object as an identifying label', () => {
    const column = { id: 'answer' }
    expect(submissionTitle({ answer: { file_name: 'a.pdf' } }, column, 'Submission #7')).toBe('Submission #7')
    expect(submissionTitle({ answer: ['a'] }, column, 'Submission #7')).toBe('Submission #7')
    expect(submissionTitle({ answer: 'נועה כהן' }, column, 'Submission #7')).toBe('נועה כהן')
    expect(submissionTitle({ answer: 0 }, column, 'Submission #7')).toBe('0')
  })
})
