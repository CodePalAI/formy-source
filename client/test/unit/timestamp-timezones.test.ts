import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCalendarDate, parseTimestamp } from '../../lib/timestamps.js'

describe('API event instants', () => {
  it.each([
    '2026-09-17T07:35:17Z',
    '2026-09-17T07:35:17.000000Z',
    '2026-09-17T10:35:17+03:00',
    '2026-09-17T10:35:17+0300',
    '2026-09-17 07:35:17',
    '2026-09-17 07:35:17.000000',
    '2026-09-17T07:35:17',
  ])('normalizes %s to the same instant, never a local wall clock', value => {
    expect(parseTimestamp(value)?.toISOString()).toBe('2026-09-17T07:35:17.000Z')
  })

  it.each([
    null, undefined, '', false, true, [], {}, '2026-09-17', '17/09/2026 07:35',
    '2026-02-30T07:35:00Z', '2026-09-17T24:00:00Z', '2026-09-17 07:99:00',
    '2026-13-01 07:35:00', '2026-09-17T07:35:00+25:00', '2026-09-17T07:35:00+03:60', new Date(NaN), NaN,
  ])('does not invent a timestamp for %j', value => {
    expect(parseTimestamp(value)).toBeNull()
  })

  it('supports epoch milliseconds and Dates without mutating caller values', () => {
    expect(parseTimestamp(0)?.toISOString()).toBe('1970-01-01T00:00:00.000Z')
    const date = new Date('2026-09-17T07:35:00Z')
    expect(parseTimestamp(date)).not.toBe(date)
    expect(parseTimestamp(date)).toEqual(date)
  })

  it('keeps strict offset contracts and calendar dates separate', () => {
    expect(parseTimestamp('2026-09-17 07:35', { allowLegacy: false })).toBeNull()
    expect(parseTimestamp('2026-09-17T07:35:00Z', { allowLegacy: false })).toBeInstanceOf(Date)
    expect(parseCalendarDate('2026-02-30')).toBeNull()
    expect(parseCalendarDate('2026-09-17T07:35:00Z')).toBeNull()
  })
})

describe('all timestamp surfaces retain the same instant across device zones', () => {
  it.each([
    ['Asia/Jerusalem', ['17/09/2026 10:35', '16/01/2026 00:30', '01:59', '03:00']],
    ['America/New_York', ['17/09/2026 03:35', '15/01/2026 17:30', '19:59', '20:00']],
    ['UTC', ['17/09/2026 07:35', '15/01/2026 22:30', '23:59', '00:00']],
  ])('%s: handles SQL UTC, ISO offsets, DST, midnight and calendars', (zone, expected) => {
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { formatHeDateTimeSlash, formatHeDate } from './lib/formatDate.js';
      import { formatDateTime } from './lib/utils.js';
      import { relativeParts, formatAbsolute } from './lib/backoffice/time.js';
      import { auditDateTime, auditRelativeTime } from './lib/backoffice/audit.js';
      import { subscriptionDateTime } from './lib/backoffice/subscriptions.js';
      import { formatRecordDateTime } from './lib/backoffice/forms.js';
      import { formatPdfTimestamp } from './lib/forms/pdf/timestamps.js';
      import { formatCalendarDate } from './lib/timestamps.js';
      import { formatBucketLabel } from './lib/analytics/admin-analytics.js';
      import { emailLocalDateTime, emailScheduleInstant } from './lib/backoffice/email-campaign.js';
      const sql = '2026-09-17 07:35:17';
      const iso = '2026-09-17T07:35:17Z';
      const options = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
      const now = Date.parse('2026-09-17T08:35:17Z');
      console.log(JSON.stringify({
        local: [formatHeDateTimeSlash(sql), formatHeDateTimeSlash('2026-01-15 22:30:00'),
          ...['2026-03-26 23:59:00', '2026-03-27 00:00:00'].map(value => formatDateTime(value, 'en-GB', options))],
        sameDisplay: formatDateTime(sql, 'he-IL') === formatDateTime(iso, 'he-IL'),
        relative: relativeParts(sql, now),
        auditRelative: auditRelativeTime(sql, { now, locale: 'en' }),
        audit: auditDateTime(sql),
        subscription: subscriptionDateTime(sql),
        record: formatRecordDateTime(sql),
        absolute: formatAbsolute(sql, { locale: 'en-GB' }),
        calendar: formatHeDate('2026-09-17'),
        calendarLabel: formatCalendarDate('2026-09-17', 'en-GB', { dateStyle: 'short' }),
        bucketCalendar: formatBucketLabel('2026-09-17', 'day', 'en-GB', 'America/New_York'),
        bucketInstant: formatBucketLabel('2026-09-17 07:35:17', 'hour', 'en-GB', 'Asia/Jerusalem'),
        pdf: formatPdfTimestamp(sql, false),
        pdfZoned: formatPdfTimestamp(sql, false) === formatPdfTimestamp(iso, false),
        scheduleRoundTrip: emailScheduleInstant(emailLocalDateTime(sql), 0),
        missingSchedule: emailLocalDateTime(null),
      }));
    `], { cwd: resolve(__dirname, '../..'), env: { ...process.env, TZ: String(zone) }, encoding: 'utf8' })
    const result = JSON.parse(output)
    expect(result.local).toEqual(expected)
    expect(result.sameDisplay).toBe(true)
    expect(result.relative).toEqual({ value: -1, unit: 'hour', seconds: -3600 })
    expect(result.auditRelative).toBe('1 hour ago')
    expect(result.audit).toBe('2026-09-17 10:35:17')
    expect(result.subscription).toBe('2026-09-17 10:35')
    expect(result.record).toBe('2026-09-17 10:35')
    expect(result.absolute).toContain('10:35')
    expect(result.calendar).toBe('17.09.2026')
    expect(result.calendarLabel).toBe('17/09/2026')
    expect(result.bucketCalendar).toBe('17 Sept')
    expect(result.bucketInstant).toContain('10:35')
    expect(result.pdf).toMatch(/GMT|UTC|[A-Z]{2,5}$/)
    expect(result.pdfZoned).toBe(true)
    expect(result.scheduleRoundTrip).toBe('2026-09-17T07:35:00.000Z')
    expect(result.missingSchedule).toBe('')
  })
})
