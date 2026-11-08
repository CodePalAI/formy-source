/**
 * The organisation profile's lists as their editors hold them: a textarea
 * with one entry per line. Shared by the studio's own page and the console.
 */

/** The three lists an editor changes; the emblem is staff's alone. */
export const PROFILE_LISTS = ['examples', 'protected_phrases', 'terms']

/** A textarea's entries: one per line, trimmed, blank lines dropped. */
export function profileLines(text) {
  return String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
}

/** A stored list as a textarea shows it. */
export function profileText(list) {
  return Array.isArray(list) ? list.filter(entry => typeof entry === 'string').join('\n') : ''
}

/**
 * What stops a list from being saved, if anything: more entries than the
 * profile holds, or the first line longer than one may be (1-based).
 *
 * @returns {{ kind: 'too_many', max: number } | { kind: 'too_long', line: number, max: number } | null}
 */
export function profileListProblem(entries, max, length) {
  if (Number.isFinite(max) && entries.length > max) return { kind: 'too_many', max }
  const index = Number.isFinite(length) ? entries.findIndex(entry => entry.length > length) : -1
  return index >= 0 ? { kind: 'too_long', line: index + 1, max: length } : null
}

/** Whether two lists hold the same entries in the same order. */
export function sameProfileList(a, b) {
  const left = Array.isArray(a) ? a : []
  const right = Array.isArray(b) ? b : []
  return left.length === right.length && left.every((entry, index) => entry === right[index])
}
