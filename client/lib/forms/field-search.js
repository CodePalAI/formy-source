import Fuse from 'fuse.js'
import fieldSearchAliases from '../../data/blocks_search_aliases.json'

/**
 * Field-palette search (the "חיפוש שדה" box in the add-field sidebar).
 *
 * Matching a Hebrew field list on the raw title alone is too brittle: users
 * type the thing they want to collect ("שעה", "טלפון נייד", "cv") rather than
 * the field's product name ("תאריך", "טלפון", "קובץ"). So every block type
 * carries a list of aliases (data/blocks_search_aliases.json) that are searched
 * alongside its title, name and default block name.
 *
 * Text is normalised before matching so niqqud, gershayim (דוא"ל vs דואל),
 * final-letter forms (סופיים) and punctuation never break a match.
 */

const HEBREW_FINAL_LETTERS = {
  '\u05DA': '\u05DB', // ך → כ
  '\u05DD': '\u05DE', // ם → מ
  '\u05DF': '\u05E0', // ן → נ
  '\u05E3': '\u05E4', // ף → פ
  '\u05E5': '\u05E6', // ץ → צ
}

export function normalizeSearchText(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0591-\u05C7]/g, '') // niqqud & cantillation marks
    .replace(/[\u05F3\u05F4'"`\u2018\u2019\u201C\u201D.\-\u05BE\u2013\u2014]/g, '') // geresh / gershayim / quotes / dashes / dots
    .replace(/[\u05DA\u05DD\u05DF\u05E3\u05E5]/g, (char) => HEBREW_FINAL_LETTERS[char])
    .replace(/[_/\\,:;|()[\]{}+*!?]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function getFieldAliases(blockName) {
  const aliases = fieldSearchAliases[blockName]
  return Array.isArray(aliases) ? aliases : []
}

const buildEntry = (block, index) => {
  // A block descriptor may carry its own aliases instead of having an entry in
  // the shared table. Bot protection is the case that needs it: it is offered in
  // the palette but is a form setting rather than a `blocks_types.json` entry,
  // and the table is checked against that file key for key.
  const aliases = Array.isArray(block?.search_aliases)
    ? block.search_aliases
    : getFieldAliases(block?.name)
  const primary = [block?.title, block?.name, block?.default_block_name]
    .map(normalizeSearchText)
    .filter(Boolean)
  const secondary = aliases.map(normalizeSearchText).filter(Boolean)

  return {
    block,
    index,
    primary,
    secondary,
    // Fuse only needs flat strings; joining keeps a single fuzzy pass per field.
    primaryText: primary.join(' '),
    secondaryText: secondary.join(' '),
  }
}

const NO_MATCH = Number.POSITIVE_INFINITY

// Lower is better. Exact/prefix hits on the visible title always outrank an
// alias hit, which in turn outranks a fuzzy (typo-tolerant) hit.
const scoreCandidate = (candidates, token, base) => {
  let best = NO_MATCH
  for (const candidate of candidates) {
    if (!candidate) continue
    if (candidate === token) return base
    if (candidate.startsWith(token)) {
      best = Math.min(best, base + 1)
      continue
    }
    if (candidate.includes(` ${token}`)) {
      best = Math.min(best, base + 2)
      continue
    }
    if (candidate.includes(token)) {
      best = Math.min(best, base + 3)
    }
  }
  return best
}

const FUZZY_BASE = 20

const fuseOptions = {
  keys: [
    { name: 'primaryText', weight: 2 },
    { name: 'secondaryText', weight: 1 },
  ],
  threshold: 0.3,
  ignoreLocation: true,
  includeScore: true,
  minMatchCharLength: 2,
}

/**
 * Builds a reusable searcher for a list of block definitions.
 * Returns `search(term) -> block[]`, ordered by relevance, falling back to the
 * original block order when the query is empty.
 */
export function createFieldSearcher(blocks) {
  const list = Array.isArray(blocks) ? blocks : []
  const entries = list.map(buildEntry)
  const fuse = new Fuse(entries, fuseOptions)

  const fuzzyScores = (token) => {
    const scores = new Map()
    if (token.length < 2) return scores
    for (const result of fuse.search(token)) {
      const entryIndex = result.item.index
      const score = FUZZY_BASE + (result.score ?? 1) * 10
      if (!scores.has(entryIndex) || scores.get(entryIndex) > score) {
        scores.set(entryIndex, score)
      }
    }
    return scores
  }

  const search = (term) => {
    const normalized = normalizeSearchText(term)
    if (!normalized) return list

    const tokens = normalized.split(' ').filter(Boolean)
    if (tokens.length === 0) return list

    const scored = entries.map((entry) => ({ entry, total: 0, matched: true }))

    for (const token of tokens) {
      let fuzzy = null
      for (const candidate of scored) {
        if (!candidate.matched) continue
        const { entry } = candidate
        let score = Math.min(
          scoreCandidate(entry.primary, token, 0),
          scoreCandidate(entry.secondary, token, 10),
        )
        if (score === NO_MATCH) {
          // Only pay for the fuzzy pass when an exact pass found nothing.
          fuzzy = fuzzy ?? fuzzyScores(token)
          score = fuzzy.has(entry.index) ? fuzzy.get(entry.index) : NO_MATCH
        }
        if (score === NO_MATCH) {
          candidate.matched = false
          continue
        }
        candidate.total += score
      }
    }

    return scored
      .filter((candidate) => candidate.matched)
      .sort((a, b) => a.total - b.total || a.entry.index - b.entry.index)
      .map((candidate) => candidate.entry.block)
  }

  return { search }
}

export function searchFieldBlocks(blocks, term) {
  return createFieldSearcher(blocks).search(term)
}

export default createFieldSearcher
