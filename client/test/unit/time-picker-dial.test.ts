import { describe, it, expect } from 'vitest'
import {
  angleToStep,
  currentTimeValue,
  formatTimeParts,
  from12Hour,
  hourFromPoint,
  minuteFromPoint,
  pad2,
  parseTimeParts,
  pointToAngle,
  polarToCartesian,
  to12Hour,
  wrapValue,
} from '../../lib/forms/time-picker.js'

const DIAL = { center: 112, innerRingThreshold: 73 }
const OUTER_RADIUS = 94
const INNER_RADIUS = 52

const pointAt = (radius: number, angleDeg: number) => polarToCartesian(DIAL.center, radius, angleDeg)

describe('clock time picker helpers', () => {
  it('parses only well-formed HH:mm values', () => {
    expect(parseTimeParts('14:30')).toEqual({ hours: 14, minutes: 30 })
    expect(parseTimeParts('9:05')).toEqual({ hours: 9, minutes: 5 })
    expect(parseTimeParts('00:00')).toEqual({ hours: 0, minutes: 0 })
    expect(parseTimeParts(' 07:45 ')).toEqual({ hours: 7, minutes: 45 })
  })

  it('rejects anything that is not a bare time', () => {
    expect(parseTimeParts(null)).toBeNull()
    expect(parseTimeParts('')).toBeNull()
    expect(parseTimeParts('25:00')).toBeNull()
    expect(parseTimeParts('12:60')).toBeNull()
    expect(parseTimeParts('2026-08-02T14:30:00+03:00')).toBeNull()
    expect(parseTimeParts('noon')).toBeNull()
  })

  it('always stores two-digit values so date_format:H:i accepts them', () => {
    expect(pad2(7)).toBe('07')
    expect(formatTimeParts(9, 5)).toBe('09:05')
    expect(formatTimeParts(0, 0)).toBe('00:00')
    expect(formatTimeParts(23, 59)).toBe('23:59')
  })

  it('reads the current wall clock time', () => {
    const now = new Date(2026, 7, 3, 8, 4)
    expect(currentTimeValue(now)).toBe('08:04')
  })

  it('round-trips between 24h and the 12h dial', () => {
    expect(to12Hour(0)).toEqual({ hour: 12, meridiem: 'am' })
    expect(to12Hour(12)).toEqual({ hour: 12, meridiem: 'pm' })
    expect(to12Hour(13)).toEqual({ hour: 1, meridiem: 'pm' })
    expect(to12Hour(9)).toEqual({ hour: 9, meridiem: 'am' })

    for (let hour = 0; hour < 24; hour += 1) {
      const { hour: hour12, meridiem } = to12Hour(hour)
      expect(from12Hour(hour12, meridiem)).toBe(hour)
    }
  })

  it('places ticks where a real clock face puts them', () => {
    const twelve = polarToCartesian(112, 92, 0)
    expect(twelve.x).toBeCloseTo(112)
    expect(twelve.y).toBeCloseTo(20)

    const three = polarToCartesian(112, 92, 90)
    expect(three.x).toBeCloseTo(204)
    expect(three.y).toBeCloseTo(112)

    const six = polarToCartesian(112, 92, 180)
    expect(six.x).toBeCloseTo(112)
    expect(six.y).toBeCloseTo(204)

    const nine = polarToCartesian(112, 92, 270)
    expect(nine.x).toBeCloseTo(20)
    expect(nine.y).toBeCloseTo(112)
  })

  it('measures angles clockwise from 12 o\'clock', () => {
    expect(pointToAngle(112, 20, 112)).toBeCloseTo(0)
    expect(pointToAngle(204, 112, 112)).toBeCloseTo(90)
    expect(pointToAngle(112, 204, 112)).toBeCloseTo(180)
    expect(pointToAngle(20, 112, 112)).toBeCloseTo(270)
  })

  it('snaps angles onto evenly spaced slots', () => {
    expect(angleToStep(0, 12)).toBe(0)
    expect(angleToStep(89, 12)).toBe(3)
    expect(angleToStep(359, 60)).toBe(0)
    expect(angleToStep(180, 60)).toBe(30)
  })

  it('reads 12h hours off the single outer ring', () => {
    const options = { ...DIAL, use24Hour: false }
    for (let index = 0; index < 12; index += 1) {
      const point = pointAt(OUTER_RADIUS, index * 30)
      expect(hourFromPoint(point.x, point.y, options)).toBe(index === 0 ? 12 : index)
    }
  })

  it('reads 24h hours off two rings: 00-11 outside, 12-23 inside', () => {
    const options = { ...DIAL, use24Hour: true }
    for (let index = 0; index < 12; index += 1) {
      const outer = pointAt(OUTER_RADIUS, index * 30)
      expect(hourFromPoint(outer.x, outer.y, options)).toBe(index)

      const inner = pointAt(INNER_RADIUS, index * 30)
      expect(hourFromPoint(inner.x, inner.y, options)).toBe(index + 12)
    }
  })

  it('resolves every minute of the dial, not just multiples of five', () => {
    for (const minute of [0, 1, 7, 23, 37, 44, 59]) {
      const point = pointAt(OUTER_RADIUS, minute * 6)
      expect(minuteFromPoint(point.x, point.y, { center: DIAL.center })).toBe(minute)
    }
  })

  it('wraps arrow-key stepping instead of running out of range', () => {
    expect(wrapValue(-1, 24)).toBe(23)
    expect(wrapValue(24, 24)).toBe(0)
    expect(wrapValue(-1, 60)).toBe(59)
    expect(wrapValue(60, 60)).toBe(0)
    expect(wrapValue(30, 60)).toBe(30)
  })
})
