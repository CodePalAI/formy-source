import { describe, expect, it } from 'vitest'
import { cloneDeep as lodashCloneDeep } from 'lodash'
import cloneDeep from '~/lib/cloneDeep.js'

function payloadFor(submissionData: Record<string, unknown>) {
  return {
    type: 'form-submitted',
    form: { slug: 'clone-contract', id: 42, redirect_target_url: null },
    submission_data: submissionData,
    completion_time: 12,
  }
}

describe('form-submitted payload clone parity with Lodash', () => {
  it('copies nested answer arrays and objects without mutating the source', () => {
    const answers = {
      name: 'דנה',
      count: 0,
      enabled: false,
      empty: null,
      optional: undefined,
      rows: [{ address: { city: 'חיפה' }, choices: ['One', 'Two'] }],
      emptyObject: {},
      emptyArray: [],
    }
    const payload = payloadFor(answers)
    const copy = cloneDeep(payload)

    expect(copy).toEqual(lodashCloneDeep(payload))
    expect(copy).not.toBe(payload)
    expect(copy.form).not.toBe(payload.form)
    expect(copy.submission_data).not.toBe(answers)
    expect(copy.submission_data.rows).not.toBe(answers.rows)
    expect(copy.submission_data.rows[0]).not.toBe(answers.rows[0])
    expect(copy.submission_data.rows[0].choices).not.toBe(answers.rows[0].choices)

    copy.submission_data.rows[0].address.city = 'תל אביב'
    copy.submission_data.rows[0].choices.push('Three')
    copy.form.slug = 'changed'

    expect(answers.rows).toEqual([{ address: { city: 'חיפה' }, choices: ['One', 'Two'] }])
    expect(payload.form.slug).toBe('clone-contract')
  })

  it('preserves shared references and object/array cycles within the cloned graph', () => {
    const shared: { label: string; self?: unknown } = { label: 'Shared answer' }
    shared.self = shared
    const rows: unknown[] = [shared]
    rows.push(rows)
    const answers = { first: shared, second: shared, rows }
    const payload = payloadFor(answers)
    const copy = cloneDeep(payload)

    expect(copy).toEqual(lodashCloneDeep(payload))
    expect(copy.submission_data.first).not.toBe(shared)
    expect(copy.submission_data.first).toBe(copy.submission_data.second)
    expect(copy.submission_data.first.self).toBe(copy.submission_data.first)
    expect(copy.submission_data.rows).not.toBe(rows)
    expect(copy.submission_data.rows[0]).toBe(copy.submission_data.first)
    expect(copy.submission_data.rows[1]).toBe(copy.submission_data.rows)

    copy.submission_data.first.label = 'Changed copy'
    expect(shared.label).toBe('Shared answer')
    expect(shared.self).toBe(shared)
    expect(rows[1]).toBe(rows)
  })

  it('retains date values while isolating later date mutations', () => {
    const date = new Date('2026-09-15T06:00:00.000Z')
    const payload = payloadFor({ appointment: date, dateOnly: '2026-09-15' })
    const copy = cloneDeep(payload)

    expect(copy).toEqual(lodashCloneDeep(payload))
    expect(copy.submission_data.appointment).toBeInstanceOf(Date)
    expect(copy.submission_data.appointment).not.toBe(date)
    expect(copy.submission_data.appointment.getTime()).toBe(date.getTime())

    copy.submission_data.appointment.setUTCFullYear(2030)
    expect(date.toISOString()).toBe('2026-09-15T06:00:00.000Z')
    expect(copy.submission_data.dateOnly).toBe('2026-09-15')
  })

  it('retains File/Blob bytes and references while cloning upload metadata', async () => {
    const file = new File(['receipt bytes'], 'receipt.txt', { type: 'text/plain', lastModified: 1234 })
    const blob = new Blob(['preview bytes'], { type: 'text/plain' })
    const metadata = { name: file.name, fileKey: 'test-only-receipt', size: file.size, file }
    const payload = payloadFor({ uploads: [metadata], attachment: file, preview: blob })
    const copy = cloneDeep(payload)
    const previousCopy = lodashCloneDeep(payload)

    expect(copy).toEqual(previousCopy)
    expect(copy.submission_data.uploads[0]).not.toBe(metadata)
    expect(copy.submission_data.uploads[0].file).toBe(file)
    expect(copy.submission_data.attachment).toBe(previousCopy.submission_data.attachment)
    expect(copy.submission_data.preview).toBe(blob)
    expect(previousCopy.submission_data.preview).toBe(blob)
    expect(await copy.submission_data.attachment.text()).toBe('receipt bytes')
    expect(await copy.submission_data.preview.text()).toBe('preview bytes')

    copy.submission_data.uploads[0].name = 'renamed.txt'
    expect(metadata.name).toBe('receipt.txt')
    expect(file.name).toBe('receipt.txt')
    expect(file.lastModified).toBe(1234)
  })
})
