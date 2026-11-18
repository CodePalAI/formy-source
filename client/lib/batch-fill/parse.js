import { detectDelimiter, mapHeadings, splitRow } from '../bulk-send/recipients.js'

/**
 * Turning a pasted block or a CSV file into rows for a batch fill list.
 *
 * Built on bulk send's table reading (`splitRow`, `mapHeadings`) rather than a
 * second parser: the two read the same spreadsheets from the same people. What
 * is added here is what a list of answers needs and a list of addresses did
 * not: the separator is detected, so "1,450" pasted from Excel stays one
 * amount, and every column maps to one of the form's fields, the email
 * question included.
 */

/**
 * The block as a table of cells. Blank lines are dropped; a cell keeps its
 * position even when it is empty, so a missing value never shifts the rest of
 * the row onto the wrong field.
 *
 * @param {string} text
 * @returns {{ delimiter: string|null, rows: string[][] }}
 */
export function parseTable(text) {
  const lines = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
  const delimiter = detectDelimiter(lines)

  return {
    delimiter,
    rows: lines.map((line) => trimTrailingEmpty(splitRow(line, delimiter))),
  }
}

function trimTrailingEmpty(cells) {
  const out = [...cells]
  while (out.length > 1 && out[out.length - 1] === '') out.pop()
  return out
}

/**
 * Whether the first row names columns rather than holding a row of data:
 * at least half its cells are the titles (or ids) of the form's fields.
 *
 * @param {string[]} cells
 * @param {Array<object>} fields
 */
export function looksLikeHeader(cells, fields) {
  const filled = (cells ?? []).filter((cell) => String(cell).trim() !== '')
  if (filled.length === 0) return false
  const matched = mapHeadings(cells, fields, { reserved: [] }).filter((entry) => entry.field).length

  return matched > 0 && matched * 2 >= filled.length
}

/**
 * Which field each column of the block fills.
 *
 * With a header, by its headings. Without one, the block is read in the order
 * the list shows its columns, which is the order a person copying their own
 * roster back in will have; a block wider than the list leaves the extra
 * columns unmapped for the owner to assign.
 *
 * @param {{ rows: string[][], fields: Array<object>, columns: string[], hasHeader: boolean }} input
 * @returns {Array<string|null>} field id per source column
 */
export function guessMapping({ rows, fields, columns = [], hasHeader }) {
  const width = Math.max(0, ...(rows ?? []).map((row) => row.length))

  if (hasHeader) {
    const mapping = mapHeadings(rows[0] ?? [], fields, { reserved: [] }).map((entry) => entry.field?.id ?? null)
    return dedupe(padTo(mapping, width))
  }

  const order = columns.length > 0
    ? columns
    : (fields ?? []).map((field) => field.id)

  return dedupe(Array.from({ length: width }, (_, index) => order[index] ?? null))
}

function padTo(list, width) {
  const out = [...list]
  while (out.length < width) out.push(null)
  return out
}

/** Only the first column mapped to a field fills it. */
function dedupe(mapping) {
  const seen = new Set()
  return mapping.map((id) => {
    if (!id || seen.has(id)) return null
    seen.add(id)
    return id
  })
}

/**
 * Rows whose number of cells differs from the widest row's, after trailing
 * empties. Named so the owner can look at them: a row that lost a cell has
 * every value after it under the wrong column.
 *
 * @param {string[][]} rows
 * @returns {number[]} indexes into `rows`
 */
export function raggedRows(rows) {
  const widths = (rows ?? []).map((row) => row.length)
  const width = Math.max(0, ...widths)
  return widths.flatMap((rowWidth, index) => (rowWidth !== width && rowWidth > 1 ? [index] : []))
}

/**
 * A number the way people write money: "1,450", "₪350", "350 ש״ח". The comma
 * is only ever a thousands separator, as it is in Israel. Mirrors the server's
 * reading (PrefillLinkValue::plainNumber), which is the one that counts; this
 * one only feeds totals on screen.
 *
 * @returns {number|null}
 */
export function readNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  let text = value.replace(/(₪|\$|€|ש["״׳']?ח|שקלים|שקל|nis|ils)/giu, '')
  text = text.replace(/[\s\u00A0]+/gu, '')
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null
}

/**
 * A CSV of the list's columns, headed with the fields' own titles, for the
 * owner to fill in elsewhere and bring back. With rows, it is the list itself.
 *
 * @param {Array<object>} fields in column order
 * @param {Array<object>} rows each { values }
 */
export function listToCsv(fields, rows = []) {
  const header = fields.map((field) => csvCell(field.name || field.id))
  const body = rows.map((row) => fields.map((field) => csvCell(cellText(row.values?.[field.id]))).join(','))
  return `\uFEFF${[header.join(','), ...body].join('\r\n')}\r\n`
}

function cellText(value) {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? 'כן' : 'לא'
  return String(value)
}

function csvCell(value) {
  const text = String(value ?? '')
  // A leading =, +, - or @ is run as a formula when the file is opened; a
  // name typed into a roster must never become one.
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}
