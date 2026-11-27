import { describe, expect, it } from 'vitest'
import {
  daysSince,
  daysUntil,
  fileSize,
  fillTemplate,
  formatDate,
  formatMoney,
  formatPhone,
  initials,
  isIsraeliMobile,
  isolateLtr,
  isoDay,
  smsSegments,
  unknownTokens,
  parseIsraeliDay,
  parseMoney,
  relativeTime,
  toDate,
} from '~/lib/employees/format.js'

describe('employees format', () => {
  it('writes money with the shekel sign first, agorot only when present', () => {
    expect(formatMoney(40)).toBe('₪40')
    expect(formatMoney('42.5')).toBe('₪42.50')
    expect(formatMoney(1250)).toBe('₪1,250')
    expect(formatMoney(null)).toBe('')
    expect(formatMoney('abc')).toBe('')
  })

  it('reads typed money', () => {
    expect(parseMoney('40')).toBe(40)
    expect(parseMoney('₪ 42,5')).toBe(42.5)
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('-3')).toBeNull()
  })

  it('writes Israeli dates, day first', () => {
    expect(formatDate('2026-11-01')).toBe('01.11.2026')
    expect(formatDate('2026-11-01', 'he', { withYear: false })).toBe('01.11')
    expect(formatDate('')).toBe('')
  })

  it('keeps a bare calendar day on its own day', () => {
    const date = toDate('2026-03-09')
    expect(date.getDate()).toBe(9)
    expect(isoDay('2026-03-09')).toBe('2026-03-09')
  })

  it('reads days typed the Israeli way', () => {
    expect(parseIsraeliDay('1/11/2026')).toBe('2026-11-01')
    expect(parseIsraeliDay('01.11.26')).toBe('2026-11-01')
    expect(parseIsraeliDay('2026-11-01')).toBe('2026-11-01')
    expect(parseIsraeliDay('31.02.2026')).toBeNull()
    expect(parseIsraeliDay('soon')).toBeNull()
  })

  it('counts calendar days', () => {
    const now = new Date(2026, 10, 10, 9, 0).getTime()
    expect(daysSince(new Date(2026, 10, 7, 23, 0), now)).toBe(3)
    expect(daysSince('2026-11-10', now)).toBe(0)
    expect(daysUntil('2026-11-12', now)).toBe(2)
    expect(daysSince(null, now)).toBeNull()
  })

  it('says recent times relatively and older ones as dates', () => {
    const now = new Date(2026, 10, 10, 12, 0).getTime()
    expect(relativeTime(new Date(now - 3 * 3600_000), 'en', now)).toBe('3 hours ago')
    expect(relativeTime(new Date(now - 30 * 86_400_000), 'he', now)).toBe('11.10')
    expect(relativeTime(new Date(2025, 0, 2), 'he', now)).toBe('02.01.2025')
  })

  it('sizes files', () => {
    expect(fileSize(512)).toBe('512 B')
    expect(fileSize(1536)).toBe('1.5 KB')
    expect(fileSize(0)).toBe('')
  })

  it('takes initials from the first and last names', () => {
    expect(initials('נועה כהן לוי')).toBe('נל')
    expect(initials('Dana')).toBe('D')
    expect(initials('')).toBe('')
  })

  it('formats and recognises Israeli mobiles', () => {
    expect(formatPhone('+972501234567')).toBe('050-123-4567')
    expect(formatPhone('0501234567')).toBe('050-123-4567')
    expect(isIsraeliMobile('050-123-4567')).toBe(true)
    expect(isIsraeliMobile('03-1234567')).toBe(false)
  })

  it('fills the three template placeholders', () => {
    expect(fillTemplate('שלום {שם}, {ארגון}: {קישור}', { name: 'נועה', org: 'גני הדר', link: 'https://x.test/e/abc' }))
      .toBe('שלום נועה, גני הדר: https://x.test/e/abc')
  })

  it('finds placeholders that are not allowed', () => {
    expect(unknownTokens('שלום {שם} {טלפון} {קישור} {טלפון}')).toEqual(['{טלפון}'])
    expect(unknownTokens('')).toEqual([])
  })

  it('counts SMS parts the way carriers split them', () => {
    expect(smsSegments('')).toEqual({ length: 0, segments: 0 })
    expect(smsSegments('א'.repeat(70)).segments).toBe(1)
    expect(smsSegments('א'.repeat(71)).segments).toBe(2)
    expect(smsSegments('a'.repeat(160)).segments).toBe(1)
    expect(smsSegments('a'.repeat(161)).segments).toBe(2)
  })

  it('isolates a link so it keeps its order inside Hebrew text', () => {
    const link = isolateLtr('https://formy.co.il/k/…')
    expect(link).toBe('\u2066https://formy.co.il/k/…\u2069')
    expect(fillTemplate('שלום {שם}, הקישור: {קישור}', { name: 'נועה', link })).toBe('שלום נועה, הקישור: \u2066https://formy.co.il/k/…\u2069')
    expect(isolateLtr('')).toBe('')
  })
})
