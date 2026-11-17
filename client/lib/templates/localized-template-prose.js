const HEBREW_LETTER_PATTERN = /[\u0590-\u05FF]/g
const LATIN_LETTER_PATTERN = /[A-Za-z]/g

export function isHebrewProse(value) {
  if (typeof value !== 'string' || !value) return false

  const text = value.replace(/<[^>]*>/g, ' ')
  const hebrewCount = (text.match(HEBREW_LETTER_PATTERN) || []).length
  return hebrewCount > 0 && hebrewCount >= (text.match(LATIN_LETTER_PATTERN) || []).length
}

// Omission inherits an already-Hebrew base; null deliberately suppresses it.
// English API prose must never leak into the Hebrew page or its link audit.
export function resolveInheritedProse(translatedValue, baseValue) {
  return (translatedValue === undefined && isHebrewProse(baseValue) ? baseValue : translatedValue) ?? ''
}
