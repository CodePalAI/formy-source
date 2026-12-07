/**
 * Rows pasted from Excel arrive as tab-separated text. The bulk parser takes
 * a sheet file, so a paste is turned into a CSV file (UTF-8 with a BOM, so
 * Hebrew survives) and goes through exactly the same path as an upload.
 *
 * Excel quotes a cell that holds a tab, a newline or a quote, and doubles the
 * quotes inside it; both are honoured.
 */

export function parseTsv(text) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n')
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  let i = 0
  while (i < source.length) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"'
        i += 2
        continue
      }
      if (char === '"') {
        quoted = false
        i++
        continue
      }
      cell += char
      i++
      continue
    }
    if (char === '"' && cell === '') {
      quoted = true
      i++
      continue
    }
    if (char === '\t') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
    i++
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''))
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function rowsToCsv(rows) {
  return rows.map((cells) => cells.map(csvCell).join(',')).join('\n')
}

/** A pasted block as a CSV File for `cases.bulkParse`, or null when nothing usable was pasted. */
export function pasteToCsvFile(text, name = 'paste.csv') {
  const rows = parseTsv(text)
  if (!rows.length) return null
  return new File([`\uFEFF${rowsToCsv(rows)}`], name, { type: 'text/csv' })
}
