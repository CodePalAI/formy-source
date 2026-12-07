/**
 * Matching what a respondent types in a dropdown's search box against its
 * options (`VSelect`).
 *
 * Typing a few letters and pressing Enter has to pick the option the list
 * shows on top, and must not add the typed fragment as a new answer when an
 * option already says the same thing. The list order, the default highlight
 * and the "is this already an option?" check all read this module, so they
 * cannot disagree about what a match is.
 *
 * The normalised form is only ever compared, never shown or stored.
 */

// Hebrew points and cantillation marks: combining marks only. Maqaf (U+05BE),
// paseq (U+05C0), sof pasuq (U+05C3) and nun hafukha (U+05C6) are punctuation
// and fall outside these ranges.
const HEBREW_MARKS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g
// Straight and typographic quotes, geresh and gershayim: `תשפ"ז`, `תשפ״ז`
// and `תשפז` are one answer.
const QUOTE_MARKS = /["'`\u05F3\u05F4\u201C\u201D\u201E\u2018\u2019\u201A]/g
// Hyphen, the Unicode hyphens and dashes, and maqaf separate words.
const DASHES = /[-\u2010-\u2015\u05BE]/g
// Zero-width and bidi controls arrive invisibly with pasted text.
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u

/** Lower is better. */
export const MATCH_TIER = Object.freeze({
  EXACT_RAW: 0,
  EXACT: 1,
  PREFIX: 2,
  WORD_PREFIX: 3,
  CONTAINS: 4,
  FUZZY: 5,
})

/**
 * The form two labels are compared in. Every other symbol is kept, so `A+`
 * and `A-` stay different answers.
 */
export function normalizeOptionText(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .normalize('NFC')
    .replace(HEBREW_MARKS, '')
    .replace(INVISIBLE, '')
    .replace(QUOTE_MARKS, '')
    .replace(DASHES, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** The text as written, ignoring only case and surrounding space. */
export function foldOptionText(value) {
  if (value === null || value === undefined) return ''
  return String(value).normalize('NFC').trim().toLowerCase()
}

/** Typed text as it is searched for or created: trimmed, inner runs of whitespace collapsed. */
export function cleanOptionText(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/\s+/g, ' ').trim()
}

export function isTextMatchTier(tier) {
  return tier < MATCH_TIER.FUZZY
}

export function prepareOptionQuery(term) {
  return { raw: foldOptionText(term), normalized: normalizeOptionText(term) }
}

function keyPath(key) {
  if (typeof key === 'string') return key.split('.')
  if (Array.isArray(key)) return key
  if (key && typeof key === 'object') return keyPath(key.name)
  return []
}

function collectLabels(value, labels) {
  if (typeof value === 'string' || typeof value === 'number') {
    labels.push(String(value))
  } else if (Array.isArray(value)) {
    value.forEach(entry => collectLabels(entry, labels))
  }
}

function optionLabels(item, keys) {
  const labels = []
  if (item === null || typeof item !== 'object') {
    collectLabels(item, labels)
    return labels
  }
  for (const key of keys) {
    let value = item
    for (const part of keyPath(key)) {
      if (value === null || value === undefined) break
      value = value[part]
    }
    collectLabels(value, labels)
  }
  return labels
}

/**
 * Precomputed comparison forms for every option, built once per option list
 * rather than per keystroke: a list can run to thousands of options.
 */
export function buildOptionSearchIndex(items, keys = ['name']) {
  const list = Array.isArray(items) ? items : []
  const searchKeys = Array.isArray(keys) && keys.length ? keys : ['name']
  const entries = new Array(list.length)
  const exactRaw = new Map()
  const exactNormalized = new Map()

  for (let index = 0; index < list.length; index++) {
    const labels = optionLabels(list[index], searchKeys)
    const raw = labels.map(foldOptionText)
    const normalized = labels.map(normalizeOptionText)
    entries[index] = { raw, normalized }
    for (const label of raw) {
      if (label && !exactRaw.has(label)) exactRaw.set(label, index)
    }
    for (const label of normalized) {
      if (label && !exactNormalized.has(label)) exactNormalized.set(label, index)
    }
  }

  return { entries, exactRaw, exactNormalized }
}

/**
 * The option that already says what was typed, or -1. An option written
 * exactly as typed wins over one that only matches once normalised.
 */
export function findExactOptionIndex(index, term) {
  if (!index) return -1
  const query = prepareOptionQuery(term)
  if (query.raw && index.exactRaw.has(query.raw)) return index.exactRaw.get(query.raw)
  if (query.normalized && index.exactNormalized.has(query.normalized)) {
    return index.exactNormalized.get(query.normalized)
  }
  return -1
}

function labelTier(label, term) {
  if (!label) return MATCH_TIER.FUZZY
  if (label === term) return MATCH_TIER.EXACT
  if (label.startsWith(term)) return MATCH_TIER.PREFIX

  let at = label.indexOf(term, 1)
  if (at < 0) return MATCH_TIER.FUZZY
  while (at >= 0) {
    if (!WORD_CHARACTER.test(label[at - 1])) return MATCH_TIER.WORD_PREFIX
    at = label.indexOf(term, at + 1)
  }
  return MATCH_TIER.CONTAINS
}

/** How well one indexed option matches a query from `prepareOptionQuery`. */
export function optionMatchTier(entry, query) {
  if (!entry || !query) return MATCH_TIER.FUZZY
  if (query.raw && entry.raw.includes(query.raw)) return MATCH_TIER.EXACT_RAW
  if (!query.normalized) return MATCH_TIER.FUZZY

  let best = MATCH_TIER.FUZZY
  for (const label of entry.normalized) {
    best = Math.min(best, labelTier(label, query.normalized))
    if (best === MATCH_TIER.EXACT) break
  }
  return best
}

/**
 * Orders a local search: exact, then starts with the term, then a word that
 * starts with it, then contains it, then typo-tolerant matches only.
 *
 * `fuzzyIndices` is the fuzzy matcher's result, best first; that order is
 * kept within each tier. Options whose normalised label contains the term
 * are added even when the fuzzy matcher missed them (`עי` against `ע"י`), so
 * the visible list and the default highlight always agree.
 */
export function rankOptionMatches(index, term, fuzzyIndices = []) {
  const entries = index?.entries ?? []
  const query = prepareOptionQuery(term)
  const seen = new Set()
  const ranked = []

  const add = (position) => {
    seen.add(position)
    ranked.push({ position, tier: optionMatchTier(entries[position], query), order: ranked.length })
  }

  for (const position of fuzzyIndices) {
    if (Number.isInteger(position) && entries[position] && !seen.has(position)) add(position)
  }
  if (query.normalized) {
    for (let position = 0; position < entries.length; position++) {
      if (seen.has(position)) continue
      if (entries[position].normalized.some(label => label.includes(query.normalized))) add(position)
    }
  }

  ranked.sort((a, b) => a.tier - b.tier || a.order - b.order)
  return {
    indices: ranked.map(entry => entry.position),
    tiers: ranked.map(entry => entry.tier),
  }
}
