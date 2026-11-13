import { describe, expect, it } from 'vitest'
import {
  breakdownGroupLabel,
  breakdownShare,
  formatMonthKey,
  formatSummaryNumber,
  localDateString,
  summaryValueFormatter,
  unitFromDisplayTemplate,
} from '../../lib/forms/summary-format.js'

const t = (key: string) => ({
  'forms.stats.summary.breakdown_checked': 'מסומן',
  'forms.stats.summary.breakdown_unchecked': 'לא מסומן',
}[key] ?? key)

describe('summary number formatting', () => {
  it('writes totals with thousands separators and the answers\' own decimals', () => {
    expect(formatSummaryNumber(12450.5, { decimals: 2 })).toBe('12,450.50')
    expect(formatSummaryNumber(1234567, { decimals: 0 })).toBe('1,234,567')
    expect(formatSummaryNumber(0.3, { decimals: 1, locale: 'en' })).toBe('0.3')
    expect(formatSummaryNumber(700, { decimals: 1 })).toBe('700')
    expect(formatSummaryNumber(700, { decimals: 2 })).toBe('700.00')
    expect(formatSummaryNumber(999999999999, { decimals: 0 })).toBe('999,999,999,999')
    expect(formatSummaryNumber(null)).toBe('–')
  })

  it('keeps up to two more decimals for an average', () => {
    const { average } = summaryValueFormatter({ type: 'number' }, { kind: 'quantity', decimals: 0 })
    expect(average(103.75)).toBe('103.75')
    expect(average(100)).toBe('100')
  })

  it('takes a unit from a calculated field\'s template only when it wraps the number', () => {
    expect(unitFromDisplayTemplate('{value} ₪')).toEqual({ before: '', after: ' ₪' })
    expect(unitFromDisplayTemplate('₪{value}')).toEqual({ before: '₪', after: '' })
    expect(unitFromDisplayTemplate('{value} ק״ג')).toEqual({ before: '', after: ' ק״ג' })
    expect(unitFromDisplayTemplate('סה״כ לתשלום: {value} ₪')).toEqual({ before: '', after: ' ₪' })
    expect(unitFromDisplayTemplate('שהיתם אצלנו {value}')).toBeNull()
    expect(unitFromDisplayTemplate('no token')).toBeNull()

    const money = summaryValueFormatter(
      { type: 'computed', display_template: '{value} ₪' },
      { kind: 'quantity', decimals: 3 },
    )
    // The unit is drawn beside the number's isolate, and money keeps agorot.
    expect(money.unit).toEqual({ before: '', after: ' ₪' })
    expect(money.total(8970.36)).toBe('8,970.36')
    expect(money.extreme(88.795)).toBe('88.80')
    expect(money.average(560.65)).toBe('560.65')
  })

  it('shows a total time the way the calculated field shows a duration', () => {
    const formatter = summaryValueFormatter(
      { type: 'computed', mode: 'time_difference', output_format: 'decimal_hours' },
      { kind: 'duration', decimals: 0 },
    )
    expect(formatter.kind).toBe('duration')
    // Words follow the reading direction; only a bare clock is set LTR.
    expect(formatter.ltr).toBe(false)
    expect(formatter.total(549000)).toBe('152.5 שעות')
    expect(summaryValueFormatter(
      { type: 'computed', mode: 'time_difference', output_format: 'clock' },
      { kind: 'duration', decimals: 0 },
    ).ltr).toBe(true)
  })
})

describe('breakdown labels and shares', () => {
  it('names months, checkboxes and plain groups', () => {
    expect(formatMonthKey('2026-10', 'he')).toBe('אוקטובר 2026')
    expect(formatMonthKey('2026-10', 'en')).toBe('October 2026')
    expect(breakdownGroupLabel({ key: 'true' }, 'boolean', t)).toBe('מסומן')
    expect(breakdownGroupLabel({ key: 'false' }, 'boolean', t)).toBe('לא מסומן')
    expect(breakdownGroupLabel({ key: '12', label: '12' }, 'text', t)).toBe('12')
  })

  it('gives a whole-percent share and none for negative or empty totals', () => {
    expect(breakdownShare(25, 100)).toBe(25)
    expect(breakdownShare(1, 3)).toBe(33)
    expect(breakdownShare(5, 0)).toBe(0)
    expect(breakdownShare(-5, 10)).toBe(0)
  })
})

describe('summary dates', () => {
  it('names the local calendar day, not the UTC one', () => {
    // 00:30 on 1 October in the local zone of the test runner.
    const date = new Date(2026, 9, 1, 0, 30)
    expect(localDateString(date)).toBe('2026-10-01')
  })
})
