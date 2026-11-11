import { describe, expect, it } from 'vitest'
import { BATCH_FILL_COLUMN_ID, batchFillColumnAccessor, batchFillCreator, rowsHaveBatchFill } from '~/lib/forms/batchFillProvenance'
import { buildExportPayload, exportFields } from '~/lib/forms/submissionExport'

/**
 * A response made by batch fill says so wherever responses are read: the
 * table column, the response panel, and an export that includes the column.
 * The API flattens it into the row under `meta.batch_fill`.
 */

const form = {
  id: 7,
  properties: [{ id: 'payer', name: 'התקבל מאת', type: 'text' }],
}

describe('batch fill provenance on responses', () => {
  it('reads who created a response from the flattened column, and nothing from other rows', () => {
    const row = { id: 1, payer: 'משה כהן', [BATCH_FILL_COLUMN_ID]: 'תומר גל' }

    expect(batchFillColumnAccessor(row)).toBe('תומר גל')
    expect(batchFillCreator(row)).toBe('תומר גל')
    expect(batchFillCreator({ id: 2, payer: 'רינה' })).toBeNull()
    expect(batchFillCreator({ id: 3, [BATCH_FILL_COLUMN_ID]: '  ' })).toBeNull()
    expect(rowsHaveBatchFill([{ id: 2 }, row])).toBe(true)
    expect(rowsHaveBatchFill([{ id: 2 }])).toBe(false)
  })

  it('offers the column in exports only when the table does, as part of all fields', () => {
    expect(exportFields(form, {}).map(field => field.id)).not.toContain(BATCH_FILL_COLUMN_ID)

    const fields = exportFields(form, { payer: true, [BATCH_FILL_COLUMN_ID]: false })
    expect(fields.find(field => field.id === BATCH_FILL_COLUMN_ID)).toEqual({
      id: BATCH_FILL_COLUMN_ID,
      labelKey: 'forms.submissions.columns.batch_fill',
      default: true,
    })

    const context = {
      form,
      submission: null,
      selectedIds: [],
      columns: { payer: true, [BATCH_FILL_COLUMN_ID]: false },
      totalCount: 3,
      filteredCount: 3,
      search: '',
      status: 'all',
    }
    expect(buildExportPayload(context, { scope: 'all', format: 'xlsx' }).columns[BATCH_FILL_COLUMN_ID]).toBe(true)
    expect(buildExportPayload(context, { scope: 'all', format: 'xlsx', columnMode: 'visible' }).columns[BATCH_FILL_COLUMN_ID]).toBe(false)
  })
})
