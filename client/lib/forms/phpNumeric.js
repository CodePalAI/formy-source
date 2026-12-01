/**
 * PHP's `is_numeric()`, in JavaScript.
 *
 * Two places have to answer "is this whole string a number?" exactly as the
 * server does — the condition engine, deciding whether two answers compare
 * numerically, and the computed-field resolver, coercing an answer before a
 * formula reads it. Both are declared mirrors of PHP code, and both got the
 * answer wrong in the same way when they kept their own copy: a respondent's
 * `1e3` read as 1 in the browser and 1000 on the server.
 *
 * Deliberately narrower than `Number()`, which reads `0x1A` as 26 and
 * `Infinity` as a number where `is_numeric()` rejects both. Exponents,
 * a leading sign, and a trailing bare dot (`5.`) are all accepted, because
 * `is_numeric()` accepts them.
 */
export const PHP_NUMERIC_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/

/** Mirrors PHP's `is_numeric()` for the values a form answer can hold. */
export function isFullyNumeric(value) {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'string') return false
  // PHP 8 allows leading and trailing whitespace around a numeric string.
  return PHP_NUMERIC_PATTERN.test(value.trim())
}
