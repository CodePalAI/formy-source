/**
 * The guided builder for numeric computed fields.
 *
 * A formula is stored as the engine reads it — `{uuid} + {uuid}` — which is
 * also the least reviewable thing an author can be shown: twelve references is
 * ~490 characters of hex in which a single wrong digit is invisible. The panel
 * therefore authors a *plan* (a kind plus the fields it runs over) and renders
 * the formula from it.
 *
 * The plan is derived from the formula rather than stored beside it. Keeping
 * one source of truth means there is no second field to migrate, no way for the
 * two to disagree after an edit through the raw textarea or the AI generator,
 * and every computed field that already exists picks the builder up for free.
 * The cost is that only the shapes below round-trip; anything else is honestly
 * reported as custom and keeps the textarea.
 */

export const CALCULATION_SUM = 'sum'
export const CALCULATION_DIFFERENCE = 'difference'
export const CALCULATION_AVERAGE = 'average'
export const CALCULATION_PRODUCT = 'product'
export const CALCULATION_NEGATE = 'negate'

export const CALCULATION_KINDS = Object.freeze([
  CALCULATION_SUM,
  CALCULATION_DIFFERENCE,
  CALCULATION_AVERAGE,
  CALCULATION_PRODUCT,
  CALCULATION_NEGATE,
])

/** A whole reference and nothing else, e.g. `{a1b2}`. */
const REFERENCE = /^\{([a-zA-Z0-9_-]+)\}$/

/** A reference or a single operator, in that order — field ids contain `-`. */
const TOKEN = /\{[a-zA-Z0-9_-]+\}|[+\-*/()]|\S+/g

/**
 * Split a reference chain on one operator. Returns null when the expression is
 * anything but `{ref} op {ref} op …` for that single operator, which is what
 * keeps `{a} + {b} * {c}` — where precedence makes the written order a lie —
 * out of the builder.
 */
function splitOperands(expression, operator) {
  const tokens = expression.match(TOKEN) ?? []
  if (tokens.length < 3 || tokens.length % 2 === 0) return null

  const operands = []
  for (const [index, token] of tokens.entries()) {
    if (index % 2 === 1) {
      if (token !== operator) return null
      continue
    }
    const match = token.match(REFERENCE)
    if (!match) return null
    operands.push(match[1])
  }
  return operands
}

function normalize(formula) {
  return typeof formula === 'string' ? formula.trim().replace(/\s+/g, ' ') : ''
}

/**
 * The plan a formula expresses, or null when it expresses something the builder
 * cannot show without lying about it.
 *
 * @returns {{kind: string, operands: string[]}|null}
 */
export function parseFormulaPlan(formula) {
  const expression = normalize(formula)
  if (expression === '') return null

  // A lone reference is a sum of one. It reads as "this field's value", which
  // is what the builder renders, and it keeps a one-field sum round-tripping
  // instead of collapsing to custom the moment the author removes a chip.
  const single = expression.match(REFERENCE)
  if (single) return { kind: CALCULATION_SUM, operands: [single[1]] }
  const negative = expression.match(/^-\s*\{([a-zA-Z0-9_-]+)\}$/)
  if (negative) return { kind: CALCULATION_NEGATE, operands: [negative[1]] }

  // Average is checked first: its body is a `+` chain, so the sum branch would
  // otherwise never let it through.
  const average = expression.match(/^\((.+)\)\s*\/\s*(\d+)$/)
  if (average) {
    const operands = splitOperands(average[1], '+')
    if (operands && operands.length === Number(average[2])) {
      return { kind: CALCULATION_AVERAGE, operands }
    }
    return null
  }

  if (expression.includes('(') || expression.includes(')')) return null

  const sum = splitOperands(expression, '+')
  if (sum) return { kind: CALCULATION_SUM, operands: sum }

  const product = splitOperands(expression, '*')
  if (product) return { kind: CALCULATION_PRODUCT, operands: product }

  // Difference is deliberately two-term. `a - b - c` is easy to write and hard
  // to read back, and an author who wants it still has the textarea.
  const difference = splitOperands(expression, '-')
  if (difference && difference.length === 2) {
    return { kind: CALCULATION_DIFFERENCE, operands: difference }
  }

  return null
}

/** The formula a plan produces. Empty when the plan cannot make one yet. */
export function buildFormula(kind, operands) {
  const references = (Array.isArray(operands) ? operands : [])
    .filter((id) => typeof id === 'string' && id !== '')
    .map((id) => `{${id}}`)

  if (references.length === 0) return ''
  if (kind === CALCULATION_NEGATE) return `-${references[0]}`
  // Every kind degenerates to the value itself on a single operand, and the
  // degenerate spellings (`({a}) / 1`, `{a} - `) are either wrong or invalid.
  if (references.length === 1) return references[0]

  switch (kind) {
    case CALCULATION_DIFFERENCE:
      return `${references[0]} - ${references[1]}`
    case CALCULATION_AVERAGE:
      return `(${references.join(' + ')}) / ${references.length}`
    case CALCULATION_PRODUCT:
      return references.join(' * ')
    case CALCULATION_SUM:
    default:
      return references.join(' + ')
  }
}

/** How many operands a kind can hold, so the UI can stop offering more. */
export function maxOperands(kind) {
  if (kind === CALCULATION_NEGATE) return 1
  return kind === CALCULATION_DIFFERENCE ? 2 : Infinity
}

/**
 * Whether a formula can be shown in the builder at all. Used to decide between
 * the guided panel and the raw textarea when a field is opened.
 */
export function isBuildableFormula(formula) {
  return parseFormulaPlan(formula) !== null
}
