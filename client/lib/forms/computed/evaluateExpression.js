/**
 * Client-side port of `api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php`.
 *
 * The server stays the sole authority for the value that is persisted — this
 * exists so the editor can tell an author that a formula will never evaluate
 * *before* they publish it, and so a respondent sees a running total update as
 * they type instead of an empty box until submit.
 *
 * Kept a literal translation of the PHP (same token pattern, same precedence
 * table, same unary-minus handling, same null-on-anything-unexpected contract)
 * and pinned by `test/unit/computed-expression-parity.test.ts`, so the two
 * implementations cannot silently drift.
 */

import { datePart } from './dateParts.js'

const PRECEDENCE = Object.freeze({
  'u-': 3,
  '*': 2,
  '/': 2,
  '+': 1,
  '-': 1,
})

const RIGHT_ASSOCIATIVE = Object.freeze(['u-'])

/**
 * Callable functions, as `NAME: [min arity, max arity]`.
 *
 * `Infinity` marks the variadic ones. Mirrors
 * `ArithmeticExpressionEvaluator::FUNCTIONS` exactly — a name accepted here and
 * rejected there would let an author publish a formula that previews a total
 * and then stores nothing.
 */
export const FORMULA_FUNCTIONS = Object.freeze({
  ABS: [1, 1],
  CEIL: [1, 1],
  FLOOR: [1, 1],
  ROUND: [1, 2],
  MIN: [1, Infinity],
  MAX: [1, Infinity],
  MONTH: [1, 1],
  YEAR: [1, 1],
  DAY: [1, 1],
})

const MAX_ROUND_PRECISION = 10

const TOKEN_PATTERN = /^(\d+(?:\.\d+)?|\.\d+|[A-Za-z]+|[+\-*/(),])/
const NUMBER_PATTERN = /^(\d+(?:\.\d+)?|\.\d+)$/
const NAME_PATTERN = /^[A-Za-z]+$/

function isNumberToken(token) {
  return NUMBER_PATTERN.test(token)
}

function isOperator(token) {
  return Object.prototype.hasOwnProperty.call(PRECEDENCE, token)
}

/**
 * Rounds half away from zero.
 *
 * Deliberately not `Math.round`, which sends halves toward positive infinity:
 * `Math.round(-2.5)` is `-2` while the server returns `-3`. Same operations, in
 * the same order, as the PHP twin.
 */
function roundHalfAwayFromZero(value, precision) {
  if (!Number.isInteger(precision) || precision < 0 || precision > MAX_ROUND_PRECISION) {
    return null
  }

  const factor = 10 ** precision
  const scaled = value * factor

  const rounded = scaled < 0
    ? -Math.floor(-scaled + 0.5)
    : Math.floor(scaled + 0.5)

  return rounded / factor
}

function applyFunction(name, args) {
  if (args.some(argument => !Number.isFinite(argument))) return null

  switch (name) {
    case 'ABS': return Math.abs(args[0])
    case 'CEIL': return Math.ceil(args[0])
    case 'FLOOR': return Math.floor(args[0])
    case 'MIN': return Math.min(...args)
    case 'MAX': return Math.max(...args)
    case 'ROUND': return roundHalfAwayFromZero(args[0], args.length > 1 ? args[1] : 0)
    case 'MONTH': return datePart(args[0], 'month')
    case 'YEAR': return datePart(args[0], 'year')
    case 'DAY': return datePart(args[0], 'day')
    default: return null
  }
}

function tokenize(expression) {
  const tokens = []
  let rest = expression

  while (rest.length > 0) {
    const match = TOKEN_PATTERN.exec(rest)
    if (!match) return null
    tokens.push(match[1])
    rest = rest.slice(match[1].length)
  }

  return tokens
}

function toReversePolishNotation(tokens) {
  const output = []
  const operatorStack = []
  // One entry per open parenthesis: the function it belongs to, or null for
  // plain grouping. Commas and the closing bracket both need to know which.
  const callStack = []
  let previousTokenType = 'start'

  for (const [index, token] of tokens.entries()) {
    if (isNumberToken(token)) {
      if (['number', 'right_parenthesis'].includes(previousTokenType)) return null
      output.push(token)
      previousTokenType = 'number'
      continue
    }

    if (NAME_PATTERN.test(token)) {
      const name = token.toUpperCase()

      if (!Object.prototype.hasOwnProperty.call(FORMULA_FUNCTIONS, name)) return null
      if (tokens[index + 1] !== '(') return null

      // A name is an operand, so `2 MAX(1)` is as wrong as `2 3`.
      if (['number', 'right_parenthesis'].includes(previousTokenType)) return null

      operatorStack.push(`f:${name}`)
      previousTokenType = 'function'
      continue
    }

    if (token === '(') {
      if (['number', 'right_parenthesis'].includes(previousTokenType)) return null
      callStack.push(previousTokenType === 'function'
        ? { name: operatorStack[operatorStack.length - 1].slice(2), arguments: 1 }
        : null)
      operatorStack.push(token)
      previousTokenType = 'left_parenthesis'
      continue
    }

    if (token === ',') {
      if (['start', 'operator', 'left_parenthesis', 'comma', 'function'].includes(previousTokenType)) return null
      if (callStack.length === 0 || callStack[callStack.length - 1] === null) return null

      while (operatorStack.length > 0 && operatorStack[operatorStack.length - 1] !== '(') {
        output.push(operatorStack.pop())
      }

      if (operatorStack.length === 0) return null

      callStack[callStack.length - 1].arguments += 1
      previousTokenType = 'comma'
      continue
    }

    if (token === ')') {
      if (['operator', 'comma', 'function'].includes(previousTokenType)) return null
      if (callStack.length === 0) return null

      let foundMatchingParenthesis = false
      while (operatorStack.length > 0) {
        const top = operatorStack.pop()
        if (top === '(') {
          foundMatchingParenthesis = true
          break
        }
        output.push(top)
      }

      if (!foundMatchingParenthesis) return null

      const call = callStack.pop()

      // `()` and `MIN()` are both an operand short.
      if (previousTokenType === 'left_parenthesis') return null

      if (call !== null) {
        const fn = operatorStack.pop()
        if (typeof fn !== 'string' || !fn.startsWith('f:')) return null

        const [minimum, maximum] = FORMULA_FUNCTIONS[call.name]
        if (call.arguments < minimum || call.arguments > maximum) return null

        output.push(`${fn}:${call.arguments}`)
      }

      previousTokenType = 'right_parenthesis'
      continue
    }

    if (!isOperator(token)) return null

    let operator = token
    const expectsOperand = ['start', 'operator', 'left_parenthesis', 'comma'].includes(previousTokenType)
    if (expectsOperand && operator !== '-') return null
    if (operator === '-' && expectsOperand) {
      operator = 'u-'
    }

    while (operatorStack.length > 0) {
      const top = operatorStack[operatorStack.length - 1]
      if (top === '(') break
      if (!isOperator(top)) return null

      const operatorPrecedence = PRECEDENCE[operator] ?? 0
      const topPrecedence = PRECEDENCE[top] ?? 0
      const rightAssociative = RIGHT_ASSOCIATIVE.includes(operator)

      const shouldPop = (!rightAssociative && operatorPrecedence <= topPrecedence)
        || (rightAssociative && operatorPrecedence < topPrecedence)

      if (!shouldPop) break

      output.push(operatorStack.pop())
    }

    operatorStack.push(operator)
    previousTokenType = 'operator'
  }

  if (!['number', 'right_parenthesis'].includes(previousTokenType)) return null

  while (operatorStack.length > 0) {
    const operator = operatorStack.pop()
    if (operator === '(' || operator === ')' || String(operator).startsWith('f:')) return null
    output.push(operator)
  }

  return output
}

function evaluateReversePolishNotation(rpn) {
  const stack = []

  for (const token of rpn) {
    if (isNumberToken(token)) {
      stack.push(Number(token))
      continue
    }

    if (token.startsWith('f:')) {
      const [, name, arity] = token.split(':')
      const count = Number(arity)

      if (stack.length < count) return null

      const result = applyFunction(name, stack.splice(stack.length - count, count))

      if (result === null || !Number.isFinite(result)) return null

      stack.push(result)
      continue
    }

    if (token === 'u-') {
      if (stack.length < 1) return null
      stack.push(-stack.pop())
      continue
    }

    if (!['+', '-', '*', '/'].includes(token) || stack.length < 2) return null

    const right = stack.pop()
    const left = stack.pop()

    let result
    switch (token) {
      case '+': result = left + right; break
      case '-': result = left - right; break
      case '*': result = left * right; break
      // Division by zero is a configuration error, not a value: the server
      // returns null rather than Infinity, and so must this.
      case '/': result = right === 0 ? null : left / right; break
      default: result = null
    }

    if (result === null || !Number.isFinite(result)) return null

    stack.push(result)
  }

  if (stack.length !== 1) return null

  return Number.isFinite(stack[0]) ? stack[0] : null
}

/**
 * @param {string} expression Arithmetic over literal numbers only — every
 *   `{field}` reference must already be substituted.
 * @returns {number|null} null for anything the server would also reject.
 */
export function evaluateArithmeticExpression(expression) {
  if (typeof expression !== 'string') return null

  const normalized = expression.replace(/\s+/g, '')
  if (normalized === '') return null

  const tokens = tokenize(normalized)
  if (tokens === null || tokens.length === 0) return null

  const rpn = toReversePolishNotation(tokens)
  if (rpn === null || rpn.length === 0) return null

  const result = evaluateReversePolishNotation(rpn)

  // Normalise only representation noise: `-0` must not render as "-0", and
  // money-scale decimal arithmetic like 0.1 + 0.2 must not persist a binary
  // tail, while genuine long division keeps its precision.
  if (result === null) return null

  if (Math.abs(result) <= 1_000_000_000_000) {
    const rounded = Number(result.toFixed(MAX_ROUND_PRECISION))
    if (Math.abs(result - rounded) <= Math.max(1e-12, Math.abs(result) * 1e-15)) {
      return rounded + 0
    }
  }

  return result + 0
}

/**
 * Whether a formula is structurally evaluable, independent of the answers.
 *
 * Every reference is stood in for by `1` so the check is about *shape*:
 * `{a} +` and `({a}` are rejected here, `{a} / {b}` is not (a zero divisor is
 * an answer-time outcome, not an authoring mistake).
 */
export function isEvaluableFormula(formula) {
  if (typeof formula !== 'string' || formula.trim() === '') return false

  const substituted = formula.replace(/\{[a-zA-Z0-9_-]+\}/g, '1')
  return evaluateArithmeticExpression(substituted) !== null
}
