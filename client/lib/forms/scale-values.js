/**
 * The values a scale offers: `min`, then `min + step`, and so on up to `max`.
 *
 * Built by index rather than by repeated addition, and counted with a
 * tolerance, because both are floating point. Adding 0.1 ten times from 1
 * printed `1.2000000000000002` on a PDF pill and never reached 2, and
 * 0.3 / 0.1 is 2.9999999999999996, so a plain floor dropped the top value of a
 * 0–0.3 scale from the form itself.
 */
const STEP_COUNT_TOLERANCE = 1e-9

/** How many values the scale has; zero or less when `max` is below `min`. */
export function scaleStepCount(min, max, step) {
  return Math.floor((max - min) / step + STEP_COUNT_TOLERANCE) + 1
}

/** The scale's values, at most `limit` of them. */
export function scaleValues(min, max, step, limit = Infinity) {
  const count = Math.max(0, Math.min(scaleStepCount(min, max, step), limit))
  return Array.from({ length: count }, (_, index) => parseFloat((min + (index * step)).toFixed(6)))
}
