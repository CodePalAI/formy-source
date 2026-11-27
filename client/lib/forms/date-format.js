/**
 * The one date format this product prints, everywhere.
 *
 * Formy is an Israeli product with an Israeli audience, so a date is always
 * day-month-year. This used to be a per-field editor setting offering a second,
 * American `MM-dd-yyyy` order, and two surfaces derived their order from the
 * *browser* locale instead — so the same form read `08/06/2026` for a
 * respondent on an en-US machine and `06/08/2026` for the owner sitting next to
 * them. A form owner has no way to tell which one their respondent saw, and no
 * Israeli form wants the American order anyway, so the choice is gone and every
 * surface reads its format from here.
 *
 * Forms authored while the setting existed may still carry
 * `date_format: 'MM-dd-yyyy'`. That value is deliberately *ignored* rather than
 * migrated: rewriting stored field definitions would churn every affected form
 * for a value nothing reads any more, and a stale key is harmless once no
 * consumer branches on it. Nothing here accepts a stored order, which is what
 * stops the American one creeping back behind a `field.date_format ||`
 * fallback.
 */

/** Day-month-year, the only date order this product renders. */
export const FORM_DATE_FORMAT = 'dd/MM/yyyy'

/** date-fns patterns for the two clock styles a date field can request. */
export const FORM_TIME_FORMAT_24 = 'HH:mm'
export const FORM_TIME_FORMAT_12 = 'hh:mm a'

/**
 * The clock pattern for a field's `time_format`.
 *
 * @param {string|number} [timeFormat] - `'12'` for a 12-hour clock; anything
 *   else (including undefined) means 24-hour, the Israeli default.
 * @returns {string} a date-fns time pattern.
 */
export function resolveTimeFormat(timeFormat) {
  return String(timeFormat) === '12' ? FORM_TIME_FORMAT_12 : FORM_TIME_FORMAT_24
}

/**
 * The combined pattern for a date field, with the clock appended only when the
 * field actually asks for one.
 *
 * @param {{ with_time?: boolean, time_format?: string|number }} [field]
 * @returns {string} a date-fns pattern.
 */
export function resolveDateTimeFormat(field = {}) {
  return field?.with_time
    ? `${FORM_DATE_FORMAT} ${resolveTimeFormat(field?.time_format)}`
    : FORM_DATE_FORMAT
}
