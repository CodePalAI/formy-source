import { conditionsMet, hasCompleteConditions } from "./FormLogicConditionChecker.js"

/**
 * Conditions attached to a single *answer* rather than to a whole field.
 *
 * A field-level rule can show or hide a question. It cannot change what a
 * question offers — so "pick a region, then see only that region's towns" had
 * no expression in the editor at all, and the workaround was to build one field
 * per branch and show them conditionally. That reads correctly to a respondent
 * and duplicates everything for the author.
 *
 * An option carries the same condition tree a field-level rule carries, so this
 * is not a second logic engine: it is the existing one asked about a smaller
 * subject. `FormLogicConditionChecker` evaluates it here, its PHP twin
 * evaluates it when the answer arrives, and the editor builds it with the same
 * condition editor authors already know.
 *
 * That also makes it strictly more general than a cascading dropdown: an option
 * can depend on any combination of earlier answers, not on one parent field.
 */

/**
 * Whether an option is on offer, given the answers so far.
 *
 * An option with no conditions — which is every option in every form built
 * before this existed — is always on offer. A half-written condition counts as
 * no condition, matching how field-level rules treat one: the editor writes a
 * row the moment a field is picked, and an author who has not finished the
 * thought must not have their options start disappearing.
 */
export function optionIsAvailable(option, formData) {
  const conditions = option?.conditions

  if (!hasCompleteConditions(conditions)) return true

  try {
    return conditionsMet(conditions, formData ?? {})
  } catch {
    // A condition tree the checker cannot read is an authoring fault, and the
    // checker signals it by throwing. Options are drawn while a respondent is
    // filling the form, so letting that escape would blank the question — or
    // the page — instead of the one option nobody could configure. Offering it
    // is the failure that loses nothing.
    return true
  }
}

/**
 * The names of the options a respondent may currently choose from.
 *
 * Names rather than ids, because that is what the renderer uses as an option's
 * value and what a submission stores.
 */
export function availableOptionNames(field, formData) {
  const options = optionsOf(field)

  return new Set(
    options
      .filter((option) => optionIsAvailable(option, formData))
      .map((option) => option?.name)
  )
}

/**
 * Every name the field offers, whether currently available or not.
 *
 * Used to tell an answer that has gone out of scope from one that was never an
 * option to begin with — a value typed into an "other" box, or an option a
 * respondent created. Only the first kind may be cleared.
 */
export function allOptionNames(field) {
  return new Set(optionsOf(field).map((option) => option?.name))
}

/**
 * Whether the field has any option-level condition worth evaluating.
 *
 * Lets callers skip the work entirely for the overwhelming majority of fields,
 * and — more importantly — skip the answer-clearing pass, so a form with no
 * option conditions behaves exactly as it did before.
 */
export function hasOptionConditions(field) {
  return optionsOf(field).some((option) => hasCompleteConditions(option?.conditions))
}

/**
 * The answer with anything no longer on offer taken out of it.
 *
 * Returns the answer unchanged (by identity) when there is nothing to drop, so
 * a caller can use the result to decide whether to write at all.
 */
export function prunedAnswer(field, answer, formData) {
  if (!hasOptionConditions(field)) return answer

  const available = availableOptionNames(field, formData)
  const everything = allOptionNames(field)

  // An answer that was never one of the options cannot have gone out of scope:
  // it came from an "other" box or from a respondent-created option, and
  // dropping it would delete something nobody can get back.
  const survives = (value) => !everything.has(value) || available.has(value)

  if (Array.isArray(answer)) {
    const kept = answer.filter(survives)

    return kept.length === answer.length ? answer : kept
  }

  if (answer === null || answer === undefined || answer === "") return answer

  return survives(answer) ? answer : null
}

function optionsOf(field) {
  const options = field?.[field?.type]?.options

  return Array.isArray(options) ? options : []
}
