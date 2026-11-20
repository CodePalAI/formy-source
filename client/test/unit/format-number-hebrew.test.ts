// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { formatNumber } from '../../lib/utils.js'

/**
 * Hebrew typography & he-IL formatter locks.
 *
 * Formy: Hebrew-only product mode. The dashboard renders engagement
 * counters with `formatNumber` and we want native Hebrew compact notation
 * (e.g. "1.5 אלף") instead of the upstream English "k"/"m" abbreviations.
 *
 * This suite pins:
 *   1. small numbers pass through unchanged,
 *   2. the result of compacting >=1000 contains *no* Latin "k" or "m"
 *      suffix (which is the English-leak failure mode this phase is
 *      trying to prevent),
 *   3. invalid inputs are returned unchanged so the function stays a safe
 *      drop-in for the upstream Vue templates.
 */
describe('formatNumber (Hebrew compact notation)', () => {
  it('returns small numbers unchanged', () => {
    expect(formatNumber(0)).toBe(0)
    expect(formatNumber(42)).toBe(42)
    expect(formatNumber(999)).toBe(999)
  })

  it('does not emit the upstream English k/m suffixes for big numbers', () => {
    for (const n of [1000, 1500, 12_345, 999_999, 1_500_000]) {
      const out = String(formatNumber(n))
      expect(out, `formatNumber(${n}) leaked Latin compact suffix: ${out}`).not.toMatch(
        /\d\s*[km]$/i,
      )
    }
  })

  it('passes through non-finite / non-numeric values', () => {
    expect(formatNumber(NaN)).toBeNaN()
    expect(formatNumber(undefined as unknown as number)).toBeUndefined()
    expect(formatNumber('123' as unknown as number)).toBe('123')
  })
})
