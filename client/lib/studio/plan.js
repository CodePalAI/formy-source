/**
 * Reading a compiled plan the way the review screen presents it: one card per
 * rule, the questions the plan could not answer by itself, and whether the
 * run can start.
 */

export const RULE_ICONS = {
  rename_entity: 'i-heroicons-arrows-right-left',
  replace_text: 'i-heroicons-arrows-right-left',
  delete_text: 'i-heroicons-backspace',
  replace_logo: 'i-heroicons-photo',
  replace_image: 'i-heroicons-photo',
  insert_line: 'i-heroicons-bars-3-bottom-right',
  insert_text: 'i-heroicons-bars-3-bottom-right',
  bump_version_label: 'i-heroicons-calendar-days',
  unknown: 'i-heroicons-sparkles',
}

export const KNOWN_RULE_TYPES = [
  'rename_entity',
  'replace_text',
  'delete_text',
  'replace_logo',
  'replace_image',
  'insert_line',
  'insert_text',
  'bump_version_label',
]

export const LEGAL_CONTEXT_POLICIES = ['review', 'keep', 'replace']

export const CONTEXT_CLASSES = ['brand_reference', 'legal_instrument', 'law_citation', 'other_entity']

/**
 * A rename in all but name: the legal-name decision and the occurrence review
 * apply to it. `replace_text` with full Hebrew morphology is how the generic
 * plan writes "rename the organisation".
 */
export function isRenameLike(rule) {
  return rule?.type === 'rename_entity' || (rule?.type === 'replace_text' && rule?.morphology === 'he_definite_np')
}

/** Rules whose uncertain occurrences a person decides before the run. */
export function reviewsOccurrences(rule) {
  return isRenameLike(rule) || (rule?.type === 'replace_text' && Array.isArray(rule?.ambiguous) && rule.ambiguous.length > 0)
}

/**
 * What a deletion removes from its sample line: whatever the line before and
 * the line after do not share at their ends.
 */
export function removedPart(before = '', after = '') {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1
  let end = 0
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1
  return { head: before.slice(0, start), removed: before.slice(start, before.length - end), tail: before.slice(before.length - end) }
}

export function ruleType(rule) {
  return KNOWN_RULE_TYPES.includes(rule?.type) ? rule.type : 'unknown'
}

const MORPHOLOGIES = ['none', 'he_prefixes', 'he_definite_np']

/** Enough wordings to light a change's forms, without an unbounded query. */
const MAX_LIGHT_PHRASES = 12

/**
 * How to light the forms a rule would change, on the library map:
 * - `{ ids }`: the plan names them (`document_ids` on the rule);
 * - `{ scope: true }`: the rule reaches every form in the request's scope (a
 *   line added to the footer);
 * - `{ query }`: the forms that contain the rule's own wording, read the way
 *   the rule reads it, or any wording the plan found for it, as it stands in
 *   the forms (the most common first); a literal query (POST /query, no model);
 * - `null`: there is no honest way to tell.
 */
export function ruleLightSource(rule) {
  if (Array.isArray(rule?.documentIds)) return { ids: rule.documentIds }
  const type = ruleType(rule)
  // A logo or a printed date is lit only when the plan names its forms (above): the studio keeps no fixed checks.
  if (type === 'replace_logo' || type === 'replace_image' || type === 'bump_version_label') return null
  if (type === 'insert_line' || type === 'insert_text') return { scope: true }
  if (type !== 'rename_entity' && type !== 'replace_text' && type !== 'delete_text') return null

  const morphology = MORPHOLOGIES.includes(rule.morphology) ? rule.morphology : 'none'
  const digitsFlexible = rule.digitsFlexible === true
  const pairs = Array.isArray(rule.pairs) ? rule.pairs : []
  const terms = new Map()
  const add = (phrase, termMorphology) => {
    if (typeof phrase !== 'string' || !phrase.trim()) return
    const text = phrase.trim()
    if (!terms.has(text)) terms.set(text, { phrase: text, morphology: termMorphology, digits_flexible: digitsFlexible })
  }

  ;[...pairs.map(pair => pair?.find), rule.find, rule.text].forEach(phrase => add(phrase, morphology))
  ;[...pairs.flatMap(pair => (Array.isArray(pair?.variants) ? pair.variants : [])), ...(Array.isArray(rule.variants) ? rule.variants : [])]
    .map((variant, order) => ({ text: variant?.text, count: Number(variant?.count) || 0, order }))
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .forEach(variant => add(variant.text, 'none'))

  if (!terms.size) return null
  return {
    query: {
      all: [],
      any: [...terms.values()].slice(0, MAX_LIGHT_PHRASES),
      variants_of: null,
      filters: {},
    },
  }
}

/**
 * How many forms a מתווה will change: every form an included rule names
 * (`documentIds`), counted once. Null unless every included rule names its
 * forms; never a sum of the rules' own counts, which share forms.
 */
export function planReach(rules) {
  const included = (rules ?? []).filter(rule => rule?.enabled)
  if (!included.length || !included.every(rule => Array.isArray(rule.documentIds))) return null
  return new Set(included.flatMap(rule => rule.documentIds)).size
}

/**
 * How many forms the run button says the change applies to, when it is known
 * and fewer than the forms it runs on (`scope`): the forms the included rules
 * name, each counted once, or else a lone rule's own count. Null otherwise
 * (several rules may share forms), and the button says its scope alone.
 */
export function changedForms(rules, scope) {
  let count = planReach(rules)
  if (count === null) {
    const included = (rules ?? []).filter(rule => rule?.enabled)
    if (included.length === 1) {
      const totals = ruleTotals(included[0])
      count = totals.occurrences ? totals.documents : included[0].documentCount
    }
  }
  return Number.isFinite(count) && count < scope ? count : null
}

/**
 * An exception that another included rule rewrites does not stay as it is:
 * deleting «בכתב ברור» keeps «מחיקות, בכתב ברור,» out, and a second rule turns
 * it into «מחיקות,». Per rule id, each such exception (as the rule gives it)
 * with the pair that handles it; the rest are real exceptions, kept as they are.
 */
export function exceptionsHandledElsewhere(rules) {
  const squash = text => String(text ?? '').replace(/\s+/g, ' ').trim()
  const handled = {}
  for (const rule of rules ?? []) {
    for (const exception of rule?.exceptions ?? []) {
      const key = squash(exception)
      if (!key) continue
      for (const other of rules) {
        if (other === rule || !other?.enabled) continue
        const pair = (other.pairs ?? []).find(entry => squash(entry.find) === key)
        if (!pair) continue
        handled[rule.id] = { ...handled[rule.id], [exception]: { ruleId: other.id, find: pair.find, replace: pair.replace ?? '' } }
        break
      }
    }
  }
  return handled
}

/** The one field of each rule a person may rewrite before running it. */
/** The longest a rule's field may be, as the API takes it (a longer one is refused on save). */
const FIELD_MAX_LENGTH = { replace: 200, text: 300, value: 20 }

export function fieldMaxLength(field) {
  return FIELD_MAX_LENGTH[field] ?? 200
}

export function editableField(rule) {
  return {
    rename_entity: 'replace',
    insert_line: 'text',
    insert_text: 'text',
    bump_version_label: 'value',
  }[rule?.type] ?? null
}

/**
 * Occurrences and documents a rename rule touches. The server's own totals win
 * (they count the selection once); otherwise they are read off the variants.
 */
export function ruleTotals(rule) {
  if (rule?.counts && typeof rule.counts === 'object') {
    return {
      occurrences: Number(rule.counts.occurrences) || 0,
      documents: Number(rule.counts.documents) || 0,
    }
  }
  if (Array.isArray(rule?.pairs) && rule.pairs.length) {
    return {
      occurrences: rule.pairs.reduce((total, pair) => total + (Number(pair.occurrences) || 0), 0),
      documents: rule.pairs.reduce((most, pair) => Math.max(most, Number(pair.documents) || 0), 0),
    }
  }
  const variants = Array.isArray(rule?.variants) ? rule.variants : []
  return {
    occurrences: variants.reduce((total, variant) => total + (Number(variant.count) || 0), 0),
    documents: variants.reduce((most, variant) => Math.max(most, Number(variant.documents) || 0), 0),
  }
}

export function questionAnswer(question, answers = {}) {
  if (!question) return null
  const own = answers?.[question.id]
  if (own !== undefined && own !== null && own !== '') return own
  if (question.answer !== undefined && question.answer !== null && question.answer !== '') return question.answer
  return question.default ?? null
}

/**
 * The answer to every blocking question, the default standing in for one the
 * person left alone. Sent with the start request: the server will not start a
 * run with a blocking question unanswered, and the default was shown as chosen.
 */
export function blockingAnswers(questions = [], answers = {}) {
  return Object.fromEntries(questions
    .filter(question => question.blocking)
    .map(question => [question.id, questionAnswer(question, answers)])
    .filter(([, value]) => value !== null && value !== undefined && value !== ''))
}

/** Blocking questions still without an answer — or a default to fall back on. */
export function unansweredBlocking(questions = [], answers = {}) {
  return questions.filter(question => question.blocking && !questionAnswer(question, answers))
}

/**
 * A question about the organisation's statutory name (the legal-instrument
 * policy). It leads the plan as a decision card rather than sitting among the
 * other questions, because it changes what every rename may touch.
 */
export function isPolicyQuestion(question) {
  if (!question) return false
  if (question.id === 'legal_contexts') return true
  if (question.policy === 'legal_contexts' || question.policy === 'legal_name') return true
  const values = (question.options ?? []).map(option => option.value)
  return question.kind === 'choice' && LEGAL_CONTEXT_POLICIES.every(value => values.includes(value))
}

export function enabledRules(plan) {
  return (plan?.rules ?? []).filter(rule => rule.enabled)
}

/**
 * Why the run cannot start yet, in priority order; `null` when it can.
 * `reason` is a key under `studio.plan.blocked`. `needsChoice`: the
 * legal-name decision has no answer of the person's own yet (its default is
 * never taken as one), so the run waits for it.
 */
export function startBlocker({ plan, answers = {}, documentCount = 0, busy = false, needsChoice = false }) {
  if (busy) return 'busy'
  if (!plan) return 'no_plan'
  if (!documentCount) return 'no_documents'
  if (enabledRules(plan).length === 0) return 'no_rules'
  if (needsChoice) return 'legal'
  if (unansweredBlocking(plan.questions, answers).length > 0) return 'questions'
  return null
}

/** The person's own answer to a question (theirs now, or saved), never its default. */
export function explicitAnswer(question, answers = {}) {
  if (!question) return null
  const own = answers?.[question.id]
  if (own !== undefined && own !== null && own !== '') return own
  if (question.answer !== undefined && question.answer !== null && question.answer !== '') return question.answer
  return null
}

/** The sentence-level summary of one rule's effect, for the plan's own table of contents. */
export function ruleHeadline(rule) {
  switch (rule?.type) {
    case 'rename_entity':
      return { key: 'rename', params: { find: rule.find ?? '', replace: rule.replace ?? '' } }
    case 'replace_text': {
      const pairs = Array.isArray(rule.pairs) ? rule.pairs : []
      if (pairs.length === 1) return { key: 'replace_one', params: { find: pairs[0].find ?? '', replace: pairs[0].replace ?? '' } }
      return { key: 'replace_many', params: { count: pairs.length } }
    }
    case 'delete_text':
      return { key: rule.scope === 'line' ? 'delete_line' : 'delete_span', params: { find: rule.find ?? '' } }
    case 'replace_logo':
    case 'replace_image':
      return { key: 'logo', params: {} }
    case 'insert_line':
    case 'insert_text':
      return { key: 'insert', params: { text: rule.text ?? '' } }
    case 'bump_version_label':
      return { key: 'version', params: { value: rule.value ?? '' } }
    default:
      return { key: 'unknown', params: { text: rule?.note_he ?? rule?.summary_he ?? rule?.description_he ?? '' } }
  }
}

/**
 * The check before a run is made on the forms in scope, at most three: its
 * words follow how many (one form, two, or three samples). A scope not yet
 * counted is taken as three.
 */
export function previewScope(documentCount) {
  const count = Number(documentCount) > 0 ? Math.min(3, Math.floor(Number(documentCount))) : 3
  return { count, bodyKey: count === 1 ? 'body_one' : count === 2 ? 'body_two' : 'body' }
}
