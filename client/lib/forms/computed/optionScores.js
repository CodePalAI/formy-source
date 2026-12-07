/**
 * Per-option scoring for `select` / `multi_select` answers.
 *
 * A quiz asks "how do you unwind?" and offers four sentences; the author needs
 * each sentence to be worth 1-4 points so a computed field can total them. The
 * stored answer is the option *label*, so without this the only way to score a
 * choice was to name it "1", "2", "3" - the resolver's last-ditch "first number
 * in the string" coercion. That leaked the scoring into the respondent's face
 * and broke outright on a real Hebrew sentence, which has no digits in it.
 *
 * Opt-in per field (`option_scores_enabled`): turning it on changes what a
 * formula reads for that field, so every form authored before this existed
 * keeps resolving exactly as it did.
 *
 * Mirrors `api/app/Service/Forms/Computed/OptionScoreResolver.php`. The two are
 * pinned by `client/test/fixtures/computed-option-scores.json`, asserted from
 * both suites, because the respondent watches the client total while the server
 * stores its own.
 */

import { CALCULATION_SUM, parseFormulaPlan } from './formulaBuilder.js'

export const SCORED_FIELD_TYPES = ['select', 'multi_select']

/** `true` only for a field whose author actually turned scoring on. */
export function isScoredSelectField(property) {
  return Boolean(property)
    && SCORED_FIELD_TYPES.includes(property.type)
    && property.option_scores_enabled === true
}

/**
 * An option's points. Anything unusable - blank, non-numeric, infinite - reads
 * as 0 rather than blanking the whole formula: a half-filled scoring table is a
 * normal intermediate state in the editor, and an author who leaves a row empty
 * means "this answer is worth nothing", not "stop calculating".
 */
export function optionScore(option) {
  const raw = option?.score

  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0
  if (typeof raw !== 'string') return 0

  const normalized = raw.trim()
  if (normalized === '') return 0

  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * label → points, for one field.
 *
 * Keyed by label because that is what a submission stores (see
 * `mapSelectOptionsForRenderer`, which emits `value: option.name`). Rebuilt from
 * the live form definition on every call, so renaming an option carries its
 * score along instead of orphaning it.
 */
export function optionScoresByLabel(property) {
  const options = property?.[property?.type]?.options
  if (!Array.isArray(options)) return {}

  const scores = {}
  for (const option of options) {
    const name = option?.name
    if (typeof name !== 'string' && typeof name !== 'number') continue
    scores[String(name)] = optionScore(option)
  }

  return scores
}

/**
 * Total for one answer. A multi-select sums every chosen option, so "pick all
 * that apply" scores the way an author expects without extra configuration.
 *
 * An answer that matches no option - a respondent's own entry under
 * `allow_creation`, or a label edited after the submission - scores 0. It is a
 * real answer, so blanking the total over it would hide the rest of the quiz.
 */
export function scoreAnswer(answer, scoresByLabel) {
  if (Array.isArray(answer)) {
    return answer.reduce((total, entry) => total + (scoresByLabel[String(entry)] ?? 0), 0)
  }

  return scoresByLabel[String(answer)] ?? 0
}

/** An answer the respondent has not given yet, which must stay missing. */
function isBlankAnswer(answer) {
  if (answer === null || answer === undefined) return true
  if (Array.isArray(answer)) return answer.length === 0
  return typeof answer === 'string' && answer.trim() === ''
}

/**
 * Replace every scored answer in `values` with its point total.
 *
 * Returns a copy: the submission itself keeps the labels the respondent chose,
 * which is what the results table, notifications and exports must show. Only
 * the formula's view of the data is numeric.
 *
 * An unanswered scored field is left untouched rather than set to 0, so it
 * still counts as a missing reference and blanks the total - the same rule
 * every other reference follows, and the reason a half-finished quiz shows no
 * score instead of a misleadingly low one.
 */
export function applySelectOptionScores(properties, values) {
  const resolved = { ...(values || {}) }

  for (const property of properties || []) {
    if (!property?.id || !isScoredSelectField(property)) continue

    const answer = resolved[property.id]
    if (isBlankAnswer(answer)) continue

    resolved[property.id] = scoreAnswer(answer, optionScoresByLabel(property))
  }

  return resolved
}

/** Every field in the form that feeds a score, in form order. */
export function scoredSelectFields(properties) {
  return (properties || []).filter((property) => property?.id && isScoredSelectField(property))
}

/**
 * The lowest and highest total a form's scored fields can produce.
 *
 * Authors set the bands of their result text ("0-11 says this, 12-23 says
 * that") by hand, and had no way to know what the reachable range even was
 * short of adding up four options across twelve questions on paper.
 */
export function totalScoreRange(properties) {
  const fields = scoredSelectFields(properties)
  if (fields.length === 0) return null

  let min = 0
  let max = 0

  for (const property of fields) {
    const scores = Object.values(optionScoresByLabel(property))
    if (scores.length === 0) continue

    if (property.type === 'multi_select') {
      // Any subset can be chosen, so the extremes are "every negative option"
      // and "every positive one" - not the single smallest and largest.
      min += scores.filter((score) => score < 0).reduce((sum, score) => sum + score, 0)
      max += scores.filter((score) => score > 0).reduce((sum, score) => sum + score, 0)
    } else {
      min += Math.min(...scores)
      max += Math.max(...scores)
    }
  }

  return { min, max }
}

/** Only claim a score range for the scored sources actually summed. */
export function summedScoreRange(properties, formula) {
  const plan = parseFormulaPlan(formula)
  if (!plan || plan.kind !== CALCULATION_SUM) return null
  const byId = new Map(scoredSelectFields(properties).map(field => [field.id, field]))
  const fields = plan.operands.map(id => byId.get(id))
  if (fields.some(field => !field)) return null
  return totalScoreRange(fields)
}
