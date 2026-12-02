import { describe, expect, it } from 'vitest'
import {
  ACTIVATION_TIME_ZONE,
  activationBoundsError,
  activationDraftBounds,
  activationNow,
  activationTimestamp,
  defaultActivationDraft,
  sameActivationBounds,
} from '../../lib/backoffice/activation-range.js'

const now = Date.parse('2026-12-31T12:00:00Z')
const valid = { from: '2026-08-01T00:00:00Z', to: '2026-09-01T00:00:00Z', as_of: '2026-09-09T12:00:00Z' }

describe('creator activation date and observation bounds', () => {
  it('uses the existing Jerusalem timezone and strips milliseconds without advancing the cutoff', () => {
    expect(ACTIVATION_TIME_ZONE).toBe('Asia/Jerusalem')
    expect(activationNow(Date.parse('2026-09-09T12:00:00.999Z'))).toBe('2026-09-09T12:00:00Z')
    expect(defaultActivationDraft(Date.parse('2026-09-08T22:15:30.987Z'))).toEqual({
      from: '2026-08-12', to: '2026-09-09', as_of: '2026-09-08T22:15:30Z',
    })
  })

  it.each([
    ['2026-07-30', '2026-07-31', '2026-07-29T21:00:00Z', '2026-07-30T21:00:00Z', 24],
    ['2026-01-15', '2026-01-16', '2026-01-14T22:00:00Z', '2026-01-15T22:00:00Z', 24],
    ['2026-03-27', '2026-03-28', '2026-03-26T22:00:00Z', '2026-03-27T21:00:00Z', 23],
    ['2026-10-25', '2026-10-26', '2026-10-24T21:00:00Z', '2026-10-25T22:00:00Z', 25],
  ])('maps %s to %s to half-open local midnights (%s to %s)', (from, to, start, end, hours) => {
    const result = activationDraftBounds({ from, to, as_of: end }, now)
    expect(result).toEqual({ error: '', bounds: { from: start, to: end, as_of: end } })
    expect((Date.parse(result.bounds!.to) - Date.parse(result.bounds!.from)) / 3600000).toBe(hours)
    expect(result.bounds!.to).not.toContain('59:59')
  })

  it('counts signup caps as elapsed days, including the fall-back hour', () => {
    expect(activationDraftBounds({ from: '2026-09-01', to: '2026-12-03', as_of: '2026-12-03T00:00:00Z' }, now).error)
      .toBe('signup_span')
    expect(activationDraftBounds({ from: '2026-03-01', to: '2026-06-02', as_of: '2026-06-02T00:00:00Z' }, now).error)
      .toBe('')
  })

  it.each([
    '', null, '2026-02-30T00:00:00Z', '2026-09-09', '2026-09-09T12:00Z',
    '2026-09-09T12:00:00', '2026-09-09T12:00:00.000Z',
    '2026-09-09T24:00:00Z', '2026-09-09T12:60:00Z', '2026-09-09T12:00:60Z',
    '2026-09-09T12:00:00+24:00', '2026-09-09T12:00:00+03:60', '2026-09-09T12:00:00Z\n',
  ])('rejects a timestamp the server will reject: %s', (timestamp) => {
    expect(activationTimestamp(timestamp)).toBe('')
  })

  it('normalizes explicit offsets without inventing a fixed summer offset', () => {
    expect(activationTimestamp('2026-09-09T15:00:00+03:00')).toBe(valid.as_of)
    expect(activationTimestamp('2026-01-09T14:00:00+02:00')).toBe('2026-01-09T12:00:00Z')
    expect(sameActivationBounds(valid, { ...valid, as_of: '2026-09-09T15:00:00+03:00' })).toBe(true)
    expect(sameActivationBounds(valid, { ...valid, to: '2026-09-01T00:00:01Z' })).toBe(false)
    expect(sameActivationBounds(null, null)).toBe(false)
  })

  it.each([
    [{ ...valid, from: valid.to }, 'order'],
    [{ ...valid, from: '2026-09-02T00:00:00Z' }, 'order'],
    [{ ...valid, as_of: '2026-08-31T23:59:59Z' }, 'observation_before_end'],
    [{ ...valid, as_of: '2026-12-31T12:00:01Z' }, 'future'],
    [{ ...valid, from: '2026-01-01T00:00:00Z', to: '2026-04-04T00:00:01Z' }, 'signup_span'],
    [{ from: '2025-09-08T12:00:00Z', to: '2025-09-09T12:00:00Z', as_of: '2026-09-09T12:00:01Z' }, 'observation_span'],
    [{ ...valid, as_of: null }, 'timestamp'],
  ])('rejects invalid relations and caps: %s', (bounds, error) => {
    expect(activationBoundsError(bounds, now)).toBe(error)
  })

  it('accepts exact 93-day and 366-day endpoints and to equal to cutoff', () => {
    const bounds = { from: '2025-09-08T12:00:00Z', to: '2025-12-10T12:00:00Z', as_of: '2026-09-09T12:00:00Z' }
    expect(activationBoundsError(bounds, now)).toBe('')
    expect(activationBoundsError({ ...valid, as_of: valid.to }, Date.parse(valid.to))).toBe('')
  })

  it.each(['2026-02-30', '2026-13-01', '2026-03-01T00:00:00Z', '', null, '0001-03-01'])('never silently rolls an invalid or unsupported local date: %s', (from) => {
    expect(activationDraftBounds({ from, to: '2026-04-01', as_of: valid.as_of }, now)).toEqual({ bounds: null, error: 'date' })
  })
})
