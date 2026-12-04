import { describe, expect, it } from 'vitest'
import {
  autoMapHeaders,
  detectDelimiter,
  isProbablyEmail,
  looksLikeHeaderRow,
  parseDelimited,
  toContactRows,
  toCsv,
} from '../../lib/contacts/csv.js'

describe('detectDelimiter', () => {
  it('picks the comma for a plain comma file', () => {
    expect(detectDelimiter('name,email\nDana,dana@example.com')).toBe(',')
  })

  it('picks the semicolon even when a quoted field contains commas', () => {
    // What Hebrew Windows Excel writes, with a "Surname, Given" name column.
    // Counting delimiters blindly would hand this file to the comma.
    const text = '"Cohen, Dana";dana@example.com\n"Levi, Ron";ron@example.com'

    expect(detectDelimiter(text)).toBe(';')
  })

  it('picks the tab for spreadsheet paste', () => {
    expect(detectDelimiter('name\temail\nDana\tdana@example.com')).toBe('\t')
  })

  it('falls back to the comma when nothing looks like a delimiter', () => {
    expect(detectDelimiter('dana@example.com')).toBe(',')
  })

  it('is not thrown by the unpaired quote inside a Hebrew abbreviation', () => {
    // `דוא"ל`, `בע"מ` and `ש"ח` all carry a bare ASCII double quote, and they
    // turn up in the header row itself. Treating that quote as opening a
    // quoted region suppressed every delimiter after it, so the file came out
    // as one column and the mapping step could not find the email.
    const text = 'דוא"ל;שם;טלפון\ndana@example.com;דנה;050-1234567'

    expect(detectDelimiter(text)).toBe(';')
    expect(parseDelimited(text, detectDelimiter(text))[0]).toEqual(['דוא"ל', 'שם', 'טלפון'])
  })

  it('reads the quote as text mid-field, exactly as the parser does', () => {
    const text = 'name,company\nדנה,אקמה בע"מ\nרון,ווקו בע"מ'

    expect(detectDelimiter(text)).toBe(',')
  })

  it('recovers a delimiter that only ever appears inside a quoted region', () => {
    // A file whose quoting we read differently than its author did scores
    // zero on the first pass. Falling straight to the comma would hand back a
    // single column; counting again without the quote rule finds the real one.
    expect(detectDelimiter('"a;b;c\n"d;e;f')).toBe(';')
  })
})

describe('parseDelimited', () => {
  it('strips a BOM so the first header still matches', () => {
    const rows = parseDelimited('\uFEFFemail,name\ndana@example.com,Dana')

    expect(rows[0]).toEqual(['email', 'name'])
  })

  it('keeps a quoted newline inside one field', () => {
    const rows = parseDelimited('email,notes\ndana@example.com,"line one\nline two"')

    expect(rows).toHaveLength(2)
    expect(rows[1][1]).toBe('line one\nline two')
  })

  it('unescapes doubled quotes', () => {
    const rows = parseDelimited('company\n"Dana ""D"" Cohen Ltd"')

    expect(rows[1][0]).toBe('Dana "D" Cohen Ltd')
  })

  it('handles CRLF line endings', () => {
    const rows = parseDelimited('email,name\r\ndana@example.com,Dana\r\n')

    expect(rows).toEqual([['email', 'name'], ['dana@example.com', 'Dana']])
  })

  it('keeps the last line when the file does not end in a newline', () => {
    const rows = parseDelimited('email\na@example.com\nb@example.com')

    expect(rows).toHaveLength(3)
    expect(rows[2]).toEqual(['b@example.com'])
  })

  it('drops blank lines rather than importing empty contacts', () => {
    const rows = parseDelimited('email\n\na@example.com\n   \n')

    expect(rows).toEqual([['email'], ['a@example.com']])
  })

  it('honours an explicit delimiter over the sniffed one', () => {
    expect(parseDelimited('a;b,c', ';')).toEqual([['a', 'b,c']])
  })
})

describe('autoMapHeaders', () => {
  it('maps Hebrew headers without asking', () => {
    const mapping = autoMapHeaders(['שם מלא', 'אימייל', 'טלפון נייד', 'חברה'])

    expect(mapping).toMatchObject({ name: 0, email: 1, phone: 2, company: 3 })
  })

  it('maps our own export headers', () => {
    const mapping = autoMapHeaders(['name', 'email', 'phone', 'company', 'notes', 'locale'])

    expect(mapping).toEqual({ name: 0, email: 1, phone: 2, company: 3, notes: 4, locale: 5 })
  })

  it('prefers an exact Email over a column that merely contains it', () => {
    // Both headers contain "email"; the exact match has to win regardless of
    // which one comes first in the file.
    expect(autoMapHeaders(['Email Verified', 'Email']).email).toBe(1)
    expect(autoMapHeaders(['Email', 'Email Verified']).email).toBe(0)
  })

  it('reads Google Contacts style headers', () => {
    const mapping = autoMapHeaders(['Full Name', 'E-mail 1 - Value', 'Phone 1 - Value', 'Organization 1 - Name'])

    expect(mapping).toMatchObject({ name: 0, email: 1, phone: 2, company: 3 })
  })

  it('never assigns one column to two fields', () => {
    const mapping = autoMapHeaders(['Contact Name', 'Company Name'])
    const claimed = Object.values(mapping).filter((index) => index !== null)

    expect(new Set(claimed).size).toBe(claimed.length)
  })

  it('leaves unrecognised columns unmapped', () => {
    expect(autoMapHeaders(['reference id', 'balance'])).toEqual({
      name: null, email: null, phone: null, company: null, notes: null, locale: null,
    })
  })

  it('survives an empty header list', () => {
    expect(autoMapHeaders([]).email).toBe(null)
    expect(autoMapHeaders(undefined).email).toBe(null)
  })

  it('does not let a decoy "mail" column outrank the real email column', () => {
    // "mail" is a legitimate alias on its own, so a first-hit-wins contains
    // pass mapped the street address as the address and left the real column
    // unmapped. The longer alias has to win wherever it sits in the file.
    const mapping = autoMapHeaders(['Mailing Address', 'Primary Email', 'Full Name'])

    expect(mapping.email).toBe(1)
    expect(mapping.name).toBe(2)
  })

  it('still maps a bare Mail column when it is the only candidate', () => {
    expect(autoMapHeaders(['Full Name', 'Mail']).email).toBe(1)
  })

  it('breaks a tie between equally named columns on the data', () => {
    // `Email Opt-Out` and `Primary Email` match the same alias at the same
    // length, so the header alone cannot separate them. The values can.
    const mapping = autoMapHeaders(
      ['Email Opt-Out', 'Primary Email'],
      [['yes', 'dana@example.com'], ['no', 'ron@example.com']],
    )

    expect(mapping.email).toBe(1)
  })

  it('ignores the data when it does not settle anything', () => {
    const mapping = autoMapHeaders(['Email Opt-Out', 'Primary Email'])

    expect(mapping.email).toBe(0)
  })
})

describe('looksLikeHeaderRow', () => {
  it('treats a row of column names as a header', () => {
    expect(looksLikeHeaderRow(['name', 'email', 'phone'])).toBe(true)
  })

  it('refuses to eat the first contact when the file has no header', () => {
    expect(looksLikeHeaderRow(['Dana', 'dana@example.com'])).toBe(false)
  })
})

describe('isProbablyEmail', () => {
  it.each([
    ['dana@example.com', true],
    ['  dana@example.co.il  ', true],
    ['dana@example', false],
    ['dana at example.com', false],
    ['', false],
    [null, false],
  ])('scores %s as %s', (value, expected) => {
    expect(isProbablyEmail(value)).toBe(expected)
  })
})

describe('toContactRows', () => {
  it('numbers rows from the line they occupy in the file', () => {
    const rows = toContactRows([['a@example.com'], ['b@example.com']], { email: 0 })

    expect(rows.map((row) => row._line)).toEqual([2, 3])
  })

  it('numbers from line one when the file has no header', () => {
    const rows = toContactRows([['a@example.com']], { email: 0 }, 1)

    expect(rows[0]._line).toBe(1)
  })

  it('strips the invisible directional marks RTL sheets leave in phone cells', () => {
    const rows = toContactRows([['\u200e+972\u200f-50-1234567']], { phone: 0 })

    expect(rows[0].phone).toBe('+972-50-1234567')
  })

  it('omits unmapped and empty fields rather than sending blanks', () => {
    const rows = toContactRows([['dana@example.com', '   ']], { email: 0, name: 1, phone: null })

    expect(rows[0]).toEqual({ _line: 2, email: 'dana@example.com' })
  })
})

describe('toCsv', () => {
  it('leads with a BOM so Excel does not mangle Hebrew', () => {
    expect(toCsv([['שם']]).charCodeAt(0)).toBe(0xfeff)
  })

  it('quotes values containing a delimiter, quote or newline', () => {
    const csv = toCsv([['a,b', 'say "hi"', 'one\ntwo', 'plain']])

    expect(csv).toContain('"a,b"')
    expect(csv).toContain('"say ""hi"""')
    expect(csv).toContain('"one\ntwo"')
    expect(csv).toContain('plain')
  })

  it('renders null and undefined as empty cells', () => {
    expect(toCsv([[null, undefined, 0]])).toBe('\uFEFF,,0')
  })

  it('defuses a value a spreadsheet would run as a formula', () => {
    // The issues report echoes values out of the user's own file, so a name
    // like this in a third-party list would come back as a file that runs it.
    const csv = toCsv([['=cmd|\' /c calc\'!A1', '@SUM(1+1)', '+972', '-1']])

    expect(csv).toContain("'=cmd")
    expect(csv).toContain("'@SUM(1+1)")
    expect(csv).toContain("'+972")
    expect(csv).toContain("'-1")
  })

  it('leaves an ordinary value alone', () => {
    expect(toCsv([['דנה כהן', 'dana@example.com']])).toBe('\uFEFFדנה כהן,dana@example.com')
  })

  it('round-trips through the parser', () => {
    const original = [['name', 'email'], ['Cohen, Dana', 'dana@example.com']]

    expect(parseDelimited(toCsv(original), ',')).toEqual(original)
  })
})

describe('line endings', () => {
  // Excel for Mac's "CSV (Macintosh)" writes bare carriage returns. The parser
  // used to throw them away rather than treat them as row terminators, which
  // turned a five-hundred-row address book into one row of run-together text
  // and reported it as a file that had parsed successfully.
  it('splits rows on a bare carriage return', () => {
    expect(parseDelimited('name,email\rDana,d@x.com\rYossi,y@x.com')).toEqual([
      ['name', 'email'],
      ['Dana', 'd@x.com'],
      ['Yossi', 'y@x.com'],
    ])
  })

  it('still handles CRLF without producing an empty row between lines', () => {
    expect(parseDelimited('name,email\r\nDana,d@x.com\r\n')).toEqual([
      ['name', 'email'],
      ['Dana', 'd@x.com'],
    ])
  })

  it('keeps a newline that lives inside a quoted field', () => {
    const rows = parseDelimited('notes\n"first\r\nsecond"')

    expect(rows[1][0]).toBe('first\nsecond')
  })
})

describe('reported line numbers', () => {
  // The whole point of the issues report is naming a row the user can go and
  // look at. Deriving the number from the position in the parsed array made it
  // wrong for every row after a blank line — and a pasted-from-Excel block
  // routinely has them.
  it('counts blank rows the file has but the parser drops', () => {
    const rows = parseDelimited('name,email\nA,a@x.com\n\nB,b@x.com\n\n\nC,c@x.com')

    expect(toContactRows(rows.slice(1), { name: 0, email: 1 }).map((row) => row._line))
      .toEqual([2, 4, 7])
  })

  it('counts the lines a quoted field spans', () => {
    const rows = parseDelimited('name,notes,email\nA,"one\ntwo",a@x.com\nB,x,b@x.com')

    expect(toContactRows(rows.slice(1), { name: 0, notes: 1, email: 2 }).map((row) => row._line))
      .toEqual([2, 4])
  })
})

describe('autoMapHeaders against real export formats', () => {
  // "Phonetic First Name" contains "phone", and Google writes it to the left of
  // the real phone columns — so the leftmost-wins tie handed it the field. The
  // classic format has the same problem one column earlier: "Phone 1 - Type"
  // holds the word "Mobile", not a number.
  it('maps the phone value column, not its label, in a classic Google export', () => {
    const headers = ['Name', 'E-mail 1 - Type', 'E-mail 1 - Value', 'Phone 1 - Type', 'Phone 1 - Value']
    const rows = [['Dana Cohen', '* ', 'dana@acme.co.il', 'Mobile', '+972522345678']]

    expect(autoMapHeaders(headers, rows)).toMatchObject({ name: 0, email: 2, phone: 4 })
  })

  it('is not fooled by "Phonetic First Name" in a newer Google export', () => {
    const headers = ['First Name', 'Last Name', 'Phonetic First Name', 'E-mail 1 - Value', 'Phone 1 - Value']
    const rows = [['Dana', 'Cohen', '', 'dana@acme.co.il', '+972522345678']]

    expect(autoMapHeaders(headers, rows)).toMatchObject({ name: 0, email: 3, phone: 4 })
  })

  it('still maps an Outlook export, where the alias only appears mid-header', () => {
    const headers = ['First Name', 'Last Name', 'E-mail Address', 'Mobile Phone', 'Company']
    const rows = [['Dana', 'Cohen', 'dana@acme.co.il', '0522345678', 'Acme']]

    expect(autoMapHeaders(headers, rows)).toMatchObject({ email: 2, phone: 3, company: 4 })
  })
})
