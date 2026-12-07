/**
 * The one way Formy states how many ready-made forms it has.
 *
 * Always the live public catalog's count, rounded down so the phrase stays
 * true as templates come and go ("יותר מ-200"), never a typed number. A
 * surface that does not have the count says "טפסים מוכנים" without one,
 * rather than a different number of its own.
 *
 * @param {number|null|undefined} total the public catalog's size
 * @returns {string|null} e.g. "יותר מ-200", or null when unknown
 */
export function templateCountPhrase(total) {
  const count = Number(total)
  if (!Number.isFinite(count) || count < 10) return null

  const step = count >= 200 ? 100 : (count >= 100 ? 50 : 10)
  const rounded = Math.floor(count / step) * step
  return rounded === count ? String(count) : `יותר מ-${rounded}`
}
