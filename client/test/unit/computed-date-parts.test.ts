import { describe, expect, it } from 'vitest'
import cases from '../fixtures/computed-date-parts.json'
import { buildDatePartFormula, dateAnswerParts, parseDatePartFormula } from '../../lib/forms/computed/dateParts.js'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'

const properties = [
  { id: 'invoice_date', type: 'date' },
  ...['year', 'month', 'day'].map(id => ({ id, type: 'computed', formula: `${id.toUpperCase()}({invoice_date})` })),
]

describe('calendar date parts shared with PHP', () => {
  it.each(cases)('extracts $answer without changing its calendar date', ({ answer, expected }) => {
    expect(dateAnswerParts(answer)).toEqual(expected)
    const values = resolveLiveComputedValues({ properties }, { invoice_date: answer })
    expect(values).toEqual(expected || {})
  })

  it('uses date-part calls inside ordinary numeric formulas', () => {
    expect(resolveLiveComputedValues({
      properties: [...properties, { id: 'period', type: 'computed', formula: 'YEAR({invoice_date}) * 100 + MONTH({invoice_date})' }],
    }, { invoice_date: '2026-03-01T00:10:00+03:00' })).toMatchObject({ period: 202603 })
  })

  it('preserves the calendar through transparent argument parentheses and nested calls', () => {
    expect(resolveLiveComputedValues({
      properties: [...properties, { id: 'wrapped', type: 'computed', formula: 'ROUND(MONTH( (({invoice_date})) ))' }],
    }, { invoice_date: '2026-03-01T00:01:00+03:00' })).toMatchObject({ month: 3, wrapped: 3 })
  })

  it('does not concatenate adjacent tokens after substituting a calculation', () => {
    expect(resolveLiveComputedValues({
      properties: [...properties, { id: 'bad', type: 'computed', formula: 'MONTH({invoice_date})2' }],
    }, { invoice_date: '2026-03-01' })).not.toHaveProperty('bad')
    expect(resolveLiveComputedValues({
      properties: [{ id: 'a', type: 'number' }, { id: 'bad', type: 'computed', formula: '{a}{a}' }],
    }, { a: 5 })).toEqual({})
  })

  it('keeps cleared dates empty instead of reviving a saved month', () => {
    expect(resolveLiveComputedValues({ properties }, { invoice_date: null, month: 9 })).toEqual({ month: null })
  })

  it('does not extract a calendar part from an hours-only field', () => {
    expect(resolveLiveComputedValues({
      properties: [{ id: 'time', type: 'date', time_only: true }, { id: 'month', type: 'computed', formula: 'MONTH({time})' }],
    }, { time: '09:30' })).toEqual({})
  })

  it('round-trips the editor configuration through the real formula', () => {
    expect(buildDatePartFormula('invoice_date', 'month')).toBe('MONTH({invoice_date})')
    expect(parseDatePartFormula(' month( {invoice_date} ) ')).toEqual({ dateField: 'invoice_date', datePart: 'month' })
    expect(parseDatePartFormula('MONTH({invoice_date}) + 1')).toBeNull()
    expect(buildDatePartFormula(null)).toBe('')
    expect(buildDatePartFormula('invoice_date', 'weekday')).toBe('')
  })
})
