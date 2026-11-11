/**
 * Formy: comparing a condition's field against *another field* instead of a
 * literal value.
 *
 * Text-like conditions have always been able to do this — their value input is
 * `MentionInput`, whose `@` button inserts a `<span mention-field-id="…">` that
 * both condition checkers resolve back to the referenced answer. `date` is the
 * one type left out, because its value input is a calendar. This module is the
 * gate and the serializer for closing that gap, so "כאשר שעת סיום לפני שעת
 * התחלה" becomes expressible.
 *
 * The stored value is deliberately the *same* mention span `MentionInput`
 * emits: a single bare mention already resolves to the raw referenced answer in
 * `client/lib/forms/FormLogicConditionChecker.js` and in
 * `api/app/Service/Forms/FormLogicConditionChecker.php`, and
 * `LogicPropertyValidator::valueHasCorrectType()` already whitelists it. So no
 * evaluation, storage or validation code has to learn a new shape.
 */

/**
 * A date answer has three mutually incomparable storage shapes:
 *
 *   plain / with_time  `2026-08-01T09:30:00+03:00`  (DateInput `outputDateFormat`)
 *   time_only          `09:30`                      (TIME_ONLY_STORAGE_FORMAT)
 *   date_range         `["2026-08-01T…", "2026-08-05T…"]`
 *
 * Both checkers compare dates with a raw `<`/`>`, which is correct *within* a
 * shape and nonsense across them — `'09:30' < '2026-08-01T…'` is always true,
 * because `'0' < '2'`. Every rule below exists to keep the two sides in the
 * same shape.
 */
export const FIELD_REFERENCE_INCOMPATIBLE_TIME_ONLY = 'time_only'
export const FIELD_REFERENCE_INCOMPATIBLE_NOT_TIME_ONLY = 'not_time_only'
export const FIELD_REFERENCE_INCOMPATIBLE_DATE_RANGE = 'date_range'

/**
 * Only the value-comparison operators. The relative ones
 * (`at_least_x_days_ago`, `within_past_x_days`, …) expect a *number of days*,
 * so a date reference there would be silently meaningless.
 */
export const DATE_FIELD_REFERENCE_OPERATORS = Object.freeze([
  'equals',
  'before',
  'after',
  'on_or_before',
  'on_or_after',
])

const isDateField = (property) => property?.type === 'date' && Boolean(property?.id)
const isTimeOnly = (property) => property?.time_only === true
const isDateRange = (property) => property?.date_range === true

/**
 * Whether the condition's own property can be compared against another field at
 * all. A range property holds a pair, so nothing single-valued compares to it.
 */
export function supportsFieldReference(property, operator) {
  if (!isDateField(property) || isDateRange(property)) return false
  return DATE_FIELD_REFERENCE_OPERATORS.includes(operator)
}

/**
 * Why `target` cannot be compared with `property`, or `null` when it can.
 */
export function fieldReferenceIncompatibility(property, target) {
  if (isDateRange(target)) return FIELD_REFERENCE_INCOMPATIBLE_DATE_RANGE
  if (isTimeOnly(target) === isTimeOnly(property)) return null
  return isTimeOnly(target)
    ? FIELD_REFERENCE_INCOMPATIBLE_TIME_ONLY
    : FIELD_REFERENCE_INCOMPATIBLE_NOT_TIME_ONLY
}

/**
 * Every other date field in the form, each flagged with whether it can actually
 * be compared. Incompatible fields are *kept* rather than filtered out so the
 * editor can grey them out with a reason — an author who created "שעת סיום"
 * and cannot find it in the list would read that as a bug.
 */
export function dateFieldReferenceCandidates(formProperties, property) {
  if (!isDateField(property) || isDateRange(property)) return []

  return (formProperties || [])
    .filter((target) => isDateField(target) && target.id !== property.id)
    .map((target) => {
      const reason = fieldReferenceIncompatibility(property, target)
      return { field: target, compatible: reason === null, reason }
    })
}

/**
 * A `with_time` field carries an hour and a plain date field does not, yet both
 * are absolute instants, so the comparison is sound — the date-only side simply
 * anchors at midnight. Sound but surprising, hence a hint rather than a block.
 */
export function hasTimeGranularityMismatch(property, target) {
  if (!isDateField(property) || !isDateField(target)) return false
  if (isTimeOnly(property) || isTimeOnly(target)) return false
  return (property?.with_time === true) !== (target?.with_time === true)
}

const escapeHtmlAttribute = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

/**
 * Byte-for-byte the shape `MentionInput.createMentionSpan()` produces, so the
 * value is indistinguishable from a mention an author typed into a text
 * condition and needs no special case in either checker.
 */
export function buildFieldReferenceValue(field) {
  if (!field?.id) return null

  const name = String(field.name ?? '')
  const label = name.length > 25 ? `${name.slice(0, 25)}...` : name

  return '<span mention="true"'
    + ` mention-field-id="${escapeHtmlAttribute(field.id)}"`
    + ` mention-field-name="${escapeHtmlAttribute(name)}"`
    + ' mention-fallback=""'
    + ' contenteditable="false"'
    + ' class="mention-item"'
    + `>${escapeHtmlAttribute(label)}</span>`
}

export function isFieldReferenceValue(value) {
  return typeof value === 'string' && value.includes('mention-field-id')
}

export function parseFieldReferenceId(value) {
  if (!isFieldReferenceValue(value)) return null
  const match = value.match(/mention-field-id="([^"]*)"/)
  return match?.[1] || null
}
