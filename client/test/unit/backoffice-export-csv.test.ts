import { describe, it, expect } from 'vitest'
import { escapeCsvCell, toCsv, EXPORT_PAGE_SIZE, EXPORT_ROW_CAP } from '../../composables/useBackofficeExport.js'

/**
 * The backoffice export feeds real spreadsheets opened by non-technical
 * operators, so the two things that actually matter are that a cell can never
 * become executable and that the row structure survives free-text fields.
 */
describe('escapeCsvCell', () => {
  it('renders nullish values as an empty cell', () => {
    expect(escapeCsvCell(null)).toBe('')
    expect(escapeCsvCell(undefined)).toBe('')
  })

  it('keeps plain values untouched', () => {
    expect(escapeCsvCell('formy')).toBe('formy')
    expect(escapeCsvCell(42)).toBe('42')
    expect(escapeCsvCell(0)).toBe('0')
    expect(escapeCsvCell(false)).toBe('false')
  })

  it('preserves Hebrew text verbatim', () => {
    expect(escapeCsvCell('טופס יצירת קשר')).toBe('טופס יצירת קשר')
  })

  it.each([
    ['=1+1', "'=1+1"],
    ['+1234', "'+1234"],
    ['-1+2', "'-1+2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['=cmd|\' /C calc\'!A0', '\'=cmd|\' /C calc\'!A0'],
  ])('neutralises the formula sigil in %s', (input, expected) => {
    expect(escapeCsvCell(input)).toBe(expected)
  })

  it('does not treat a sigil in the middle of a value as a formula', () => {
    expect(escapeCsvCell('a=b')).toBe('a=b')
    expect(escapeCsvCell('user@formy.co.il')).toBe('user@formy.co.il')
  })

  it('quotes and doubles embedded quotes', () => {
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""')
  })

  it('quotes values containing a comma or semicolon', () => {
    expect(escapeCsvCell('Doe, Jane')).toBe('"Doe, Jane"')
    expect(escapeCsvCell('a;b')).toBe('"a;b"')
  })

  it('flattens newlines and tabs so a cell cannot forge a new row', () => {
    expect(escapeCsvCell('line one\nline two')).toBe('line one line two')
    expect(escapeCsvCell('line one\r\nline two')).toBe('line one line two')
    expect(escapeCsvCell('a\tb')).toBe('a b')
  })

  it('serialises objects rather than emitting [object Object]', () => {
    expect(escapeCsvCell({ a: 1 })).toBe('"{""a"":1}"')
  })
})

describe('toCsv', () => {
  const columns = [
    { label: 'Name', value: (row: { name: string }) => row.name },
    { label: 'Email', value: (row: { email: string }) => row.email },
  ]

  it('emits a header row followed by CRLF-separated data rows', () => {
    const csv = toCsv(columns, [
      { name: 'Jane', email: 'jane@formy.co.il' },
      { name: 'Doe, John', email: 'john@formy.co.il' },
    ])

    expect(csv).toBe(
      'Name,Email\r\n'
      + 'Jane,jane@formy.co.il\r\n'
      + '"Doe, John",john@formy.co.il',
    )
  })

  it('emits only the header when there are no rows', () => {
    expect(toCsv(columns, [])).toBe('Name,Email')
  })

  it('escapes header labels too', () => {
    expect(toCsv([{ label: 'Plan, tier', value: () => '' }], [])).toBe('"Plan, tier"')
  })
})

describe('export guard rails', () => {
  it('pages at a size the API accepts and caps total rows', () => {
    expect(EXPORT_PAGE_SIZE).toBeLessThanOrEqual(100)
    expect(EXPORT_ROW_CAP).toBeGreaterThan(EXPORT_PAGE_SIZE)
  })
})
