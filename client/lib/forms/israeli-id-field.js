import { isValidIsraeliId } from '~/lib/employees/israeli-id.js'

/**
 * A gentle check of an Israeli ID number (מספר זהות) on a public form.
 *
 * A form has no ID field type: an ID is a text field, named like one or given
 * the 9-digit ID input mask. Once such a field holds nine digits that fail the
 * check digit, the form shows a short note under it. The note never blocks the
 * submission, so a passport or foreign number in a shared field still goes
 * through. The employees module refuses a bad ID; a public form only notes it.
 */

export const ISRAELI_ID_MASK = '999999999'

// Names of an ID field once quotes, dots and gershayim are stripped, so ת.ז.
// and ת"ז both read תז.
const ID_NAMES = [
  /תעודת\s*זהות/u,
  /(?:מספר|מס)\s*זהות/u,
  /(?:^|[^\u05D0-\u05EA])תז(?:[^\u05D0-\u05EA]|$)/u,
  /teudat\s*zehut|israeli\s*id\b/iu,
]
// A field that also takes a passport number is not only an ID field.
const OTHER_DOCUMENT = /דרכון|passport/iu

function plainName(name) {
  return String(name ?? '').replace(/[.'"\u05F3\u05F4\u2019\u201D]+/gu, '')
}

export function isIsraeliIdField(field) {
  if (!field || field.type !== 'text' || field.multi_lines) return false
  const name = plainName(field.name)
  if (OTHER_DOCUMENT.test(name)) return false
  if (field.input_mask === ISRAELI_ID_MASK) return true
  return ID_NAMES.some(pattern => pattern.test(name))
}

/**
 * True only for a complete nine-digit answer whose check digit fails. Spaces
 * and dashes are ignored; anything else (letters, a shorter number while it is
 * still being typed) gets no note.
 */
export function israeliIdNeedsCheck(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return false
  const digits = String(value).replace(/[\s-]+/g, '')
  if (!/^\d{9}$/.test(digits)) return false
  return !isValidIsraeliId(digits)
}
