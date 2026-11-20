import { describe, expect, it } from 'vitest'
import { activationDraftBounds } from '../../lib/backoffice/activation-range.js'
import {
  RETURN_TIME_ZONE, creatorReturnBoundsError, creatorReturnDraftBounds, defaultCreatorReturnDraft, sameCreatorReturnBounds,
} from '../../lib/backoffice/creator-return-range.js'
import { creatorReturnBounds } from '../fixtures/creator-return'

const now = Date.parse('2026-12-31T12:00:00Z')

describe('return-report activation and discovery bounds', () => {
  it('defaults to 28 fully mature local activation days and an explicit 90-calendar-day discovery lookback', () => {
    const draft = defaultCreatorReturnDraft(Date.parse('2026-09-08T22:15:30.987Z'))
    expect(RETURN_TIME_ZONE).toBe('Asia/Jerusalem')
    expect(draft).toEqual({
      from: '2026-07-13', to: '2026-08-09', history_from: '2026-04-14', as_of: '2026-09-08T22:15:30Z',
    })
    expect(creatorReturnDraftBounds(draft, now).error).toBe('')
  })

  it.each([
    '2026-01-01T00:00:00Z',
    '2026-03-26T22:15:00Z',
    '2026-03-27T00:30:00Z',
    '2026-04-15T21:30:00Z',
    '2026-09-09T21:00:00Z',
    '2026-10-25T00:30:00Z',
    '2026-11-03T22:15:00Z',
  ])('gives every default anchor a full elapsed 30-day opportunity at %s', (cutoff) => {
    const observed = Date.parse(cutoff)
    const draft = defaultCreatorReturnDraft(observed)
    const result = creatorReturnDraftBounds(draft, observed)
    expect(result.error).toBe('')
    expect(Date.parse(result.bounds!.to) + 30 * 86400000).toBeLessThanOrEqual(observed)
    expect((Date.parse(draft.to) - Date.parse(draft.from)) / 86400000).toBe(27)
    expect(result.bounds!.as_of).toBe(cutoff)
  })

  it.each([
    ['2026-01-15', '2026-01-14T22:00:00Z', '2026-01-15T22:00:00Z', 24],
    ['2026-07-30', '2026-07-29T21:00:00Z', '2026-07-30T21:00:00Z', 24],
    ['2026-03-27', '2026-03-26T22:00:00Z', '2026-03-27T21:00:00Z', 23],
    ['2026-10-25', '2026-10-24T21:00:00Z', '2026-10-25T22:00:00Z', 25],
  ])('turns the included day %s into exact half-open Jerusalem bounds', (day, from, to, hours) => {
    const result = creatorReturnDraftBounds({ from: day, to: day, history_from: day, as_of: to }, now)
    expect(result).toEqual({ error: '', bounds: { from, to, history_from: from, as_of: to } })
    expect((Date.parse(result.bounds!.to) - Date.parse(result.bounds!.from)) / 3600000).toBe(hours)
    // G3 still means an exclusive end day and rejects a same-day empty interval.
    expect(activationDraftBounds({ from: day, to: day, as_of: to }, now).error).toBe('order')
  })

  it('converts all inclusive selectors without adding a signup filter', () => {
    const result = creatorReturnDraftBounds({
      from: '2026-08-01', to: '2026-08-28', history_from: '2026-07-01', as_of: '2026-09-09T15:00:00+03:00',
    }, now)
    expect(result).toEqual({ bounds: creatorReturnBounds, error: '' })
    expect(Object.keys(result.bounds!).sort()).toEqual(['as_of', 'from', 'history_from', 'to'])
  })

  it.each([
    [{ ...creatorReturnBounds, history_from: undefined }, 'timestamp'],
    [{ ...creatorReturnBounds, history_from: '2026-07-01T00:00:00.000Z' }, 'timestamp'],
    [{ ...creatorReturnBounds, history_from: '2026-08-01T00:00:00Z' }, 'history_order'],
    [{ ...creatorReturnBounds, from: creatorReturnBounds.to }, 'order'],
    [{ ...creatorReturnBounds, as_of: '2026-08-28T20:59:59Z' }, 'observation_before_end'],
    [{ ...creatorReturnBounds, as_of: '2026-12-31T12:00:01Z' }, 'future'],
    [{ from: '2026-01-01T00:00:00Z', to: '2026-04-04T00:00:01Z', history_from: '2026-01-01T00:00:00Z', as_of: creatorReturnBounds.as_of }, 'cohort_span'],
    [{ ...creatorReturnBounds, history_from: '2025-09-08T11:59:59Z' }, 'history_span'],
  ])('rejects invalid or excessive history/activation bounds: %s', (bounds, error) => {
    expect(creatorReturnBoundsError(bounds, now)).toBe(error)
  })

  it('accepts equality for history=start and end=cutoff, and exact elapsed caps', () => {
    const bounds = {
      history_from: '2025-09-08T12:00:00Z',
      from: '2026-06-08T12:00:00Z',
      to: '2026-09-09T12:00:00Z',
      as_of: '2026-09-09T12:00:00Z',
    }
    expect(creatorReturnBoundsError(bounds, Date.parse(bounds.as_of))).toBe('')
    expect(creatorReturnBoundsError({ ...bounds, history_from: bounds.from }, now)).toBe('')
    expect(creatorReturnBoundsError({ ...bounds, from: '2026-06-08T11:59:59Z' }, now)).toBe('cohort_span')
  })

  it('counts both signup-independent history and cohort spans in elapsed time across DST', () => {
    expect(creatorReturnDraftBounds({
      from: '2026-09-01', to: '2026-12-02', history_from: '2026-09-01', as_of: '2026-12-03T00:00:00Z',
    }, now).error).toBe('cohort_span')
    expect(creatorReturnDraftBounds({
      from: '2026-03-01', to: '2026-06-01', history_from: '2026-03-01', as_of: '2026-06-02T00:00:00Z',
    }, now).error).toBe('')
    // Although the activation cohort is recent, discovery exceeds the 366-day observation cap.
    expect(creatorReturnDraftBounds({
      from: '2026-08-01', to: '2026-08-28', history_from: '2025-09-08', as_of: '2026-09-09T12:00:00Z',
    }, now).error).toBe('history_span')
  })

  it.each(['from', 'to', 'history_from'] as const)('rejects impossible dates for %s rather than rolling them into a different cohort', (field) => {
    const draft = { from: '2026-08-01', to: '2026-08-28', history_from: '2026-07-01', as_of: creatorReturnBounds.as_of }
    expect(creatorReturnDraftBounds({ ...draft, [field]: '2026-02-30' }, now)).toEqual({ bounds: null, error: 'date' })
  })

  it('requires the exact history snapshot as well as the other three instants', () => {
    expect(sameCreatorReturnBounds(creatorReturnBounds, { ...creatorReturnBounds, history_from: '2026-07-01T00:00:00+03:00' })).toBe(true)
    expect(sameCreatorReturnBounds(creatorReturnBounds, { ...creatorReturnBounds, history_from: '2026-06-29T21:00:00Z' })).toBe(false)
    expect(sameCreatorReturnBounds(creatorReturnBounds, { ...creatorReturnBounds, history_from: undefined })).toBe(false)
    expect(sameCreatorReturnBounds(null, null)).toBe(false)
  })
})
