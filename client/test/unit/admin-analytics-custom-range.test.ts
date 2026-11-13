import { describe, it, expect } from 'vitest'
import {
  CUSTOM_ANALYTICS_RANGE,
  normalizeAnalyticsDate,
  normalizeAnalyticsRange,
} from '../../lib/analytics/admin-analytics.js'

/**
 * The hand-picked window is the one range the presets cannot express, and it
 * is also the only one whose parameters come from user input — so the parsing
 * has to be strict. A date the server will reject must never reach it dressed
 * as a valid window, and a hand-edited URL must not be able to produce a range
 * nobody chose.
 */
describe('custom analytics range', () => {
  it('accepts "custom" as a range without adding it to the preset list', () => {
    expect(normalizeAnalyticsRange('custom')).toBe(CUSTOM_ANALYTICS_RANGE)
    expect(normalizeAnalyticsRange('CUSTOM')).toBe(CUSTOM_ANALYTICS_RANGE)
  })

  it('still falls back for a range nobody defined', () => {
    expect(normalizeAnalyticsRange('last-tuesday')).toBe('30d')
    expect(normalizeAnalyticsRange('')).toBe('30d')
    expect(normalizeAnalyticsRange(undefined)).toBe('30d')
  })

  it('keeps the existing presets and aliases working', () => {
    expect(normalizeAnalyticsRange('1d')).toBe('24h')
    expect(normalizeAnalyticsRange('12m')).toBe('1y')
    expect(normalizeAnalyticsRange('90d')).toBe('90d')
  })

  it('accepts an ISO date', () => {
    expect(normalizeAnalyticsDate('2026-03-01')).toBe('2026-03-01')
    expect(normalizeAnalyticsDate(' 2026-03-01 ')).toBe('2026-03-01')
    expect(normalizeAnalyticsDate(['2026-03-01'])).toBe('2026-03-01')
  })

  it('rejects a date that only looks like one', () => {
    // The shape is right and `new Date` accepts it happily — by rolling it
    // forward into March, which would silently query a window the operator
    // never asked for.
    expect(normalizeAnalyticsDate('2026-02-31')).toBe('')
    expect(normalizeAnalyticsDate('2026-13-01')).toBe('')
  })

  it('rejects anything that is not a plain ISO date', () => {
    expect(normalizeAnalyticsDate('01/03/2026')).toBe('')
    expect(normalizeAnalyticsDate('2026-03-01T10:00:00Z')).toBe('')
    expect(normalizeAnalyticsDate('yesterday')).toBe('')
    expect(normalizeAnalyticsDate('')).toBe('')
    expect(normalizeAnalyticsDate(null)).toBe('')
    expect(normalizeAnalyticsDate(undefined)).toBe('')
    expect(normalizeAnalyticsDate(42)).toBe('')
  })
})
