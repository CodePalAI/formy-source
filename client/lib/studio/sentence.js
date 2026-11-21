/**
 * A question's reading, said once, as one sentence a person can change: the
 * count first, then the phrases it looked for, each a token ("251 טפסים
 * מזכירים «שם ישן» ולא «שם חדש»"), and a folder or a language
 * only when one is set. A condition the API repeats is said once; changing or
 * removing it changes every copy, so what is counted is what is said.
 */
import { readingOf } from '~/lib/studio/dsl'

function squash(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

/** The tokens of a reading, positive phrases first, as the sentence reads. */
export function sentenceOf(query) {
  const reading = readingOf(query)
  const byKey = new Map()
  const tokens = []
  for (const condition of reading.conditions) {
    const key = `${condition.negated ? 'not' : 'has'}:${squash(condition.phrase)}`
    const known = byKey.get(key)
    if (known) {
      known.indices.push(condition.index)
      continue
    }
    // The term's wording in the other language, said beside it and changed like it
    const token = { key, phrase: squash(condition.phrase), negated: condition.negated, indices: [condition.index], equivalents: condition.equivalents ?? [] }
    byKey.set(key, token)
    tokens.push(token)
  }
  const alternatives = [...new Set(reading.alternatives.map(squash).filter(Boolean))]
  return {
    has: tokens.filter(token => !token.negated),
    not: tokens.filter(token => token.negated),
    alternatives,
    alternativeEquivalents: [...new Set((reading.alternativeEquivalents ?? []).map(squash).filter(Boolean))],
    folder: reading.folders[0] ?? null,
    language: reading.language,
    /** How many phrases a person can take away (the last one stays). */
    removable: tokens.length > 1,
  }
}

/**
 * What the request bar offers once a question was asked: the latest requests,
 * this conversation's first (they open at once), then earlier conversations
 * by their first request, each named once.
 */
export function recentRequests(turns = [], conversations = [], limit = 5) {
  const seen = new Set()
  const items = []
  for (const turn of [...turns].reverse()) {
    const text = squash(turn?.text)
    if (!text || seen.has(text)) continue
    seen.add(text)
    items.push({ key: `turn:${turn.id}`, text, count: turn.phase === 'answered' ? (turn.message?.count ?? null) : null, turnId: turn.id, conversationId: null })
  }
  for (const conversation of conversations) {
    const text = squash(conversation?.title)
    if (!text || seen.has(text)) continue
    seen.add(text)
    items.push({ key: `conversation:${conversation.id}`, text, count: null, turnId: null, conversationId: conversation.id })
  }
  return items.slice(0, limit)
}

/**
 * A saved question named by what sets it apart, for a narrow list: its
 * phrases and folder ("«בפקס» · תיקייה"), the words every question shares
 * ("מזכירים", "בתיקיית") left out. The full name stays the title and the
 * spoken name.
 */
export function shortQuestionName(label) {
  const full = squash(label)
  const short = full
    .replace(/^טפסים\s+ש/, '')
    .replace(/^לא\s+מזכירים\s+/, 'בלי ')
    .replace(/^ש?מזכירים\s+/, '')
    .replace(/·\s*בתיקי(?:ית|יה)\s+/g, '· ')
  return short || full
}

/**
 * The saved questions an approval or an undo moved: only those whose count
 * changed, at most `limit`, in the list's order, each named by what sets it
 * apart ("«שם ישן»") with its count before and after.
 */
export function questionShifts(before = [], after = [], limit = 2) {
  const counted = check => check && !check.isDefault && Number.isFinite(check.count)
  const was = new Map(before.filter(counted).map(check => [check.id, check.count]))
  return after
    .filter(check => counted(check) && was.has(check.id) && was.get(check.id) !== check.count)
    .slice(0, limit)
    .map(check => ({ id: check.id, name: shortQuestionName(check.label), label: check.label, before: was.get(check.id), after: check.count }))
}
