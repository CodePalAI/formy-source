import { describe, expect, it } from 'vitest'
import {
  JUST_NOW_SECONDS,
  daysSince,
  formatAbsolute,
  formatRelative,
  relativeParts,
  toDate,
} from '../../lib/backoffice/time.js'

/**
 * The admin console renders every timestamp as a distance, so these helpers
 * decide what an operator reads on every row of every tab. The two things that
 * go wrong here are both invisible in review: Hebrew's ICU plural artifact
 * leaking a stray "(1)" into the UI, and an all-numeric date silently
 * reversing under RTL.
 */

const NOW = Date.UTC(2026, 7, 3, 9, 0, 0)
const seconds = (value: number) => NOW - value * 1000

describe('relativeParts', () => {
  it('rejects anything that is not a usable date', () => {
    expect(relativeParts(null)).toBeNull()
    expect(relativeParts('')).toBeNull()
    expect(relativeParts('not-a-date')).toBeNull()
    expect(toDate('2026-08-03T09:00:00Z')).toBeInstanceOf(Date)
  })

  it('picks the coarsest unit that still describes the distance', () => {
    expect(relativeParts(seconds(30), NOW)).toMatchObject({ value: -30, unit: 'second' })
    expect(relativeParts(seconds(90), NOW)).toMatchObject({ value: -1, unit: 'minute' })
    expect(relativeParts(seconds(3 * 3600), NOW)).toMatchObject({ value: -3, unit: 'hour' })
    expect(relativeParts(seconds(3 * 86400), NOW)).toMatchObject({ value: -3, unit: 'day' })
    expect(relativeParts(seconds(14 * 86400), NOW)).toMatchObject({ value: -2, unit: 'week' })
    expect(relativeParts(seconds(70 * 86400), NOW)).toMatchObject({ value: -2, unit: 'month' })
    expect(relativeParts(seconds(800 * 86400), NOW)).toMatchObject({ value: -2, unit: 'year' })
  })

  /**
   * Rounding here would promote 23 hours to "a day ago", which is exactly the
   * kind of quiet lie that makes an operator distrust the whole console.
   */
  it('truncates rather than rounds, so a value never claims a unit it has not reached', () => {
    expect(relativeParts(seconds(23 * 3600 + 3500), NOW)).toMatchObject({ value: -23, unit: 'hour' })
    expect(relativeParts(seconds(59 * 60 + 59), NOW)).toMatchObject({ value: -59, unit: 'minute' })
  })

  /**
   * The shared ticker lags by up to 30s, so a freshly created row is briefly
   * "in the future". "בעוד 20 שניות" next to a sign-up that just happened
   * describes our clock, not the data.
   */
  it('pins a near-future timestamp to the past instead of counting forwards', () => {
    const rendered = formatRelative(NOW + 20_000, { locale: 'he', now: NOW })

    expect(rendered.startsWith('לפני')).toBe(true)
    expect(rendered).not.toContain('בעוד')
  })

  it('still reports a genuinely future timestamp as future', () => {
    expect(formatRelative(NOW + 3 * 86400_000, { locale: 'he', now: NOW })).toContain('בעוד')
  })
})

describe('formatRelative', () => {
  it('renders the distance operators actually asked for', () => {
    expect(formatRelative(seconds(5 * 3600), { locale: 'he', now: NOW })).toBe('לפני 5 שעות')
    expect(formatRelative(seconds(5 * 3600), { locale: 'en', now: NOW })).toBe('5 hours ago')
  })

  /**
   * CLDR's Hebrew singular/dual patterns come back through ICU as
   * `לפני שעה (1)` when a count is requested. The bracketed marker is an
   * artifact of the format request, not something a human should ever read.
   */
  it('strips the Hebrew numeric marker ICU appends to singular and dual forms', () => {
    for (const value of [1 * 3600, 2 * 3600, 86400, 2 * 86400, 365 * 86400]) {
      const rendered = formatRelative(seconds(value), { locale: 'he', now: NOW })
      expect(rendered).not.toMatch(/\(\d+\)/)
      expect(rendered.startsWith('לפני')).toBe(true)
    }
  })

  /**
   * `numeric: 'auto'` swaps distances for calendar words ("אתמול",
   * "השנה שעברה") which are wrong as often as they are right for a timestamp.
   */
  it('reports exact distances rather than calendar words', () => {
    const yesterday = formatRelative(seconds(86400), { locale: 'he', now: NOW })

    // The exact singular wording moves between ICU releases; what must not
    // happen is the calendar word.
    expect(yesterday).toContain('יום')
    expect(yesterday).not.toContain('אתמול')
    expect(formatRelative(seconds(86400), { locale: 'en', now: NOW })).toBe('1 day ago')
  })

  it('substitutes the caller\'s just-now label inside the just-now window', () => {
    const justNow = 'ממש עכשיו'

    expect(formatRelative(seconds(JUST_NOW_SECONDS - 5), { locale: 'he', now: NOW, justNow })).toBe(justNow)
    expect(formatRelative(seconds(JUST_NOW_SECONDS + 5), { locale: 'he', now: NOW, justNow })).not.toBe(justNow)
  })

  it('returns an empty string rather than "Invalid Date" for missing values', () => {
    expect(formatRelative(null, { locale: 'he', now: NOW })).toBe('')
    expect(formatRelative('nope', { locale: 'he', now: NOW })).toBe('')
  })

  it('falls back to a working formatter for a nonsense locale', () => {
    expect(formatRelative(seconds(3600), { locale: 'not a locale', now: NOW })).toBeTruthy()
  })
})

describe('formatAbsolute', () => {
  /**
   * An all-numeric Hebrew date (`3.8.2026, 12:00`) is two neutral numeric runs
   * with nothing strong between them, so an RTL paragraph reverses their order
   * and the operator reads the wrong day. A spelled month carries a strong
   * character and orders itself.
   */
  it('names the month so the string cannot reverse under RTL', () => {
    const rendered = formatAbsolute('2026-08-03T09:00:00Z', { locale: 'he' })

    expect(rendered).toMatch(/[\u0590-\u05FF]/)
    expect(rendered).toContain('2026')
    expect(rendered).not.toMatch(/^\d+\.\d+\.\d+/)
  })

  it('renders in the timezone the business runs in', () => {
    // 09:00 UTC is 12:00 in Jerusalem in August.
    expect(formatAbsolute('2026-08-03T09:00:00Z', { locale: 'he' })).toContain('12:00')
  })

  it('can drop the time for date-only contexts', () => {
    expect(formatAbsolute('2026-08-03T09:00:00Z', { locale: 'he', withTime: false })).not.toContain('12:00')
  })

  it('returns an empty string for missing or unparsable values', () => {
    expect(formatAbsolute(null)).toBe('')
    expect(formatAbsolute('not-a-date')).toBe('')
  })
})

describe('daysSince', () => {
  it('counts whole elapsed days', () => {
    expect(daysSince(seconds(0), NOW)).toBe(0)
    expect(daysSince(seconds(86400 - 1), NOW)).toBe(0)
    expect(daysSince(seconds(86400), NOW)).toBe(1)
    expect(daysSince(seconds(30 * 86400), NOW)).toBe(30)
  })

  it('is null when there is nothing to measure', () => {
    expect(daysSince(null, NOW)).toBeNull()
    expect(daysSince('not-a-date', NOW)).toBeNull()
  })
})
