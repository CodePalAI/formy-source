/**
 * Which typed answers a form takes back (see `typed-before-load.js`).
 *
 * Only fields whose answer is plain typing: a text box or text area, an email,
 * a link, a number, a plain-text phone number, or a checkbox. A field whose
 * answer a widget builds (a select, a date, a phone number with a country, a
 * mask, a file) cannot be typed into before the page loads, and a hidden
 * (password-style) text field is never read.
 */
import { isSmsConsentField } from './sms-consent.js'

function adoptableValue(field, value) {
  switch (field.type) {
    case 'checkbox':
      // Consent to messages is asked for afresh, as with a restored draft.
      return typeof value === 'boolean' && !isSmsConsentField(field) ? value : undefined
    case 'text':
      return typeof value === 'string' && !field.secret_input && !field.input_mask ? value : undefined
    case 'url':
      return typeof value === 'string' && !field.file_upload ? value : undefined
    case 'phone_number':
      return typeof value === 'string' && field.use_simple_text_input ? value : undefined
    case 'email':
    case 'number':
      return typeof value === 'string' ? value : undefined
    default:
      return undefined
  }
}

/**
 * The form's current answers for the fields named in `answers`, to hand back
 * to `adoptTypedAnswers` as its `baseline`.
 */
export function answersBeforeAdopting(form, answers) {
  const baseline = {}
  if (!form || !answers || typeof answers !== 'object') return baseline
  for (const id of Object.keys(answers)) baseline[id] = form[id]
  return baseline
}

/**
 * Puts typed answers into the form's state, for fields the form still has and
 * whose answer is plain typing. With a `baseline`, a field whose answer has
 * changed since it was taken is left alone: the respondent has typed into it
 * again since, and that is newer.
 *
 * @returns {string[]} the ids of the fields that took an answer
 */
export function adoptTypedAnswers(properties, form, answers, baseline = null) {
  const adopted = []
  if (!form || !answers || typeof answers !== 'object') return adopted
  for (const field of properties || []) {
    if (!field?.id || field.disabled || field.readonly) continue
    if (!Object.prototype.hasOwnProperty.call(answers, field.id)) continue
    if (baseline && Object.prototype.hasOwnProperty.call(baseline, field.id) && form[field.id] !== baseline[field.id]) continue
    const value = adoptableValue(field, answers[field.id])
    if (value === undefined) continue
    form[field.id] = value
    adopted.push(field.id)
  }
  return adopted
}
