/**
 * Tagging form blocks inside the AI chat box.
 *
 * The author writes an ordinary sentence and points at a block inside it —
 * "make @Phone required" — instead of ticking a checklist beside the sentence
 * and hoping the assistant lines the two up. The reference sits where the
 * grammar puts it, which is both easier to write and better grounding for the
 * model.
 *
 * Everything here is plain string work on the textarea's value. A rich editor
 * would render nicer chips, but it would also have to survive Hebrew RTL, IME
 * composition, mobile keyboards, autocorrect and paste — a textarea already
 * does, and the visible `@Name` token is re-derivable from the text alone. That
 * matters more than it sounds: a draft restored from storage, or one the author
 * hand-edited, resolves exactly like one built by clicking.
 */

export const MENTION_TRIGGER = '@'

/**
 * How far back from the caret a half-typed mention is still considered open.
 *
 * Block names may contain spaces, so the query cannot simply stop at one. The
 * real brake is that the list closes as soon as nothing matches; this ceiling
 * only stops a paragraph containing a stray `@` from being rescanned on every
 * keystroke.
 */
const MAX_QUERY_LENGTH = 40

// A mention has to start a word. Without this, the `@` in an email address
// opens the picker halfway through typing an address, which is a thing authors
// paste into instructions constantly.
const OPENS_A_WORD = /[\s("'[{,،|/-]/u
const WORD_CHARACTER = /[\p{L}\p{N}_]/u

// Hebrew glues its one-letter conjunctions and prepositions onto the next word,
// so "ו@טלפון" is simply "and @Phone" and has to open a mention. Anything longer
// than a single clitic is a word in its own right — most often the local part of
// an email address, which must keep the picker shut.
const HEBREW_CLITIC = /^[ובלכמשה]$/u

function opensAWord(text, index) {
  const preceding = index === 0 ? undefined : text[index - 1]
  if (preceding === undefined || OPENS_A_WORD.test(preceding)) return true
  if (!HEBREW_CLITIC.test(preceding)) return false

  const beforeClitic = index >= 2 ? text[index - 2] : undefined
  return beforeClitic === undefined || OPENS_A_WORD.test(beforeClitic)
}

function isBoundary(character) {
  return character === undefined || !WORD_CHARACTER.test(character)
}

function normalise(value) {
  return String(value ?? '').trim().toLocaleLowerCase()
}

function clamp(value, min, max) {
  return Math.min(Math.max(Number.isFinite(value) ? value : max, min), max)
}

function usableBlocks(blocks) {
  return (Array.isArray(blocks) ? blocks : []).filter(block => block?.id && block?.name)
}

// Longest name first, so a form holding both "Phone" and "Phone (evening)"
// matches the one the author actually wrote rather than its shorter prefix.
function longestFirst(blocks) {
  return usableBlocks(blocks).sort((a, b) => String(b.name).length - String(a.name).length)
}

/**
 * The same list, with every name unique.
 *
 * A tag is nothing but the name written into the sentence, so two blocks
 * sharing a name are indistinguishable once typed: choosing the second one
 * from the list resolves to the first, and the assistant is quietly told about
 * a block the author did not point at. Duplicates are not a corner case —
 * every unnamed block falls back to the same placeholder, so any form with two
 * of them has them.
 *
 * The first block keeps the bare name, because the overwhelmingly common form
 * has no duplicates at all and "@Phone" should stay "@Phone". Later ones are
 * numbered by their position among the blocks that share the name, counting on
 * past any number already taken by a real label so a form holding both "Phone"
 * and "Phone 2" cannot end up with two blocks called "Phone 2".
 */
export function withUniqueNames(blocks) {
  const list = Array.isArray(blocks) ? blocks : []
  const taken = new Set(list.map(block => normalise(block?.name)))
  const seen = new Map()

  return list.map((block) => {
    const name = String(block?.name ?? '')
    const key = normalise(name)
    if (!key) return block

    const count = (seen.get(key) || 0) + 1
    seen.set(key, count)
    if (count === 1) return block

    let suffix = count
    while (taken.has(normalise(`${name} ${suffix}`))) suffix += 1
    const unique = `${name} ${suffix}`
    taken.add(normalise(unique))

    return { ...block, name: unique }
  })
}

/**
 * The mention being typed at the caret, or null.
 *
 * Callers should only open the picker when this returns a range *and* the
 * query matches something — an unmatched query means the author is writing
 * prose that happens to contain an `@`.
 *
 * Pass `blocks` to have finished tags recognised as finished. Without it,
 * putting the caret back after `@Email ` reads as a query for "Email " and
 * re-opens the list for a block that has already been chosen.
 */
export function activeMentionQuery(text, caret, blocks) {
  if (typeof text !== 'string') return null

  const position = clamp(caret, 0, text.length)
  const before = text.slice(0, position)
  const trigger = before.lastIndexOf(MENTION_TRIGGER)
  if (trigger === -1) return null

  const query = before.slice(trigger + 1)
  if (query.length > MAX_QUERY_LENGTH || /[\n\r]/.test(query)) return null

  if (!opensAWord(before, trigger)) return null

  // Typing the last letter of a name leaves the list open, so Enter still
  // accepts it. Typing *past* the name settles it — unless what has been typed
  // could still be growing into a longer name, which is the case on a form
  // holding both "Phone" and "Phone (evening)".
  const byLength = longestFirst(blocks)
  const settled = byLength.find(block => matchesNameAt(text, trigger + 1, block.name))

  if (settled && position > trigger + 1 + String(settled.name).length) {
    const typed = query.toLocaleLowerCase()
    const stillGrowing = byLength.some(block => (
      String(block.name).length > String(settled.name).length
      && String(block.name).toLocaleLowerCase().startsWith(typed)
    ))
    if (!stillGrowing) return null
  }

  return { query, start: trigger, end: position }
}

/**
 * Blocks worth offering for a half-typed query, best match first.
 *
 * Names that start with what was typed come before names that merely contain
 * it, and the block's type is searchable too so "@sig" finds a signature block
 * the author never got round to naming.
 */
export function matchMentionCandidates(blocks, query, limit = 6) {
  const candidates = usableBlocks(blocks)
  const needle = normalise(query)
  if (!needle) return candidates.slice(0, limit)

  const prefix = []
  const infix = []

  for (const block of candidates) {
    const name = normalise(block.name)
    const at = name.indexOf(needle)
    if (at === 0) prefix.push(block)
    else if (at > 0) infix.push(block)
    else if (normalise(block.typeLabel).includes(needle)) infix.push(block)
  }

  return [...prefix, ...infix].slice(0, limit)
}

function matchesNameAt(text, index, name) {
  const candidate = text.slice(index, index + name.length)
  if (normalise(candidate) !== normalise(name)) return false
  // "@Phone" must not be found inside "@Phones" — that is a different word the
  // author is still typing, not a tag.
  return isBoundary(text[index + name.length])
}

/**
 * Every `@Name` in the text, resolved back to the block it names.
 *
 * Where several blocks share a name the occurrences are handed out to distinct
 * blocks in order; that is a guess, but a stable one, and duplicate names are
 * ambiguous however they are collected.
 */
export function resolveMentions(text, blocks) {
  if (typeof text !== 'string' || !text) return []

  const byLength = longestFirst(blocks)
  if (!byLength.length) return []

  const claimed = new Set()
  const found = []

  let index = text.indexOf(MENTION_TRIGGER)
  while (index !== -1) {
    const named = opensAWord(text, index)
      ? byLength.find(block => matchesNameAt(text, index + 1, block.name))
      : null

    if (named) {
      const block = byLength.find(other => (
        normalise(other.name) === normalise(named.name) && !claimed.has(other.id)
      )) || named

      claimed.add(block.id)
      found.push({
        id: block.id,
        name: named.name,
        typeLabel: block.typeLabel,
        start: index,
        end: index + 1 + named.name.length,
      })
      index = text.indexOf(MENTION_TRIGGER, index + 1 + named.name.length)
      continue
    }

    index = text.indexOf(MENTION_TRIGGER, index + 1)
  }

  return found
}

/** The block ids a draft points at, in the order they are written, deduplicated. */
export function mentionedBlockIds(text, blocks) {
  return [...new Set(resolveMentions(text, blocks).map(mention => mention.id))]
}

/**
 * Write a chosen block over the half-typed query.
 *
 * A trailing space is added unless one is already there, so the author can keep
 * typing the rest of the sentence without reaching for the spacebar — and so
 * the next character cannot accidentally extend the name past its boundary.
 */
export function insertMention(text, range, block) {
  const source = typeof text === 'string' ? text : ''
  const start = clamp(range?.start, 0, source.length)
  const end = clamp(range?.end, start, source.length)

  const before = source.slice(0, start)
  const after = source.slice(end)
  const token = `${MENTION_TRIGGER}${block?.name ?? ''}`
  const spacer = after.startsWith(' ') || after.startsWith('\n') ? '' : ' '

  return {
    value: `${before}${token}${spacer}${after}`,
    caret: before.length + token.length + spacer.length,
  }
}

/**
 * Take a tag back out of the draft.
 *
 * The space the tag was inserted with goes too, otherwise removing a few tags
 * leaves a sentence pocked with double spaces the author has to tidy by hand.
 */
export function removeMention(text, mention) {
  const source = typeof text === 'string' ? text : ''
  if (!mention || mention.start == null || mention.end == null) return { value: source, caret: source.length }

  const start = clamp(mention.start, 0, source.length)
  const end = clamp(mention.end, start, source.length)
  const after = source.slice(end)
  const trimmed = after.startsWith(' ') ? after.slice(1) : after

  return { value: `${source.slice(0, start)}${trimmed}`, caret: start }
}
