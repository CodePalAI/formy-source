import { describe, expect, it } from 'vitest'
import {
  PARTNER_STATEMENT_CONTRACT,
  defaultStatementMonth,
  formatAgorot,
  isStatementMonth,
  partnerAccountLookupPath,
  partnerStatementFilename,
  readPartnerStatement,
  statementMonth,
  statementMonthStarted,
} from '../../lib/backoffice/partner-statement.js'

describe('partner statement helpers', () => {
  it('defaults to last month in Israel time, across the year boundary and the UTC midnight gap', () => {
    expect(defaultStatementMonth(new Date('2026-12-15T10:00:00Z'))).toBe('2026-11')
    expect(defaultStatementMonth(new Date('2027-01-01T08:00:00Z'))).toBe('2026-12')
    // 23:30 UTC on 31 October is already 1 November in Israel.
    expect(defaultStatementMonth(new Date('2026-10-31T23:30:00Z'))).toBe('2026-10')
    expect(statementMonth(new Date('2026-10-31T23:30:00Z'))).toBe('2026-11')
  })

  it('accepts only YYYY-MM months that have started', () => {
    const now = new Date('2026-11-05T10:00:00Z')
    expect(isStatementMonth('2026-11')).toBe(true)
    for (const value of ['2026-13', '2026-1', '26-11', '2026-11-01', '', null]) {
      expect(isStatementMonth(value), String(value)).toBe(false)
    }
    expect(statementMonthStarted('2026-11', now)).toBe(true)
    expect(statementMonthStarted('2026-12', now)).toBe(false)
  })

  it('formats agorot as shekels and builds stable names and links', () => {
    expect(formatAgorot(24000, 'en-IL')).toContain('240.00')
    expect(formatAgorot(-18000, 'en-IL')).toContain('180.00')
    expect(formatAgorot(undefined)).toBe('—')
    expect(partnerStatementFilename('2026-11')).toBe('formy-partner-statement-2026-11.csv')
    expect(partnerAccountLookupPath(42)).toBe('/admin/lookup?user=42')
  })

  it('rejects a response that is not a partner statement', () => {
    expect(() => readPartnerStatement({ contract: 'other', partners: [] })).toThrow()
    expect(() => readPartnerStatement(null)).toThrow()
    const statement = { contract: PARTNER_STATEMENT_CONTRACT, partners: [] }
    expect(readPartnerStatement(statement)).toBe(statement)
  })
})
