/**
 * @fileoverview How the responses surface says a response was made by batch
 * fill (מילוי מרוכז).
 *
 * The API flattens `meta.batch_fill` into each owner-side row under this
 * column id (`App\Services\BatchFill\BatchFillProvenance::COLUMN_ID`): the
 * name of the workspace member who created it, or "batch fill" when that
 * person has since left. Namespaced under `meta.`, like campaign attribution,
 * so it can never collide with a form field id.
 */

export const BATCH_FILL_COLUMN_ID = 'meta.batch_fill'

/**
 * Literal-key accessor: the id contains a dot, and TanStack would read an
 * `accessorKey` with a dot as a nested path.
 */
export function batchFillColumnAccessor(row) {
  return row?.[BATCH_FILL_COLUMN_ID] ?? null
}

/** Who created the response from a list, or null for any other response. */
export function batchFillCreator(row) {
  const value = batchFillColumnAccessor(row)
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/** Whether any of these rows was created by batch fill. */
export function rowsHaveBatchFill(rows) {
  return (rows || []).some(row => batchFillCreator(row) !== null)
}
