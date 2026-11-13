import { describe, expect, it } from 'vitest'
import {
  alignPreviousSeries,
  compareMetric,
  compareRate,
  formatBucketLabel,
  formatBucketTitle,
  isAnalyticsEmpty,
  missingAnalyticsSections,
  normalizeAnalyticsRange,
  summarizeSeries,
} from '../../lib/analytics/admin-analytics.js'

describe('admin analytics helpers', () => {
  it('normalizes canonical ranges and legacy aliases', () => {
    expect(normalizeAnalyticsRange('24h')).toBe('24h')
    expect(normalizeAnalyticsRange(' 1D ')).toBe('24h')
    expect(normalizeAnalyticsRange('12m')).toBe('1y')
    expect(normalizeAnalyticsRange(['7d', '90d'])).toBe('7d')
  })

  it('defaults invalid or missing ranges without exposing duplicate aliases', () => {
    expect(normalizeAnalyticsRange('bogus')).toBe('30d')
    expect(normalizeAnalyticsRange(null)).toBe('30d')
    expect(normalizeAnalyticsRange('bogus', '7d')).toBe('7d')
  })

  it('does not invent a percentage when the previous baseline is zero', () => {
    expect(compareMetric(8, 0)).toEqual({
      status: 'new',
      percent: null,
      absolute: 8,
    })
    expect(compareMetric(0, 0)).toEqual({
      status: 'flat',
      percent: 0,
      absolute: 0,
    })
    expect(compareMetric(8, null, false).status).toBe('unavailable')
  })

  it('calculates ordinary metric and conversion-rate comparisons', () => {
    expect(compareMetric(75, 100)).toEqual({
      status: 'down',
      percent: -25,
      absolute: -25,
    })
    expect(compareRate(25, 100, 10, 100)).toEqual({
      status: 'up',
      points: 15,
    })
    expect(compareRate(0, 0, 0, 0).status).toBe('unavailable')
  })

  it('summarizes totals, averages and the peak bucket', () => {
    expect(summarizeSeries([
      { date: '2026-07-18T00:00:00+03:00', count: 2 },
      { date: '2026-07-19T00:00:00+03:00', count: 5 },
      { date: '2026-07-20T00:00:00+03:00', count: 1 },
    ])).toEqual({
      total: 8,
      average: 2.7,
      peak: 5,
      peakAt: '2026-07-19T00:00:00+03:00',
      complete: 3,
      partial: 0,
    })
  })

  it('keeps the still-filling bucket out of the average and the peak', () => {
    const summary = summarizeSeries([
      { date: '2026-07-18T00:00:00+03:00', count: 4 },
      { date: '2026-07-19T00:00:00+03:00', count: 6 },
      { date: '2026-07-20T00:00:00+03:00', count: 1, partial: true },
    ])

    // The partial day still counts towards the range total, but averaging it in
    // would report 3.7 for a period that is really running at 5 a day.
    expect(summary.total).toBe(11)
    expect(summary.average).toBe(5)
    expect(summary.peak).toBe(6)
    expect(summary).toMatchObject({ complete: 2, partial: 1 })
  })

  it('falls back to the partial bucket when it is the only one there is', () => {
    expect(summarizeSeries([{ date: '2026-07-20T00:00:00+03:00', count: 3, partial: true }]))
      .toMatchObject({ total: 3, average: 3, peak: 3 })
  })

  it('treats emptiness as a statement about the selected range only', () => {
    expect(isAnalyticsEmpty({ signups: { total_in_range: 0 } })).toBe(true)
    // MRR and MAU are snapshots of right now: a quiet week on a paying install
    // is still a quiet week, and must say so instead of drawing empty axes.
    expect(isAnalyticsEmpty({ revenue: { mrr: 120 }, engagement: { mau: 30 } })).toBe(true)
    expect(isAnalyticsEmpty({ revenue: { new_in_range: 1 } })).toBe(false)
    expect(isAnalyticsEmpty({ signups: { total_in_range: 4 } })).toBe(false)
    expect(missingAnalyticsSections({ signups: {}, product: {} })).toEqual([
      'acquisition',
      'funnel',
      'retention',
      'revenue',
      'engagement',
      'email_verification',
      'coverage',
    ])
  })

  it('formats hourly buckets with time and monthly buckets with year', () => {
    const hourly = formatBucketLabel('2026-07-20T10:00:00+03:00', 'hour', 'en-US')
    const monthly = formatBucketLabel('2026-07-01T00:00:00+03:00', 'month', 'en-US')

    expect(hourly).toContain('10:00')
    expect(monthly).toContain('2026')
  })

  it('renders bucket labels in the period timezone the payload declares', () => {
    const utc = formatBucketLabel('2026-07-20T23:30:00+03:00', 'hour', 'en-GB', 'UTC')
    const jerusalem = formatBucketLabel('2026-07-20T23:30:00+03:00', 'hour', 'en-GB', 'Asia/Jerusalem')

    expect(utc).toContain('20:30')
    expect(jerusalem).toContain('23:30')
  })

  it('gives tooltips an unambiguous full date, not just the short axis tick', () => {
    const title = formatBucketTitle('2026-07-20T00:00:00+03:00', 'day', 'en-US', 'Asia/Jerusalem')

    expect(title).toContain('2026')
    expect(title).toContain('July')
  })

  it('aligns the previous period by index so a shorter baseline leaves gaps', () => {
    const current = [{ date: 'a' }, { date: 'b' }, { date: 'c' }]

    expect(alignPreviousSeries(current, [{ count: 4 }, { count: 0 }])).toEqual({
      values: [4, 0, null],
      dates: [null, null, null],
    })
    expect(alignPreviousSeries(current, []).values).toEqual([null, null, null])
  })
})
