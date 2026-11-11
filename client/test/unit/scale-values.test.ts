import { describe, expect, it } from 'vitest'
import { scaleStepCount, scaleValues } from '../../lib/forms/scale-values.js'

/**
 * A scale's values were produced by floating-point arithmetic: 0.3 / 0.1 is
 * 2.9999999999999996, so the form dropped the top of a 0–0.3 scale, and the
 * PDF added 0.1 repeatedly, printing pills such as `1.2000000000000002` and
 * never reaching 2.
 */
describe('scale values', () => {
  it('reaches the top of a fractional scale', () => {
    expect(scaleValues(0, 0.3, 0.1)).toEqual([0, 0.1, 0.2, 0.3])
    expect(scaleValues(0, 0.6, 0.2)).toEqual([0, 0.2, 0.4, 0.6])
    expect(scaleValues(0, 0.7, 0.1)).toHaveLength(8)
  })

  it('prints each value as written, not as the sum that reached it', () => {
    expect(scaleValues(1, 2, 0.1)).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2])
  })

  it('keeps whole-number scales as they were', () => {
    expect(scaleValues(1, 5, 1)).toEqual([1, 2, 3, 4, 5])
    expect(scaleValues(0, 10, 2.5)).toEqual([0, 2.5, 5, 7.5, 10])
    expect(scaleValues(1, 10, 2)).toEqual([1, 3, 5, 7, 9])
  })

  it('stops at the limit and yields nothing for an inverted range', () => {
    expect(scaleValues(1, 100, 1, 12)).toHaveLength(12)
    expect(scaleValues(5, 1, 1)).toEqual([])
    expect(scaleStepCount(0, 0.3, 0.1)).toBe(4)
  })
})
