import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  evaluateArithmeticExpression,
  isEvaluableFormula,
  FORMULA_FUNCTIONS,
} from '../../lib/forms/computed/evaluateExpression.js'
import { generateFuzzExpressions, FUZZ_SEED, FUZZ_COUNT } from '../support/formula-fuzz.mjs'

/**
 * The JavaScript half of the differential fuzz contract.
 *
 * `computed-expression-parity.json` pins the cases a human thought to write
 * down. This corpus is generated from the grammar's production rules, so it
 * reaches the combinations nobody would think to enumerate: unary minus around
 * a nested call, a division by zero buried inside a MIN, four-argument MAX
 * inside a ROUND.
 *
 * The corpus is committed rather than generated at run time. That is what lets
 * the PHP suite assert the same bytes without either language shelling out to
 * the other — and it makes any change to the generator a reviewable diff
 * instead of a silent shift in what is being tested.
 *
 * To regenerate after an intentional grammar change:
 *
 *   cd client && node --input-type=module -e "
 *     import { generateFuzzExpressions, FUZZ_SEED, FUZZ_COUNT } from './test/support/formula-fuzz.mjs';
 *     import { evaluateArithmeticExpression } from './lib/forms/computed/evaluateExpression.js';
 *     import { writeFileSync } from 'node:fs';
 *     const corpus = generateFuzzExpressions(FUZZ_SEED, FUZZ_COUNT)
 *       .map(expression => ({ expression, expected: evaluateArithmeticExpression(expression) }));
 *     writeFileSync('test/fixtures/computed-expression-fuzz.json', JSON.stringify(corpus, null, 4) + '\n');
 *   "
 *
 * @see api/tests/Unit/Service/Forms/Computed/ArithmeticExpressionFuzzParityTest.php
 */

type FuzzCase = { expression: string, expected: number | null }

const CORPUS: FuzzCase[] = JSON.parse(
  readFileSync(resolve(__dirname, '../fixtures/computed-expression-fuzz.json'), 'utf8'),
)

describe('the committed fuzz corpus matches its generator', () => {
  it('reproduces exactly from the recorded seed', () => {
    const regenerated = generateFuzzExpressions(FUZZ_SEED, FUZZ_COUNT)

    // If this fails, either the generator changed or the corpus was hand-edited.
    // Both are fine — but both must be deliberate, because the PHP suite reads
    // this same file and would otherwise be asserting against stale bytes.
    expect(CORPUS.map(entry => entry.expression)).toEqual(regenerated)
  })

  it('holds no duplicate expressions', () => {
    const seen = new Set(CORPUS.map(entry => entry.expression))

    expect(seen.size).toBe(CORPUS.length)
  })

  it('is large enough to be worth running', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(500)
  })
})

describe('the JavaScript engine reproduces every recorded result', () => {
  it('evaluates the whole corpus identically', () => {
    const mismatches: string[] = []

    for (const { expression, expected } of CORPUS) {
      const actual = evaluateArithmeticExpression(expression)

      // `Object.is` rather than `===` so a `-0` that slipped past the
      // normalisation at the evaluator's exit is reported rather than compared
      // equal to `0` and waved through.
      if (!Object.is(actual, expected)) {
        mismatches.push(`${expression} => expected ${expected}, got ${actual}`)
      }
    }

    expect(mismatches).toEqual([])
  })

  it('never produces NaN or Infinity', () => {
    const invalid = CORPUS.map(entry => entry.expression)
      .map(expression => [expression, evaluateArithmeticExpression(expression)] as const)
      .filter(([, value]) => value !== null && !Number.isFinite(value))

    // A respondent must see a number or a blank. `NaN` and `Infinity` both
    // stringify into the answer and into the export.
    expect(invalid).toEqual([])
  })

  it('never produces a negative zero', () => {
    const negativeZeros = CORPUS
      .map(entry => entry.expression)
      .filter(expression => Object.is(evaluateArithmeticExpression(expression), -0))

    expect(negativeZeros).toEqual([])
  })

  it('is deterministic across repeated evaluation', () => {
    // The evaluator holds no state between calls; a corpus-wide second pass is
    // the cheapest way to prove it stayed that way.
    const first = CORPUS.map(entry => evaluateArithmeticExpression(entry.expression))
    const second = CORPUS.map(entry => evaluateArithmeticExpression(entry.expression))

    expect(first).toEqual(second)
  })
})

describe('isEvaluableFormula agrees with the engine across the corpus', () => {
  it('accepts every expression that produces a number', () => {
    const rejected = CORPUS
      .filter(entry => entry.expected !== null)
      .map(entry => entry.expression)
      .filter(expression => !isEvaluableFormula(expression))

    expect(rejected).toEqual([])
  })

  it('rejects every constant expression that produces nothing', () => {
    // These carry no references, so the result is fixed. The editor uses this
    // to warn the author up front rather than after a respondent submits.
    const accepted = CORPUS
      .filter(entry => entry.expected === null)
      .map(entry => entry.expression)
      .filter(expression => isEvaluableFormula(expression))

    expect(accepted).toEqual([])
  })
})

describe('the corpus exercises the parts of the grammar that matter', () => {
  const expressions = CORPUS.map(entry => entry.expression)

  it('covers every function the engine implements', () => {
    const missing = Object.keys(FORMULA_FUNCTIONS)
      .filter(name => !expressions.some(expression => expression.includes(`${name}(`)))

    expect(missing).toEqual([])
  })

  it('includes multi-argument calls', () => {
    expect(expressions.some(expression => /(?:MIN|MAX|ROUND)\([^()]*,/.test(expression))).toBe(true)
  })

  it('includes nested calls', () => {
    expect(expressions.some(expression => /[A-Z]{2,}\([^()]*[A-Z]{2,}\(/.test(expression))).toBe(true)
  })

  it('includes unary minus', () => {
    expect(expressions.some(expression => expression.startsWith('-'))).toBe(true)
    expect(expressions.some(expression => expression.includes('(-'))).toBe(true)
  })

  it('includes every binary operator', () => {
    for (const operator of ['+', '-', '*', '/']) {
      expect(
        expressions.some(expression => expression.includes(` ${operator} `)),
        `the corpus never exercises the ${operator} operator`,
      ).toBe(true)
    }
  })

  it('includes results that are not whole numbers', () => {
    expect(CORPUS.some(entry => entry.expected !== null && !Number.isInteger(entry.expected))).toBe(true)
  })

  it('includes negative results', () => {
    expect(CORPUS.some(entry => entry.expected !== null && entry.expected < 0)).toBe(true)
  })

  it('includes expressions that evaluate to nothing', () => {
    expect(CORPUS.some(entry => entry.expected === null)).toBe(true)
  })
})
