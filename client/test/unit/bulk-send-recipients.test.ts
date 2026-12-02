import { describe, expect, it } from 'vitest'
import {
  isValidEmail,
  normalizeEmail,
  parseRecipientLine,
  parseRecipientText,
  mapHeadings,
  parseRecipientTable,
  prefillableFields,
  recipientCsvTemplate,
  splitRow,
  recipientsToCsv,
  resolveRecipients,
  splitRecipientsOnLine,
} from '../../lib/bulk-send/recipients.js'

describe('address validation', () => {
  it('accepts the addresses a person actually types', () => {
    expect(isValidEmail('dana@company.co.il')).toBe(true)
    expect(isValidEmail('  dana@company.co.il  ')).toBe(true)
    expect(isValidEmail('dana.levi+forms@sub.company.com')).toBe(true)
  })

  it('rejects the mistakes a person actually makes', () => {
    expect(isValidEmail('dana')).toBe(false)
    expect(isValidEmail('dana@company')).toBe(false)
    expect(isValidEmail('dana@company.c')).toBe(false)
    // A trailing comma survives a sloppy copy out of a spreadsheet.
    expect(isValidEmail('dana@company.co.il,')).toBe(false)
    expect(isValidEmail('')).toBe(false)
    expect(isValidEmail(null)).toBe(false)
  })

  it('lower-cases so the same person is not sent to twice', () => {
    expect(normalizeEmail(' Dana@Company.CO.IL ')).toBe('dana@company.co.il')
    expect(normalizeEmail(undefined)).toBe('')
  })
})

describe('one line into a recipient', () => {
  it('reads a bare address', () => {
    expect(parseRecipientLine('dana@company.co.il')).toEqual({
      email: 'dana@company.co.il',
      name: null,
      phone: null,
    })
  })

  it('reads the angle-bracket form every mail client produces', () => {
    expect(parseRecipientLine('Dana Levi <Dana@Company.co.il>')).toEqual({
      email: 'dana@company.co.il',
      name: 'Dana Levi',
      phone: null,
    })
  })

  it('finds the address by content, not by column position', () => {
    // Same three fields, two different export orders.
    expect(parseRecipientLine('Dana Levi,dana@company.co.il,052-123-4567')).toEqual({
      email: 'dana@company.co.il',
      name: 'Dana Levi',
      phone: '052-123-4567',
    })

    expect(parseRecipientLine('dana@company.co.il;Dana Levi')).toEqual({
      email: 'dana@company.co.il',
      name: 'Dana Levi',
      phone: null,
    })
  })

  it('keeps a quoted name whole', () => {
    // "Levi, Dana" is ordinary in exports from Hebrew-language systems, and a
    // naive split turns one person into two unusable rows.
    expect(parseRecipientLine('"Levi, Dana",dana@company.co.il')).toEqual({
      email: 'dana@company.co.il',
      name: 'Levi, Dana',
      phone: null,
    })
  })

  it('handles a tab-separated paste out of a spreadsheet', () => {
    expect(parseRecipientLine('dana@company.co.il\tDana Levi')).toEqual({
      email: 'dana@company.co.il',
      name: 'Dana Levi',
      phone: null,
    })
  })

  it('keeps an addressless row rather than dropping it', () => {
    // A silently shorter list is the failure mode the review step exists to
    // prevent, so the unusable row survives to be shown and explained.
    expect(parseRecipientLine('Dana Levi')).toEqual({
      email: 'dana levi',
      name: null,
      phone: null,
    })
  })

  it('ignores blank lines', () => {
    expect(parseRecipientLine('   ')).toBeNull()
    expect(parseRecipientLine(null)).toBeNull()
  })
})

describe('a pasted block into recipients', () => {
  it('reads one recipient per line', () => {
    const parsed = parseRecipientText('dana@company.co.il\nyossi@company.co.il\n')

    expect(parsed.map((row) => row.email)).toEqual(['dana@company.co.il', 'yossi@company.co.il'])
  })

  it('explodes a single-line list of addresses', () => {
    const parsed = parseRecipientText('dana@company.co.il, yossi@company.co.il; ronit@company.co.il')

    expect(parsed).toHaveLength(3)
  })

  it('does not explode a row that merely contains commas', () => {
    // "email, name, phone" is one person, not three.
    const parsed = parseRecipientText('dana@company.co.il, Dana Levi, 052-123-4567')

    expect(parsed).toHaveLength(1)
    expect(parsed[0].name).toBe('Dana Levi')
  })

  it('splits a pasted To: field into the people it names', () => {
    // The single most likely paste, and the one that used to collapse into a
    // single recipient whose name was every address before the last.
    const parsed = parseRecipientText('Dana Levi <dana@company.co.il>; Yossi Bar <yossi@company.co.il>')

    expect(parsed).toEqual([
      { email: 'dana@company.co.il', name: 'Dana Levi', phone: null },
      { email: 'yossi@company.co.il', name: 'Yossi Bar', phone: null },
    ])
  })

  it('does not cut a quoted display name in half while splitting', () => {
    const parsed = parseRecipientText('"Levi, Dana" <dana@company.co.il>, yossi@company.co.il')

    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toEqual({ email: 'dana@company.co.il', name: 'Levi, Dana', phone: null })
  })

  it('drops an English header row', () => {
    const parsed = parseRecipientText('email,name,phone\ndana@company.co.il,Dana Levi,052-123-4567')

    expect(parsed).toHaveLength(1)
    expect(parsed[0].email).toBe('dana@company.co.il')
  })

  it('drops a Hebrew header row', () => {
    const parsed = parseRecipientText('אימייל,שם\ndana@company.co.il,דנה לוי')

    expect(parsed).toHaveLength(1)
    expect(parsed[0].name).toBe('דנה לוי')
  })

  it('keeps a first row that is a real recipient', () => {
    const parsed = parseRecipientText('dana@company.co.il\nyossi@company.co.il')

    expect(parsed).toHaveLength(2)
  })

  it('survives Windows line endings', () => {
    expect(parseRecipientText('dana@company.co.il\r\nyossi@company.co.il\r\n')).toHaveLength(2)
  })
})

describe('folding every source into one list', () => {
  it('keeps the first mention of a person and counts the rest', () => {
    const { recipients, duplicates } = resolveRecipients([
      { email: 'dana@company.co.il', name: 'Dana', source: 'group' },
      { email: 'DANA@company.co.il', name: 'Dana Levi', source: 'import' },
    ])

    expect(recipients).toHaveLength(1)
    // The first source that carried them wins: the later listing is a
    // re-mention, not new information.
    expect(recipients[0].name).toBe('Dana')
    expect(recipients[0].source).toBe('group')
    expect(duplicates).toHaveLength(1)
  })

  it('separates the rows that cannot be used', () => {
    const { recipients, invalid, total } = resolveRecipients([
      { email: 'dana@company.co.il' },
      { email: 'not-an-address' },
    ])

    expect(recipients).toHaveLength(1)
    expect(invalid).toHaveLength(1)
    expect(invalid[0].email).toBe('not-an-address')
    // Every row handed over is accounted for.
    expect(total).toBe(2)
  })

  it('normalises empty names and phones to null', () => {
    const { recipients } = resolveRecipients([
      { email: 'dana@company.co.il', name: '   ', phone: '' },
    ])

    expect(recipients[0]).toEqual({
      email: 'dana@company.co.il',
      name: null,
      phone: null,
      source: 'manual',
    })
  })

  it('copes with nothing at all', () => {
    expect(resolveRecipients(null)).toEqual({
      recipients: [],
      duplicates: [],
      invalid: [],
      total: 0,
    })
  })
})

describe('csv output', () => {
  it('offers a header so nobody has to guess the column order', () => {
    expect(recipientCsvTemplate()).toBe('email,name,phone\n')
  })

  it('carries the error next to the row it belongs to', () => {
    const csv = recipientsToCsv([
      { email: 'dana@company.co.il', name: 'Dana Levi', status: 'sent', error: null },
      { email: 'yossi@company.co.il', name: 'Yossi', status: 'failed', error: 'Mailbox not found' },
    ])

    expect(csv.split('\n')).toEqual([
      'email,name,status,error',
      'dana@company.co.il,Dana Levi,sent,',
      'yossi@company.co.il,Yossi,failed,Mailbox not found',
    ])
  })

  it('quotes a cell that would otherwise break the row', () => {
    const csv = recipientsToCsv([{ email: 'a@b.co', name: 'Levi, Dana', status: 'sent', error: 'said "no"' }])

    expect(csv).toContain('"Levi, Dana"')
    expect(csv).toContain('"said ""no"""')
  })

  it('defuses a cell Excel would run as a formula', () => {
    // Recipient names and provider error strings are attacker-influenced, so a
    // leading =, +, - or @ is pushed out of formula position.
    const csv = recipientsToCsv([
      { email: 'a@b.co', name: '=HYPERLINK("http://evil","claim")', status: 'sent', error: null },
    ])

    expect(csv).toContain("'=HYPERLINK")
  })
})

describe('pruning a pasted list down to what can be sent', () => {
  // The import panel offers a "remove invalid" button. It has to prune using
  // the same parser the counts are computed with, or the badge it promises to
  // clear survives the click.
  const prune = (text: string) =>
    text
      .split(/\r?\n/)
      .map((line) => {
        if (line.trim() === '') return null

        const rows = splitRecipientsOnLine(line).map(parseRecipientLine).filter(Boolean)
        const kept = rows.filter((row) => isValidEmail(row.email))

        if (!kept.length) return null
        if (kept.length === rows.length) return line

        return kept.map((row) => (row.name ? `${row.name} <${row.email}>` : row.email)).join(', ')
      })
      .filter((line) => line !== null)
      .join('\n')

  it('drops a line that carries nothing usable', () => {
    expect(prune('dana@company.co.il\nnot-an-address\n')).toBe('dana@company.co.il')
  })

  it('keeps a good address that shared a line with a bad one', () => {
    // The whole-line filter this replaced threw the valid recipient away along
    // with the typo sitting next to it.
    expect(prune('Dana <dana@company.co.il>, Yossi <yossi@@broken>')).toBe(
      'Dana <dana@company.co.il>',
    )
  })

  it('leaves an intact line exactly as the user typed it', () => {
    const line = 'ronit@company.co.il, Ronit Bar, 052-234-5678'

    expect(prune(line)).toBe(line)
  })

  it('leaves nothing behind that the counter would still call invalid', () => {
    const pruned = prune('a@b.co\nbroken\nDana <dana@x.co>, oops@@\n')

    expect(resolveRecipients(parseRecipientText(pruned)).invalid).toEqual([])
  })
})

describe('per-recipient values from a spreadsheet', () => {
  // The shape of the question that went four paid messages without an answer:
  // one form, one batch, a different package and a different price for each
  // client on the list.
  const fields = [
    { id: 'pkg_1', name: 'חבילת השירות שנרכשה', type: 'text' },
    { id: 'fee_1', name: 'תמורה חודשית לפני מע"מ', type: 'number' },
    { id: 'intro_1', name: 'תנאים מרכזיים', type: 'nf-text' },
  ]

  it('offers a column for every field a value can actually reach', () => {
    // The paragraph carries an id like everything else and the server would
    // store a value against it, so it has to be excluded here or the sheet
    // invites five hundred rows of text that are silently ignored.
    expect(prefillableFields(fields).map(field => field.id)).toEqual(['pkg_1', 'fee_1'])
  })

  it('heads the template with what the person filling it can see', () => {
    const template = recipientCsvTemplate(['email', 'name', 'phone'], fields)

    // Not the ids. Being told to go and find an id is the failure this
    // replaces, so the file has to be fillable by someone who never learns
    // one exists.
    expect(template.trim()).toBe('email,name,phone,חבילת השירות שנרכשה,"תמורה חודשית לפני מע""מ"')
  })

  it('gives each recipient their own values', () => {
    const result = parseRecipientTable(
      [
        'email,name,חבילת השירות שנרכשה,תמורה חודשית לפני מע"מ',
        'a@co.il,לקוח א,חבילה 1,8000',
        'b@co.il,לקוח ב,חבילה 2,13000',
      ].join('\n'),
      fields,
    )

    expect(result?.recipients).toEqual([
      { email: 'a@co.il', name: 'לקוח א', phone: null, prefill: { pkg_1: 'חבילה 1', fee_1: '8000' } },
      { email: 'b@co.il', name: 'לקוח ב', phone: null, prefill: { pkg_1: 'חבילה 2', fee_1: '13000' } },
    ])
  })

  it('holds a blank cell in its place', () => {
    // The one that quietly ruins a batch: dropping the empty column shifts
    // every value after it onto the wrong question, and the document goes out
    // looking filled in and wrong.
    const result = parseRecipientTable(
      [
        'email,name,חבילת השירות שנרכשה,תמורה חודשית לפני מע"מ',
        'a@co.il,,,8000',
      ].join('\n'),
      fields,
    )

    expect(result?.recipients[0]).toEqual({
      email: 'a@co.il',
      name: null,
      phone: null,
      prefill: { fee_1: '8000' },
    })
  })

  it('accepts a field id as a heading, because other systems export them', () => {
    const result = parseRecipientTable('email,pkg_1\na@co.il,חבילה 1', fields)

    expect(result?.recipients[0].prefill).toEqual({ pkg_1: 'חבילה 1' })
  })

  it('never lets a form field capture the column the batch is addressed from', () => {
    const withEmailField = [...fields, { id: 'contact_1', name: 'email', type: 'email' }]

    const mapping = mapHeadings(['email'], withEmailField)

    expect(mapping).toEqual([{ column: 'email' }])
  })

  it('reports the headings it could not place', () => {
    const result = parseRecipientTable(
      'email,חבילת השירות שנרכשה,מספר לקוח\na@co.il,חבילה 1,4471',
      fields,
    )

    // Said out loud rather than dropped: a column that was typed and then
    // ignored is how someone concludes the feature does not work.
    expect(result?.ignored).toEqual(['מספר לקוח'])
  })

  it('leaves a pasted list to the forgiving parser', () => {
    // No header naming an address, so this is a paste and not a table.
    // Guessing which column is the address is the mistake the template exists
    // to prevent.
    expect(parseRecipientTable('Dana <dana@co.il>\nyossi@co.il', fields)).toBeNull()

    // A header, but nothing on it that a value could reach.
    expect(parseRecipientTable('email,name\na@co.il,Dana', fields)).toBeNull()

    // A form with nothing fillable cannot carry values at all.
    expect(parseRecipientTable('email,x\na@co.il,1', [])).toBeNull()
  })

  it('reads a row as one person even when a value column holds an address', () => {
    // A form asking for a billing address routinely does this, and the
    // forgiving parser would read the row as a list of two people — turning
    // one client's contract into two half-addressed ones.
    const withEmailValue = [...fields, { id: 'billing_1', name: 'דוא"ל לחשבונית', type: 'email' }]

    const result = parseRecipientTable(
      'email,חבילת השירות שנרכשה,דוא"ל לחשבונית\na@co.il,חבילה 1,billing@co.il',
      withEmailValue,
    )

    expect(result?.recipients).toEqual([
      {
        email: 'a@co.il',
        name: null,
        phone: null,
        prefill: { pkg_1: 'חבילה 1', billing_1: 'billing@co.il' },
      },
    ])
  })

  it('keeps a quoted comma inside one cell', () => {
    expect(splitRow('a@co.il,"Levi, Dana",חבילה 1')).toEqual(['a@co.il', 'Levi, Dana', 'חבילה 1'])
  })

  it('reads a quote that is part of a Hebrew word rather than a delimiter', () => {
    // `מע"מ` is how VAT is written, so a price column headed with it is
    // ordinary. Treating that quote as an opening delimiter swallows the rest
    // of the row into one cell, and the column silently stops arriving.
    expect(splitRow('a@co.il,תמורה לפני מע"מ,8000')).toEqual(['a@co.il', 'תמורה לפני מע"מ', '8000'])
  })

  it('reads back the template it just wrote', () => {
    // A spreadsheet re-exports our own header with the inner quote doubled.
    // The round trip has to survive, or the file we handed the user is the one
    // file we cannot read.
    const heading = 'תמורה חודשית לפני מע"מ'
    const template = recipientCsvTemplate(['email'], [{ id: 'fee_1', name: heading, type: 'number' }])

    expect(splitRow(template.trim())).toEqual(['email', heading])
  })
})

describe("the shapes that actually arrive", () => {
  // The picker is fed by `GET /open/workspaces/{id}/bulk-sends/forms`, whose
  // response is an explicit literal rather than the form model. Every test
  // above builds fields by hand, so all of them passed while the endpoint sent
  // no fields at all and the feature could not work for anyone.
  const fromApi = [
    { id: "pkg_1", name: "חבילת השירות שנרכשה", type: "text" },
    { id: "fee_1", name: "תמורה חודשית לפני מע\"מ", type: "number" },
  ]

  it("fills from the form payload the picker is actually given", () => {
    const parsed = parseRecipientTable(
      'email,name,חבילת השירות שנרכשה,תמורה חודשית לפני מע"מ\n' +
        "a@co.il,לקוח א,חבילה 1,8000",
      fromApi,
    )

    expect(parsed?.recipients[0].prefill).toEqual({
      pkg_1: "חבילה 1",
      fee_1: "8000",
    })
  })

  it("does not swallow a field that shares a name with the recipient column", () => {
    // Forms asking for "שם" are entirely ordinary — the template we generate
    // puts that column next to the recipient's own name.
    const fields = [{ id: "sig_name", name: "שם", type: "text" }]
    const header = recipientCsvTemplate(["email", "name"], fields)
    const parsed = parseRecipientTable(`${header}\na@co.il,לקוח א,דנה לוי`, fields)

    expect(parsed?.mapped.map((f) => f.id)).toEqual(["sig_name"])
    expect(parsed?.recipients[0].name).toBe("לקוח א")
    expect(parsed?.recipients[0].prefill).toEqual({ sig_name: "דנה לוי" })
  })

  it("refuses a row a thousands separator has shifted", () => {
    // 8,000 is two cells. Filling from it prices the contract at 8, and the
    // row otherwise looks perfectly valid.
    const parsed = parseRecipientTable(
      'email,name,חבילת השירות שנרכשה,תמורה חודשית לפני מע"מ\n' +
        "a@co.il,לקוח א,חבילה 1,8,000",
      fromApi,
    )

    expect(parsed?.ragged).toHaveLength(1)
    expect(parsed?.recipients[0].prefill).toBeUndefined()
    expect(parsed?.recipients[0].email).toBe("a@co.il")
  })

  it("still reads a quoted value written with a space after the comma", () => {
    const parsed = parseRecipientTable(
      "email,name,חבילת השירות שנרכשה\n" + 'a@co.il, "לוי, דנה", חבילה 1',
      fromApi,
    )

    expect(parsed?.ragged).toEqual([])
    expect(parsed?.recipients[0].name).toBe("לוי, דנה")
    expect(parsed?.recipients[0].prefill).toEqual({ pkg_1: "חבילה 1" })
  })
})
