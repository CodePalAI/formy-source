// The template search behind the /templates gallery, the template gallery on
// /templates/my-templates and the dashboard's template suggestions.
//
// Hebrew does not survive a plain fuzzy match. Fuse scores the whole query as
// one approximate pattern, so word order, a one-letter prefix (ל, ב, ה...),
// an extra word or a plural breaks it, while short words fuzzily hit unrelated
// ones (כושר in הכשרה). This matches per word instead: every meaningful word of
// the query has to start a word of the template, give or take a Hebrew prefix
// on either side, and a small synonym map ties together the names people use
// for the same thing. Fuse stays as the last resort, for typos.

import Fuse from 'fuse.js'

// Fields in ranking order: name > short description > slug, type and industry
// names > description.
const FIELD_COUNT = 4
const NAME_FIELD = 0
const DESCRIPTION_FIELD = 3
const FIELD_WEIGHTS = Object.freeze([10, 5, 3, 1.5])
// Added when the whole query (less leading and trailing generic words) appears
// in the name, short description or slug/type/industry names as written.
const PHRASE_BONUS = Object.freeze([8, 4, 2])
// Added in proportion to how much of the name the query covers, so הצעת מחיר
// ranks the template called just that above one that also mentions it.
const NAME_COVERAGE_BONUS = 12
// A query of three or more meaningful words also lists the templates that miss
// one of them, at this share of their score: יומן עבודה ממוחשב still finds the
// work log, which never says ממוחשב.
const NEAR_MATCH_MIN_UNITS = 3
const NEAR_MATCH_FACTOR = 0.6
// Such a query, as written, in a template's own description (less its links
// to other templates, which name those) adds this for each meaningful word, so
// the page that is about the phrase outranks near matches with the words in
// their names: אישור עזיבת עבודה finds the termination letter, not a work log.
const DESCRIPTION_PHRASE_BONUS = 8

// How well a template word matched. A word that only matches once a prefix is
// taken off either side, or a synonym, ranks below the word as typed.
const QUALITY = Object.freeze({
  exact: 1,
  exactStripped: 0.95,
  prefix: 0.85,
  prefixStripped: 0.8,
})
const VARIANT_FACTOR = Object.freeze({
  token: 1,
  unprefixed: 0.8,
  stem: 0.75,
  unprefixedStem: 0.6,
})
const CONCEPT_FACTOR = Object.freeze({
  literal: 1,
  part: 0.8,
  synonym: 0.6,
})

// The previous gallery search, kept as the fallback for queries no template
// word matches (mostly typos).
const FUZZY_OPTIONS = Object.freeze({
  keys: ['name', 'slug', 'description', 'short_description'],
  threshold: 0.3,
  ignoreLocation: true,
  includeScore: false,
})

export const TEMPLATE_SEARCH_MODES = Object.freeze({
  // No query: every template, in the order given.
  BROWSE: 'browse',
  // Some template has every meaningful word of the query (with three or more
  // words, templates missing one follow at NEAR_MATCH_FACTOR).
  MATCH: 'match',
  // No template matched every word; these match the most (at least half).
  PARTIAL: 'partial',
  // No word matched; Fuse's approximate matches.
  FUZZY: 'fuzzy',
  NONE: 'none',
})

// Words a query may carry that say nothing about which template is wanted.
// They never have to match; a query of nothing else still searches for them.
const GENERIC_WORDS = [
  'טופס', 'טפסים', 'טופסי', 'טפסי', 'תבנית', 'תבניות', 'תבניתי', 'מסמכי',
  'של', 'את', 'עם', 'עבור', 'על', 'או', 'גם', 'כל', 'זה', 'זו', 'אל', 'לי', 'שלי', 'שלנו', 'שלכם',
  'דוגמה', 'דוגמא', 'דוגמאות', 'דוגמת', 'הורדה', 'להורדה', 'חינם', 'מוכן', 'מוכנה', 'מוכנים', 'מוכנות',
  'אונליין', 'דיגיטלי', 'דיגיטלית', 'מקוון', 'מקוונת', 'וורד',
  'form', 'forms', 'template', 'templates', 'online', 'free', 'pdf', 'word',
  'the', 'a', 'an', 'for', 'of', 'to', 'and', 'in', 'with', 'my', 'your',
]

// Names people use for the same thing, matched as whole words. A phrase is
// one entry: מכון alone also means a beauty salon or a vehicle testing
// station, so only מכון כושר stands for a gym. Add a group only after checking
// against the catalog that it finds templates and adds no noise.
export const TEMPLATE_SEARCH_SYNONYMS = Object.freeze([
  Object.freeze(['כושר', 'חדר כושר', 'מכון כושר', 'מועדון כושר', "ג'ים", 'ג׳ים', 'גים', 'gym', 'פיטנס', 'fitness']),
  Object.freeze(['חוזה', 'הסכם']),
])

// One-letter Hebrew prefixes and the common two-letter combinations. ל and ב
// take in the article (לבית, not להבית), so a word that starts with לה or בה
// starts that way itself (להבין, בהמשך), as one that starts with מש almost
// always does (משלוח, משימה, משפחה).
const HEBREW_PREFIXES = ['וה', 'וב', 'ול', 'ומ', 'וש', 'שה', 'שב', 'של', 'מה', 'כש', 'ו', 'ה', 'ב', 'כ', 'ל', 'מ', 'ש']
// After two letters that could be a prefix, the next one is often the word's
// own: ומועד is ו and מועד, not ומ and ועד. So a two-letter prefix leaves at
// least this many letters, unless it ends in the article (מהבית is מה and
// בית).
const TWO_LETTER_PREFIX_REST = 4
// Light endings a query word loses to find its stem (final letters already
// mapped: ים is written ימ), and the endings a template word may then have. A
// feminine ending only gives way to another feminine one: ביקורות finds
// ביקורת but not ביקור, and שכירות does not find שכיר.
const ANY_ENDING = new Set(['', 'ה', 'ת', 'י', 'ימ', 'ות', 'ית', 'יות'])
const FEMININE_ENDING = new Set(['ה', 'ת', 'ות', 'ית', 'יות'])
// A synonym is found as written or in its masculine plural and construct
// forms: הסכם finds הסכמים but not הסכמה (consent).
const TERM_ENDING = new Set(['', 'י', 'ימ'])
const HEBREW_SUFFIXES = [['ימ', ANY_ENDING], ['ות', FEMININE_ENDING], ['י', ANY_ENDING], ['ה', FEMININE_ENDING], ['ת', FEMININE_ENDING]]

const HEBREW_WORD = /^[\u05d0-\u05ea]+$/
const HTML_TAG = /<[^>]*>/g
// A link to another template, by that template's name: its words describe the
// other template, not this one.
const TEMPLATE_LINK = /<a\b[^>]*\bhref=["'](?:https?:\/\/(?:www\.)?formy\.co\.il)?\/templates\/(?!types\/|industries\/|my-templates\b)[^"'/?#]+[^"']*["'][^>]*>[\s\S]*?<\/a>/gi
const HTML_ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi
const ENTITY_TEXT = { quot: '"', apos: "'", amp: '&', '#34': '"', '#39': "'" }
// Maqaf, paseq, sof pasuq and nun hafukha separate words; the rest of the
// Hebrew points (niqqud, cantillation) and Latin accents are dropped.
const WORD_SEPARATING_MARKS = /[\u05be\u05c0\u05c3\u05c6]/g
const COMBINING_MARKS = /[\u0300-\u036f\u0591-\u05c7]/g
// Apostrophe and geresh look-alikes, and quote and gershayim look-alikes.
const APOSTROPHES = /['\u05f3\u2018\u2019\u201b`\u00b4\u02b9\u02bc\u2032]/g
const QUOTES = /["\u05f4\u201c\u201d\u201e\u201f\u2033]/g
const MARK_INSIDE_WORD = /(\p{L})['"]+(?=\p{L})/gu
const FINAL_LETTERS = /[ךםןףץ]/g
const FINAL_AT_END = /[ךםןףץ]$/
const FINALABLE_AT_END = /[\u05d0-\u05ea][כמנפצ]$/
const FINAL_TO_REGULAR = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' }
const WORD = /[\p{L}\p{N}]+/gu

/**
 * Text as the search compares it: no HTML, niqqud, cantillation or accents,
 * lower case, final Hebrew letters written as regular ones (so a stem matches
 * its plural and construct forms), and punctuation turned into spaces. Every
 * apostrophe and geresh is read as `'`, every quote and gershayim as `"`, and
 * inside a word both are dropped: ג'ים, ג׳ים and גים are one word, as are דו"ח
 * and דוח.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeSearchText(value) {
  return tokenizeSearchText(value).join(' ')
}

/** @param {unknown} value @returns {string[]} */
export function tokenizeSearchText(value) {
  return typedWords(value).map(regularLetters)
}

// The words of a text as typed: normalized, but with final letters still
// final.
function typedWords(value) {
  return String(value ?? '')
    .replace(HTML_TAG, ' ')
    .replace(HTML_ENTITY, (_, entity) => ENTITY_TEXT[entity.toLowerCase()] ?? ' ')
    .replace(WORD_SEPARATING_MARKS, ' ')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(QUOTES, '"')
    .replace(MARK_INSIDE_WORD, '$1')
    .match(WORD) ?? []
}

const regularLetters = word => word.replace(FINAL_LETTERS, letter => FINAL_TO_REGULAR[letter])

const isHebrew = word => HEBREW_WORD.test(word)

// The word with one prefix taken off, keeping at least `minLength` letters
// (TWO_LETTER_PREFIX_REST after most two-letter prefixes).
function unprefixed(word, minLength) {
  if (!isHebrew(word)) return []
  const forms = []
  for (const prefix of HEBREW_PREFIXES) {
    const rest = prefix.length > 1 && !prefix.endsWith('ה') ? Math.max(minLength, TWO_LETTER_PREFIX_REST) : minLength
    if (word.length - prefix.length >= rest && word.startsWith(prefix)) {
      forms.push(word.slice(prefix.length))
    }
  }
  return forms
}

function stems(word) {
  if (!isHebrew(word) || word.length < 4) return []
  return HEBREW_SUFFIXES
    .filter(([suffix]) => word.length - suffix.length >= 3 && word.endsWith(suffix))
    .map(([suffix, endings]) => ({ value: word.slice(0, -suffix.length), endings }))
}

const GENERIC = new Set(GENERIC_WORDS.map(normalizeSearchText))

function isGeneric(token) {
  return token.length < 2
    || GENERIC.has(token)
    || unprefixed(token, 2).some(form => GENERIC.has(form))
}

function hasWord(index, value) {
  return index.formKeys[lowerBound(index.formKeys, value)] === value
}

// How a query word finds template words. A word still being typed finds every
// word it starts. Otherwise a word of two letters or fewer finds only itself,
// and a word typed to its end finds itself and its masculine plural and
// construct forms (מכון: מכוני, מכונים, not מכונית). Any other word some
// template has is read as complete (תור finds תורים, not תורם), and one no
// template has as still being typed (הצהר finds הצהרה).
function wordMatching(index, value, ending, stripped) {
  if (ending === 'partial') return { mode: 'prefix', endings: ANY_ENDING }
  if (value.length <= 2) return { mode: 'exact', endings: ANY_ENDING }
  if (!isHebrew(value)) return { mode: 'prefix', endings: ANY_ENDING }
  if (ending === 'complete') return { mode: 'stem', endings: TERM_ENDING }
  if ((stripped && value.length === 3) || hasWord(index, value)) return { mode: 'stem', endings: ANY_ENDING }
  return { mode: 'prefix', endings: ANY_ENDING }
}

// Ways a query word may appear in a template: as typed, without its own
// prefix (לחדר finds חדר), and as a stem (מכוני finds מכון). A word some
// template has as typed loses a prefix only where that leaves another such
// word: לחדר still finds חדר, but משלוח does not look for שלוח (לשלוח).
function tokenVariants(index, { token, ending }) {
  const variants = [{ value: token, ...wordMatching(index, token, ending, false), factor: VARIANT_FACTOR.token }]
  const seen = new Set([token])
  const add = (value, mode, factor, endings = ANY_ENDING) => {
    if (seen.has(value)) return
    seen.add(value)
    variants.push({ value, mode, factor, endings })
  }
  const typedIsWord = index.wordIds.has(token)
  const bare = unprefixed(token, 3).filter(value => !typedIsWord || index.wordIds.has(value))
  for (const value of bare) {
    const { mode, endings } = wordMatching(index, value, ending, true)
    add(value, mode, VARIANT_FACTOR.unprefixed, endings)
  }
  for (const stem of stems(token)) add(stem.value, 'stem', VARIANT_FACTOR.stem, stem.endings)
  for (const value of bare) {
    for (const stem of stems(value)) {
      if (stem.value.length >= 4) add(stem.value, 'stem', VARIANT_FACTOR.unprefixedStem, stem.endings)
    }
  }
  return variants
}

// The forms of a query word that may be a synonym: למכוני כושר is מכון כושר
// and לחדרי כושר is חדר כושר, while הסכמה is not הסכם.
function termForms(token) {
  const forms = [token, ...unprefixed(token, 2)]
  return new Set([...forms, ...forms.flatMap(value => stems(value)
    .filter(stem => stem.endings.has(''))
    .map(stem => stem.value))])
}

const CONCEPTS = TEMPLATE_SEARCH_SYNONYMS.map(group => [
  ...new Set(group.map(normalizeSearchText).filter(Boolean)),
].map(term => term.split(' ')))

// Longest synonym phrase first, so חדר כושר is read as one term, not as חדר
// and the synonym כושר.
const CONCEPT_TERMS = CONCEPTS
  .flatMap((terms, concept) => terms.map(words => ({ concept, words })))
  .sort((a, b) => b.words.length - a.words.length)

// Whether a query word was typed to its end. A final letter (מכון) ends a
// word; the same letter in its regular form (מכונ) means the word is still
// being typed. Any other last letter does not tell.
function wordEnding(typed) {
  if (FINAL_AT_END.test(typed)) return 'complete'
  if (FINALABLE_AT_END.test(typed)) return 'partial'
  return 'unknown'
}

function parseQuery(query) {
  const typed = typedWords(query)
  const tokens = typed.map(regularLetters)
  const variantValues = tokens.map(termForms)
  // The last word, while too short to stand for a word of its own, is the
  // start of one still being typed: ח and חו find חוזה. A final letter ends
  // it (גן), and a generic word stays generic (של).
  const lastIndex = tokens.length - 1
  const lastTyping = lastIndex >= 0 && tokens[lastIndex].length <= 2
    && wordEnding(typed[lastIndex]) !== 'complete' && !GENERIC.has(tokens[lastIndex])
  const generic = position => !(lastTyping && position === lastIndex) && isGeneric(tokens[position])
  const units = []
  for (let index = 0; index < tokens.length;) {
    const term = CONCEPT_TERMS.find(({ words }) => words.every((word, offset) => variantValues[index + offset]?.has(word)))
    if (term) {
      units.push({ type: 'concept', concept: term.concept, literal: term.words })
      index += term.words.length
      continue
    }
    const typing = lastTyping && index === lastIndex
    units.push({
      type: 'token',
      token: tokens[index],
      ending: typing ? 'partial' : wordEnding(typed[index]),
      typing,
      generic: generic(index),
    })
    index += 1
  }
  const meaningful = units.filter(unit => !unit.generic)
  const required = meaningful.length ? meaningful : units.filter(unit => unit.token?.length > 1)

  // The phrase the bonus looks for: the query without leading and trailing
  // generic words (טופס הצהרת בריאות looks for הצהרת בריאות).
  let first = 0
  let last = lastIndex
  while (first <= last && generic(first)) first += 1
  while (last >= first && generic(last)) last -= 1
  const phrase = tokens.slice(first, last + 1)

  return { tokens, units: required, phrase: phrase.length >= 2 ? phrase : [] }
}

function fieldTexts(template, types, industries) {
  const names = (slugs, map) => (Array.isArray(slugs) ? slugs : [])
    .map(slug => map?.get?.(slug)?.name)
    .filter(Boolean)
  return [
    template?.name,
    template?.short_description,
    [template?.slug, ...names(template?.types, types), ...names(template?.industries, industries)].filter(Boolean).join(' '),
    template?.description,
  ]
}

function lowerBound(keys, value) {
  let low = 0
  let high = keys.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (keys[middle] < value) low = middle + 1
    else high = middle
  }
  return low
}

/**
 * Indexes templates for searchTemplateIndex(). Build it once per templates
 * array (a computed), not per query.
 *
 * Each template is matched on its name, short description, slug with its type
 * and industry names, and `description` when the template carries one.
 *
 * @param {Array<object>} templates in the order ties keep
 * @param {{ types?: Map<string, { name?: string }>, industries?: Map<string, { name?: string }> }} [meta]
 */
export function buildTemplateSearchIndex(templates, { types, industries } = {}) {
  const list = Array.isArray(templates) ? templates.filter(Boolean) : []
  const wordIds = new Map()
  const words = []
  const postings = []

  const typedIds = new Map()
  const wordId = (typed) => {
    let id = typedIds.get(typed)
    if (id !== undefined) return id
    const word = regularLetters(typed)
    id = wordIds.get(word)
    if (id === undefined) {
      id = words.length
      wordIds.set(word, id)
      words.push(word)
      postings.push([])
    }
    typedIds.set(typed, id)
    return id
  }

  const sequences = list.map((template, doc) => fieldTexts(template, types, industries).map((text, field) => {
    const sequence = Int32Array.from(typedWords(text), wordId)
    for (const id of new Set(sequence)) postings[id].push(doc * FIELD_COUNT + field)
    return sequence
  }))
  // The description less its links to other templates, where the phrase bonus
  // looks: a link names the template it leads to.
  const ownDescriptions = list.map((template, doc) => {
    const description = template?.description
    const own = typeof description === 'string' ? description.replace(TEMPLATE_LINK, ' ') : description
    return own === description ? sequences[doc][DESCRIPTION_FIELD] : Int32Array.from(typedWords(own), wordId)
  })

  // Every word, and every word less one Hebrew prefix, sorted so that the
  // words a query word starts are one contiguous range. A form lists the
  // words it stands for; a negative entry is a word less its prefix.
  const forms = new Map()
  const addForm = (form, entry) => {
    const entries = forms.get(form)
    if (entries) entries.push(entry)
    else forms.set(form, [entry])
  }
  words.forEach((word, id) => {
    addForm(word, id)
    for (const form of unprefixed(word, 2)) addForm(form, -id - 1)
  })

  return {
    templates: list,
    sequences,
    ownDescriptions,
    words,
    wordIds,
    postings,
    forms,
    formKeys: [...forms.keys()].sort(),
    // The words of each name that say what the template is (not תבנית, טופס).
    nameWords: sequences.map(fields => [...new Set(fields[NAME_FIELD])].filter(id => !isGeneric(words[id]))),
    fuse: null,
  }
}

// Template words a query value matches, with the match quality: `exact` finds
// the word itself, `prefix` the words it starts and `stem` the word with one
// of `endings`.
function matchWords(index, value, mode, factor, into = new Map(), endings = ANY_ENDING) {
  const { formKeys } = index
  for (let position = lowerBound(formKeys, value); position < formKeys.length; position += 1) {
    const form = formKeys[position]
    if (!form.startsWith(value)) break
    let exact
    if (mode === 'stem' ? endings.has(form.slice(value.length)) : form.length === value.length) exact = true
    else if (mode === 'prefix') exact = false
    else continue
    for (const entry of index.forms.get(form)) {
      const stripped = entry < 0
      const id = stripped ? -entry - 1 : entry
      const quality = factor * (exact
        ? (stripped ? QUALITY.exactStripped : QUALITY.exact)
        : (stripped ? QUALITY.prefixStripped : QUALITY.prefix))
      if (quality > (into.get(id) ?? 0)) into.set(id, quality)
    }
  }
  return into
}

function spreadWordMatches(index, matches, best, words) {
  for (const [id, quality] of matches) {
    words.add(id)
    for (const slot of index.postings[id]) {
      if (quality > best[slot]) best[slot] = quality
    }
  }
}

// How well a unit of the query matches each field of each template (`best`,
// indexed `doc * FIELD_COUNT + field`), and the template words it matched.
function unitMatches(index, unit) {
  const best = new Float32Array(index.templates.length * FIELD_COUNT)
  const words = new Set()
  if (unit.type === 'token') {
    const matches = new Map()
    for (const variant of tokenVariants(index, unit)) {
      matchWords(index, variant.value, variant.mode, variant.factor, matches, variant.endings)
    }
    spreadWordMatches(index, matches, best, words)
    return { best, words }
  }

  const literal = unit.literal.join(' ')
  for (const termWords of CONCEPTS[unit.concept]) {
    const term = termWords.join(' ')
    const factor = term === literal
      ? CONCEPT_FACTOR.literal
      : termWords.every(word => unit.literal.includes(word)) ? CONCEPT_FACTOR.part : CONCEPT_FACTOR.synonym
    const wordMatches = termWords.map(word => matchWords(index, word, 'stem', factor, new Map(), TERM_ENDING))
    if (wordMatches.length === 1) spreadWordMatches(index, wordMatches[0], best, words)
    else matchPhrase(index, wordMatches, best, words)
  }
  return { best, words }
}

// A synonym phrase: consecutive template words, each matching its term word.
function matchPhrase(index, wordMatches, best, words) {
  const [head, ...rest] = wordMatches
  const candidates = new Set()
  for (const id of rest.at(-1).keys()) {
    for (const slot of index.postings[id]) candidates.add(slot)
  }
  for (const slot of candidates) {
    const sequence = index.sequences[Math.floor(slot / FIELD_COUNT)][slot % FIELD_COUNT]
    for (let start = 0; start + wordMatches.length <= sequence.length; start += 1) {
      let quality = head.get(sequence[start])
      for (let offset = 0; quality && offset < rest.length; offset += 1) {
        quality = Math.min(quality, rest[offset].get(sequence[start + offset + 1]) ?? 0)
      }
      if (!quality) continue
      for (let offset = 0; offset < wordMatches.length; offset += 1) words.add(sequence[start + offset])
      if (quality > best[slot]) best[slot] = quality
    }
  }
}

// Whether the query phrase appears in a field: the first word may carry a
// prefix the query word does not, and the last may be partly typed.
function phraseMatcher(index, phrase) {
  if (!phrase.length) return null
  const firstWords = new Set()
  for (const value of [phrase[0], ...unprefixed(phrase[0], 3)]) {
    for (const id of matchWords(index, value, 'exact', 1).keys()) firstWords.add(id)
  }
  const middleWords = phrase.slice(1, -1).map(word => index.wordIds.get(word) ?? -1)
  const lastWord = phrase.at(-1)
  return (sequence) => {
    for (let start = 0; start + phrase.length <= sequence.length; start += 1) {
      if (!firstWords.has(sequence[start])) continue
      if (!middleWords.every((id, offset) => sequence[start + offset + 1] === id)) continue
      if (index.words[sequence[start + phrase.length - 1]].startsWith(lastWord)) return true
    }
    return false
  }
}

function fuzzySearch(index, query, include) {
  index.fuse ||= new Fuse(index.templates, FUZZY_OPTIONS)
  return index.fuse.search(query)
    .map(result => result.item)
    .filter(include)
}

/**
 * Searches an index from buildTemplateSearchIndex().
 *
 * Every meaningful word of the query (generic ones such as טופס or תבנית are
 * optional) has to match a word of the template, best matches first. If no
 * template matches them all, the templates that match the most of them, at
 * least half, are returned as `partial`; if none match even that, Fuse's
 * approximate matches, as `fuzzy`.
 *
 * @param {ReturnType<typeof buildTemplateSearchIndex>} index
 * @param {string} query
 * @param {{ filter?: (template: object) => boolean, fuzzy?: boolean }} [options]
 *   `filter` limits the search to the templates it accepts.
 * @returns {{ mode: string, results: Array<object> }}
 */
export function searchTemplateIndex(index, query, { filter, fuzzy = true } = {}) {
  const include = typeof filter === 'function' ? filter : () => true
  const parsed = parseQuery(query)
  if (!parsed.tokens.length) {
    return { mode: TEMPLATE_SEARCH_MODES.BROWSE, results: index.templates.filter(include) }
  }

  const units = parsed.units.map(unit => unitMatches(index, unit))
  const matchedWords = new Set(units.flatMap(unit => [...unit.words]))
  const matchesPhrase = phraseMatcher(index, parsed.phrase)
  // A word still being typed does not make the query long enough for near
  // matches or the description bonus: אישור עזיבת ע still needs all three.
  const settled = parsed.units.filter(unit => !unit.typing).length
  const descriptionBonus = settled >= NEAR_MATCH_MIN_UNITS ? DESCRIPTION_PHRASE_BONUS * units.length : 0
  const scored = []
  index.templates.forEach((template, doc) => {
    if (!include(template)) return
    let matched = 0
    let score = 0
    for (const { best } of units) {
      let unitScore = 0
      for (let field = 0; field < FIELD_COUNT; field += 1) {
        unitScore += FIELD_WEIGHTS[field] * best[doc * FIELD_COUNT + field]
      }
      if (unitScore > 0) matched += 1
      score += unitScore
    }
    if (!matched) return
    if (matchesPhrase) {
      for (let field = 0; field < DESCRIPTION_FIELD; field += 1) {
        if (matchesPhrase(index.sequences[doc][field])) score += PHRASE_BONUS[field]
      }
      if (descriptionBonus && matchesPhrase(index.ownDescriptions[doc])) score += descriptionBonus
    }
    const nameWords = index.nameWords[doc]
    if (nameWords.length) {
      score += NAME_COVERAGE_BONUS * nameWords.filter(id => matchedWords.has(id)).length / nameWords.length
    }
    scored.push({ template, doc, matched, score })
  })

  const byScore = (a, b) => b.score - a.score || a.doc - b.doc
  const count = units.length
  if (scored.some(entry => entry.matched === count)) {
    const near = settled >= NEAR_MATCH_MIN_UNITS ? count - 1 : count
    const results = scored
      .filter(entry => entry.matched >= near)
      .map(entry => (entry.matched === count ? entry : { ...entry, score: entry.score * NEAR_MATCH_FACTOR }))
      .sort(byScore)
    return { mode: TEMPLATE_SEARCH_MODES.MATCH, results: results.map(entry => entry.template) }
  }

  const most = scored.reduce((max, entry) => Math.max(max, entry.matched), 0)
  if (count > 1 && most * 2 >= count) {
    return {
      mode: TEMPLATE_SEARCH_MODES.PARTIAL,
      results: scored.filter(entry => entry.matched === most).sort(byScore).map(entry => entry.template),
    }
  }

  const approximate = fuzzy ? fuzzySearch(index, String(query).trim(), include) : []
  return approximate.length
    ? { mode: TEMPLATE_SEARCH_MODES.FUZZY, results: approximate }
    : { mode: TEMPLATE_SEARCH_MODES.NONE, results: [] }
}
