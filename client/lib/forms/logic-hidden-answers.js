import FormLogicPropertyResolver from './FormLogicPropertyResolver.js'
import { SET_VALUE_ACTION } from './logicValues.js'
import { resolveLiveComputedValues } from './computed/timeDifference.js'
import { unreachedFieldIds } from './page-reachability.js'
import { withSelectOptionNames } from './select-option-names.js'

export { withSelectOptionNames }

/**
 * Answers the respondent's own path through the form left behind.
 *
 * The browser keeps whatever was typed into a question when a rule hides it,
 * or when a `skip-to-page` branch sends the respondent past its page, and the
 * payload still carries it: conditions are evaluated on the server against
 * exactly what the respondent saw. The server drops those answers before it
 * stores the response; the browser's copies of the response — the success
 * page, the embedding page, the SDK — drop them the same way. Computed totals
 * count only the answers kept, so the total on screen is the total stored.
 *
 * Keep in sync with `App\Service\Forms\LogicHiddenAnswers`.
 */

/**
 * How many times the totals are worked out again before the answers they drop
 * settle. Real forms settle in two or three rounds; a total that hides the
 * very answers it is made of could flip forever.
 */
const MAX_ROUNDS = 10

/** Is this field's value the respondent's answer, rather than the form's or the author's? */
function isAnswer(field) {
  const type = String(field?.type ?? '')
  // Payment references are the record of a charge, not an answer.
  if (!type || type.startsWith('nf-') || type === 'computed' || type === 'payment') return false
  if (field.pdf_display_mode === 'pdf_only') return false
  // A generated id is the form's own record of the response, not an answer.
  if (field.generates_uuid || field.generates_auto_increment_id) return false
  // A rule that writes the value owns it; the answer is the author's.
  return !(Array.isArray(field.logic?.actions) && field.logic.actions.includes(SET_VALUE_ACTION))
}

/** Could a rule hide this question from the respondent? */
export function canBeLogicHidden(field) {
  if (!isAnswer(field)) return false

  const logic = field.logic
  if (!logic || typeof logic !== 'object' || !hasConditions(logic.conditions) || !Array.isArray(logic.actions)) {
    return false
  }

  return logic.actions.includes(field.hidden ? 'show-block' : 'hide-block')
}

/**
 * Could the respondent have been asked this question on a page their route
 * skipped? A field hidden in its own settings is on no page they see unless a
 * rule can reveal it.
 */
export function canBeSkipped(field) {
  return isAnswer(field) && (!field.hidden || canBeLogicHidden(field))
}

// PHP's `empty()` as the server reads the stored JSON: null, an empty list and
// an empty object are no rule.
function hasConditions(conditions) {
  if (!conditions || typeof conditions !== 'object') return Boolean(conditions)
  return Array.isArray(conditions) ? conditions.length > 0 : Object.keys(conditions).length > 0
}

// True or false when the rule could be read, null when it could not.
function hiddenByRule(field, values) {
  try {
    return Boolean(new FormLogicPropertyResolver(field, values).isHidden())
  } catch {
    return null
  }
}

/**
 * Is this question hidden for these values? A rule that cannot be read leaves
 * the field as the author set it.
 */
export function isLogicHidden(field, values) {
  return hiddenByRule(field, values) ?? Boolean(field?.hidden)
}

/**
 * Ids of the questions hidden by their own rule for these answers.
 *
 * A hidden answer counts for nothing, so a question whose rule read it is
 * evaluated again without it, until nothing more hides — the response has to
 * read the same to whoever evaluates it after it is stored.
 *
 * @param {Array} properties - the form's fields
 * @param {Object} answers - the respondent's answers, by field id
 * @param {Object} [computed] - computed values the respondent's screen showed
 * @returns {Set<string>}
 */
export function logicHiddenFieldIds(properties, answers, computed = {}) {
  const candidates = (properties || []).filter((field) => field?.id != null && canBeLogicHidden(field))
  const hidden = new Set()
  if (!candidates.length || !answers || typeof answers !== 'object') return hidden

  let found
  do {
    const values = {
      ...withSelectOptionNames(properties, withoutLogicHiddenAnswers(answers, hidden)),
      ...(computed || {}),
    }
    found = false
    for (const field of candidates) {
      const id = String(field.id)
      if (hidden.has(id)) continue
      // A rule that cannot be read hides nothing, as on the server.
      if (hiddenByRule(field, values) === true) {
        hidden.add(id)
        found = true
      }
    }
  } while (found)

  return hidden
}

/** The answers without those ids, or the same object when none of them was answered. */
export function withoutLogicHiddenAnswers(answers, hiddenIds) {
  if (!answers || typeof answers !== 'object' || !hiddenIds?.size) return answers
  const entries = Object.entries(answers)
  if (!entries.some(([id]) => hiddenIds.has(id))) return answers
  return Object.fromEntries(entries.filter(([id]) => !hiddenIds.has(id)))
}

/**
 * The response as it counts: the ids of the answers the respondent's final
 * path hid or skipped, and the computed totals of the rest.
 *
 * The route is the one the browser walked, on the answers as given and the
 * totals on screen. A total can hide or skip answers it is made of, and
 * dropping them changes the total, so the two are worked out again until
 * they agree.
 *
 * @param {Object|Array} formOrProperties - the form, with `properties`. A bare
 *   properties list, which callers written before routes counted still pass,
 *   reads as a classic form.
 * @param {Object} answers - the respondent's answers, by field id
 * @returns {{excluded: Set<string>, computed: Object}}
 */
export function countedResponse(formOrProperties, answers) {
  const form = Array.isArray(formOrProperties) ? { properties: formOrProperties } : formOrProperties
  const properties = Array.isArray(form?.properties) ? form.properties : []
  const values = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {}
  const computedIds = new Set()
  const skippable = new Set()
  for (const field of properties) {
    if (field?.id == null) continue
    if (field.type === 'computed') computedIds.add(String(field.id))
    else if (canBeSkipped(field)) skippable.add(String(field.id))
  }

  let excluded = new Set()
  let computed = totals(form, values, computedIds)
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const skipped = new Set([...unreachedFieldIds(form, { ...values, ...computed })].filter((id) => skippable.has(id)))
    const next = new Set([
      ...skipped,
      ...logicHiddenFieldIds(properties, withoutLogicHiddenAnswers(values, skipped), computed),
    ])
    if (next.size === excluded.size && [...next].every((id) => excluded.has(id))) break
    excluded = next
    computed = totals(form, withoutLogicHiddenAnswers(values, excluded), computedIds)
  }

  return { excluded, computed }
}

// The totals of these answers. A computed value already in them is never
// read, only cleared, as `resolveLiveComputedValues` does.
function totals(form, answers, computedIds) {
  if (!computedIds.size) return {}
  try {
    return resolveLiveComputedValues(form, answers)
  } catch {
    return {}
  }
}

/**
 * The response as stored: the answers the respondent's path kept.
 *
 * @param {Object|Array} form - the form, or its properties list (see `countedResponse`)
 */
export function visibleSubmittedAnswers(form, answers) {
  return withoutLogicHiddenAnswers(answers, countedResponse(form, answers).excluded)
}
