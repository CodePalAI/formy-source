/**
 * Deterministic generator for arithmetic-expression parity fuzzing.
 *
 * The computed-field grammar is implemented twice — once in PHP for the
 * server, once in JavaScript so a respondent can watch a running total. The
 * hand-written cases in `computed-expression-parity.json` pin the behaviour a
 * human thought to write down; this generator explores the shape of the
 * grammar itself, which is where the two implementations actually drift:
 * operator precedence under deep nesting, unary minus in argument position,
 * a division by zero buried inside a MIN, rounding at the edge of a tie.
 *
 * It is seeded and dependency-free so the corpus is reproducible. The corpus
 * is generated, committed, and then read by *both* suites — a shell-out to PHP
 * from a JavaScript test would make the client suite depend on a working PHP
 * toolchain, which it otherwise does not.
 */

/** A small, fast, fully deterministic PRNG. Not cryptographic — nor does it need to be. */
export function mulberry32(seed) {
  let a = seed >>> 0

  return function random() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const BINARY_OPERATORS = ['+', '-', '*', '/']

/**
 * Numeric literals the generator draws from.
 *
 * Zero is included deliberately and often: division by zero is the one input
 * that makes the whole expression evaluate to null, and a corpus that never
 * produces it would miss the most consequential branch in either engine.
 * The decimals are the ones that expose float representation (`0.1`, `1.005`)
 * and the rounding tie (`2.5`).
 */
const LITERALS = [
  '0', '1', '2', '3', '4', '5', '7', '10', '12', '100',
  '0.1', '0.5', '1.5', '2.5', '1.005', '0.25', '3.75', '99.99',
]

/** Arity ranges mirrored from the engines. Kept local so a drift shows up as a failure, not a silent skip. */
const FUNCTIONS = {
  ABS: [1, 1],
  CEIL: [1, 1],
  FLOOR: [1, 1],
  ROUND: [1, 2],
  MIN: [1, 4],
  MAX: [1, 4],
}

function pick(random, items) {
  return items[Math.floor(random() * items.length)]
}

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1))
}

/** Parenthesises anything that is not already a single token, so `-` binds where it reads. */
function wrap(expression) {
  return /^[\d.]+$/.test(expression) ? expression : `(${expression})`
}

/**
 * Builds one expression.
 *
 * `depth` counts down; at zero only leaves are emitted, which bounds both the
 * size of the corpus and the recursion. Weights are tuned so roughly a third
 * of the nodes are function calls — the newest and least-exercised part of the
 * grammar — without starving the plain arithmetic that surrounds them.
 */
export function generateExpression(random, depth = 3) {
  if (depth <= 0) {
    return pick(random, LITERALS)
  }

  const roll = random()

  // A leaf, so that not every branch bottoms out at the same depth.
  if (roll < 0.18) {
    return pick(random, LITERALS)
  }

  // Unary minus. Applied to a nested expression as often as to a literal,
  // because `-(...)` and `-3` take different paths through both tokenizers.
  if (roll < 0.3) {
    return `-${wrap(generateExpression(random, depth - 1))}`
  }

  // A parenthesised group with no function attached: the case where the call
  // stack must record "this paren is plain grouping" or a comma inside it
  // would be mistaken for an argument separator.
  if (roll < 0.42) {
    return `(${generateExpression(random, depth - 1)})`
  }

  if (roll < 0.72) {
    const name = pick(random, Object.keys(FUNCTIONS))
    const [minArity, maxArity] = FUNCTIONS[name]
    const arity = randomInt(random, minArity, maxArity)
    const args = []

    for (let index = 0; index < arity; index += 1) {
      // ROUND's second argument is a precision, not a value: a random nested
      // expression there is legal but almost always out of range, which would
      // collapse most ROUND cases to null and waste the slot.
      args.push(
        name === 'ROUND' && index === 1
          ? String(randomInt(random, 0, 4))
          : generateExpression(random, depth - 1),
      )
    }

    return `${name}(${args.join(', ')})`
  }

  const operator = pick(random, BINARY_OPERATORS)

  return `${generateExpression(random, depth - 1)} ${operator} ${generateExpression(random, depth - 1)}`
}

/**
 * Produces `count` distinct expressions for `seed`, followed by the
 * adversarial boundary cases.
 *
 * Duplicates are dropped rather than counted: the generator revisits small
 * shapes often, and a corpus of a thousand copies of `1 + 2` tests nothing.
 */
export function generateFuzzExpressions(seed, count) {
  const random = mulberry32(seed)
  const seen = new Set()
  const expressions = []

  // Bounded so an over-constrained grammar cannot spin here forever.
  for (let attempt = 0; attempt < count * 50 && expressions.length < count; attempt += 1) {
    const expression = generateExpression(random, randomInt(random, 1, 4))

    if (seen.has(expression) || expression.length > 240) {
      continue
    }

    seen.add(expression)
    expressions.push(expression)
  }

  // Appended rather than mixed in, so the random half stays reproducible from
  // the seed alone and a new boundary case never reshuffles the rest.
  for (const expression of ADVERSARIAL_EXPRESSIONS) {
    if (!seen.has(expression)) {
      seen.add(expression)
      expressions.push(expression)
    }
  }

  return expressions
}

/** The seed and size the committed corpus was built with. Changing either is a reviewable diff. */
export const FUZZ_SEED = 20260824

export const FUZZ_COUNT = 600

/**
 * Boundary cases the random generator reaches too rarely to rely on.
 *
 * Pure random exploration is good at combinations and bad at exact boundaries:
 * a mutation replacing the hand-rolled rounding with PHP's native `round()`
 * survived a 600-case corpus, because the two disagree only on a *negative*
 * exact tie and the generator produced twelve `ROUND(-…)` expressions, none of
 * them a tie. These are the cases a person would pick on purpose, kept beside
 * the generator so the corpus carries both kinds of coverage.
 */
export const ADVERSARIAL_EXPRESSIONS = Object.freeze([
  // Rounding ties. PHP's round() breaks them away from zero and JavaScript's
  // Math.round breaks them toward +Infinity, so every one of these is a place
  // the two languages disagree unless both are hand-rolled.
  'ROUND(-2.5)', 'ROUND(2.5)', 'ROUND(-0.5)', 'ROUND(0.5)',
  'ROUND(-1.5)', 'ROUND(1.5)', 'ROUND(-3.5)', 'ROUND(3.5)',
  'ROUND(-2.5, 0)', 'ROUND(-0.25, 1)', 'ROUND(0.25, 1)',
  'ROUND(-1.005, 2)', 'ROUND(1.005, 2)', 'ROUND(-1.115, 2)',
  '-ROUND(2.5)', 'ABS(ROUND(-2.5))', 'ROUND(0 - 2.5)',

  // Precision bounds. MAX_ROUND_PRECISION is 10; 11 must return nothing, and a
  // fractional precision is a mistake rather than something to reinterpret.
  'ROUND(1.23456789012345, 10)', 'ROUND(1.5, 11)', 'ROUND(1.5, 0)',
  'ROUND(1.23456789012345, 9)',

  // Negative zero. Both languages stringify it as "-0", which reaches the
  // respondent and the CSV export that way.
  'ROUND(-0.4)', 'ROUND(-0.1)', 'CEIL(-0.5)', 'CEIL(-0.9)',
  '0 * -1', '-0.4 + 0.4', 'MIN(-0.0, 0)', 'ABS(-0)',

  // Truncation direction on negatives, where CEIL and FLOOR are easy to swap.
  'CEIL(-1.5)', 'FLOOR(-1.5)', 'CEIL(1.5)', 'FLOOR(1.5)',
  'FLOOR(-0.0001)', 'CEIL(-0.0001)',

  // Division by zero in every position that has to propagate a null outward.
  '1 / 0', '0 / 0', '-1 / 0', 'ABS(1 / 0)', 'MIN(1, 1 / 0)',
  'MAX(1 / 0, 2)', 'ROUND(1 / 0, 2)', '(1 / 0) + 1', '1 + (1 / 0)',
  'MIN(1, 2) / 0',

  // Variadic arity at both ends, and argument order.
  'MIN(1)', 'MAX(1)', 'MIN(3, 1, 2)', 'MAX(3, 1, 2)',
  'MIN(-1, -2, -3)', 'MAX(-1, -2, -3)', 'MIN(1, 1)', 'MAX(0, -0)',

  // Unary minus in the positions the tokenizer has to special-case: after an
  // opening paren, after a comma, and at the very start of the expression.
  '-(1 + 2)', 'MIN(-1, 2)', 'MAX(-1, -2)', '-MIN(1, 2)',
  '2 - -3', '2 * -3', '2 / -4', '-2 * -3', '--3', '-(-(-3))',

  // Precedence and associativity, which no fixture case exercises under nesting.
  '2 - 3 - 4', '2 / 3 / 4', '2 - 3 * 4', '(2 - 3) * 4',
  '100 / 10 / 2', '100 / (10 / 2)', '1 + 2 * 3 - 4 / 2',

  // Float representation, where a single misplaced operation shows up.
  '0.1 + 0.2', 'ROUND(0.1 + 0.2, 2)', '0.1 * 3', '1 - 0.9',
  'MONTH(0)', 'YEAR(0)', 'DAY(0)', 'MONTH(-1)', 'YEAR(-1)', 'DAY(-1)',
  'ROUND(MONTH(0) + DAY(0), 2)', 'MONTH(1 / 0)',
])
