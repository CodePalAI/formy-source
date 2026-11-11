import { describe, expect, it } from 'vitest'
import {
  groupingColumns,
  groupingPreview,
  normalizeGroupValue,
  numberRecipientText,
  parseRecipientSheet,
  readImport,
  recipientsToCsv,
  resolveRecipients,
  rowsToFixCsv,
  suggestGroupingColumn,
} from '../../lib/bulk-send/recipients.js'

// One row per signer, the owners of an apartment one under the other. Two
// owners of apartment 1 share a mailbox, which is ordinary for a couple.
const APARTMENTS = [
  'דירה,שם,מייל,טלפון',
  '1,דנה לוי,levi@example.test,050-1234567',
  '1,יוסי לוי,levi@example.test,',
  '2,רון כהן,ron@example.test,052-7654321',
  '3,מיכל,michal@example.test,',
  '3,אבי,avi@example.test,',
  '3,נועה,noa@example.test,',
].join('\n')

describe('numbering rows the way the sheet does', () => {
  it('numbers each line as its row, the header being row 1', () => {
    const rows = numberRecipientText('email,name\ndana@x.co,Dana\nyossi@x.co,Yossi')

    expect(rows.map(({ row, email }) => [row, email])).toEqual([
      [2, 'dana@x.co'],
      [3, 'yossi@x.co'],
    ])
  })

  it('keeps counting across blank lines, so the number matches the file', () => {
    const rows = numberRecipientText('dana@x.co\n\nyossi@x.co')

    expect(rows.map(({ row }) => row)).toEqual([1, 3])
  })

  it('gives people pasted on one line that line\'s number', () => {
    const rows = numberRecipientText('Dana <dana@x.co>, Yossi <yossi@x.co>\nron@x.co')

    expect(rows.map(({ row, email }) => [row, email])).toEqual([
      [1, 'dana@x.co'],
      [1, 'yossi@x.co'],
      [2, 'ron@x.co'],
    ])
  })
})

describe('reading a sheet by its headings', () => {
  it('keeps every cell in its column, so an apartment number never becomes a phone', () => {
    const sheet = parseRecipientSheet(APARTMENTS)

    expect(sheet).not.toBeNull()
    expect(sheet.rows[0]).toMatchObject({
      row: 2,
      email: 'levi@example.test',
      name: 'דנה לוי',
      phone: '050-1234567',
    })
    expect(sheet.rows[1]).toMatchObject({ row: 3, name: 'יוסי לוי', phone: null })
    expect(sheet.rows[0].cells[0]).toBe('1')
  })

  it('leaves a list with no address heading to the forgiving parser', () => {
    expect(parseRecipientSheet('dana@x.co,Dana\nyossi@x.co,Yossi')).toBeNull()
  })
})

describe('the columns rows can be grouped by', () => {
  it('offers every column but the signer\'s own address, name and phone', () => {
    const sheet = parseRecipientSheet('דירה,שם,מייל,טלפון,קומה\n1,דנה,d@x.co,,2')

    expect(groupingColumns(sheet).map(({ heading }) => heading)).toEqual(['דירה', 'קומה'])
  })

  it('offers a column that also fills a field, since an apartment number is usually both', () => {
    const fields = [{ id: 'apt', type: 'text', name: 'דירה' }]
    const sheet = parseRecipientSheet('דירה,מייל\n1,d@x.co', fields)

    expect(groupingColumns(sheet).map(({ heading }) => heading)).toEqual(['דירה'])
  })

  it('offers a heading used twice once', () => {
    const sheet = parseRecipientSheet('הערה,מייל,הערה\na,d@x.co,b')

    expect(groupingColumns(sheet)).toEqual([{ index: 0, heading: 'הערה' }])
  })
})

describe('suggesting a column to group by', () => {
  it('suggests a heading that names the idea, when its values repeat', () => {
    expect(suggestGroupingColumn(parseRecipientSheet(APARTMENTS))).toBe('דירה')
  })

  it('suggests nothing when every value is different, since grouping would change nothing', () => {
    const sheet = parseRecipientSheet('דירה,מייל\n1,a@x.co\n2,b@x.co\n3,c@x.co')

    expect(suggestGroupingColumn(sheet)).toBeNull()
  })

  it('suggests an unnamed column whose repeats sit one under the other', () => {
    const sheet = parseRecipientSheet('תיק,מייל\nA-100,a@x.co\nA-100,b@x.co\nB-200,c@x.co')

    expect(suggestGroupingColumn(sheet)).toBe('תיק')
  })

  it('does not suggest an unnamed column whose repeats are scattered', () => {
    const sheet = parseRecipientSheet('בניין,מייל\nא,a@x.co\nב,b@x.co\nא,c@x.co')

    expect(suggestGroupingColumn(sheet)).toBeNull()
  })

  it('does not suggest a value column just because two people share a price', () => {
    const fields = [{ id: 'price', type: 'number', name: 'מחיר' }]
    const sheet = parseRecipientSheet('מחיר,מייל\n100,a@x.co\n100,b@x.co', fields)

    expect(suggestGroupingColumn(sheet)).toBeNull()
  })
})

describe('reading the import as it is sent', () => {
  it('numbers a plain pasted list and sends no group', () => {
    const { sheet, rows, groupColumn } = readImport('dana@x.co\nbroken', [], { groupColumn: 'דירה' })

    expect(sheet).toBeNull()
    expect(groupColumn).toBeNull()
    expect(rows).toEqual([
      { email: 'dana@x.co', name: null, phone: null, row: 1 },
      { email: 'broken', name: null, phone: null, row: 2 },
    ])
  })

  it('sends every row, the bad ones included, for the row check to name', () => {
    const { rows } = readImport('מייל,שם\nd@x.co,Dana\nbroken,Yossi\nd@x.co,Dana')

    expect(rows.map(({ row, email }) => [row, email])).toEqual([
      [2, 'd@x.co'],
      [3, 'broken'],
      [4, 'd@x.co'],
    ])
    expect(rows.every((row) => !('group' in row))).toBe(true)
  })

  it('carries each row\'s group value when grouping by a column', () => {
    const { rows, groupColumn } = readImport(APARTMENTS, [], { groupColumn: 'דירה' })

    expect(groupColumn).toBe('דירה')
    expect(rows.map(({ row, group, email }) => [row, group, email])).toEqual([
      [2, '1', 'levi@example.test'],
      [3, '1', 'levi@example.test'],
      [4, '2', 'ron@example.test'],
      [5, '3', 'michal@example.test'],
      [6, '3', 'avi@example.test'],
      [7, '3', 'noa@example.test'],
    ])
  })

  it('carries a blank group as blank, for the server to name', () => {
    const { rows } = readImport('דירה,מייל\n,d@x.co', [], { groupColumn: 'דירה' })

    expect(rows[0].group).toBe('')
  })

  it('ignores a grouping column the sheet no longer has', () => {
    const { rows, groupColumn } = readImport('קומה,מייל\n1,d@x.co', [], { groupColumn: 'דירה' })

    expect(groupColumn).toBeNull()
    expect('group' in rows[0]).toBe(false)
  })

  it('never groups by the address column', () => {
    const { groupColumn } = readImport(APARTMENTS, [], { groupColumn: 'מייל' })

    expect(groupColumn).toBeNull()
  })
})

describe('what grouping would make of the rows', () => {
  it('compares group values the way the server does', () => {
    expect(normalizeGroupValue('  Apt\u00A0 4 ')).toBe('apt 4')
    expect(normalizeGroupValue(null)).toBe('')
  })

  it('counts documents and signers', () => {
    const { rows } = readImport(APARTMENTS, [], { groupColumn: 'דירה' })

    expect(groupingPreview(rows)).toEqual({ documents: 3, signers: 6, missing: 0, overfull: [] })
  })

  it('names the documents with more signers than the form has places for', () => {
    const { rows } = readImport(APARTMENTS, [], { groupColumn: 'דירה' })

    expect(groupingPreview(rows, 2).overfull).toEqual([{ group: '3', count: 3 }])
  })

  it('counts a row with no group value as a document of its own', () => {
    const preview = groupingPreview([
      { group: 'A', email: 'a@x.co' },
      { group: ' a ', email: 'b@x.co' },
      { group: '', email: 'c@x.co' },
    ])

    expect(preview).toMatchObject({ documents: 2, signers: 3, missing: 1 })
  })
})

describe('folding grouped rows', () => {
  it('keeps two signers who share an address, since each signs in their own turn', () => {
    const entries = [{ email: 'levi@example.test' }, { email: 'LEVI@example.test' }]

    expect(resolveRecipients(entries, { grouped: true }).recipients).toHaveLength(2)
    expect(resolveRecipients(entries).duplicates).toHaveLength(1)
  })
})

describe('the file of rows to fix', () => {
  it('puts the row and its problem first, before the row exactly as imported', () => {
    const text = 'email,name,price\ndana@x.co,Dana,100\nbad,Yossi,=SUM(A1)\nron@x.co,Ron,8,000'
    const csv = rowsToFixCsv(text, [
      { row: 4, issues: [{ code: 'phone_unparseable' }] },
      { row: 3, issues: [{ code: 'invalid_email' }] },
      { row: 99, issues: [{ code: 'invalid_email' }] },
    ], { rowHeading: 'שורה', problemHeading: 'בעיה' })

    expect(csv).toBe([
      '\uFEFFשורה,בעיה,email,name,price',
      // A cell a spreadsheet would run as a formula is defused.
      "3,invalid_email,bad,Yossi,'=SUM(A1)",
      // A shifted row keeps all its cells, and its problem stays in place.
      '4,phone_unparseable,ron@x.co,Ron,8,000',
    ].join('\n'))
  })

  it('describes each row with the words it is given', () => {
    const csv = rowsToFixCsv('email\nbad', [{ row: 2, issues: [{ code: 'invalid_email' }] }], {
      describe: (problem) => `problem on ${problem.row}`,
    })

    expect(csv.split('\n')[1]).toBe('2,problem on 2,bad')
  })

  it('carries a list with no header as whole lines', () => {
    const csv = rowsToFixCsv('dana@x.co\nbroken', [{ row: 2, issues: [{ code: 'invalid_email' }] }], {
      lineHeading: 'שורה מקורית',
    })

    expect(csv).toBe('\uFEFFrow,problem,שורה מקורית\n2,invalid_email,broken')
  })
})

describe('csv output for Excel', () => {
  it('starts with a byte-order mark only when asked', () => {
    expect(recipientsToCsv([{ email: 'a@x.co' }], ['email'], { bom: true })).toBe('\uFEFFemail\na@x.co')
    expect(recipientsToCsv([{ email: 'a@x.co' }], ['email'])).toBe('email\na@x.co')
  })
})
