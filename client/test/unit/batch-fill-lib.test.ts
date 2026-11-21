import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { guessMapping, listToCsv, looksLikeHeader, parseTable, raggedRows, readNumber } from '~/lib/batch-fill/parse.js'
import { israelDate, israelMonthStart, lacksResponseSince, lastResponseLabel } from '~/lib/batch-fill/status.js'
import { hiddenSelected, selectVisible, selectionTotals } from '~/lib/batch-fill/selection.js'
import { applyBlock, applyBlockToShown, createHistory, moveCursor, startsTyping } from '~/lib/batch-fill/grid-model.js'
import { initialSharedValues, PERIOD_NAME } from '~/lib/batch-fill/shared-values.js'
import { createdSubmissionIds, isRunActive, itemsByRow, numberRange, runProgress } from '~/lib/batch-fill/runs.js'
import { detectDelimiter, mapHeadings, splitRow } from '~/lib/bulk-send/recipients.js'

/**
 * Batch fill (מילוי מרוכז) on the client: reading a pasted roster, the grid's
 * keyboard and undo model, selection totals, "no response since" in Israel's
 * calendar, the first values of a new round, and reading a run. The server
 * re-reads every value; these decide what the owner sees before it does.
 */

const fields = [
  { id: 'payer', name: 'התקבל מאת', type: 'text' },
  { id: 'apt', name: 'מספר דירה', type: 'text' },
  { id: 'amount', name: 'סכום', type: 'number' },
  { id: 'email', name: 'אימייל', type: 'email' },
]

describe('reading a pasted roster', () => {
  it('splits an Excel paste on tabs, so "1,450" stays one amount', () => {
    const { delimiter, rows } = parseTable('התקבל מאת\tמספר דירה\tסכום\nמשה כהן\t1\t1,450\nרינה לוי\t2\t₪350\n')

    expect(delimiter).toBe('\t')
    expect(rows).toEqual([
      ['התקבל מאת', 'מספר דירה', 'סכום'],
      ['משה כהן', '1', '1,450'],
      ['רינה לוי', '2', '₪350'],
    ])
  })

  it('takes a comma or semicolon only when every line splits the same way', () => {
    expect(detectDelimiter(['a;b;c', 'd;e;f'])).toBe(';')
    expect(detectDelimiter(['a,b', 'c,d'])).toBe(',')
    // "1,450" in one line and none in the next is not a separator.
    expect(detectDelimiter(['משה 1,450', 'רינה 350'])).toBeNull()
    expect(detectDelimiter(['a\tb', 'c,d'])).toBe('\t')
    expect(detectDelimiter([])).toBeNull()
  })

  it('keeps a quoted cell with a comma whole', () => {
    expect(splitRow('"לוי, דנה",3,400', ',')).toEqual(['לוי, דנה', '3', '400'])
  })

  it('drops a byte-order mark, blank lines and trailing empty cells, but keeps empty cells in the middle', () => {
    const { rows } = parseTable('\uFEFFמשה\t\t350\t\t\n\n  \nרינה\t2\t300')

    expect(rows).toEqual([['משה', '', '350'], ['רינה', '2', '300']])
  })

  it('recognises a header by the form\'s own field titles', () => {
    expect(looksLikeHeader(['התקבל מאת', 'מספר דירה', 'סכום'], fields)).toBe(true)
    expect(looksLikeHeader(['משה כהן', '1', '350'], fields)).toBe(false)
    expect(looksLikeHeader([], fields)).toBe(false)
  })

  it('maps columns by heading, or in the list\'s column order without one, never twice to one field', () => {
    const rows = [['סכום', 'התקבל מאת', 'סכום', 'הערה'], ['350', 'משה', '1', 'x']]
    expect(guessMapping({ rows, fields, hasHeader: true })).toEqual(['amount', 'payer', null, null])
    expect(guessMapping({ rows: [['משה', '1', '350', 'extra']], fields, columns: ['payer', 'apt', 'amount'], hasHeader: false }))
      .toEqual(['payer', 'apt', 'amount', null])
  })

  it('lets bulk send keep its reserved email column while batch fill maps email to a field', () => {
    const headings = ['אימייל', 'שם']
    const withReserved = mapHeadings(headings, fields)
    const withoutReserved = mapHeadings(headings, fields, { reserved: [] })

    expect(withoutReserved[0].field?.id).toBe('email')
    expect(withReserved[0].field?.id).not.toBe('email')
  })

  it('names the rows that lost or gained a cell', () => {
    expect(raggedRows([['a', 'b', 'c'], ['a', 'b'], ['a', 'b', 'c'], ['solo']])).toEqual([1])
  })

  it('reads money the way people write it', () => {
    expect(readNumber('1,450')).toBe(1450)
    expect(readNumber('₪350')).toBe(350)
    expect(readNumber('350 ש״ח')).toBe(350)
    expect(readNumber('1,234,567.5')).toBe(1234567.5)
    expect(readNumber(42)).toBe(42)
    expect(readNumber('שלוש מאות')).toBeNull()
    expect(readNumber('1,45')).toBeNull()
    expect(readNumber(Number.NaN)).toBeNull()
  })

  it('writes the list back as a CSV Excel opens in Hebrew, with formulas disarmed', () => {
    const csv = listToCsv(fields.slice(0, 3), [{ values: { payer: '=HYPERLINK("x")', apt: '1', amount: 350 } }])

    expect(csv.startsWith('\uFEFFהתקבל מאת,מספר דירה,סכום\r\n')).toBe(true)
    expect(csv).toContain('"\'=HYPERLINK(""x"")",1,350')
  })
})

describe('"no response since" in Israel\'s calendar', () => {
  it('starts the month at midnight in Jerusalem, not UTC', () => {
    // 22:30 UTC on 31 October is 00:30 (winter time, UTC+2) on 1 November in Israel.
    expect(israelDate(new Date('2026-10-31T22:30:00Z'))).toBe('2026-11-01')
    expect(israelMonthStart(new Date('2026-10-31T22:30:00Z'))).toBe('2026-11-01')
    // Summer time (UTC+3): 21:30 UTC on 30 June is 00:30 on 1 July.
    expect(israelDate(new Date('2026-06-30T21:30:00Z'))).toBe('2026-07-01')
  })

  it('counts a response from the first minutes of the month as this month\'s', () => {
    const paid = { last: { created_at: '2026-10-31T22:30:00Z' } }

    expect(lacksResponseSince(paid, '2026-11-01')).toBe(false)
    expect(lacksResponseSince(paid, '2026-11-02')).toBe(true)
  })

  it('treats a row that never had a response, or an unreadable date, as not paid', () => {
    expect(lacksResponseSince({ last: null }, '2026-11-01')).toBe(true)
    expect(lacksResponseSince({}, '2026-11-01')).toBe(true)
    expect(lacksResponseSince({ last: { created_at: 'not a date' } }, '2026-11-01')).toBe(true)
  })

  it('shows the last response by its Israeli date and number', () => {
    const label = lastResponseLabel({ last: { created_at: '2026-10-31T22:30:00Z', number: 'R-0042' } }, 'en')

    // 1 November in Israel, though it is still 31 October in UTC.
    expect(label?.date).toMatch(/^0?1\/11\/26$/)
    expect(label?.number).toBe('R-0042')
    expect(lastResponseLabel({ last: null })).toBeNull()
  })
})

describe('selection', () => {
  const rows = [
    { key: 'a', values: { payer: 'משה', amount: '1,450' } },
    { key: 'b', values: { payer: 'רינה', amount: 350 } },
    { key: 'c', values: { payer: 'דוד' } },
  ]

  it('sums each numeric field over the ticked rows, with one-off overrides and shared values', () => {
    const totals = selectionTotals({
      rows,
      selected: new Set(['a', 'b', 'c']),
      fields,
      shared: { amount: '100' },
      overrides: { b: { amount: '400' } },
    })

    expect(totals).toEqual([{ field: fields[2], sum: 1450 + 400 + 100 }])
  })

  it('says nothing for a numeric field no ticked row has a number in', () => {
    expect(selectionTotals({ rows, selected: new Set(['c']), fields })).toEqual([])
    expect(selectionTotals({ rows, selected: new Set(), fields })).toEqual([])
  })

  it('selects the rows shown without touching hidden ones, and counts the hidden selected', () => {
    const next = selectVisible(new Set(['c']), ['a', 'b'])

    expect([...next].sort()).toEqual(['a', 'b', 'c'])
    expect(hiddenSelected(next, ['a', 'b'])).toBe(1)
  })
})

describe('the grid\'s keyboard', () => {
  const size = { rows: 500, cols: 4, rtl: true }

  it('moves to the next column with ArrowLeft in Hebrew and ArrowRight in English', () => {
    expect(moveCursor({ row: 0, col: 0 }, { key: 'ArrowLeft' }, size)).toEqual({ row: 0, col: 1 })
    expect(moveCursor({ row: 0, col: 0 }, { key: 'ArrowRight' }, { ...size, rtl: false })).toEqual({ row: 0, col: 1 })
  })

  it('stays inside the grid and jumps with Ctrl, Home, End and the page keys', () => {
    expect(moveCursor({ row: 0, col: 0 }, { key: 'ArrowUp' }, size)).toEqual({ row: 0, col: 0 })
    expect(moveCursor({ row: 3, col: 2 }, { key: 'ArrowDown', ctrlKey: true }, size)).toEqual({ row: 499, col: 2 })
    expect(moveCursor({ row: 3, col: 2 }, { key: 'End', metaKey: true }, size)).toEqual({ row: 499, col: 3 })
    expect(moveCursor({ row: 495, col: 1 }, { key: 'PageDown' }, size)).toEqual({ row: 499, col: 1 })
    expect(moveCursor({ row: 0, col: 0 }, { key: 'Enter' }, size)).toBeNull()
    expect(moveCursor({ row: 0, col: 0 }, { key: 'ArrowDown' }, { rows: 0, cols: 0, rtl: true })).toBeNull()
  })

  it('starts typing on a printable key only', () => {
    expect(startsTyping({ key: 'א' })).toBe(true)
    expect(startsTyping({ key: 'c', ctrlKey: true })).toBe(false)
    expect(startsTyping({ key: 'Enter' })).toBe(false)
  })

  it('pastes a block over the editable columns, reporting what changed and what did not fit', () => {
    const rows = [{ key: 'a', values: { payer: 'משה' } }, { key: 'b', values: {} }]
    const { rows: next, changed, overflow } = applyBlock(rows, { row: 0, col: 0 }, [['משה', '1'], ['רינה', ''], ['דוד', '3']], ['payer', 'apt', null])

    expect(next[0].values).toEqual({ payer: 'משה', apt: '1' })
    expect(next[1].values).toEqual({ payer: 'רינה' })
    expect(changed.map(change => `${change.key}.${change.field}`)).toEqual(['a.apt', 'b.payer'])
    expect(overflow).toBe(1)
    // The rows it was given are left as they were.
    expect(rows[0].values).toEqual({ payer: 'משה' })
  })

  it('keeps a state read out of a reactive draft, multi-select arrays included', () => {
    const draft = reactive({ rows: [{ key: 'a', values: { services: ['ניקיון', 'גינה'] } }] })
    const history = createHistory()

    expect(() => history.push({ rows: draft.rows.map(row => ({ ...row, values: { ...row.values } })) })).not.toThrow()
    draft.rows[0].values.services.push('מעלית')
    expect(history.undo({ rows: [] })).toEqual({ rows: [{ key: 'a', values: { services: ['ניקיון', 'גינה'] } }] })
  })

  it('pastes over the rows a search shows, never over the rows it hides', () => {
    const shown = [{ key: 'c', values: { payer: 'כהן משה' } }, { key: 'e', values: { payer: 'כהן רינה' } }]
    const { changed, overflow } = applyBlockToShown(shown, { row: 0, col: 1 }, [['050-1'], ['050-2'], ['050-3']], ['payer', 'phone'])

    expect(changed.map(change => [change.key, change.field, change.after])).toEqual([['c', 'phone', '050-1'], ['e', 'phone', '050-2']])
    expect(overflow).toBe(1)
  })

  it('undoes and redoes whole states of the list', () => {
    const history = createHistory(2)
    history.push({ rows: [1] })
    history.push({ rows: [1, 2] })
    history.push({ rows: [1, 2, 3] })

    expect(history.undo({ rows: [1, 2, 3, 4] })).toEqual({ rows: [1, 2, 3] })
    expect(history.undo({ rows: [1, 2, 3] })).toEqual({ rows: [1, 2] })
    // The oldest state fell off the end of a two-step history.
    expect(history.undo({ rows: [1, 2] })).toBeNull()
    expect(history.redo({ rows: [1, 2] })).toEqual({ rows: [1, 2, 3] })
    history.push({ rows: [] })
    expect(history.canRedo).toBe(false)
  })
})

describe('the first values of a new round', () => {
  const shared = [
    { id: 'date', name: 'תאריך התשלום', type: 'date' },
    { id: 'method', name: 'אמצעי התשלום', type: 'select', prefill: 'מזומן' },
    { id: 'treasurer', name: 'שם הגזבר', type: 'text' },
    { id: 'covers', name: 'עבור', type: 'text' },
  ]

  it('starts dates at today in Israel and uses the form\'s own defaults', () => {
    const { values, origins } = initialSharedValues(shared, { today: '2026-11-01' })

    expect(values).toEqual({ date: '2026-11-01', method: 'מזומן' })
    expect(origins).toEqual({ date: 'today', method: 'form' })
  })

  it('fills a value the last two rounds agreed on, and only offers anything else', () => {
    const { values, origins, suggestions } = initialSharedValues(shared, {
      today: '2026-11-01',
      last: { treasurer: 'יעל', covers: 'אוקטובר 2026', method: 'העברה בנקאית' },
      previous: { treasurer: 'יעל', covers: 'ספטמבר 2026', method: 'מזומן' },
    })

    expect(values.treasurer).toBe('יעל')
    expect(origins.treasurer).toBe('previous')
    // Last month's period is never carried over, even when it repeated.
    expect(values.covers).toBeUndefined()
    expect(suggestions.covers).toBe('אוקטובר 2026')
    expect(values.method).toBe('מזומן')
    expect(suggestions.method).toBe('העברה בנקאית')
  })

  it('treats a field named for a period as period-specific', () => {
    expect(PERIOD_NAME.test('עבור')).toBe(true)
    expect(PERIOD_NAME.test('חודש החיוב')).toBe(true)
    expect(PERIOD_NAME.test('Billing period')).toBe(true)
    expect(PERIOD_NAME.test('שם הגזבר')).toBe(false)
  })
})

describe('reading a run', () => {
  const run = {
    status: 'running',
    total: 4,
    items: [
      { row_key: 'b', position: 1, status: 'created', submission_id: 12, number: 'R-0002' },
      { row_key: 'a', position: 0, status: 'created', submission_id: 11, number: 'R-0001' },
      { row_key: 'c', position: 2, status: 'failed', submission_id: null, number: null },
      { row_key: 'd', position: 3, status: 'pending', submission_id: null, number: null },
    ],
  }

  it('says how far it has got', () => {
    expect(isRunActive(run)).toBe(true)
    expect(isRunActive({ status: 'completed' })).toBe(false)
    expect(runProgress(run)).toEqual({ total: 4, created: 2, failed: 1, skipped: 0, pending: 1, done: 3 })
  })

  it('lists the created responses and their numbers in list order, for the ZIP and the summary', () => {
    expect(createdSubmissionIds(run)).toEqual([11, 12])
    expect(numberRange(run)).toEqual({ from: 'R-0001', to: 'R-0002', count: 2 })
    expect(numberRange({ items: [] })).toBeNull()
    expect(itemsByRow(run).get('c')?.status).toBe('failed')
  })
})
