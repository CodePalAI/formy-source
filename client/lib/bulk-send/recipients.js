/**
 * Turning whatever the user has into a recipient list.
 *
 * The list for a bulk send is almost never one tidy source. It is a group,
 * plus a few people picked by hand, plus a column someone pasted out of a
 * spreadsheet — and the spreadsheet has a header row, trailing commas, a
 * "Name <address>" column, and two people who are also in the group.
 *
 * All of that is resolved here, before anything is sent, so the review step
 * can show exactly who is about to receive the document and exactly what was
 * dropped on the way. Nothing in this file talks to the network or to Vue: it
 * is the part of bulk send that has to be provably right.
 */

// Deliberately permissive, and deliberately not RFC 5322. The server validates
// for real; this exists to catch the mistakes a person actually makes —
// a missing @, a trailing comma, "name only" pasted into an address column —
// early enough to fix them while the list is still on screen.
const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/

export function isValidEmail(value) {
  return EMAIL_PATTERN.test(String(value ?? '').trim())
}

export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase()
}

/**
 * One line of pasted or uploaded text into a recipient.
 *
 * Handles the shapes that turn up in practice:
 *   dana@co.il
 *   Dana Levi <dana@co.il>
 *   dana@co.il, Dana Levi, 052-1234567
 *   dana@co.il; Dana Levi
 *   "Levi, Dana",dana@co.il
 *
 * The address is located by looking for the field that contains an `@` rather
 * than by column position, because column order is whatever the source system
 * happened to export.
 */
export function parseRecipientLine(line) {
  const raw = String(line ?? '').trim()

  if (raw === '') return null

  // "Dana Levi <dana@co.il>" — the angle-bracket form every mail client
  // produces when you copy a row out of it.
  const angled = raw.match(/^(.*?)<([^>]+)>\s*$/)

  if (angled) {
    return {
      email: normalizeEmail(angled[2]),
      // Trimmed before the quotes are stripped: a display name is routinely
      // followed by a space before the bracket, and stripping first leaves the
      // closing quote stranded in the middle of the name.
      name: stripQuotes(angled[1].trim()).trim() || null,
      phone: null,
    }
  }

  const fields = splitFields(raw)
  const emailIndex = fields.findIndex((field) => field.includes('@'))

  if (emailIndex === -1) {
    // No address anywhere on the line. Kept rather than dropped so the review
    // step can show the row and say why it cannot be used — a silently
    // shorter list is the failure mode this whole screen exists to prevent.
    return { email: normalizeEmail(fields[0] ?? raw), name: null, phone: null }
  }

  const rest = fields.filter((_, index) => index !== emailIndex)

  return {
    email: normalizeEmail(fields[emailIndex]),
    // A phone is anything left that is mostly digits; a name is anything left
    // that is not.
    name: rest.find((field) => field && !looksLikePhone(field))?.trim() || null,
    phone: rest.find((field) => looksLikePhone(field))?.trim() || null,
  }
}

/**
 * A pasted block or an uploaded CSV into recipients.
 *
 * A header row is detected and dropped rather than sent to somebody called
 * "email". Everything else is returned in source order, including rows that
 * cannot be used, so the review step can account for every line the user
 * handed over.
 *
 * @returns {Array<{email: string, name: string|null, phone: string|null}>}
 */
export function parseRecipientText(text) {
  return numberRecipientText(text).map(({ row: _row, ...recipient }) => recipient)
}

/**
 * `parseRecipientText`, with each recipient's line number.
 *
 * The number is the row a spreadsheet shows for the line (the first line is
 * row 1), so a problem found later can be pointed at in the file the sender
 * still has open. People pasted on one line share its number.
 *
 * @returns {Array<{email: string, name: string|null, phone: string|null, row: number}>}
 */
export function numberRecipientText(text) {
  const parsed = []

  String(text ?? '')
    .split(/\r?\n/)
    .forEach((line, index) => {
      // A single line can carry several people: "Dana <d@x.com>, Yossi <y@x.com>"
      // is what pasting a To: field produces, and treating it as one recipient
      // keeps only the last address — with everyone before it swallowed into
      // their name.
      splitRecipientsOnLine(line)
        .map((piece) => piece.trim())
        .filter((piece) => piece !== '')
        .forEach((piece) => {
          const recipient = parseRecipientLine(piece)

          if (recipient) parsed.push({ ...recipient, row: index + 1 })
        })
    })

  return isHeaderRow(parsed[0]) ? parsed.slice(1) : parsed
}

/**
 * Every source folded into the list that will actually be sent.
 *
 * Order of precedence when the same person arrives twice: the first source
 * that carried them wins, because the later duplicate is a re-listing of
 * somebody already accounted for, not new information about them. The counts
 * come back alongside so the UI can say what happened rather than presenting a
 * quietly shorter list.
 *
 * @param {Array<{email: string, name?: string|null, phone?: string|null, source?: string}>} entries
 * @returns {{
 *   recipients: Array<{email: string, name: string|null, phone: string|null, source: string}>,
 *   duplicates: Array<object>,
 *   invalid: Array<object>,
 *   total: number,
 * }}
 */
export function resolveRecipients(entries, { grouped = false } = {}) {
  const seen = new Set()
  const recipients = []
  const duplicates = []
  const invalid = []

  for (const entry of entries ?? []) {
    const email = normalizeEmail(entry?.email)

    if (!isValidEmail(email)) {
      invalid.push({ ...entry, email })
      continue
    }

    // Grouped, the same address twice is not a repeat: one owner of two
    // apartments signs two documents, and two owners who share a mailbox are
    // two signers. The row check names the cases worth a second look.
    if (!grouped && seen.has(email)) {
      duplicates.push({ ...entry, email })
      continue
    }

    seen.add(email)

    recipients.push({
      email,
      name: entry?.name?.trim() || null,
      phone: entry?.phone?.trim() || null,
      source: entry?.source ?? 'manual',
      // Carried only when the row actually had values, so a list without a
      // value column keeps the exact shape it had before this existed.
      ...(entry?.prefill && Object.keys(entry.prefill).length ? { prefill: entry.prefill } : {}),
    })
  }

  return {
    recipients,
    duplicates,
    invalid,
    total: (entries ?? []).length,
  }
}

/**
 * The fields on a form that a spreadsheet column can actually fill.
 *
 * Layout blocks carry an id like everything else, and the server would happily
 * store a value against one, so the filtering has to happen here: offering a
 * column headed "תנאי תשלום" for a paragraph of text invites someone to fill
 * five hundred rows of it and watch every one be ignored.
 */
export function prefillableFields(fields) {
  return (fields ?? []).filter(
    (field) => field?.id && field?.type && !String(field.type).startsWith('nf-'),
  )
}

const RECIPIENT_COLUMNS = [
  ['email', 'email'], ['e-mail', 'email'], ['mail', 'email'],
  ['אימייל', 'email'], ['מייל', 'email'], ['דוא"ל', 'email'], ['דוא״ל', 'email'], ['דואל', 'email'],
  ['name', 'name'], ['שם', 'name'],
  ['phone', 'phone'], ['mobile', 'phone'], ['טלפון', 'phone'], ['נייד', 'phone'],
]

/**
 * A column heading matched to the field it fills.
 *
 * Titles are matched rather than ids because a title is what the person
 * building the sheet can see, and the id is a value they have to be told to go
 * and find. Ids are accepted too, since that is what an export from another
 * system will carry.
 */
function headingKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase()
}

export function mapHeadings(headings, fields, { reserved: reservedColumns = RECIPIENT_COLUMNS } = {}) {
  const usable = prefillableFields(fields)

  const byKey = new Map()
  for (const field of usable) {
    byKey.set(headingKey(field.id), field)
    if (field.name) byKey.set(headingKey(field.name), field)
    if (field.title) byKey.set(headingKey(field.title), field)
  }

  // These address the recipient rather than answer a question, so they are
  // claimed before any field is considered: a form with its own "אימייל" field
  // must not swallow the column the batch is addressed from. Both languages,
  // because the template is downloaded in one and filled in from a system that
  // exports in the other.
  //
  // A caller with no recipient to address (batch fill, where every column is
  // a field) passes an empty list, and "אימייל" then finds the form's own
  // email question like any other heading.
  const reserved = new Map(reservedColumns)

  // Only the first column claiming an address claims it. A form asking for
  // "שם" is completely ordinary, and the template we hand the user puts that
  // field's own column right next to the recipient's `name` — so without this,
  // the file the app generated comes back with the field silently swallowed
  // and nothing said about it.
  const claimed = new Set()

  return (headings ?? []).map((heading) => {
    const key = headingKey(heading)
    const column = reserved.get(key)

    if (column && !claimed.has(column)) {
      claimed.add(column)

      return { column }
    }

    const field = byKey.get(key)

    return field ? { field } : { ignored: heading }
  })
}

/**
 * A pasted block or uploaded CSV read as a table, one row per recipient.
 *
 * This is the path that carries per-recipient values: a column headed with a
 * field's title fills that field on that recipient's own copy of the form. It
 * is deliberately separate from `parseRecipientText`, which finds the address
 * by looking for an `@` and is forgiving about column order — forgiving is
 * right for a pasted To: field and wrong for a table, where a blank cell has
 * to hold its position or every value after it lands on the wrong question.
 *
 * Returns `null` when the text is not a table with a usable header, so the
 * caller falls back to the forgiving parser rather than the strict one
 * refusing a list that would otherwise have worked.
 *
 * @returns {null|{recipients: Array<object>, mapped: Array<object>, ignored: Array<string>}}
 */
export function parseRecipientTable(text, fields) {
  if (prefillableFields(fields).length === 0) return null

  const sheet = parseRecipientSheet(text, fields)

  if (!sheet || sheet.mapped.length === 0) return null

  return {
    recipients: sheet.rows.map(({ email, name, phone, prefill }) => ({ email, name, phone, prefill })),
    mapped: sheet.mapped,
    ignored: sheet.ignored,
    // Still sent — the address is usable and dropping the person silently is
    // worse — but named, so the sender can fix the row rather than discover it
    // on a signed contract.
    ragged: sheet.ragged,
  }
}

/**
 * The import read as a sheet: a header row naming the address column, and one
 * person per row beneath it.
 *
 * Read whenever the first line is such a header, whether or not any column
 * fills a field: a sheet of apartments, names and addresses has to keep every
 * cell in its column, or the apartment number lands in the phone. Each row
 * keeps its cells, so a column can still be chosen to group rows by, and its
 * number as a spreadsheet shows it (the header is row 1).
 *
 * Returns `null` for anything else, which is left to the forgiving parser.
 *
 * @returns {null|{
 *   headings: string[],
 *   columns: Array<{index: number, heading: string, column?: string, field?: object, ignored?: string}>,
 *   rows: Array<{row: number, cells: string[], email: string, name: string|null, phone: string|null, prefill?: object, misaligned: boolean}>,
 *   mapped: object[],
 *   ignored: string[],
 *   ragged: string[],
 * }}
 */
export function parseRecipientSheet(text, fields = []) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line, index) => ({ line, row: index + 1 }))
    .filter(({ line }) => line.trim() !== '')

  if (lines.length < 2) return null

  const headings = splitRow(lines[0].line)
  const mapping = mapHeadings(headings, fields)

  const emailAt = mapping.findIndex((entry) => entry.column === 'email')

  // No header naming an address is the ordinary case for a pasted list, and
  // guessing which column is the address is exactly the mistake the template
  // exists to prevent.
  if (emailAt === -1) return null

  const columnAt = (name) => mapping.findIndex((entry) => entry.column === name)
  const nameAt = columnAt('name')
  const phoneAt = columnAt('phone')
  const ragged = []

  const rows = lines.slice(1).map(({ line, row }) => {
    const cells = splitRow(line)
    const prefill = {}

    // A row that does not have the shape of the header has shifted, and every
    // value after the shift is on the wrong question. The way this happens in
    // practice is a thousands separator — `8,000` is two cells — which is
    // exactly how the amounts on a commercial agreement get written. Filling
    // from it would send a contract priced at 8.
    const misaligned = cells.length !== mapping.length

    if (misaligned) ragged.push(line)

    mapping.forEach((entry, index) => {
      if (!entry.field || misaligned) return

      const value = (cells[index] ?? '').trim()

      // A blank cell means "this recipient has no value for this", which is
      // not the same as an empty answer written onto their document.
      if (value !== '') prefill[entry.field.id] = value
    })

    const at = (index) => (index === -1 ? null : (cells[index] ?? '').trim() || null)

    return {
      row,
      cells,
      email: normalizeEmail(cells[emailAt] ?? ''),
      name: at(nameAt),
      phone: at(phoneAt),
      prefill: Object.keys(prefill).length ? prefill : undefined,
      misaligned,
    }
  })

  return {
    headings,
    columns: mapping.map((entry, index) => ({ index, heading: headings[index] ?? '', ...entry })),
    rows,
    mapped: mapping.filter((entry) => entry.field).map((entry) => entry.field),
    ignored: mapping.filter((entry) => entry.ignored).map((entry) => entry.ignored),
    ragged,
  }
}

/**
 * Everything imported, row by row, in the shape the batch is sent in.
 *
 * Nothing is dropped or merged here: a mistyped address, a repeated row, a
 * blank cell in the grouping column all go to the server, whose row check
 * says what will happen to each and why. Filtering first would make those
 * rows vanish from the one screen that exists to show them.
 *
 * `groupColumn` is the heading rows are grouped by. Grouped, each row is one
 * signer and rows sharing a value are one document; the value travels as
 * `group`, the column itself only as a name.
 *
 * @returns {{sheet: object|null, rows: Array<{row: number, email: string, name: string|null, phone: string|null, prefill?: object, group?: string}>, groupColumn: string|null}}
 */
export function readImport(text, fields = [], { groupColumn = null } = {}) {
  const sheet = parseRecipientSheet(text, fields)

  if (!sheet) {
    return { sheet: null, rows: numberRecipientText(text), groupColumn: null }
  }

  const groupAt = groupColumn === null ? -1 : groupingColumns(sheet).find((column) => column.heading === groupColumn)?.index ?? -1

  const rows = sheet.rows.map(({ row, email, name, phone, prefill, cells }) => ({
    row,
    email,
    name,
    phone,
    ...(prefill ? { prefill } : {}),
    ...(groupAt === -1 ? {} : { group: (cells[groupAt] ?? '').trim() }),
  }))

  return { sheet, rows, groupColumn: groupAt === -1 ? null : groupColumn }
}

/**
 * The columns rows can be grouped by: any column but the address, name and
 * phone, which belong to each signer rather than to the document. A column
 * that also fills a field can group too — an apartment number is usually
 * both. A heading used twice is offered once, for its first column.
 *
 * @returns {Array<{index: number, heading: string}>}
 */
export function groupingColumns(sheet) {
  const seen = new Set()

  return (sheet?.columns ?? [])
    .filter((column) => !column.column && column.heading.trim() !== '')
    .filter((column) => {
      const key = headingKey(column.heading)
      if (seen.has(key)) return false
      seen.add(key)

      return true
    })
    .map(({ index, heading }) => ({ index, heading }))
}

/**
 * A group value as the server compares it: trimmed, inner whitespace
 * collapsed, lower-cased. "Apt 4" and " apt  4" are one document.
 */
export function normalizeGroupValue(value) {
  return String(value ?? '').replace(/[\s\p{Z}]+/gu, ' ').trim().toLowerCase()
}

const GROUP_HEADING = /דירה|יחידה|נכס|קבוצה|מזהה|apartment|unit|property|group/i

/**
 * A column that looks like it collects several signers into one document.
 *
 * Offered, never applied: grouping a seminar's sheet by its "group" column
 * would send each group one shared document, which is a very different send.
 * A column only qualifies when some value repeats, since otherwise grouping
 * changes nothing. A heading that names the idea wins; failing that, a column
 * that is not a form field and whose repeats sit in unbroken runs, the way
 * the owners of one apartment are listed one under the other.
 *
 * @returns {string|null} the heading
 */
export function suggestGroupingColumn(sheet) {
  if (!sheet?.rows?.length) return null

  const runs = (column) => {
    const values = sheet.rows.map((row) => normalizeGroupValue(row.cells[column.index]))
    const filled = values.filter((value) => value !== '')
    const repeats = new Set(filled).size < filled.length
    let unbroken = true
    const closed = new Set()

    values.forEach((value, index) => {
      if (value === '' || value === values[index - 1]) return
      if (closed.has(value)) unbroken = false
      if (index > 0 && values[index - 1] !== '') closed.add(values[index - 1])
    })

    return { repeats, unbroken }
  }

  const candidates = groupingColumns(sheet).map((column) => ({
    ...column,
    field: !!sheet.columns[column.index]?.field,
    ...runs(column),
  }))

  const named = candidates.find((column) => GROUP_HEADING.test(column.heading) && column.repeats)
  if (named) return named.heading

  return candidates.find((column) => !column.field && column.repeats && column.unbroken)?.heading ?? null
}

/**
 * What grouping by a column would make of the rows: how many documents and
 * signers, and the documents with more signers than the form has places for.
 * The server decides; this is what the import screen can say while the sheet
 * is still being edited.
 *
 * @returns {{documents: number, signers: number, missing: number, overfull: Array<{group: string, count: number}>}}
 */
export function groupingPreview(rows, maxSigners = null) {
  const groups = new Map()
  let missing = 0

  for (const row of rows ?? []) {
    const key = normalizeGroupValue(row.group)

    if (key === '') {
      missing += 1
      continue
    }

    const group = groups.get(key) ?? { group: String(row.group).trim(), count: 0 }
    group.count += 1
    groups.set(key, group)
  }

  const overfull = maxSigners === null
    ? []
    : [...groups.values()].filter((group) => group.count > maxSigners)

  return {
    documents: groups.size + missing,
    signers: (rows ?? []).length,
    missing,
    overfull,
  }
}

/**
 * The header a user downloads before filling in their own list.
 *
 * Offered because the alternative is guessing at the column order, and a
 * guessed column order is how a batch goes out addressed to a column of
 * names.
 *
 * When the form has fields, one column per field is included, headed with the
 * field's own title. That makes the file its own mapping: whoever fills it in
 * never has to be told what a field id is, which was the question four paid
 * messages went on failing to answer.
 */
export function recipientCsvTemplate(headers = ['email', 'name', 'phone'], fields = []) {
  const columns = [...headers, ...prefillableFields(fields).map((field) => field.name || field.title || field.id)]

  return `${columns.map(csvCell).join(',')}\n`
}

/**
 * A finished batch as a spreadsheet.
 *
 * The reason to export is almost always to chase the ones that did not
 * arrive, so the error travels with the row rather than being left in the UI.
 */
export function recipientsToCsv(recipients, headers = ['email', 'name', 'status', 'error'], { bom = false } = {}) {
  const rows = (recipients ?? []).map((recipient) =>
    headers.map((header) => csvCell(recipient?.[header])).join(','),
  )

  // A BOM so Excel opens Hebrew as Hebrew rather than as mojibake, which is
  // what it does with a UTF-8 file on a Hebrew Windows install.
  return `${bom ? '\uFEFF' : ''}${[headers.map(csvCell).join(','), ...rows].join('\n')}`
}

/**
 * The rows the row check found something wrong with, as a file to fix them in.
 *
 * Each row exactly as it was imported, behind two columns: its row number in
 * the original file, and what is wrong with it. They come first so a row with
 * a stray comma, which has more cells than the header, cannot push the
 * problem out of its column. A file imported with a header keeps it, so the
 * fixed rows can be imported straight back.
 *
 * @param {string} text the import as it was checked
 * @param {Array<{row: number}>} problems the rows to include, in any order
 * @param {{rowHeading?: string, problemHeading?: string, lineHeading?: string, describe?: (problem: object) => string}} [labels]
 */
export function rowsToFixCsv(text, problems, {
  rowHeading = 'row',
  problemHeading = 'problem',
  lineHeading = 'line',
  describe = (problem) => (problem.issues ?? []).map((issue) => issue.code).join('; '),
} = {}) {
  const lines = String(text ?? '').split(/\r?\n/)
  const sheet = parseRecipientSheet(text, [])
  const wanted = [...(problems ?? [])]
    .filter((problem) => Number.isInteger(problem?.row) && problem.row >= 1 && problem.row <= lines.length)
    .sort((a, b) => a.row - b.row)

  const headers = sheet ? [rowHeading, problemHeading, ...sheet.headings] : [rowHeading, problemHeading, lineHeading]
  const body = wanted.map((problem) => {
    const line = lines[problem.row - 1] ?? ''
    const cells = sheet ? splitRow(line) : [line.trim()]

    return [problem.row, describe(problem), ...cells].map(csvCell).join(',')
  })

  return `\uFEFF${[headers.map(csvCell).join(','), ...body].join('\n')}`
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value)

  // A leading =, +, - or @ is executed as a formula by Excel and Sheets when
  // the file is opened. Recipient names and error strings are attacker-
  // influenced, so they are prefixed out of formula position.
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text

  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

/**
 * One table row into its cells, empties included.
 *
 * `splitFields` drops blanks, which is right when it is hunting for an address
 * among unlabelled columns and catastrophic here: one recipient leaving a
 * column blank would shift every value after it onto the wrong field, and the
 * document would go out looking filled in and be wrong.
 */
export function splitRow(line, delimiter = null) {
  const text = String(line ?? '')
  // With no delimiter named, any of the three separates cells, which is right
  // for a CSV typed by hand. A block copied out of Excel or Google Sheets is
  // tab-separated, and there a comma is part of the value: "1,450" is one
  // amount, not two cells.
  const separates = delimiter === null
    ? char => char === ',' || char === ';' || char === '\t'
    : char => char === delimiter
  const cells = []

  let current = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]

    if (char === '"') {
      // A quote only delimits when it opens a cell. Anywhere else it is a
      // character, which in Hebrew it very often is: `מע"מ` is how VAT is
      // written, and treating that quote as a delimiter swallows the rest of
      // the row into one cell — so a price column silently stops arriving.
      //
      // A cell that has only had spaces so far still counts as unopened: a
      // person typing `a@co.il, "Levi, Dana"` put that space there for
      // legibility and does not expect it to change what the row means.
      if (!quoted && current.trim() === '') {
        quoted = true
        current = ''
        continue
      }

      if (quoted) {
        // `""` inside a quoted cell is one literal quote, which is what a
        // spreadsheet writes when it exports our own template back to us.
        if (text[index + 1] === '"') {
          current += '"'
          index += 1
          continue
        }

        quoted = false
        continue
      }

      current += char
      continue
    }

    if (!quoted && separates(char)) {
      cells.push(current)
      current = ''
      continue
    }

    current += char
  }

  cells.push(current)

  return cells.map((cell) => cell.trim())
}

/**
 * The one character a block of lines is separated by.
 *
 * A tab anywhere means a paste from a spreadsheet, the commonest source by
 * far, and settles it. Otherwise the separator that splits every line into the
 * same number of cells wins, semicolon first because that is what Excel writes
 * where a comma is the decimal point. Null means "no single separator", and
 * `splitRow` then falls back to treating any of them as one.
 */
export function detectDelimiter(lines) {
  const sample = (lines ?? []).filter((line) => String(line).trim() !== '').slice(0, 50)
  if (sample.length === 0) return null
  if (sample.some((line) => String(line).includes('\t'))) return '\t'

  for (const delimiter of [';', ',']) {
    const widths = sample.map((line) => splitRow(line, delimiter).length)
    if (widths[0] > 1 && widths.every((width) => width === widths[0])) return delimiter
  }

  return null
}

function splitFields(line) {
  const fields = []
  let current = ''
  let quoted = false

  // Hand-rolled rather than split(','): a quoted "Levi, Dana" column is
  // ordinary in exports from Hebrew-language systems, and splitting naively
  // turns one person into two unusable rows.
  for (const char of line) {
    if (char === '"') {
      quoted = !quoted
      continue
    }

    if (!quoted && (char === ',' || char === ';' || char === '\t')) {
      fields.push(current)
      current = ''
      continue
    }

    current += char
  }

  fields.push(current)

  return fields.map((field) => field.trim()).filter((field) => field !== '')
}

function stripQuotes(value) {
  return String(value ?? '').replace(/^["']|["']$/g, '')
}

function looksLikePhone(value) {
  const text = String(value ?? '')

  return /[0-9]/.test(text) && /^[+\d][\d\s\-().]*$/.test(text.trim())
}

/**
 * One line into the recipients it actually contains.
 *
 * The hard case is a pasted To: field — "Dana Levi <dana@x.com>; Yossi Bar
 * <yossi@x.com>" — where the separators sit between whole recipients rather
 * than between the columns of one. It is told apart from an "email, name,
 * phone" row by counting addresses: more than one means the separators are
 * joining people, not describing one.
 *
 * Splitting respects quotes and angle brackets, because a display name is
 * routinely "Levi, Dana" and an address may not be cut in half.
 */
export function splitRecipientsOnLine(line) {
  const raw = String(line ?? '')
  const pieces = splitTopLevel(raw)

  if (pieces.length < 2) return [raw]

  const addressCount = pieces.filter((piece) => piece.includes('@')).length

  // Exactly one address across several fields is one person described by
  // columns; two or more means the line is a list.
  return addressCount > 1 ? pieces : [raw]
}

function splitTopLevel(line) {
  const pieces = []
  let current = ''
  let quoted = false
  let angled = false

  for (const char of line) {
    if (char === '"') quoted = !quoted
    else if (!quoted && char === '<') angled = true
    else if (!quoted && char === '>') angled = false

    if (!quoted && !angled && (char === ',' || char === ';')) {
      pieces.push(current)
      current = ''
      continue
    }

    current += char
  }

  pieces.push(current)

  return pieces.map((piece) => piece.trim()).filter((piece) => piece !== '')
}

function isHeaderRow(recipient) {
  if (!recipient) return false

  // A header is recognised by the address column not being an address. This
  // also covers the Hebrew exports, where the header reads "אימייל".
  return !isValidEmail(recipient.email)
    && /^(e-?mail|mail|address|אימייל|מייל|דוא["״]?ל|כתובת)$/i.test(String(recipient.email ?? '').trim())
}
