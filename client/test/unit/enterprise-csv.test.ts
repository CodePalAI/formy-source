import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'

import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import {
  alertColumns,
  breakdownColumns,
  csvCell,
  csvDay,
  csvFilename,
  csvLastDay,
  csvMoment,
  csvShekels,
  customerColumns,
  enterpriseCsv,
  grantColumns,
  responseMonthColumns,
  workspaceColumns,
} from '../../lib/backoffice/enterprise-csv.js'

/**
 * The console's CSV files are what staff take into a spreadsheet to bill,
 * reconcile packs and answer the customer, so the values have to stay
 * numbers a spreadsheet can add up and the headings have to exist in both
 * languages the console speaks.
 */
function translator(locale: 'en' | 'he') {
  const missing: string[] = []
  const i18n = createI18n({
    legacy: false,
    locale,
    messages: { en, he },
    missing: (_locale, key) => {
      missing.push(key)
      return key
    },
    missingWarn: false,
    fallbackWarn: false,
  })
  const t = (key: string, params?: Record<string, unknown>, plural?: number) =>
    plural === undefined ? i18n.global.t(key, params ?? {}) : i18n.global.t(key, params ?? {}, plural)
  return { t, missing }
}

function rowsOf(csv: string): string[][] {
  return csv.split('\r\n').map(line => line.split(','))
}

const CUSTOMER = {
  id: 1,
  slug: 'btl',
  name: 'הביטוח הלאומי',
  status: 'active',
  contract: {
    quote_number: '2026-001',
    phase: 'active',
    starts_at: '2026-11-01T00:00:00Z',
    ends_at: '2027-11-01T00:00:00Z',
    days_left: 200,
  },
  ai: { used: 1234, limit: 5000, percent: 24.6 },
  messages: { used: 6000, limit: 6000, percent: 100 },
  hours: { used_hours: 4.5, bank_hours: 20 },
  responses_month: 812,
  responses_threshold: 10000,
  open_alerts: 2,
  revenue_agorot: 1100000,
  margin_agorot: -12550,
  margin_percent: -1.1,
}

describe('enterprise CSV values', () => {
  it('writes shekels with two decimals and leaves unknown amounts empty', () => {
    expect(csvShekels(1000000)).toBe('10000.00')
    expect(csvShekels('35000')).toBe('350.00')
    expect(csvShekels(-12550)).toBe('-125.50')
    expect(csvShekels(null)).toBe('')
    expect(csvShekels('')).toBe('')
    expect(csvShekels('n/a')).toBe('')
  })

  it('writes contract days in UTC and the last day before an exclusive end', () => {
    expect(csvDay('2026-11-01T00:00:00Z')).toBe('2026-11-01')
    expect(csvLastDay('2027-11-01T00:00:00Z')).toBe('2027-10-31')
    expect(csvDay(null)).toBe('')
    expect(csvDay('not a date')).toBe('')
    expect(csvLastDay(null)).toBe('')
  })

  it('writes moments in Israel time, winter and summer', () => {
    expect(csvMoment('2026-12-01T10:05:00Z')).toBe('2026-12-01 12:05')
    expect(csvMoment('2026-07-01T10:05:00Z')).toBe('2026-07-01 13:05')
    expect(csvMoment('2026-12-01T22:30:00Z')).toBe('2026-12-02 00:30')
    expect(csvMoment(undefined)).toBe('')
  })

  it('dates the file by the day in Israel it was downloaded', () => {
    expect(csvFilename('btl', 'alerts', new Date('2026-12-01T22:30:00Z'))).toBe('btl-alerts-2026-12-02.csv')
    expect(csvFilename('enterprise', 'customers', new Date('2026-12-01T10:00:00Z'))).toBe('enterprise-customers-2026-12-01.csv')
  })

  it('keeps numbers, negative ones included, as numbers and still defuses formulas', () => {
    expect(csvCell(-200)).toBe('-200')
    expect(csvCell('-125.50')).toBe('-125.50')
    expect(csvCell(24.6)).toBe('24.6')
    expect(csvCell(Number.NaN)).toBe('')
    expect(csvCell('-1+2')).toBe("'-1+2")
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('a, b')).toBe('"a, b"')
    expect(csvCell(null)).toBe('')
  })
})

describe('enterprise CSV columns', () => {
  for (const locale of ['he', 'en'] as const) {
    it(`has every heading and value text in ${locale}`, () => {
      const { t, missing } = translator(locale)
      const sets = [
        customerColumns(t),
        ...['user', 'workspace', 'operation', 'month'].map(by => breakdownColumns(t, by)),
        grantColumns(t),
        alertColumns(t, locale),
        responseMonthColumns(t, 10000),
        workspaceColumns(t),
      ]
      for (const columns of sets) {
        for (const column of columns) {
          expect(column.label).not.toMatch(/^admin\./)
        }
      }

      enterpriseCsv(customerColumns(t), [CUSTOMER])
      enterpriseCsv(grantColumns(t), [{ kind: 'pack', units: 1000 }, { kind: 'adjustment', units: -50 }])
      enterpriseCsv(alertColumns(t, locale), [
        { metric: 'ai_units', threshold: 80, payload: { percent: 80 } },
        { metric: 'messages', threshold: 100, payload: { percent: 100, suppressed: true } },
        { metric: 'hours', threshold: 80, payload: { percent: 80 } },
        { metric: 'renewal', threshold: 60, payload: { days: 60 } },
        { metric: 'renewal', threshold: 0, payload: { days: 0 } },
        { metric: 'responses', threshold: 10000, payload: { count: 10450, threshold: 10000 } },
      ])
      enterpriseCsv(workspaceColumns(t), [{ workspace_id: 7, name: 'x', live: true, studio: { enabled: true, profile_applied: false } }])
      expect(missing).toEqual([])
    })
  }

  it('writes a customer row a spreadsheet can total', () => {
    const { t } = translator('he')
    const [header, row] = rowsOf(enterpriseCsv(customerColumns(t), [CUSTOMER]))
    const cell = (key: string) => row[header.indexOf(t(key))]

    expect(header[0]).toBe('לקוח')
    expect(cell('admin.backoffice.enterprise.csv.slug')).toBe('btl')
    expect(cell('admin.backoffice.enterprise.csv.quote')).toBe('2026-001')
    expect(cell('admin.backoffice.enterprise.csv.starts')).toBe('2026-11-01')
    expect(cell('admin.backoffice.enterprise.csv.last_day')).toBe('2027-10-31')
    expect(cell('admin.backoffice.enterprise.csv.ai_used')).toBe('1234')
    expect(cell('admin.backoffice.enterprise.csv.ai_limit')).toBe('5000')
    expect(cell('admin.backoffice.enterprise.csv.messages_percent')).toBe('100')
    expect(cell('admin.backoffice.enterprise.csv.hours_used')).toBe('4.5')
    expect(cell('admin.backoffice.enterprise.csv.revenue')).toBe('11000.00')
    expect(cell('admin.backoffice.enterprise.csv.margin')).toBe('-125.50')
    expect(cell('admin.backoffice.enterprise.csv.margin_percent')).toBe('-1.1')
  })

  it('leaves a customer with no contract yet empty rather than broken', () => {
    const { t } = translator('he')
    const [header, row] = rowsOf(enterpriseCsv(customerColumns(t), [{ id: 2, slug: 'new', name: 'חדש', status: 'prospect', contract: null }]))
    expect(row).toHaveLength(header.length)
    expect(row[header.indexOf(t('admin.backoffice.enterprise.csv.quote'))]).toBe('')
    expect(row[header.indexOf(t('admin.backoffice.enterprise.csv.ai_used'))]).toBe('')
  })

  it('writes a cancelled contract as cancelled, with no days counting down', () => {
    const { t } = translator('he')
    const cancelled = { ...CUSTOMER, contract: { ...CUSTOMER.contract, status: 'cancelled', phase: 'closed', days_left: 200 } }
    const ended = { ...CUSTOMER, contract: { ...CUSTOMER.contract, status: 'active', phase: 'grace', days_left: -3 } }
    const [header, cancelledRow, endedRow] = rowsOf(enterpriseCsv(customerColumns(t), [cancelled, ended]))
    const phase = header.indexOf(t('admin.backoffice.enterprise.csv.phase'))
    const daysLeft = header.indexOf(t('admin.backoffice.enterprise.csv.days_left'))

    expect(cancelledRow[phase]).toBe('בוטל')
    expect(cancelledRow[daysLeft]).toBe('')
    expect(endedRow[phase]).toBe(t('admin.backoffice.enterprise.phase.grace'))
    expect(endedRow[daysLeft]).toBe('')
    // The term itself is still written, so the sheet shows what was cancelled.
    expect(cancelledRow[header.indexOf(t('admin.backoffice.enterprise.csv.last_day'))]).toBe('2027-10-31')
  })

  it('names the breakdown column by what it groups on and falls back to the key', () => {
    const { t } = translator('he')
    const [header, ...rows] = rowsOf(enterpriseCsv(breakdownColumns(t, 'operation'), [
      { key: 'studio_chat', label: 'שאלה בסטודיו', units: 40, count: 40 },
      { key: '2026-12', units: 12, count: 4 },
    ]))
    expect(header).toEqual([t('admin.backoffice.enterprise.breakdown.by_operation'), 'יחידות', 'בקשות'])
    expect(rows).toEqual([['שאלה בסטודיו', '40', '40'], ['2026-12', '12', '4']])
  })

  it('keeps an adjustment that took units back negative', () => {
    const { t } = translator('en')
    const [header, pack, adjustment] = rowsOf(enterpriseCsv(grantColumns(t), [
      { kind: 'pack', units: 1000, price_agorot: 100000, invoice_ref: 'INV-7', reason: null, created_at: '2026-12-01T10:05:00Z', created_by: { name: 'Staff' } },
      { kind: 'adjustment', units: -50, price_agorot: null, invoice_ref: null, reason: 'Refund', created_at: '2026-12-02T10:05:00Z', created_by: null },
    ]))
    expect(header).toHaveLength(7)
    expect(pack).toEqual(['2026-12-01 12:05', t('admin.backoffice.enterprise.grants.kind_pack'), '1000', '1000.00', 'INV-7', '', 'Staff'])
    expect(adjustment).toEqual(['2026-12-02 12:05', t('admin.backoffice.enterprise.grants.kind_adjustment'), '-50', '', '', 'Refund', ''])
  })

  it('says an alert was recorded without sending instead of counting recipients', () => {
    const { t } = translator('en')
    const [, sent, quiet] = rowsOf(enterpriseCsv(alertColumns(t, 'en'), [
      { metric: 'ai_units', threshold: 80, payload: { percent: 80 }, recipients_count: 3, notified_at: '2026-12-01T10:05:00Z', created_at: '2026-12-01T10:05:00Z' },
      { metric: 'ai_units', threshold: 100, payload: { percent: 100, suppressed: true }, recipients_count: 0, notified_at: null, created_at: '2026-12-01T10:05:00Z' },
    ]))
    expect(sent.slice(3)).toEqual(['2026-12-01 12:05', '3', ''])
    expect(quiet.slice(3)).toEqual(['', '', t('admin.backoffice.enterprise.csv.yes')])
  })

  it('repeats the monthly threshold beside each month', () => {
    const { t } = translator('he')
    const [, first, second] = rowsOf(enterpriseCsv(responseMonthColumns(t, 10000), [
      { month: '2026-11', count: 812 },
      { month: '2026-12', count: 10450 },
    ]))
    expect(first).toEqual(['2026-11', '812', '10000'])
    expect(second).toEqual(['2026-12', '10450', '10000'])
  })

  it('keeps an unwatched response threshold blank rather than zero in exports', () => {
    const { t } = translator('he')
    const [, row] = rowsOf(enterpriseCsv(responseMonthColumns(t, null), [{ month: '2026-11', count: 12 }]))
    expect(row).toEqual(['2026-11', '12', ''])
    expect(row).not.toContain('0%')
  })

  it('lists past links beside current ones and leaves studio blank when unknown', () => {
    const { t } = translator('he')
    const [header, live, past] = rowsOf(enterpriseCsv(workspaceColumns(t), [
      { workspace_id: 7, name: 'מחלקת גבייה', live: true, linked_at: '2026-11-01T08:00:00Z', unlinked_at: null, members_count: 12, studio: { enabled: true, profile_applied: true }, last_seen_at: null, last_form_at: null },
      { workspace_id: 9, name: 'ניסוי', live: false, linked_at: '2026-11-01T08:00:00Z', unlinked_at: '2026-11-03T08:00:00Z', members_count: 1, studio: null },
    ]))
    expect(header[0]).toBe('מזהה סביבת עבודה')
    expect(live.slice(0, 3)).toEqual(['7', 'מחלקת גבייה', 'כן'])
    expect(live.slice(6, 8)).toEqual(['כן', 'כן'])
    expect(past.slice(2, 5)).toEqual(['לא', '2026-11-01 10:00', '2026-11-03 10:00'])
    expect(past.slice(6, 8)).toEqual(['', ''])
  })
})
