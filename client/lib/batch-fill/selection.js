import { readNumber } from './parse.js'

/**
 * Totals of the numeric fields over the selected rows, for the sticky bar:
 * each row's own value, its one-off override, or the shared value when the
 * field is not a column.
 *
 * @param {{ rows: Array<object>, selected: Set<string>, fields: Array<object>, shared: Record<string, any>, overrides: Record<string, Record<string, any>> }} input
 * @returns {Array<{ field: object, sum: number }>}
 */
export function selectionTotals({ rows, selected, fields, shared = {}, overrides = {} }) {
  const numeric = (fields ?? []).filter(field => field.type === 'number')
  const totals = []
  for (const field of numeric) {
    let sum = 0
    let any = false
    for (const row of rows ?? []) {
      if (!selected.has(row.key)) continue
      const own = overrides[row.key]?.[field.id]
      const value = own !== undefined ? own : (row.values?.[field.id] ?? shared[field.id])
      const number = readNumber(value)
      if (number !== null) {
        sum += number
        any = true
      }
    }
    if (any) totals.push({ field, sum: Math.round(sum * 100) / 100 })
  }
  return totals
}

/**
 * The selection after "select the rows shown": everything visible is added,
 * nothing hidden is touched.
 */
export function selectVisible(selected, visibleKeys) {
  const next = new Set(selected)
  for (const key of visibleKeys) next.add(key)
  return next
}

/** How many selected rows the current filter hides, said beside the count. */
export function hiddenSelected(selected, visibleKeys) {
  const visible = new Set(visibleKeys)
  let hidden = 0
  for (const key of selected) if (!visible.has(key)) hidden += 1
  return hidden
}
