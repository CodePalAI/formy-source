/**
 * How a running number reads: an optional prefix, then the number padded with
 * zeros to a minimum width. `2027-` and 4 digits turn 44 into `2027-0044`.
 *
 * The server stores this formatted string on each response, so changing the
 * prefix or padding never rewrites a number that was already issued.
 *
 * Mirrors api/app/Service/Forms/AutoNumber/AutoNumberFormat.php; both are
 * pinned by client/test/fixtures/auto-number-parity.json. Anything that shows
 * a running number, or a run of them, formats it here.
 */

export const AUTO_NUMBER_PREFIX_MAX_LENGTH = 20
export const AUTO_NUMBER_MIN_DIGITS_MAX = 10
export const AUTO_NUMBER_MAX = 999_999_999_999

// Letters of any script, ASCII digits, the separators people put in receipt
// numbers, and the Hebrew geresh and gershayim; single spaces between words.
const PREFIX_CHARS = '[\\p{L}0-9\\-_/.#\\u05F3\\u05F4]+'
const PREFIX_PATTERN = new RegExp(`^${PREFIX_CHARS}(?: ${PREFIX_CHARS})*$`, 'u')

/**
 * A text field that numbers responses ("מספר רץ אוטומטי"). Its value is the
 * response's own reference, so the PDF prints it even though the web form
 * hides it, unless the owner chose "רק בטופס" (`pdf_display_mode: web_only`).
 */
export function isRunningNumberField(field) {
  return field?.type === 'text' && Boolean(field.generates_auto_increment_id)
}

/** Whether a running-number field prints on the response's PDF. */
export function runningNumberPrints(field) {
  return isRunningNumberField(field) && field.pdf_display_mode !== 'web_only'
}

export function normalizeAutoNumberPrefix(prefix) {
  if (typeof prefix !== 'string') return null
  const trimmed = prefix.trim()
  return trimmed === '' ? null : trimmed
}

export function normalizeAutoNumberMinDigits(minDigits) {
  if (minDigits === null || minDigits === undefined || minDigits === '' || typeof minDigits === 'boolean') return null
  const value = typeof minDigits === 'string' && /^\d+$/.test(minDigits) ? Number(minDigits) : minDigits
  if (!Number.isInteger(value) || value < 1) return null
  return Math.min(value, AUTO_NUMBER_MIN_DIGITS_MAX)
}

export function isValidAutoNumberPrefix(prefix) {
  if (prefix === null || prefix === undefined || prefix === '') return true
  return typeof prefix === 'string'
    && prefix === prefix.trim()
    && [...prefix].length <= AUTO_NUMBER_PREFIX_MAX_LENGTH
    && PREFIX_PATTERN.test(prefix)
}

export function isValidAutoNumberMinDigits(minDigits) {
  return minDigits === null
    || (Number.isInteger(minDigits) && minDigits >= 1 && minDigits <= AUTO_NUMBER_MIN_DIGITS_MAX)
}

export function isValidAutoNumber(number) {
  return Number.isInteger(number) && number >= 1 && number <= AUTO_NUMBER_MAX
}

/** The format settings of an auto-number field, or of `{ prefix, minDigits }`. */
export function autoNumberSettings(source = {}) {
  return {
    prefix: normalizeAutoNumberPrefix(source.prefix ?? source.auto_increment_prefix ?? null),
    minDigits: normalizeAutoNumberMinDigits(source.minDigits ?? source.min_digits ?? source.auto_increment_min_digits ?? null),
  }
}

/** `formatAutoNumber({ prefix: '2027-', minDigits: 4 }, 44)` → `2027-0044`. */
export function formatAutoNumber(settings, number) {
  const { prefix, minDigits } = autoNumberSettings(settings)
  return `${prefix ?? ''}${String(number).padStart(minDigits ?? 0, '0')}`
}

/**
 * A run of numbers as people write it: `1044–1052`, or with a prefix, whose
 * own dash would make an en dash ambiguous, `2027-0044 עד 2027-0052`.
 * Plain text: wrap it in an LTR isolate where it sits in Hebrew copy.
 */
export function formatAutoNumberRange(settings, from, to, locale = 'he') {
  const [first, last] = from <= to ? [from, to] : [to, from]
  const start = formatAutoNumber(settings, first)
  if (first === last) return start
  const end = formatAutoNumber(settings, last)
  if (autoNumberSettings(settings).prefix === null) return `${start}–${end}`
  return `${start}${locale === 'en' ? ' to ' : ' עד '}${end}`
}

/**
 * A prefix for the next series: a past year in it becomes this year, so
 * `2027-` turns into `2028-` in 2028. Anything else stays as it is.
 */
export function prefixForNewSeries(prefix, year = new Date().getFullYear()) {
  const current = normalizeAutoNumberPrefix(prefix)
  if (current === null) return null
  return current.replace(/(?<!\d)(19|20)\d{2}(?!\d)/, (match) => (Number(match) < year ? String(year) : match))
}
