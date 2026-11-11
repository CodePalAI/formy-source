// Formy repeatable groups — the shared reader every record surface uses.
//
// Regression context: a group answer is the only answer on a form that is not
// a scalar. Rendered by the generic cell renderer it prints `[object Object]`;
// joined generically it prints `a, 100, b, 100` — three budget allocations
// flattened into six bare values with nothing saying which amount belongs to
// which line. `lib/forms/repeaterAnswer.js` is the one reader shared by the
// submissions table, the mobile cards, the answer reader and the PDF, and it
// mirrors `App\Service\Forms\RepeaterDisplay` on the API side.
//
// The rule these tests defend hardest: the entry count this produces is the
// number of report rows `SubmissionRowExpander` writes for the same answer. If
// the table says two allocations where the spreadsheet has three, the owner
// has no way to tell which surface is lying.

import { describe, it, expect } from 'vitest'

import {
  REPEATER_SNAPSHOT_KEY,
  REPEATER_SNAPSHOT_ROW_KEY,
  repeaterAnswerRows,
  repeaterAnswerSummary,
  repeaterAnswerTotal,
  repeaterCellText,
  repeaterEntryCells,
  repeaterEntryCount,
  repeaterEntryLines,
  repeaterFilledEntries,
  repeaterReadFields,
  repeaterReadName,
  repeaterReadTotals,
  repeaterSnapshotOf,
} from '../../lib/forms/repeaterAnswer.js'

const SECTION = 'sect-1'
const AMOUNT = 'amt-1'

const property = {
  id: 'group-1',
  name: 'פירוט תקציבי',
  type: 'repeater',
  total_field: AMOUNT,
  total_label: 'סה״כ החשבונית',
  repeater: {
    fields: [
      { id: SECTION, name: 'סעיף תקציבי', type: 'text' },
      { id: AMOUNT, name: 'סכום', type: 'number', decimal_places: 2 },
    ],
  },
}

const snapshot = {
  version: 1,
  groups: {
    'group-1': {
      name: 'פירוט תקציבי (מרץ)',
      entry_label: 'סעיף',
      total_field: AMOUNT,
      total_label: 'סך ההקצאות',
      fields: [
        { id: SECTION, name: 'סעיף תקציבי במרץ', type: 'text' },
        { id: AMOUNT, name: 'סכום במרץ', type: 'number', decimal_places: 2 },
      ],
    },
  },
}

const answer = [
  { [SECTION]: 'א', [AMOUNT]: 100 },
  { [SECTION]: 'ב', [AMOUNT]: 100 },
  { [SECTION]: 'ג', [AMOUNT]: 100 },
]

describe('repeaterSnapshotOf', () => {
  it('reads the flattened table row, where the resource envelope is gone', () => {
    expect(repeaterSnapshotOf({ [REPEATER_SNAPSHOT_ROW_KEY]: snapshot })).toBe(snapshot)
  })

  it('reads a FormSubmissionResource, where the snapshot sits outside `data`', () => {
    expect(repeaterSnapshotOf({ data: {}, meta: { [REPEATER_SNAPSHOT_KEY]: snapshot } })).toBe(snapshot)
  })

  it('prefers the flattened key, so one object carrying both stays predictable', () => {
    const flat = { groups: {} }

    expect(repeaterSnapshotOf({
      [REPEATER_SNAPSHOT_ROW_KEY]: flat,
      meta: { [REPEATER_SNAPSHOT_KEY]: snapshot },
    })).toBe(flat)
  })

  it('returns null rather than throwing for anything else', () => {
    expect(repeaterSnapshotOf(null)).toBeNull()
    expect(repeaterSnapshotOf('nope')).toBeNull()
    expect(repeaterSnapshotOf({ meta: { other: 1 } })).toBeNull()
    expect(repeaterSnapshotOf({ [REPEATER_SNAPSHOT_ROW_KEY]: 'nope' })).toBeNull()
  })
})

describe('repeaterReadFields', () => {
  it('reads a response under the labels it was collected with, not today\'s', () => {
    expect(repeaterReadFields(property, snapshot).map(field => field.name))
      .toEqual(['סעיף תקציבי במרץ', 'סכום במרץ'])
  })

  it('falls back to the live definition for responses collected before snapshots', () => {
    expect(repeaterReadFields(property, null).map(field => field.name))
      .toEqual(['סעיף תקציבי', 'סכום'])
  })

  it('falls back when the snapshot has no entry for this group', () => {
    expect(repeaterReadFields(property, { version: 1, groups: {} }).map(field => field.id))
      .toEqual([SECTION, AMOUNT])
  })

  it('ignores pinned entries with no id, which cannot address an answer', () => {
    const broken = { version: 1, groups: { 'group-1': { fields: [{ name: 'ללא מזהה' }] } } }

    expect(repeaterReadFields(property, broken).map(field => field.id)).toEqual([SECTION, AMOUNT])
  })

  it('returns an empty list for a property that is not a group', () => {
    expect(repeaterReadFields({ id: 'x', type: 'text' }, null)).toEqual([])
  })

  it('retains archived calculation labels when an older response has no snapshot', () => {
    const fields = repeaterReadFields({
      ...property,
      repeater: {
        fields: property.repeater.fields,
        removed_fields: [{ id: 'report', type: 'computed', name: 'סכום לדוח', hidden: true }],
      },
    }, null)
    expect(fields.map(field => field.id)).toEqual([SECTION, AMOUNT, 'report'])
    expect(repeaterEntryCells({ report: -100 }, fields)).toEqual([{ id: 'report', label: 'סכום לדוח', text: '-100' }])
  })
})

describe('repeaterReadName and repeaterReadTotals', () => {
  it('keeps the pinned group name', () => {
    expect(repeaterReadName(property, snapshot)).toBe('פירוט תקציבי (מרץ)')
    expect(repeaterReadName(property, null)).toBe('פירוט תקציבי')
    expect(repeaterReadName({ id: 'x' }, null)).toBe('')
  })

  it('keeps the totals rule as it stood, so removing it later rewrites nothing', () => {
    expect(repeaterReadTotals(property, snapshot)).toEqual({
      totalField: AMOUNT,
      totalLabel: 'סך ההקצאות',
      entryLabel: 'סעיף',
    })
  })

  it('falls back to the live rule with no snapshot', () => {
    expect(repeaterReadTotals(property, null)).toEqual({
      totalField: AMOUNT,
      totalLabel: 'סה״כ החשבונית',
      entryLabel: null,
    })
  })
})

describe('repeaterCellText', () => {
  it('keeps `0` and `false`, which are answers', () => {
    expect(repeaterCellText(0)).toBe('0')
    expect(repeaterCellText(false)).not.toBe('')
  })

  it('drops only genuinely absent values', () => {
    expect(repeaterCellText(null)).toBe('')
    expect(repeaterCellText(undefined)).toBe('')
    expect(repeaterCellText('   ')).toBe('')
  })

  it('renders a boolean as a word when a translator is available', () => {
    const t = (key: string) => (key === 'common.yes' ? 'כן' : 'לא')

    expect(repeaterCellText(true, null, { t })).toBe('כן')
    expect(repeaterCellText(false, null, { t })).toBe('לא')
  })

  it('joins a multi-select without losing a choice', () => {
    expect(repeaterCellText(['א', 'ב'])).toBe('א, ב')
  })

  it('flattens a nested object rather than printing [object Object]', () => {
    expect(repeaterCellText({ a: 'ראשון', b: 'שני' })).toBe('ראשון, שני')
  })

  it('shows a date the way its own field is configured to show it', () => {
    const field = { id: 'd', type: 'date', date_format: 'dd/MM/yyyy' }

    expect(repeaterCellText('2026-03-04', field, { locale: 'he' })).toBe('04/03/2026')
  })

  it('returns an unparseable date untouched instead of "Invalid Date"', () => {
    expect(repeaterCellText('לא תאריך', { id: 'd', type: 'date' })).toBe('לא תאריך')
  })

  it('keeps date-only invoice cells on the entered day in other timezones', () => {
    const original = process.env.TZ
    try {
      process.env.TZ = 'America/Los_Angeles'
      expect(repeaterCellText('2026-03-01', { type: 'date', date_format: 'dd/MM/yyyy' })).toBe('01/03/2026')
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  it('uses the same calculation formatter for reporting cells, including hidden ones', () => {
    expect(repeaterCellText(-100, { type: 'computed', hidden: true, display_template: '{value} ₪' })).toBe('-100 ₪')
    expect(repeaterCellText(12600, { type: 'computed', mode: 'time_difference', output_format: 'clock' })).toBe('03:30')
  })
})

describe('repeaterFilledEntries', () => {
  it('counts exactly the entries the server turns into report rows', () => {
    expect(repeaterEntryCount(answer)).toBe(3)
  })

  it('drops blank entries the respondent added and left alone', () => {
    expect(repeaterEntryCount([
      { [SECTION]: 'א', [AMOUNT]: 100 },
      { [SECTION]: '', [AMOUNT]: null },
      { [SECTION]: '   ', [AMOUNT]: undefined },
    ])).toBe(1)
  })

  // The parity rule. `RepeaterDisplay::cellText(false)` returns the translated
  // "no", so the server counts an entry holding only `false` as filled and
  // writes a row for it. Counting it as empty here would show one fewer item
  // in the table than the spreadsheet received.
  it('counts an entry whose only answer is `false`, matching the server', () => {
    expect(repeaterEntryCount([{ checked: false }])).toBe(1)
    expect(repeaterEntryCount([{ amount: 0 }])).toBe(1)
  })

  it('ignores anything that is not an object', () => {
    expect(repeaterFilledEntries(['x', 5, null, []] as unknown[])).toEqual([])
    expect(repeaterFilledEntries(null)).toEqual([])
    expect(repeaterFilledEntries({ [SECTION]: 'א' })).toEqual([])
  })
})

describe('repeaterEntryCells', () => {
  const fields = repeaterReadFields(property, null)

  it('orders cells by the definition, not by the answer\'s key order', () => {
    const cells = repeaterEntryCells({ [AMOUNT]: 100, [SECTION]: 'א' }, fields)

    expect(cells.map(cell => cell.id)).toEqual([SECTION, AMOUNT])
    expect(cells.map(cell => cell.label)).toEqual(['סעיף תקציבי', 'סכום'])
  })

  it('still shows an answer whose child definition is gone, unlabelled', () => {
    const cells = repeaterEntryCells({ [SECTION]: 'א', 'deleted-1': 'ערך יתום' }, fields)

    expect(cells.at(-1)).toEqual({ id: 'deleted-1', label: '', text: 'ערך יתום' })
  })

  it('skips a child the respondent left empty', () => {
    expect(repeaterEntryCells({ [SECTION]: 'א', [AMOUNT]: null }, fields).map(cell => cell.id))
      .toEqual([SECTION])
  })

  it('returns nothing for a non-object entry', () => {
    expect(repeaterEntryCells('nope', fields)).toEqual([])
  })
})

describe('repeaterAnswerRows and repeaterEntryLines', () => {
  const fields = repeaterReadFields(property, snapshot)

  it('numbers entries from one, under their pinned labels', () => {
    const rows = repeaterAnswerRows(answer, fields)

    expect(rows.map(row => row.position)).toEqual([1, 2, 3])
    expect(rows[0].cells.map(cell => `${cell.label}: ${cell.text}`))
      .toEqual(['סעיף תקציבי במרץ: א', 'סכום במרץ: 100'])
  })

  it('gives every row a stable key so a list re-renders without shuffling', () => {
    expect(new Set(repeaterAnswerRows(answer, fields).map(row => row.key)).size).toBe(3)
  })

  it('writes one readable line per entry for surfaces with no room for a table', () => {
    expect(repeaterEntryLines(answer, fields)).toEqual([
      'סעיף תקציבי במרץ: א, סכום במרץ: 100',
      'סעיף תקציבי במרץ: ב, סכום במרץ: 100',
      'סעיף תקציבי במרץ: ג, סכום במרץ: 100',
    ])
  })
})

describe('repeaterAnswerTotal', () => {
  const fields = repeaterReadFields(property, null)
  const totals = repeaterReadTotals(property, null)

  it('sums the nominated column', () => {
    expect(repeaterAnswerTotal(answer, fields, totals)).toMatchObject({ sum: 300, formatted: '300.00' })
  })

  // 100.10 + 100.10 + 99.80 is 300.00000000000006 in binary floating point.
  // This feature exists to allocate money; an owner reconciling against an
  // invoice must not be shown that.
  it('corrects binary floating point at the field\'s own precision', () => {
    const cents = [
      { [SECTION]: 'א', [AMOUNT]: 100.1 },
      { [SECTION]: 'ב', [AMOUNT]: 100.1 },
      { [SECTION]: 'ג', [AMOUNT]: 99.8 },
    ]

    expect(repeaterAnswerTotal(cents, fields, totals)).toMatchObject({ sum: 300, formatted: '300.00' })
  })

  it('reads numbers that arrived as strings', () => {
    expect(repeaterAnswerTotal([{ [AMOUNT]: '100' }, { [AMOUNT]: '50.5' }], fields, totals))
      .toMatchObject({ sum: 150.5 })
  })

  it('returns null when the owner nominated no column', () => {
    expect(repeaterAnswerTotal(answer, fields, { totalField: null })).toBeNull()
  })

  // The editor never writes `decimal_places` onto a child field, so this — not
  // the annotated fixture above — is the shape every real form arrives in. The
  // running total the respondent watches falls back to two decimals, and this
  // is the same sum read back in the table, the answer reader and the PDF. If
  // the two defaults disagree, someone allocating 100.75 twice is told 201.50
  // while filling in and the owner later reads 202 off the record.
  it('matches the running total on a field authored without a precision', () => {
    const authored = [{ id: AMOUNT, name: 'סכום', type: 'number' }]

    expect(repeaterAnswerTotal([{ [AMOUNT]: '100.75' }, { [AMOUNT]: '100.75' }], authored, totals))
      .toMatchObject({ sum: 201.5, decimals: 2, formatted: '201.50' })

    expect(repeaterAnswerTotal([{ [AMOUNT]: '100.55' }, { [AMOUNT]: '100.55' }], authored, totals))
      .toMatchObject({ sum: 201.1, formatted: '201.10' })
  })

  // `Number('')` is 0 in JavaScript. Counting a blank cell as zero would let a
  // group where nobody entered an amount report a confident total of 0.00, and
  // would disagree with `RepeaterValidationRule::toDecimal()`, which skips it.
  it('returns null rather than a misleading zero when nothing numeric was given', () => {
    expect(repeaterAnswerTotal([{ [SECTION]: 'א' }], fields, totals)).toBeNull()
    expect(repeaterAnswerTotal([{ [AMOUNT]: '' }, { [AMOUNT]: '  ' }], fields, totals)).toBeNull()
    expect(repeaterAnswerTotal([{ [AMOUNT]: true }], fields, totals)).toBeNull()
    expect(repeaterAnswerTotal([{ [AMOUNT]: ['1', '2'] }], fields, totals)).toBeNull()
  })

  it('skips the blank cells and sums the rest', () => {
    expect(repeaterAnswerTotal(
      [{ [AMOUNT]: 100 }, { [SECTION]: 'ב' }, { [AMOUNT]: 50 }],
      fields,
      totals,
    )).toMatchObject({ sum: 150 })
  })

  it('labels the total with the owner\'s wording, falling back to the column name', () => {
    expect(repeaterAnswerTotal(answer, fields, totals)?.label).toBe('סה״כ החשבונית')
    expect(repeaterAnswerTotal(answer, fields, { totalField: AMOUNT })?.label).toBe('סכום')
  })
})

describe('repeaterAnswerSummary', () => {
  it('is what a table cell shows: how many, and the total if there is one', () => {
    expect(repeaterAnswerSummary(answer, property, snapshot)).toMatchObject({
      count: 3,
      total: { sum: 300, label: 'סך ההקצאות' },
    })
  })

  it('reports nothing for an unanswered group instead of throwing', () => {
    expect(repeaterAnswerSummary(null, property, null)).toEqual({ count: 0, total: null })
  })
})
