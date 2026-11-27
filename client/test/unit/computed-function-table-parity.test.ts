import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORMULA_FUNCTIONS,
  evaluateArithmeticExpression,
} from '../../lib/forms/computed/evaluateExpression.js'

/**
 * `computed-expression-parity.json` pins the *behaviour* of the two evaluators
 * on a fixed list of expressions. It cannot catch the most likely drift: a
 * seventh function added to one engine and not the other. Nothing in the
 * fixture mentions a function that does not exist yet, so both suites would
 * stay green while `AVG(...)` previewed a number in the editor and stored null.
 *
 * This reads the PHP table directly and asserts the JS one is identical, so the
 * two can only ever gain a function together.
 *
 * @see api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php
 */

const EVALUATOR_PATH = resolve(
  __dirname,
  '../../../api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php',
)

function readPhpSource(): string {
  const source = readFileSync(EVALUATOR_PATH, 'utf8')

  if (source.trim() === '') {
    throw new Error(`${EVALUATOR_PATH} is empty; the parity guard cannot run.`)
  }

  return source
}

/** Parses `public const FUNCTIONS = [...]` into the same shape as the JS map. */
function parsePhpFunctionTable(source: string): Record<string, [number, number]> {
  const block = /public const FUNCTIONS = \[(.*?)\];/s.exec(source)

  if (!block) {
    throw new Error(
      'Could not find `public const FUNCTIONS = [...]` in ArithmeticExpressionEvaluator.php. '
      + 'If the constant was renamed, update this guard rather than deleting it.',
    )
  }

  const entries: Record<string, [number, number]> = {}
  const entryPattern = /'([A-Z]+)'\s*=>\s*\[\s*(\d+)\s*,\s*(\d+|PHP_INT_MAX)\s*\]/g

  for (const [, name, min, max] of block[1].matchAll(entryPattern)) {
    entries[name] = [Number(min), max === 'PHP_INT_MAX' ? Infinity : Number(max)]
  }

  return entries
}

describe('function table parity with the server evaluator', () => {
  const phpFunctions = parsePhpFunctionTable(readPhpSource())

  it('parses a non-empty table, so a broken regex cannot pass vacuously', () => {
    expect(Object.keys(phpFunctions).length).toBeGreaterThan(0)
    expect(phpFunctions).toHaveProperty('ROUND')
  })

  it('exposes exactly the same function names on both sides', () => {
    expect(Object.keys(FORMULA_FUNCTIONS).sort()).toEqual(Object.keys(phpFunctions).sort())
  })

  for (const [name, arity] of Object.entries(FORMULA_FUNCTIONS)) {
    it(`agrees on the arity of ${name}`, () => {
      expect(phpFunctions[name]).toEqual(arity)
    })
  }

  it('maps PHP_INT_MAX to Infinity rather than a finite cap', () => {
    // A finite JS maximum would reject a long MIN(...) the server accepts.
    expect(FORMULA_FUNCTIONS.MIN[1]).toBe(Infinity)
    expect(FORMULA_FUNCTIONS.MAX[1]).toBe(Infinity)
  })

  it('accepts a variadic call far longer than any finite cap', () => {
    const manyArguments = Array.from({ length: 64 }, (_, index) => index + 1)

    expect(evaluateArithmeticExpression(`MIN(${manyArguments.join(', ')})`)).toBe(1)
    expect(evaluateArithmeticExpression(`MAX(${manyArguments.join(', ')})`)).toBe(64)
  })

  it('proves the guard is live: an invented function is absent from both tables', () => {
    expect(FORMULA_FUNCTIONS).not.toHaveProperty('AVG')
    expect(phpFunctions).not.toHaveProperty('AVG')
    expect(evaluateArithmeticExpression('AVG(1, 2)')).toBeNull()
  })
})

describe('round-half-away-from-zero', () => {
  /**
   * The single most dangerous divergence: `Math.round` breaks ties toward
   * positive infinity, PHP's convention is away from zero. A respondent would
   * watch -2 and have -3 stored.
   */
  const ties: Array<[string, number]> = [
    ['ROUND(0.5)', 1],
    ['ROUND(-0.5)', -1],
    ['ROUND(1.5)', 2],
    ['ROUND(-1.5)', -2],
    ['ROUND(2.5)', 3],
    ['ROUND(-2.5)', -3],
    ['ROUND(-3.5)', -4],
  ]

  for (const [expression, expected] of ties) {
    it(`breaks the tie in ${expression} away from zero`, () => {
      expect(evaluateArithmeticExpression(expression)).toBe(expected)
    })
  }

  it('differs from Math.round on negative ties, which is the whole point', () => {
    expect(Math.round(-2.5)).toBe(-2)
    expect(evaluateArithmeticExpression('ROUND(-2.5)')).toBe(-3)
  })

  it('never returns negative zero, which renders as "-0"', () => {
    expect(Object.is(evaluateArithmeticExpression('ROUND(-0.4)'), -0)).toBe(false)
    expect(evaluateArithmeticExpression('ROUND(-0.4)')).toBe(0)
  })
})
