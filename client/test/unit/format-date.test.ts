import { describe, it, expect } from 'vitest'
import { format } from 'date-fns'
import { formatHeDateTime, formatHeDate, formatHeDateTimeSlash } from '../../lib/formatDate.js'

/**
 * Phase 4 — dashboard date helpers (pure, no Nuxt runtime).
 *
 * The dashboard table renders dates as `HH:MM | DD.MM.YYYY` with a forced
 * `he-IL` locale so output is stable across the user's UA. These tests pin
 * the format and the null/invalid input contract so the table can render
 * `—` via empty-string checks.
 */
describe('lib/formatDate (Phase 4)', () => {
  describe('formatHeDateTime', () => {
    it('returns empty string for null/undefined/empty input', () => {
      expect(formatHeDateTime(null)).toBe('')
      expect(formatHeDateTime(undefined)).toBe('')
      expect(formatHeDateTime('')).toBe('')
    })

    it('returns empty string for unparseable input', () => {
      expect(formatHeDateTime('not-a-date')).toBe('')
      expect(formatHeDateTime('¯\\_(ツ)_/¯')).toBe('')
    })

    it('returns empty string for invalid Date instance', () => {
      expect(formatHeDateTime(new Date('not-a-date'))).toBe('')
    })

    it('formats an ISO timestamp as `HH:MM | DD.MM.YYYY` (24h, dot-separated)', () => {
      // 2026-04-23T07:05:00Z → in he-IL: time = 10:05 (UTC+3 IDT) but the
      // exact tz depends on the test container; assert the SHAPE not the value.
      const out = formatHeDateTime('2026-04-23T07:05:00Z')
      expect(out).toMatch(/^\d{2}:\d{2} \| \d{2}\.\d{2}\.\d{4}$/)
    })

    it('uses 24-hour time (no AM/PM marker)', () => {
      const morning = formatHeDateTime('2026-04-23T03:30:00Z')
      const evening = formatHeDateTime('2026-04-23T20:30:00Z')
      expect(morning).not.toMatch(/AM|PM|לפנה״צ|אחה״צ/i)
      expect(evening).not.toMatch(/AM|PM|לפנה״צ|אחה״צ/i)
    })

    it('uses dots (.) and not slashes (/) as date separator', () => {
      const out = formatHeDateTime('2026-04-23T12:00:00Z')
      expect(out).not.toContain('/')
      expect(out).toContain('.')
    })

    it('zero-pads day and month components', () => {
      const out = formatHeDateTime('2026-01-05T12:00:00Z')
      // Assert the shape, not the digits: the instant renders on a different
      // calendar day either side of the date line (05 in UTC, 06 at UTC+14),
      // so pinning the day number made this a timezone-dependent test.
      expect(out).toMatch(/\b\d{2}\.\d{2}\.\d{4}\b/)
    })

    it('accepts a Date instance', () => {
      const out = formatHeDateTime(new Date('2026-04-23T12:00:00Z'))
      expect(out).toMatch(/^\d{2}:\d{2} \| \d{2}\.\d{2}\.\d{4}$/)
    })
  })

  describe('formatHeDate', () => {
    it('returns empty string for null/invalid input', () => {
      expect(formatHeDate(null)).toBe('')
      expect(formatHeDate(undefined)).toBe('')
      expect(formatHeDate('')).toBe('')
      expect(formatHeDate('not-a-date')).toBe('')
    })

    it('returns just `DD.MM.YYYY` (no time component, no slashes)', () => {
      const out = formatHeDate('2026-04-23T12:00:00Z')
      expect(out).toMatch(/^\d{2}\.\d{2}\.\d{4}$/)
      expect(out).not.toContain(':')
      expect(out).not.toContain('/')
    })
  })

  /**
   * Submission timestamps use slashes, unlike the dot-separated dashboard
   * cells. `SubmissionFileModal` used to build them with date-fns; pin the
   * output against date-fns so switching to the shared helper cannot silently
   * change what an author sees.
   */
  describe('formatHeDateTimeSlash', () => {
    it('matches the date-fns `dd/MM/yyyy HH:mm` output it replaced', () => {
      for (const iso of [
        '2026-08-06T00:05:00Z',
        '2026-01-05T12:00:00Z',
        '2026-12-31T21:59:00Z',
        '2026-04-23T07:05:00Z',
      ]) {
        expect(formatHeDateTimeSlash(iso)).toBe(format(new Date(iso), 'dd/MM/yyyy HH:mm'))
      }
    })

    it('uses slashes, never the he-IL dot separator', () => {
      const out = formatHeDateTimeSlash('2026-04-23T12:00:00Z')
      expect(out).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
      expect(out).not.toContain('.')
    })

    it('returns empty string for null/invalid input', () => {
      expect(formatHeDateTimeSlash(null)).toBe('')
      expect(formatHeDateTimeSlash(undefined)).toBe('')
      expect(formatHeDateTimeSlash('')).toBe('')
      expect(formatHeDateTimeSlash('not-a-date')).toBe('')
    })
  })
})
