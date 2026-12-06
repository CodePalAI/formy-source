/**
 * Formy: every rule on a form, in one list, with its problems named.
 *
 * Logic is authored one field at a time, which is the right way to write it and
 * the wrong way to check it. An author who wants to know why a field keeps
 * appearing has to remember which of eighteen fields carries the rule, open it,
 * open the condition popover, and read — and then do it again for the next
 * suspect. Nothing on the form says "these six rules exist"; the rules are only
 * visible from inside the thing they act on.
 *
 * This gathers them. It reads the authored form and returns a flat, ordered
 * list of every rule — field logic, page skips, forced values and conditional
 * endings alike — each already carrying the problems that make a correct-looking
 * rule misbehave at runtime.
 *
 * Deliberately display-only, like `conditionSummary.js`. Evaluation stays in
 * `FormLogicConditionChecker.js`; this file decides what to *show*, never what a
 * rule does.
 */

import { hasCompleteConditions } from './FormLogicConditionChecker.js'
import { formPages, pageIndexForBreakId } from './pageBreaks.js'
import { SET_VALUE_ACTION, SET_VALUE_SOURCE_FIELD, setValueDefinition } from './logicValues.js'

/** Blocks that carry no answer, so they can never appear in a condition. */
const LAYOUT_PREFIX = 'nf-'

/**
 * Author content dropped into a Hebrew sentence carries no direction of its
 * own, so an English field name or a Latin value resolves to the surrounding
 * RTL paragraph and reaches the screen with its words reordered — `Fill in
 * "urgent"` arrives as `"urgent Fill in`. First-strong isolation gives each
 * inserted run its own direction and closes it again, which is the same job
 * `dir="auto"` does for a whole element and the only tool available inside a
 * single translated string.
 */
const FIRST_STRONG_ISOLATE = '\u2068'
const POP_DIRECTIONAL_ISOLATE = '\u2069'

export const isolate = (value) => `${FIRST_STRONG_ISOLATE}${value}${POP_DIRECTIONAL_ISOLATE}`

export const PROBLEM_DELETED_FIELD = 'deleted-field'
export const PROBLEM_SELF_REFERENCE = 'self-reference'
export const PROBLEM_SOURCE_AFTER = 'source-after'
export const PROBLEM_INCOMPLETE = 'incomplete'
export const PROBLEM_SKIP_TARGET_GONE = 'skip-target-gone'
export const PROBLEM_SKIP_BACKWARDS = 'skip-backwards'
export const PROBLEM_NO_OUTCOME = 'no-outcome'

/**
 * How each action reads at a glance, before any of the words are.
 *
 * An explicit map rather than sniffing the action name: `make-it-optional`
 * relaxes a requirement and `require-answer` imposes one, and no amount of
 * prefix matching tells those two apart.
 */
const ACTION_TONES = Object.freeze({
  'show-block': 'show',
  'hide-block': 'hide',
  'enable-block': 'show',
  'disable-block': 'hide',
  'require-answer': 'require',
  'make-it-optional': 'optional',
})

/**
 * Every field id named anywhere in a condition tree, in reading order.
 *
 * Used twice: to build the trial-answer panel (you only need to answer the
 * questions the rules actually read) and to find references to fields that are
 * no longer on the form.
 */
export function conditionFieldIds(tree, collected = []) {
  if (!tree || typeof tree !== 'object') return collected

  if (tree.operatorIdentifier !== undefined) {
    const children = Array.isArray(tree.children) ? tree.children : []
    children.forEach((child) => conditionFieldIds(child, collected))
    return collected
  }

  const id = tree.value?.property_meta?.id ?? tree.identifier
  if (id && !collected.includes(id)) collected.push(id)
  return collected
}

function indexOfField(properties, fieldId) {
  return properties.findIndex((property) => property?.id === fieldId)
}

/**
 * The problems a rule carries that only show up when someone fills the form in.
 *
 * Each is a case where the editor accepted the rule, the rule looks right, and
 * it does not work — which is precisely the class of bug an author cannot find
 * by re-reading their own logic.
 */
function problemsForRule(rule, properties) {
  const problems = []
  const targetIndex = rule.fieldId ? indexOfField(properties, rule.fieldId) : properties.length

  if (!hasCompleteConditions(rule.conditions)) {
    problems.push({ code: PROBLEM_INCOMPLETE })
  }

  conditionFieldIds(rule.conditions).forEach((sourceId) => {
    const sourceIndex = indexOfField(properties, sourceId)

    if (sourceIndex === -1) {
      problems.push({ code: PROBLEM_DELETED_FIELD, fieldId: sourceId })
      return
    }

    if (sourceId === rule.fieldId) {
      problems.push({ code: PROBLEM_SELF_REFERENCE, fieldId: sourceId })
      return
    }

    // A rule that reads an answer given *after* the field it controls has
    // nothing to read at the moment it matters. On a single-page form the
    // respondent can go back and it eventually resolves; across a page break it
    // never does.
    if (sourceIndex > targetIndex) {
      problems.push({
        code: PROBLEM_SOURCE_AFTER,
        fieldId: sourceId,
        fieldName: properties[sourceIndex]?.name ?? null,
      })
    }
  })

  return problems
}

function skipProblems(property, properties) {
  const target = property?.logic?.skipTo
  const problems = []

  if (!target) return problems

  const targetPage = pageIndexForBreakId(properties, target)
  if (targetPage === null) {
    problems.push({ code: PROBLEM_SKIP_TARGET_GONE })
    return problems
  }

  const ownPage = pageIndexForBreakId(properties, property.id)
  if (ownPage !== null && targetPage <= ownPage) {
    problems.push({ code: PROBLEM_SKIP_BACKWARDS })
  }

  return problems
}

function pageLabelFor(properties, breakId, translate) {
  const page = formPages(properties).find((entry) => entry.openedBy === breakId)
  if (!page) return null

  // Deliberately the same two keys the skip-to picker uses. The author chose a
  // line from that dropdown; seeing a different wording here reads as a
  // different destination.
  return page.name
    ? translate('editor.logic.skip_target_named', { number: page.index + 1, name: page.name })
    : translate('editor.logic.skip_target', { number: page.index + 1 })
}

/**
 * Describe what a rule *does*, as one Hebrew sentence per action.
 *
 * @returns {Array<{ text: string, tone: 'hide'|'show'|'require'|'skip'|'fill'|'end' }>}
 */
function describeActions(property, properties, translate) {
  const actions = Array.isArray(property?.logic?.actions) ? property.logic.actions : []

  return actions
    .map((action) => {
      if (action === SET_VALUE_ACTION) {
        const definition = setValueDefinition(property)
        if (!definition) return null

        if (definition.source === SET_VALUE_SOURCE_FIELD) {
          const source = properties.find((candidate) => candidate.id === definition.fieldId)
          return {
            tone: 'fill',
            text: translate('editor.logic_overview.action_set_value_field', {
              source: isolate(source?.name || translate('form_logic.summary.deleted_field')),
            }),
          }
        }

        return {
          tone: 'fill',
          text: translate('editor.logic_overview.action_set_value_literal', {
            value: isolate(String(definition.value)),
          }),
        }
      }

      if (action === 'skip-to-page') {
        const label = pageLabelFor(properties, property?.logic?.skipTo, translate)
        return {
          tone: 'skip',
          text: label
            ? translate('editor.logic_overview.action_skip_to', { page: isolate(label) })
            : translate('editor.logic_overview.action_skip_to_missing'),
        }
      }

      const tone = ACTION_TONES[action]
      if (!tone) return null

      return { tone, text: translate(`form_logic.actions.${action.replace(/-/g, '_')}`) }
    })
    .filter(Boolean)
}

/**
 * Collect every rule on the form.
 *
 * Order is the order the author sees: rules appear in field order, and the
 * conditional endings — which act after everything else — come last.
 *
 * @param {object} form - the working form
 * @param {(key: string, named?: object) => string} translate - `t`
 * @returns {{ rules: Array, conditionFields: Array, problemCount: number }}
 */
export function collectFormLogic(form, translate) {
  const properties = Array.isArray(form?.properties) ? form.properties : []
  const rules = []

  properties.forEach((property) => {
    const actions = Array.isArray(property?.logic?.actions) ? property.logic.actions : []
    if (actions.length === 0) return

    const rule = {
      key: `field:${property.id}`,
      source: 'field',
      fieldId: property.id,
      fieldName: property.name,
      fieldType: property.type,
      conditions: property.logic?.conditions ?? null,
      actions: describeActions(property, properties, translate),
    }

    rule.fields = [{ id: property.id, name: property.name }]
    rule.problems = [...problemsForRule(rule, properties), ...skipProblems(property, properties)]
    rules.push(rule)
  })

  const grouped = groupIdenticalRules(rules)

  const endingRules = Array.isArray(form?.ending_rules) ? form.ending_rules : []
  endingRules.forEach((ending, index) => {
    const rule = {
      key: `ending:${ending?._key ?? index}`,
      source: 'ending',
      fieldId: null,
      fieldName: translate('editor.logic_overview.ending_label', { number: index + 1 }),
      fieldType: null,
      conditions: ending?.conditions ?? null,
      actions: [{
        tone: 'end',
        text: ending?.action === 'redirect'
          ? translate('editor.logic_overview.action_redirect', { url: ending?.redirect_url || '' })
          : translate('editor.logic_overview.action_message'),
      }],
    }

    rule.fields = [{ id: null, name: rule.fieldName }]
    rule.problems = problemsForRule(rule, properties)

    const outcome = ending?.action === 'redirect' ? ending?.redirect_url : ending?.submitted_text
    if (!String(outcome ?? '').trim()) rule.problems.push({ code: PROBLEM_NO_OUTCOME })

    grouped.push(rule)
  })

  // The trial panel offers only the questions the rules read — usually three or
  // four out of twenty. Offering all of them would bury the ones that matter.
  const referenced = []
  grouped.forEach((rule) => conditionFieldIds(rule.conditions).forEach((id) => {
    if (!referenced.includes(id)) referenced.push(id)
  }))

  const conditionFields = properties.filter(
    (property) => referenced.includes(property.id) && !property.type?.startsWith(LAYOUT_PREFIX),
  )

  return {
    rules: grouped,
    conditionFields,
    problemCount: grouped.reduce((total, rule) => total + rule.problems.length, 0),
  }
}

/**
 * Fold rules that say exactly the same thing into one entry.
 *
 * The editor already lets an author copy a rule onto several fields at once,
 * which is how "show these four business questions for a company" gets built.
 * Listed one per field, that is four near-identical cards the author has to
 * read in full to confirm they are in fact identical — and the one case where
 * it matters is precisely the case where they are *not*, because one copy was
 * edited later and the rest silently disagree.
 *
 * Grouping inverts that. Copies collapse into a single card naming every field
 * they govern, and a copy that drifted splits off into its own card, where the
 * difference is the first thing on screen rather than something to go looking
 * for.
 *
 * Two rules match only when their conditions and their rendered actions are
 * both identical, so "jump to page 3" and "jump to page 4" stay apart: the
 * rendered text already carries every payload that distinguishes them.
 *
 * Problems stay attached to the field that has them, since a group can be
 * healthy on three fields and broken on the fourth.
 */
function groupIdenticalRules(rules) {
  const bySignature = new Map()
  const output = []

  rules.forEach((rule) => {
    const signature = JSON.stringify([
      rule.conditions ?? null,
      rule.actions.map((action) => action.text),
    ])

    const existing = bySignature.get(signature)
    if (existing) {
      existing.fields.push({ id: rule.fieldId, name: rule.fieldName })
      // Members of a group share their conditions, so they mostly report the
      // same problem over and over. Stated once it is a thing to fix; stated
      // five times it is a wall the author stops reading.
      rule.problems.forEach((problem) => {
        const seen = existing.problems.some(
          (other) => other.code === problem.code && (other.fieldId ?? null) === (problem.fieldId ?? null),
        )
        if (!seen) existing.problems.push(problem)
      })
      return
    }

    bySignature.set(signature, rule)
    output.push(rule)
  })

  return output
}

/**
 * Does the form carry any logic at all?
 *
 * Cheap enough to call on every keystroke in the editor, because it is what
 * decides whether the overview button exists — and a button that offers to
 * explain rules a form does not have is a question mark for an author who has
 * never written one.
 */
export function formHasLogic(form) {
  const properties = Array.isArray(form?.properties) ? form.properties : []
  if (properties.some((property) => (property?.logic?.actions?.length ?? 0) > 0)) return true
  return (Array.isArray(form?.ending_rules) ? form.ending_rules : []).length > 0
}
