import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/computed-reference-literal.json'
import {
  REFERENCE_BOUNDARY_VALUES,
  REFERENCE_FORMULA_SHAPES,
  referenceLiteralValues,
} from '../support/reference-literal-fuzz.mjs'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'

/**
 * Reference-substitution parity, client side.
 *
 * The server asserts against the same committed corpus in
 * `api/tests/Feature/Forms/ComputedReferenceLiteralParityTest.php`. This file
 * owns the corpus: it is generated here, so it also has to prove the committed
 * bytes still match what the generator produces.
 *
 * Regenerate after changing the generator or the resolver:
 *
 *   node --input-type=module -e "
 *     import { referenceLiteralValues, REFERENCE_FORMULA_SHAPES } from './test/support/reference-literal-fuzz.mjs'
 *     import { resolveLiveComputedValues } from './lib/forms/computed/timeDifference.js'
 *     import { writeFileSync } from 'node:fs'
 *     const form = (formula) => ({ properties: [
 *       { id: 'a', type: 'number', name: 'A' },
 *       { id: 'c', type: 'computed', name: 'C', formula },
 *     ] })
 *     const cases = []
 *     for (const value of referenceLiteralValues())
 *       for (const formula of REFERENCE_FORMULA_SHAPES) {
 *         const r = resolveLiveComputedValues(form(formula), { a: value })
 *         cases.push({ formula, value, expected: 'c' in r ? r.c : null })
 *       }
 *     writeFileSync('./test/fixtures/computed-reference-literal.json', JSON.stringify({ cases }, null, 2) + '\n')
 *   "
 */

type Case = { formula: string; value: number; expected: number | null }

const cases = (fixture as { cases: Case[] }).cases

const form = (formula: string) => ({
  properties: [
    { id: 'a', type: 'number', name: 'A' },
    { id: 'c', type: 'computed', name: 'C', formula },
  ],
})

const resolve = (formula: string, value: number): number | null => {
  const resolved = resolveLiveComputedValues(form(formula), { a: value }) as Record<string, number>
  return 'c' in resolved ? resolved.c : null
}

describe('the committed corpus', () => {
  it('regenerates exactly from the generator', () => {
    // A corpus that no longer reproduces is a corpus someone hand-edited, at
    // which point the server is asserting against something nobody generated.
    const regenerated: Case[] = []
    for (const value of referenceLiteralValues()) {
      for (const formula of REFERENCE_FORMULA_SHAPES) {
        regenerated.push({ formula, value, expected: resolve(formula, value) })
      }
    }

    expect(regenerated).toEqual(cases)
  })

  it('is large enough to be worth running', () => {
    expect(cases.length).toBeGreaterThanOrEqual(1000)
  })

  it('covers every formula shape', () => {
    expect([...new Set(cases.map((entry) => entry.formula))]).toEqual([...REFERENCE_FORMULA_SHAPES])
  })

  it('carries every hand-picked boundary value', () => {
    const covered = new Set(cases.map((entry) => String(entry.value)))

    const missing = REFERENCE_BOUNDARY_VALUES
      .map((value) => String(value))
      .filter((key) => !covered.has(key))

    expect(missing).toEqual([])
  })

  it('spans both very large and very small magnitudes', () => {
    const magnitudes = cases.map((entry) => Math.abs(entry.value)).filter((value) => value > 0)

    expect(Math.max(...magnitudes)).toBeGreaterThanOrEqual(1e21)
    expect(Math.min(...magnitudes)).toBeLessThanOrEqual(1e-15)
  })
})

describe('every case resolves', () => {
  it('never blanks a field', () => {
    // A null means the substituted literal did not tokenize. That is the whole
    // failure mode this suite exists to catch.
    const blanks = cases.filter((entry) => entry.expected === null)

    expect(blanks).toEqual([])
  })

  it('reproduces the stored expectation for every case', () => {
    const mismatches = cases.filter((entry) => !Object.is(resolve(entry.formula, entry.value), entry.expected))

    expect(mismatches).toEqual([])
  })
})

describe('the exponential-notation threshold', () => {
  // `Number.prototype.toFixed` falls back to `ToString` at exactly 1e21, so
  // `toFixed(0)` is not a defence against exponential notation — it is a source
  // of it. These are the values that used to blank the live preview while the
  // server happily stored a number.
  it.each([1e21, -1e21, 1.5e21, 1e22, 1e30, -1e30])('resolves %s in full notation', (value) => {
    expect(resolve('{a}', value)).toBe(value)
  })

  it('does not emit exponential notation for any corpus value', () => {
    // Reaching into the resolved expression is not possible from outside, so
    // this asserts the observable consequence: a value survives the round trip.
    const lost = cases.filter((entry) => entry.expected === null && Number.isFinite(entry.value))

    expect(lost).toEqual([])
  })

  it('still resolves values just below the threshold', () => {
    expect(resolve('{a}', 1e20)).toBe(1e20)
    expect(resolve('{a}', 9.223372036854776e18)).toBe(9.223372036854776e18)
  })
})

describe('negative substitutions', () => {
  // A negative answer substitutes as `-5`, so `0 - {a}` becomes `0 - -5`. Two
  // adjacent operators is exactly the shape a hand-written tokenizer fumbles.
  it('parses next to a binary minus', () => {
    expect(resolve('0 - {a}', -5)).toBe(5)
  })

  it('parses next to a binary multiply', () => {
    expect(resolve('1 * {a}', -2.5)).toBe(-2.5)
    expect(resolve('{a} * 1', -2.5)).toBe(-2.5)
  })

  it('parses inside a group and a call', () => {
    expect(resolve('( {a} )', -42)).toBe(-42)
    expect(resolve('ABS({a})', -19.99)).toBe(19.99)
  })

  it('resolves every corpus case whose value is negative', () => {
    const negatives = cases.filter((entry) => entry.value < 0)

    expect(negatives.length).toBeGreaterThan(100)
    expect(negatives.filter((entry) => entry.expected === null)).toEqual([])
  })
})

describe('signed zero', () => {
  it('never surfaces a negative zero', () => {
    // `-0` renders as "-0" in a total, which reads as a bug to a respondent.
    const signed = cases.filter((entry) => Object.is(entry.expected, -0))

    expect(signed).toEqual([])
  })

  it('collapses tiny magnitudes to positive zero', () => {
    expect(Object.is(resolve('{a}', 1e-7), 0)).toBe(true)
    expect(Object.is(resolve('{a}', -1e-7), 0)).toBe(true)
    expect(Object.is(resolve('{a}', -1e-15), 0)).toBe(true)
  })

  it('keeps a negative zero input positive', () => {
    expect(Object.is(resolve('{a}', -0), 0)).toBe(true)
  })
})

describe('six-decimal truncation', () => {
  // These are the values whose nearest double sits just below the half-way
  // point. PHP's rounding helpers "correct" them upward; JavaScript rounds the
  // double it actually holds. The server was made to match this side, because
  // the editor and the export disagreeing is the worse failure.
  it('rounds by the stored double, not the typed decimal', () => {
    expect(resolve('{a}', 0.1234565)).toBe(0.123456)
    expect(resolve('{a}', 0.1234575)).toBe(0.123457)
  })

  it('rounds up when the double really is above the half-way point', () => {
    expect(resolve('{a}', 1.0000005)).toBe(1.000001)
    expect(resolve('{a}', 2.0000005)).toBe(2.000001)
  })

  it('leaves values inside six decimals untouched', () => {
    expect(resolve('{a}', 19.99)).toBe(19.99)
    expect(resolve('{a}', 1234.56)).toBe(1234.56)
    expect(resolve('{a}', 0.5)).toBe(0.5)
  })

  it('absorbs binary representation artefacts', () => {
    expect(resolve('{a}', 0.1 + 0.2)).toBe(0.3)
    expect(resolve('{a}', 1 / 3)).toBe(0.333333)
  })
})
