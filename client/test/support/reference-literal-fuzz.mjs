/**
 * Corpus generator for the reference-substitution path.
 *
 * `ComputedFieldResolver` (PHP) and `buildComputedExpression` (JS) both replace
 * every `{reference}` with a bare numeric literal and hand the result to their
 * own tokenizer. Two independent implementations therefore have to agree on
 * something subtler than arithmetic: the *spelling* of a double. A literal that
 * one side spells `1e+21` does not tokenize at all, so the field silently
 * blanks on that side while the other reports a value.
 *
 * This corpus pins that agreement. Values are chosen where the two languages'
 * number formatting is most likely to part company, then crossed with formula
 * shapes that place the substituted literal in every syntactic position it can
 * occupy — bare, after a binary operator, before one, inside a group, and as a
 * function argument. The last matters because a negative value substitutes as
 * `-5`, turning `0 - {a}` into `0 - -5`.
 *
 * Regenerate with the command in the header of
 * `test/unit/computed-reference-literal.test.ts`.
 */

/** Deterministic PRNG, same one the expression fuzzer uses. */
function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const REFERENCE_LITERAL_SEED = 20260825
export const REFERENCE_LITERAL_RANDOM_COUNT = 240

/**
 * The formula shapes. Each `%s` is where the reference token goes.
 *
 * `0 - {a}` and `ABS({a})` are the load-bearing ones: they are the shapes where
 * a negative substitution produces adjacent operators or a sign immediately
 * after a parenthesis, which is where a hand-written tokenizer is most likely
 * to disagree with another hand-written tokenizer.
 */
export const REFERENCE_FORMULA_SHAPES = Object.freeze([
  '{a}',
  '0 - {a}',
  '{a} * 1',
  '1 * {a}',
  '( {a} )',
  'ABS({a})',
])

/**
 * Values chosen where PHP's `number_format` and JS's `toFixed` are most likely
 * to diverge. Grouped by the reason each one is here, because a bare list of
 * magic numbers rots the moment someone tries to prune it.
 */
export const REFERENCE_BOUNDARY_VALUES = Object.freeze([
  // Exponential-notation threshold. `Number.prototype.toFixed` falls back to
  // `ToString` at exactly 1e21, so this is the cliff edge.
  1e18, 1e19, 1e20,
  1e21, -1e21,
  1.5e21, 1e22, 1e30, -1e30,

  // `PHP_INT_MAX` as a double, which is where PHP's int-cast branch stops.
  9.223372036854776e18, -9.223372036854776e18,

  // Integer exactness limits.
  9007199254740992, -9007199254740992, 9007199254740994,

  // Six-decimal rounding. `x.0000005` is the half-way case in both languages,
  // and is where PHP's pre-rounding correction historically disagrees with JS.
  1.0000005, -1.0000005, 2.0000005, 1.0000004, 1.0000006,
  0.1234565, 0.1234575, 0.9999999, -0.9999999,

  // Values that truncate away entirely at six decimals, including the negative
  // side, which can produce a `-0` literal if the sign survives the trim.
  1e-6, -1e-6, 1e-7, -1e-7, 1e-15,

  // Signed zero and the small integers around it. Note `-0` is deliberately
  // absent: JSON has no way to spell it (`JSON.stringify(-0)` is `"0"`), so a
  // corpus containing it could never regenerate from its own committed bytes.
  // It is covered in-process by the signed-zero tests instead.
  0, 1, -1, 42, -42,

  // Binary-representation classics.
  0.1, 0.2, 0.30000000000000004, 1 / 3, 2 / 3, 3.14159265358979,

  // Ordinary money-shaped values, the overwhelmingly common real input.
  19.99, -19.99, 1234.56, 1000000, 0.5, -0.5,
])

/**
 * Random values spread across magnitudes rather than uniformly, so the corpus
 * spends its budget on exponents instead of on a narrow band of large doubles.
 */
export function generateReferenceValues(
  seed = REFERENCE_LITERAL_SEED,
  count = REFERENCE_LITERAL_RANDOM_COUNT,
) {
  const random = mulberry32(seed)
  const values = []

  for (let i = 0; i < count; i += 1) {
    const exponent = Math.floor(random() * 46) - 22
    // Build the value from an integer mantissa and a decimal exponent. Direct
    // floating exponentiation (`mantissa * 10 ** exponent`) changed by one ULP
    // across V8 releases, making the committed "deterministic" corpus drift.
    const mantissaDigits = 100_000_000 + Math.floor(random() * 900_000_000)
    const sign = random() < 0.5 ? -1 : 1
    const value = Number(`${sign < 0 ? '-' : ''}${mantissaDigits}e${exponent - 8}`)

    values.push(Number.isFinite(value) ? value : 0)
  }

  return values
}

/** Every value the corpus covers: hand-picked boundaries first, then random. */
export function referenceLiteralValues(
  seed = REFERENCE_LITERAL_SEED,
  count = REFERENCE_LITERAL_RANDOM_COUNT,
) {
  return [...REFERENCE_BOUNDARY_VALUES, ...generateReferenceValues(seed, count)]
}
