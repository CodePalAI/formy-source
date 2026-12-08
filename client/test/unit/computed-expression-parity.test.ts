import { describe, expect, it } from 'vitest'
import expectations from '../fixtures/computed-expression-parity.json'
import {
  evaluateArithmeticExpression,
  isEvaluableFormula,
} from '../../lib/forms/computed/evaluateExpression.js'

/**
 * `evaluateExpression.js` is a second implementation of the arithmetic the
 * server persists (`ArithmeticExpressionEvaluator.php`). Two implementations of
 * the same rules drift, and drift here is invisible: the respondent watches one
 * total while a different one is stored.
 *
 * The fixture below is generated from the PHP evaluator
 * (`api/tests/Unit/Service/Forms/Computed/ArithmeticExpressionParityTest.php` asserts the same
 * file), so a change on either side that is not mirrored fails on both.
 */

type Expectation = { expression: string, expected: number | null }

describe('arithmetic expression parity with the server evaluator', () => {
  for (const { expression, expected } of expectations as Expectation[]) {
    it(`evaluates ${JSON.stringify(expression)} to ${expected}`, () => {
      const actual = evaluateArithmeticExpression(expression)

      if (expected === null) {
        expect(actual).toBeNull()
      } else {
        expect(actual).not.toBeNull()
        expect(actual as number).toBeCloseTo(expected, 9)
      }
    })
  }
})

describe('isEvaluableFormula', () => {
  it('accepts a formula whose references are unanswered', () => {
    expect(isEvaluableFormula('{a} + {b}')).toBe(true)
    expect(isEvaluableFormula('({a} + {b}) * 0.17')).toBe(true)
  })

  it('rejects a formula that can never evaluate', () => {
    expect(isEvaluableFormula('{a} +')).toBe(false)
    expect(isEvaluableFormula('({a}')).toBe(false)
    expect(isEvaluableFormula('()')).toBe(false)
    expect(isEvaluableFormula('')).toBe(false)
  })

  it.each(['{a}({b})+', '({a}){b}+', '2.3.4+', 'MAX(1(2)+,3)'])(
    'rejects missing operators or operands in %s before publication',
    formula => expect(isEvaluableFormula(formula)).toBe(false),
  )

  // Whitespace is stripped before tokenizing, so `{a} {b}` reads as the single
  // number `11` once both references are substituted. Documented rather than
  // asserted away: it is server behaviour, and the editor's "reads as" line is
  // what surfaces it to the author.
  it('accepts adjacent references, matching the server', () => {
    expect(isEvaluableFormula('{a} {b}')).toBe(true)
  })

  it('does not reject a division that only fails for some answers', () => {
    expect(isEvaluableFormula('{a} / {b}')).toBe(true)
  })
})
