import { describe, expect, it } from 'vitest'
import { dateAnswerToEpochSeconds } from '~/lib/forms/computed/timeDifference.js'

describe('computed date answer grammar', () => {
  it.each([
    ['date only', '2026-07-30'],
    ['space separator', '2026-07-30 09:00'],
    ['minute precision', '2026-07-30T09:00'],
    ['UTC suffix', '2026-07-30T09:00Z'],
    ['colon offset', '2026-07-30T09:00:00+03:00'],
    ['compact offset', '2026-07-30T09:00:00+0300'],
    ['fractional seconds', '2026-07-30T09:00:00.250Z'],
  ])('accepts shared ISO grammar: %s', (_label, value) => {
    expect(dateAnswerToEpochSeconds(value)).not.toBeNull()
  })

  it.each([
    ['US slash date', '07/30/2026 10:00'],
    ['European dotted date', '30.07.2026 10:00'],
    ['English prose date', 'July 30, 2026 10:00'],
    ['RFC date', 'Thu, 30 Jul 2026 10:00:00 GMT'],
    ['relative date', 'next Monday'],
  ])('rejects locale-dependent input: %s', (_label, value) => {
    expect(dateAnswerToEpochSeconds(value)).toBeNull()
  })

  it('treats offset-less timestamps as UTC', () => {
    expect(dateAnswerToEpochSeconds('2026-07-30T09:00:00'))
      .toBe(dateAnswerToEpochSeconds('2026-07-30T09:00:00Z'))
  })
})
