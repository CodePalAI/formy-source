/**
 * Joined Latin runs in a Hebrew title or description.
 *
 * In right-to-left text, two Latin runs joined only by punctuation, spaces or "|" are laid out as one left-to-right
 * run, so read right to left they swap places with the punctuation between them: "...טפסי PDF ו-Word | Formy" reads
 * as "...ו-Formy | PDF", "(MCP) | Formy" draws two closing parens, and "WordPress, Wix ו-Shopify" reverses the list.
 * Search results, browser tabs and share cards show these texts without the bidi marks that fix such runs on screen,
 * so they need a Hebrew letter at every boundary instead (the coordinator's rulings of 20 Nov 2026, 13:0x item 7 and
 * 19:36 item 4).
 *
 * The shapes:
 *   A  a Latin word right before the " | Formy" or " - Formy" suffix
 *   B  Latin names joined by a bare comma
 *   C  two clauses or items joined only by ":", ";", ".", "|", "·" or a dash
 *   D  two Latin runs around a parenthesis, as in "(MCP) | Formy" (a parenthesis around Hebrew, "(חשבונית ירוקה) | Formy",
 *      lays out right to left and is fine)
 */

/**
 * Comma lists (shape B) the Hebrew review kept, by page and field ("title" or "description", which also covers the
 * og: and twitter: copies), each with its reason. Shapes A, C and D are never allowed. Empty since 20 Nov 2026: the
 * review found a Hebrew connector for every list.
 */
export const JOINED_RUN_ALLOWLIST = Object.freeze({})

const MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g
const WORD = String.raw`[A-Za-z][A-Za-z0-9]*(?:[.'\u2019+&/_-][A-Za-z0-9]+)*`
const RUN = String.raw`${WORD}(?: ${WORD})*`
// Only punctuation, symbols and spaces, at least one of them not a space: no Hebrew, no digit, no Latin letter.
const SEP = String.raw`[ \t]*[^\sA-Za-z0-9\u0590-\u05FF]+(?:[ \t]*[^\sA-Za-z0-9\u0590-\u05FF]+)*[ \t]*`
// Each run is taken whole (a lookahead and a backreference make it atomic), so "gov.il" is never split in two. A run
// never starts inside a Latin word ("X-Formy"), but may start after a Hebrew prefix ("ו-Word").
const JOINED = new RegExp(
  String.raw`(?<![A-Za-z0-9])(?<![A-Za-z0-9][.'\u2019+&/_-])(?=(?<left>${RUN}))\k<left>(?<sep>${SEP})(?=(?<right>${RUN}))\k<right>(?![A-Za-z0-9])`,
  'gu',
)
const SUFFIX_SEPARATORS = new Set(['|', '-', '\u2014'])

function shapeOf(sep, right) {
  if (right === 'Formy' && SUFFIX_SEPARATORS.has(sep)) return 'A'
  if (sep.startsWith(')') || sep.endsWith('(')) return 'D'
  if (sep === ',') return 'B'
  return 'C'
}

/**
 * @param {string} text a title or description as a reader gets it (entities decoded)
 * @returns {Array<{ shape: 'A'|'B'|'C'|'D', match: string }>} every joined run, in order; [] when the text is clean
 */
export function joinedLatinRuns(text) {
  const plain = String(text ?? '').replace(MARKS, '')
  const found = []
  const regex = new RegExp(JOINED.source, JOINED.flags)
  let match
  while ((match = regex.exec(plain)) !== null) {
    const { left, sep, right } = match.groups
    const trimmed = sep.trim() || ' '
    found.push({ shape: shapeOf(trimmed, right), match: `${left}${sep}${right}` })
    // Step back to the right-hand run, so a chain "A, B, C" gives "A, B" and "B, C".
    regex.lastIndex = match.index + left.length + sep.length
  }
  return found
}
