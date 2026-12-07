import { generateUUID } from '../utils.js'

export function renameSelectOption(options, index, name) {
  return options.map((option, optionIndex) => optionIndex === index
    ? { ...option, name }
    : option)
}

export function appendSelectOption(options, labelPrefix, idFactory = generateUUID) {
  const existingNames = new Set(options.map(option => option.name))
  let counter = options.length + 1
  let name = `${labelPrefix} ${counter}`
  while (existingNames.has(name)) {
    counter++
    name = `${labelPrefix} ${counter}`
  }

  return [...options, { id: idFactory(), name, image: null }]
}
/**
 * Rows of cells from text copied out of Excel or Google Sheets: cells split on
 * tabs, rows on any line ending. A cell holding a line break arrives wrapped
 * in double quotes with its own quotes doubled, so a quoted cell is read whole
 * rather than torn into two rows.
 */
function readTabSeparatedRows(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  let atCellStart = true

  const endCell = () => {
    row.push(cell)
    cell = ''
    atCellStart = true
  }
  const endRow = () => {
    endCell()
    rows.push(row)
    row = []
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
      continue
    }
    if (atCellStart && char === '"') {
      quoted = true
      atCellStart = false
      continue
    }
    atCellStart = false
    if (char === '\t') endCell()
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else cell += char
  }
  if (cell !== '' || row.length > 0) endRow()

  return rows
}

function cleanCell(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * A table pasted into the one-option-per-line box, flattened to one column.
 *
 * A customer pasted his client list straight out of Excel (name, phone,
 * address) and got one option per row with the phone and the address glued to
 * the name by invisible tabs. Respondents then had to pick "Dana Levi 050...
 * Herzl 3" from the dropdown, and the answers were stored that way too.
 *
 * Returns null for text with no tab, which is an ordinary list. Otherwise the
 * rows that have several cells keep only `column` (by default the first column
 * that has anything in it), lines that were already a single option stay as
 * they are, and a name that repeats is kept once: a client list usually lists
 * a client once per job.
 */
export function flattenPastedTable(text, column = null) {
  const source = String(text ?? '')
  if (!source.includes('\t')) return null

  let rows = readTabSeparatedRows(source)
  // An opening quote that never closed swallows every tab after it. Excel
  // never produces that, so the text was not quoted the way Excel quotes and
  // is read line by line instead.
  if (rows.some(cells => cells.some(cell => cell.includes('\t')))) {
    rows = source.split(/\r\n|\r|\n/).map(line => line.split('\t'))
  }
  rows = rows
    .map(cells => cells.map(cleanCell))
    .filter(cells => cells.some(cell => cell !== ''))

  const tableRows = rows.filter(cells => cells.length > 1)
  if (tableRows.length === 0) return null

  const columns = Math.max(...tableRows.map(cells => cells.length))
  const samples = Array.from({ length: columns }, (_, index) => (
    tableRows.find(cells => cells[index])?.[index] ?? ''
  ))
  const firstFilled = Math.max(samples.findIndex(sample => sample !== ''), 0)
  const chosen = Number.isInteger(column) && column >= 0 && column < columns ? column : firstFilled

  const names = []
  const seen = new Set()
  let duplicatesRemoved = 0
  let emptySkipped = 0
  for (const cells of rows) {
    const name = cells.length > 1 ? cells[chosen] ?? '' : cells[0]
    if (name === '') {
      emptySkipped++
      continue
    }
    if (seen.has(name)) {
      duplicatesRemoved++
      continue
    }
    seen.add(name)
    names.push(name)
  }

  return {
    text: names.join('\n'),
    column: chosen,
    columns,
    samples,
    rows: tableRows.length,
    duplicatesRemoved,
    emptySkipped,
  }
}

function isPlaceholderOption(option, labelPrefix) {
  if (!option || option.image || option.conditions || (option.score !== undefined && option.score !== null)) return false
  const name = String(option.name ?? '').trim()
  return name === '' || new RegExp(`^${labelPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`).test(name)
}

/**
 * A list pasted into one row of the option list (the editor with a row per
 * option) becomes one option per line, added right after that row.
 *
 * A single-line box drops the line breaks of a pasted column, so a client list
 * pasted there used to arrive as one option holding every name. Returns null
 * for a paste that is one plain line, which the box handles as usual.
 *
 * The starter options a new field comes with ("אפשרות 1", "אפשרות 2", with no
 * image, score or condition) make way for the list, so the author does not
 * have to delete them afterwards, and so does an empty row the list was
 * pasted into. Every other option, the row pasted into included, keeps its id
 * and with it its image, score and conditions. A pasted name already on the
 * list is not added again.
 */
export function pasteSelectOptions(options, index, text, {
  labelPrefix = 'אפשרות',
  column = null,
  idFactory = generateUUID,
} = {}) {
  const source = String(text ?? '')
  const table = flattenPastedTable(source, column)
  const lines = (table ? table.text : source)
    .split(/\r\n|\r|\n/)
    .map(cleanCell)
    .filter(line => line !== '')
  if (!table && lines.length < 2) return null

  const list = Array.isArray(options) ? options : []
  const target = Number.isInteger(index) && index >= 0 && index < list.length ? index : list.length
  const kept = list
    .map((option, position) => ({ option, position }))
    .filter(({ option }) => !isPlaceholderOption(option, labelPrefix))
  const existing = new Set(kept.map(({ option }) => String(option.name ?? '').trim()))

  const added = []
  let duplicatesRemoved = table ? table.duplicatesRemoved : 0
  for (const name of lines) {
    if (existing.has(name)) {
      duplicatesRemoved++
      continue
    }
    existing.add(name)
    added.push({ id: idFactory(), name, image: null })
  }

  const before = kept.filter(({ position }) => position <= target).map(({ option }) => option)
  const after = kept.filter(({ position }) => position > target).map(({ option }) => option)

  return {
    options: [...before, ...added, ...after],
    added: added.length,
    removedPlaceholders: list.length - kept.length,
    duplicatesRemoved,
    column: table?.column ?? 0,
    columns: table?.columns ?? 1,
    samples: table?.samples ?? [],
  }
}

/**
 * Turn the one-option-per-line textarea into option records.
 *
 * Authors build these lists by pasting a column out of Sheets or Excel, which
 * arrives with CRLF endings and often a stray blank line. Splitting on "\n"
 * alone left an invisible carriage return on every name, so a logic condition
 * written against the option no longer matched it, and a blank line became an
 * option with no name that the API rejects on save.
 *
 * Every keystroke in that textarea rebuilds the whole list, so `previousOptions`
 * carries per-option state across by label — the score, any conditions, and the
 * image. Without it, fixing one typo in a scored question resets the entire
 * points table, and fixing one in a cascading question silently removes every
 * condition on the field.
 */
export function parseSelectOptionLines(text, previousOptions = []) {
  const previousByName = new Map(
    (Array.isArray(previousOptions) ? previousOptions : [])
      .filter(option => option && typeof option.name === 'string')
      .map(option => [option.name, option]),
  )

  return String(text ?? '')
    .split(/\r\n|\r|\n/)
    .map(line => line.trim())
    .filter(line => line !== '')
    .map(name => {
      const previous = previousByName.get(name)

      if (!previous) return { name, id: name }

      // Everything the textarea cannot express but the option still owns.
      // Rebuilding from the text alone wiped an option's conditions and its
      // image on the first keystroke of an unrelated typo fix — silently, with
      // no undo, changing what respondents are offered.
      const carried = { name, id: name }

      for (const key of ['score', 'conditions', 'image']) {
        if (key in previous) carried[key] = previous[key]
      }

      return carried
    })
}
