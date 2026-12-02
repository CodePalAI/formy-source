/**
 * Reading and writing the spreadsheets people actually have.
 *
 * Import is where an address book feature is won or lost: the file is whatever
 * fell out of Excel, Gmail or a decade-old CRM, and every failure here reads to
 * the user as "the product does not work". So the parser is deliberately
 * forgiving about the four things that break naive splitting on commas, each of
 * which is routine rather than exotic:
 *
 * - A BOM, which Excel writes on every UTF-8 save. Left in place it becomes
 *   part of the first header, and the email column silently fails to map.
 * - A delimiter that is not a comma. Hebrew Windows Excel writes semicolons,
 *   and pasting straight from a sheet gives tabs.
 * - Quoted fields containing the delimiter or a newline — any address, note or
 *   "Surname, Given" name column.
 * - CRLF line endings.
 */

/** Fields the API accepts, in the order the export writes them. */
export const CONTACT_FIELDS = ['name', 'email', 'phone', 'company', 'notes', 'locale']

/**
 * Header spellings we recognise without asking.
 *
 * Hebrew first because that is what the typical file here looks like. The
 * English side covers our own export plus what Google Contacts and Outlook
 * emit, since "export from Gmail, import here" is the common path in.
 */
const HEADER_ALIASES = {
  email: [
    'email', 'e mail', 'email address', 'e mail address', 'mail', 'emailaddress',
    'מייל', 'אימייל', 'דואל', 'דוא"ל', 'דוא״ל', 'כתובת מייל', 'כתובת אימייל', 'דואר אלקטרוני',
  ],
  name: [
    'name', 'full name', 'first name', 'display name', 'contact', 'contact name',
    'שם', 'שם מלא', 'שם פרטי', 'איש קשר', 'שם איש קשר', 'שם הלקוח', 'לקוח',
  ],
  phone: [
    'phone', 'phone number', 'mobile', 'mobile phone', 'cell', 'cell phone', 'tel', 'telephone',
    'טלפון', 'נייד', 'טלפון נייד', 'סלולרי', 'מספר טלפון', 'פלאפון',
  ],
  company: [
    'company', 'organization', 'organisation', 'company name', 'business', 'employer',
    'חברה', 'ארגון', 'שם חברה', 'עסק', 'מקום עבודה',
  ],
  notes: [
    'notes', 'note', 'comment', 'comments', 'description', 'remarks',
    'הערות', 'הערה', 'תיאור', 'פירוט',
  ],
  locale: [
    'locale', 'language', 'lang',
    'שפה', 'שפת פנייה',
  ],
}

/**
 * Matching order, not declaration order.
 *
 * Email is claimed first on purpose: a sheet with both "Email" and "Name"
 * columns must never let the looser "contains" pass for `name` swallow the
 * email column before the exact match for `email` gets a chance at it.
 */
const MATCH_ORDER = ['email', 'phone', 'name', 'company', 'locale', 'notes']

const DELIMITERS = [',', ';', '\t', '|']

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * Pick the delimiter by counting candidates outside quoted regions.
 *
 * Counting blindly picks the comma out of `"Cohen, Dana";dana@x.com` — a
 * semicolon file whose first field happens to contain a comma, which is exactly
 * what a "Surname, Given" column produces.
 *
 * Quoting is judged exactly as `parseDelimited` judges it: a quote only opens a
 * quoted region at the start of a field. Hebrew business data is full of
 * unpaired ASCII double quotes — `דוא"ל`, `בע"מ`, `ש"ח` — and treating those as
 * region markers put the rest of the sample permanently "inside quotes", so no
 * delimiter was ever counted and the file collapsed into a single column.
 */
export function detectDelimiter(text) {
  const sample = stripBom(String(text ?? '')).split(/\r?\n/).slice(0, 20).join('\n')

  const countOutsideQuotes = (delimiter) => {
    let count = 0
    let inQuotes = false
    let atFieldStart = true

    for (let index = 0; index < sample.length; index += 1) {
      const char = sample[index]

      if (inQuotes) {
        if (char === '"') {
          // A doubled quote is an escaped quote, still inside the region.
          if (sample[index + 1] === '"') {
            index += 1
          } else {
            inQuotes = false
          }
        }

        continue
      }

      if (char === '"' && atFieldStart) {
        inQuotes = true
        atFieldStart = false
      } else if (char === delimiter) {
        count += 1
        atFieldStart = true
      } else if (char === '\n') {
        atFieldStart = true
      } else {
        atFieldStart = false
      }
    }

    return count
  }

  let best = ','
  let bestCount = 0

  DELIMITERS.forEach((delimiter) => {
    const count = countOutsideQuotes(delimiter)

    if (count > bestCount) {
      best = delimiter
      bestCount = count
    }
  })

  // Nothing was found outside a quoted region, which either means one column or
  // a file whose quoting we read differently than its author did. Counting
  // again with quoting ignored costs nothing here and recovers the second case;
  // a genuinely single-column file still scores zero and keeps the default.
  if (bestCount === 0) {
    DELIMITERS.forEach((delimiter) => {
      const count = sample.split(delimiter).length - 1

      if (count > bestCount) {
        best = delimiter
        bestCount = count
      }
    })
  }

  return best
}

/**
 * Parse delimited text into rows of strings.
 *
 * Hand-written rather than pulled from a dependency: this is the whole of the
 * CSV grammar that matters here, and the alternative is shipping a general
 * parser to every page in the bundle for the sake of one modal.
 *
 * @param {string} text
 * @param {string} [delimiter] sniffed when omitted
 * @returns {string[][]}
 */
export function parseDelimited(text, delimiter) {
  // Every flavour of line ending becomes `\n` first. A lone `\r` is what Excel
  // for Mac writes as "CSV (Macintosh)", and the parser used to discard it —
  // which turned a five-hundred-row book into one row of concatenated garbage
  // and reported it as a successfully parsed file.
  const source = stripBom(String(text ?? '')).replace(/\r\n?/g, '\n')
  const separator = delimiter || detectDelimiter(source)

  const rows = []
  let row = []
  let field = ''
  let inQuotes = false

  // The row's position in the user's spreadsheet, which is not its position in
  // the array we return: blank rows are dropped, and a quoted field can carry
  // newlines of its own. Recomputing it from the array index afterwards
  // mis-numbers every row after the first blank line, and a wrong line number
  // in the issues report is worse than none — it sends people to edit the
  // wrong row.
  let line = 1
  let rowLine = 1

  const endRow = () => {
    row.push(field)
    Object.defineProperty(row, 'sourceLine', { value: rowLine, enumerable: false })
    rows.push(row)
    row = []
    field = ''
  }

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]

    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          // The escape for a literal quote inside a quoted field.
          field += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        if (char === '\n') line += 1

        field += char
      }

      continue
    }

    if (char === '"' && field === '') {
      inQuotes = true
    } else if (char === separator) {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      endRow()
      line += 1
      rowLine = line
    } else {
      field += char
    }
  }

  // The last line usually has no trailing newline; dropping it would lose a
  // contact from every file that does not end in one.
  if (field !== '' || row.length) endRow()

  return rows.filter((entry) => entry.some((value) => value.trim() !== ''))
}

function normalizeHeader(value) {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    // Google Contacts writes "E-mail 1 - Value"; the punctuation is noise for
    // matching but the base word carries the whole signal.
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
}

/**
 * Guess which column is which, so the common file needs no mapping at all.
 *
 * Exact alias match across every field first, then "contains" for whatever is
 * left. Doing it in two passes matters: `Email` and `Email Verified` both
 * contain "email", and a per-field loop would let a contains-match on an early
 * field claim the column that a later field matches exactly.
 *
 * The contains pass scores rather than taking the first hit. `email` aliases
 * include the bare word "mail", so a sheet ordered `Mailing Address`, `Primary
 * Email` used to map the street address as the address — the longer alias wins
 * instead. `rows` is optional and only breaks ties, by looking at whether the
 * column's values actually parse as what the field expects; two columns can
 * both contain "email" (`Email Opt-Out`, `Primary Email`) and only the data
 * says which one holds addresses.
 *
 * @param {string[]} headers
 * @param {string[][]} [rows] Data rows, header row excluded.
 * @returns {Record<string, number|null>} field -> column index
 */
export function autoMapHeaders(headers, rows = []) {
  const normalized = (headers ?? []).map(normalizeHeader)
  const mapping = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, null]))
  const taken = new Set()

  const claim = (field, index) => {
    if (index === -1 || index === null) return false

    mapping[field] = index
    taken.add(index)

    return true
  }

  MATCH_ORDER.forEach((field) => {
    claim(field, normalized.findIndex(
      (header, position) => !taken.has(position) && HEADER_ALIASES[field].includes(header),
    ))
  })

  MATCH_ORDER.forEach((field) => {
    if (mapping[field] !== null) return

    let bestIndex = null
    let bestScore = 0

    normalized.forEach((header, position) => {
      if (taken.has(position) || header === '') return

      const matched = HEADER_ALIASES[field]
        .filter((alias) => header.includes(alias))
        .reduce(
          (best, alias) => Math.max(best, alias.length * (isWholeWord(header, alias) ? 1 : 0.5)),
          0,
        )

      if (matched === 0) return

      // A fractional bonus, so it only ever settles a tie between two equally
      // specific headers and never outranks a longer alias match.
      const score = matched + (looksLike(field, rows, position) ? 0.5 : 0)

      if (score > bestScore) {
        bestScore = score
        bestIndex = position
      }
    })

    claim(field, bestIndex)
  })

  return mapping
}

/**
 * Whether the alias sits on word boundaries inside the header.
 *
 * Halving a mid-word hit is what stops Google's `Phonetic First Name` claiming
 * the phone column — "phonetic" contains "phone", and it is written to the left
 * of the real phone columns, so the leftmost-wins tie went to it. A penalty
 * rather than a rejection, because `Telephone` and `Handynummer` are ordinary
 * headers that only ever match inside a word.
 *
 * `normalizeHeader` has already turned punctuation into spaces, so a word
 * boundary here is a space or an end of the string.
 */
function isWholeWord(header, alias) {
  const start = header.indexOf(alias)

  if (start === -1) return false

  const before = start === 0 ? ' ' : header[start - 1]
  const after = header[start + alias.length] ?? ' '

  return before === ' ' && after === ' '
}

/**
 * Whether a column's values look like the field, for tie-breaking only.
 *
 * Two columns can both match a field's alias equally well and only the data
 * says which one holds the values: Google writes `Phone 1 - Type` (containing
 * "Mobile") immediately before `Phone 1 - Value`, and `Email Opt-Out` before
 * `Primary Email`. Name, company and notes are any text at all, so there is
 * nothing to test those against.
 */
function looksLike(field, rows, index) {
  if (field !== 'email' && field !== 'phone') return false

  const values = (rows ?? [])
    .slice(0, 20)
    .map((row) => (row ?? [])[index])
    .filter((value) => String(value ?? '').trim() !== '')

  if (values.length === 0) return false

  if (field === 'email') return values.every((value) => isProbablyEmail(value))

  // Deliberately loose. Every format a spreadsheet produces is allowed through;
  // the only thing being ruled out is a column of words, which is exactly what
  // the label column next to the real number contains.
  return values.every((value) => (String(value).match(/\d/g) ?? []).length >= 5)
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isProbablyEmail(value) {
  return EMAIL_PATTERN.test(String(value ?? '').trim())
}

/**
 * Does the first row name the columns, or is it already a contact?
 *
 * Sheets exported from older systems often have no header at all, and treating
 * the first person in the file as a header line quietly drops them.
 */
export function looksLikeHeaderRow(row) {
  return !(row ?? []).some((value) => isProbablyEmail(value))
}

/**
 * Turn parsed rows plus a mapping into the payload the API expects.
 *
 * `_line` is the row's position in the user's file, carried through so the
 * server's error report can name a line they can actually go and look at.
 *
 * @param {string[][]} rows    data rows, header excluded
 * @param {Record<string, number|null>} mapping
 * @param {number} [firstLine] spreadsheet line number of rows[0]
 */
export function toContactRows(rows, mapping, firstLine = 2) {
  return rows.map((row, index) => {
    // The parser knows where the row really was; the running index only agrees
    // with it in a file with no blank lines and no newlines inside quotes.
    const entry = { _line: row?.sourceLine ?? firstLine + index }

    CONTACT_FIELDS.forEach((field) => {
      const column = mapping?.[field]

      if (column === null || column === undefined) return

      const value = String(row[column] ?? '')
        .trim()
        // Excel and RTL sheets sprinkle directional marks into phone cells.
        // They survive a copy-paste invisibly and make an otherwise valid
        // number unparseable on the server.
        .replace(/[\u200e\u200f\u202a-\u202e]/g, '')

      if (value !== '') entry[field] = value
    })

    return entry
  })
}

/**
 * Characters a spreadsheet treats as the start of a formula.
 *
 * The issues report echoes values straight out of the user's own file, so a
 * third-party list containing `=cmd|'/c calc'!A1` in a name column would come
 * back as a file that runs it on open. A leading apostrophe is the standard
 * defusal: Excel reads it as "the rest is text" and does not display it.
 */
const FORMULA_LEAD = /^[=+\-@\t\r]/

function escapeCsvValue(value) {
  const raw = value === null || value === undefined ? '' : String(value)
  const text = FORMULA_LEAD.test(raw) ? `'${raw}` : raw

  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * Serialise rows to a CSV string, BOM included.
 *
 * The BOM is not optional. Without it Excel reads UTF-8 as the local codepage
 * and every Hebrew name in the file comes out as mojibake.
 *
 * @param {Array<Array<any>>} rows first row is the header
 */
export function toCsv(rows) {
  return `\uFEFF${rows.map((row) => row.map(escapeCsvValue).join(',')).join('\r\n')}`
}

/**
 * Hand a generated file to the browser.
 *
 * Kept here rather than in a component so the import error report and the book
 * export cannot drift into two different download behaviours.
 */
export function downloadCsv(filename, content) {
  const blob = content instanceof Blob
    ? content
    : new Blob([content], { type: 'text/csv;charset=utf-8;' })

  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  link.style.display = 'none'

  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}
