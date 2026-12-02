import { conditionsMet } from './FormLogicConditionChecker'

/**
 * Values a rule fills in on the respondent's behalf.
 *
 * An author who wanted a submission tagged — "anything from a hospital goes to
 * the medical team" — had to ask the respondent to classify themselves, which
 * they get wrong, or classify every row by hand afterwards. A rule that writes
 * a value does it once, at the moment the answer arrives, and never forgets.
 *
 * While the conditions hold the value is *forced*: the field shows it and
 * cannot be typed into. That is the only behaviour the browser and the server
 * can both arrive at from the same answers. The alternative — fill it in once
 * and let the respondent edit it afterwards — depends on knowing the moment a
 * condition flipped, which a submission arriving at the server does not
 * record. The two sides would disagree, and the one that decides what gets
 * stored is the one the author never sees.
 *
 * Locking also answers the respondent's question before they ask it. A value
 * that changes on its own while you are looking at it reads as a bug; a value
 * that is filled in and plainly not yours to edit reads as the form doing its
 * job.
 *
 * Keep in sync with `FormLogicValueResolver` on the server.
 */

export const SET_VALUE_ACTION = 'set-value'

export const SET_VALUE_SOURCE_LITERAL = 'literal'
export const SET_VALUE_SOURCE_FIELD = 'field'

/**
 * Field types a rule may write into.
 *
 * Left out deliberately: uploads and signatures, which are not values an
 * author can type; matrices and repeaters, which are shapes rather than
 * answers; and payments, where a forced amount would be a way to charge
 * someone the wrong number.
 */
export const SET_VALUE_TARGET_TYPES = [
  'text',
  'email',
  'url',
  'phone_number',
  'number',
  'date',
  'select',
  'rating',
  'scale',
  'slider',
]

/**
 * Whether a fixed value is one this field would actually accept.
 *
 * A choice field takes only its own options, and the submit path means it. The
 * rule editor cannot produce a mismatch — it offers the target's options as a
 * dropdown — but copying a finished rule onto a second field can, and the
 * respondent is the one who finds out: the copied value lands in a field they
 * cannot edit and the form refuses to send with no way to fix it.
 *
 * Fields that accept answers outside their list are not constrained.
 *
 * @param {object} property - the field the value would be written into
 * @param {*} value - the fixed value
 * @returns {boolean}
 */
export function literalFitsChoices(property, value) {
  const type = property?.type
  const settings = type ? property?.[type] : null
  if (!settings || !Array.isArray(settings.options) || settings.options.length === 0) return true
  if (settings.allow_creation || settings.allow_other) return true

  const names = settings.options.map((option) => String(option?.name ?? option))
  const fits = (candidate) => names.includes(String(candidate))

  return Array.isArray(value) ? value.every(fits) : fits(value)
}

/**
 * One rule may depend on what another wrote, so a single pass is not enough:
 * rules are stored in field order, and the one that reads a value can sit
 * above the one that writes it.
 *
 * A pass advances every chain by exactly one link, so a form with N rules can
 * hold a chain at most N long and settles within N passes; the extra one
 * confirms it. Anything still moving after that is circular — A waiting on B
 * waiting on A — and is left where the last pass put it rather than run
 * forever. The editor refuses to author one, so reaching that means
 * hand-edited or imported data.
 *
 * The budget is derived rather than fixed because the server resolves once,
 * with no reactive loop to finish the job, and a chain longer than the budget
 * would leave a submitted value one the payload chose rather than one the
 * rules derived.
 */
const passBudget = (ruleCount) => ruleCount + 1

function isSetValueRule(property) {
  const logic = property?.logic
  if (!logic || !Array.isArray(logic.actions)) return false
  if (!logic.actions.includes(SET_VALUE_ACTION)) return false

  return Boolean(setValueDefinition(property))
}

/**
 * The payload, or null when it is not finished.
 *
 * Half-written rules are common — the editor writes the action the moment it
 * is picked, before a value is chosen — and a half-written one must do
 * nothing at all rather than force a field to empty.
 */
export function setValueDefinition(property) {
  const definition = property?.logic?.setValue
  if (!definition || typeof definition !== 'object') return null

  const source = definition.source

  if (source === SET_VALUE_SOURCE_FIELD) {
    return definition.fieldId ? definition : null
  }

  if (source === SET_VALUE_SOURCE_LITERAL) {
    const value = definition.value
    if (value === null || value === undefined) return null
    if (typeof value === 'string' && value.trim() === '') return null
    return definition
  }

  return null
}

function valueFor(definition, data) {
  if (definition.source === SET_VALUE_SOURCE_FIELD) {
    const copied = data?.[definition.fieldId]
    return copied === undefined ? null : copied
  }

  return definition.value
}

/**
 * Every field a rule is currently writing into, as `{ fieldId: value }`.
 *
 * Absent from the map means no rule applies right now, which is different from
 * present-and-empty: the first leaves the respondent's own answer alone, the
 * second is a rule that deliberately blanks the field.
 */
export function resolveLogicValues(form, formData) {
  const properties = form?.properties || []
  const rules = properties.filter(isSetValueRule)

  if (rules.length === 0) return {}

  let forced = {}

  const maxPasses = passBudget(rules.length)

  for (let pass = 0; pass < maxPasses; pass++) {
    const merged = { ...(formData || {}), ...forced }
    const next = {}

    for (const property of rules) {
      if (!conditionsMet(property.logic.conditions, merged)) continue
      next[property.id] = valueFor(setValueDefinition(property), merged)
    }

    const settled = sameValues(forced, next)
    forced = next
    if (settled) break
  }

  return forced
}

function sameValues(a, b) {
  const keys = Object.keys(b)
  if (Object.keys(a).length !== keys.length) return false

  return keys.every((key) => {
    if (!Object.hasOwn(a, key)) return false
    const left = a[key]
    const right = b[key]
    if (left === right) return true
    // Copied answers can be arrays (a multi-choice source), and two passes
    // producing equal arrays must count as settled or the loop never ends.
    if (Array.isArray(left) && Array.isArray(right)) {
      return left.length === right.length && left.every((item, index) => item === right[index])
    }
    return false
  })
}
