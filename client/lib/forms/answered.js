/**
 * Whether a respondent has actually answered a field.
 *
 * WHY THIS EXISTS
 *
 * The classic-mode progress bar used to count a required field as answered
 * whenever its value was not `null`, `undefined` or `''`. Several field types
 * initialise to a value that is none of those and still means "untouched":
 *
 *   - a consent `checkbox` starts as `false`
 *   - a `phone_number` with the country picker starts as the dial code alone
 *     (`"+972"` for an Israeli form)
 *   - a `multi_select` / file field starts as `[]`
 *   - a `matrix` starts as `{}`
 *
 * A blank Hebrew feedback form with five required questions therefore opened
 * at 40% and announced "נענו 2 מתוך 5 שאלות חובה" before the respondent had
 * typed anything, ticking the consent box moved the bar by nothing, and a form
 * needing only name + email + rating reached a confident 100% while the submit
 * it promised would still fail validation.
 *
 * The definition below mirrors the server rules in
 * `api/app/Http/Requests/AnswerFormRequest.php`, which is the only authority on
 * whether an answer will be accepted:
 *
 *   - `checkbox`     -> `accepted` (must be true)
 *   - `rating`       -> `min:1`
 *   - `phone_number` -> `min:6` unless it is a plain text input
 *   - `multi_select` -> `array` + Laravel's `required`, which rejects `[]`
 *   - `matrix`       -> `MatrixValidationRule`, which requires every row
 *
 * Note the rules it deliberately does NOT add. `scale` and `slider` have no
 * server-side minimum and an author can start either at 0, so a respondent who
 * picks 0 has answered; treating that as blank would stall the bar below 100%
 * on a completed form, which is the same lie in the other direction.
 *
 * Keep the two in step. A progress bar that disagrees with the validator is
 * worse than no progress bar: it tells the respondent they are done and then
 * the server tells them they are not.
 */

const isBlank = (value) =>
  value === null ||
  value === undefined ||
  value === ''

/**
 * @param {object} field - the form property (needs at least `type`)
 * @param {*} value - the respondent's current value for that field
 * @returns {boolean}
 */
export function isFieldAnswered(field, value) {
  if (isBlank(value)) return false

  // Covers multi_select, checkbox groups, files and date ranges alike: an
  // empty list is an empty answer whatever produced it.
  if (Array.isArray(value)) return value.some((entry) => !isBlank(entry))

  switch (field?.type) {
    case 'checkbox':
      // A required checkbox is a consent gate, so only `true` passes. An
      // unchecked box is the default, not a decision.
      return value === true

    case 'rating':
      // `rating` is the one bounded type the server gates on (`min:1`): the
      // star widget has no zero-star state, so 0 means "not yet clicked".
      // Deliberately NOT extended to `scale` or `slider` — neither carries a
      // server-side minimum, an author can set a scale to start at 0 (an NPS
      // question is 0-10), and a respondent who picks that 0 has answered.
      return Number(value) >= 1

    case 'phone_number':
      // The picker seeds the field with a dial code so the flag renders. That
      // prefix alone is shorter than the server's `min:6`, and the respondent
      // sees an empty box.
      if (field?.use_simple_text_input) return String(value).trim() !== ''
      return String(value).trim().length >= 6

    case 'matrix':
      // A required matrix is refused until every row has an answer, so one
      // answered row out of three is not an answered question.
      if (Array.isArray(field?.rows) && field.rows.length > 0 && typeof value === 'object') {
        return field.rows.every((row) => !isBlank(value[row]))
      }
      break

    default:
      break
  }

  // `matrix` and any other object-shaped answer: `{}` is untouched, and a row
  // map whose every cell is blank is equally untouched.
  if (typeof value === 'object') {
    return Object.values(value).some((entry) => !isBlank(entry))
  }

  return true
}
