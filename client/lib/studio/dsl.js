/**
 * The reading of a question, as editable pieces: the Query DSL the API
 * returns with every answer ("הבנו את הבקשה כך:"), broken into chips a
 * person can change, and put back together for `POST /query`, which runs it
 * again without the model.
 *
 *   { all: [{ phrase, morphology }, { not: { phrase } }], any: [],
 *     variants_of: null, filters: { folders: [], language: null, … } }
 */

const DEFAULT_MORPHOLOGY = 'he_prefixes'
const LANGUAGES = ['he', 'ar']

/** A term with its other-language equivalents copied, so an edit never reaches the answer it came from. */
function cloneTerm(term) {
  if (!term || typeof term !== 'object') return term
  const copy = { ...term }
  if (Array.isArray(term.equivalents)) copy.equivalents = term.equivalents.map(equivalent => ({ ...equivalent }))
  return copy
}

function clone(query) {
  const q = {
    all: Array.isArray(query?.all) ? query.all.map(entry => ({ ...cloneTerm(entry), ...(entry?.not ? { not: cloneTerm(entry.not) } : {}) })) : [],
    any: Array.isArray(query?.any) ? query.any.map(cloneTerm) : [],
    variants_of: Array.isArray(query?.variants_of) ? [...query.variants_of] : null,
    filters: { ...(query?.filters && typeof query.filters === 'object' ? query.filters : {}) },
  }
  // One language only (R4): absent means both, as the API reads it
  if (Array.isArray(query?.languages)) q.languages = query.languages.filter(language => LANGUAGES.includes(language))
  return q
}

/** A term's wording in the other language, as the library prints it (`[{ language, phrase, count }]`). */
/** A count the answer gave, or null when it gave none (an edited term waits for the next reading). */
function countOf(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function equivalentsOf(term) {
  return (Array.isArray(term?.equivalents) ? term.equivalents : [])
    .map((equivalent, index) => ({ index, language: LANGUAGES.includes(equivalent?.language) ? equivalent.language : null, phrase: String(equivalent?.phrase ?? '').trim(), count: countOf(equivalent?.count) }))
    .filter(equivalent => equivalent.language && equivalent.phrase)
}

/** The editable pieces of a reading. */
export function readingOf(query) {
  const q = clone(query)
  return {
    conditions: q.all
      .map((entry, index) => {
        const negated = Boolean(entry?.not)
        const source = negated ? entry.not : entry
        if (!source?.phrase) return null
        return { index, phrase: String(source.phrase), negated, morphology: source.morphology ?? DEFAULT_MORPHOLOGY, equivalents: equivalentsOf(source) }
      })
      .filter(Boolean),
    alternatives: q.any.map(entry => entry?.phrase).filter(Boolean).map(String),
    alternativeEquivalents: q.any.flatMap(entry => equivalentsOf(entry).map(equivalent => equivalent.phrase)),
    variants: q.variants_of ?? [],
    folders: Array.isArray(q.filters.folders) ? q.filters.folders.filter(Boolean).map(String) : [],
    language: languageOf(q),
  }
}

/** The one language a reading is narrowed to, or null for both. */
function languageOf(q) {
  if (Array.isArray(q.languages) && q.languages.length === 1) return q.languages[0]
  return typeof q.filters.language === 'string' && LANGUAGES.includes(q.filters.language) ? q.filters.language : null
}

/** Whether a reading has anything a person can edit and run again. */
export function isEditable(query) {
  if (!query || typeof query !== 'object') return false
  return !Array.isArray(query.variants_of) || query.variants_of.length === 0
}

export function updateCondition(query, index, { phrase, negated }) {
  const q = clone(query)
  const entry = q.all[index]
  if (!entry) return q
  const source = entry.not ?? entry
  const text = String(phrase ?? source.phrase).trim() || source.phrase
  // The same words («לא מזכירים» ticked, or applied with no edit): the term keeps all it had,
  // its other-language wording too. New words: that wording was the old words', so it goes.
  const next = samePhrase(text, source.phrase)
    ? { ...source }
    : { phrase: text, morphology: source.morphology ?? DEFAULT_MORPHOLOGY }
  q.all[index] = (negated ?? Boolean(entry.not)) ? { not: next } : next
  return q
}

/**
 * Of the phrases sent for their Arabic (`arabic_for`), those that came back
 * with none: the answer searched them in Hebrew alone. A phrase not found in
 * the reading is not claimed either way.
 */
export function withoutArabic(query, phrases = []) {
  const conditions = readingOf(query ?? {}).conditions
  return phrases.filter((phrase) => {
    const condition = conditions.find(entry => samePhrase(entry.phrase, phrase))
    return Boolean(condition) && !condition.equivalents.some(equivalent => equivalent.language === 'ar')
  })
}

/** The same words, however they are spaced. */
export function samePhrase(a, b) {
  const squash = text => String(text ?? '').replace(/\s+/g, ' ').trim()
  return squash(a) === squash(b)
}

export function removeCondition(query, index) {
  const q = clone(query)
  q.all.splice(index, 1)
  return q
}

/**
 * One condition said once though the reading repeats it (`indices`): the first
 * copy takes the change, the others go, so the count matches what is said.
 */
export function updateConditions(query, indices = [], change = {}) {
  const [first, ...rest] = [...indices].sort((a, b) => a - b)
  if (first === undefined) return clone(query)
  return removeConditions(updateCondition(query, first, change), rest)
}

/** Every copy of a condition, gone. */
export function removeConditions(query, indices = []) {
  const q = clone(query)
  ;[...new Set(indices)].sort((a, b) => b - a).forEach((index) => {
    if (index >= 0 && index < q.all.length) q.all.splice(index, 1)
  })
  return q
}

export function addCondition(query, { phrase, negated = false }) {
  const q = clone(query)
  const text = String(phrase ?? '').trim()
  if (!text) return q
  const entry = { phrase: text, morphology: DEFAULT_MORPHOLOGY }
  q.all.push(negated ? { not: entry } : entry)
  return q
}

/** One folder, or every folder (`null`). */
export function setFolder(query, folder) {
  const q = clone(query)
  q.filters.folders = folder ? [folder] : []
  return q
}

/** `he`, `ar`, or both (`null`): «רק בעברית», «רק בערבית». */
export function setLanguage(query, language) {
  const q = clone(query)
  delete q.filters.language
  if (LANGUAGES.includes(language)) q.languages = [language]
  else delete q.languages
  return q
}

function termAt(q, index) {
  const entry = q.all[index]
  return entry ? (entry.not ?? entry) : null
}

/**
 * A term's other-language wording changed (`indices`: every copy of the
 * term), asked again by code; the API counts it afresh, so its old count goes.
 */
export function updateEquivalent(query, indices = [], equivalentIndex = 0, phrase = '') {
  const q = clone(query)
  const text = String(phrase ?? '').trim()
  if (!text) return q
  for (const index of indices) {
    const term = termAt(q, index)
    const equivalent = term?.equivalents?.[equivalentIndex]
    if (!equivalent) continue
    term.equivalents[equivalentIndex] = { language: equivalent.language, phrase: text }
  }
  return q
}

/** A term asked in its own language only: its other-language wording dropped. */
export function removeEquivalent(query, indices = [], equivalentIndex = 0) {
  const q = clone(query)
  for (const index of indices) {
    const term = termAt(q, index)
    if (!Array.isArray(term?.equivalents)) continue
    term.equivalents.splice(equivalentIndex, 1)
    if (!term.equivalents.length) delete term.equivalents
  }
  return q
}

/** A plain search for one phrase, for when the model cannot be reached. */
export function literalQuery(phrase) {
  return { all: [{ phrase: String(phrase ?? '').trim(), morphology: DEFAULT_MORPHOLOGY }], any: [], variants_of: null, filters: {} }
}

/** A phrase to start a literal search from: whatever the request quoted. */
export function quotedPhrase(text) {
  const source = String(text ?? '')
  // Pairs of the same mark first, so a gershayim inside a quote ("אני הח״מ") stays in it.
  const patterns = [/"([^"]{2,})"/, /“([^”]{2,})”/, /״([^״]{2,})״/, /'([^']{2,})'/]
  for (const pattern of patterns) {
    const match = source.match(pattern)
    if (match) return match[1].trim()
  }
  return ''
}
