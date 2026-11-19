import { describe, it, expect } from 'vitest'
import {
  TIME_ONLY_STORAGE_FORMAT,
  formatTimeOnlyValue,
  isTimeOnlyField,
  timeOnlyValueToDate,
} from '../../lib/forms/time-only.js'

describe('time-only date field helpers', () => {
  it('recognises only date fields explicitly flagged as hours-only', () => {
    expect(isTimeOnlyField({ type: 'date', time_only: true })).toBe(true)
    expect(isTimeOnlyField({ type: 'date', time_only: false })).toBe(false)
    expect(isTimeOnlyField({ type: 'date' })).toBe(false)
    expect(isTimeOnlyField({ type: 'text', time_only: true })).toBe(false)
    expect(isTimeOnlyField(null)).toBe(false)
  })

  it('stores values as a 24h HH:mm string', () => {
    expect(TIME_ONLY_STORAGE_FORMAT).toBe('HH:mm')
  })

  it('formats stored values in 24h and 12h', () => {
    expect(formatTimeOnlyValue('14:30', '24')).toBe('14:30')
    expect(formatTimeOnlyValue('09:05', '24')).toBe('09:05')
    expect(formatTimeOnlyValue('9:05', '24')).toBe('09:05')
    expect(formatTimeOnlyValue('00:00', '24')).toBe('00:00')
    expect(formatTimeOnlyValue('14:30', '12')).toMatch(/^02:30 (לפנה״צ|אחה״צ)$/)
    expect(formatTimeOnlyValue('00:15', '12')).toMatch(/^12:15 (לפנה״צ|אחה״צ)$/)
  })

  it('never renders a date, even for a legacy full-date value', () => {
    expect(formatTimeOnlyValue('2026-08-02T14:30:00+03:00')).toBe('')
  })

  it('returns an empty string for unusable values', () => {
    expect(formatTimeOnlyValue(null)).toBe('')
    expect(formatTimeOnlyValue('')).toBe('')
    expect(formatTimeOnlyValue('25:00')).toBe('')
    expect(formatTimeOnlyValue('12:70')).toBe('')
    expect(formatTimeOnlyValue('noon')).toBe('')
  })

  it('binds to a Date on today for the picker', () => {
    const today = new Date()
    const parsed = timeOnlyValueToDate('14:30')

    expect(parsed?.getHours()).toBe(14)
    expect(parsed?.getMinutes()).toBe(30)
    expect(parsed?.getSeconds()).toBe(0)
    expect(parsed?.toDateString()).toBe(today.toDateString())
    expect(timeOnlyValueToDate('nope')).toBeNull()
  })
})
