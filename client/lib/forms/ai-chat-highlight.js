import { resolveMentions } from '~/lib/forms/field-mentions'

/**
 * The draft, split into plain runs and tag runs.
 *
 * A tag in the message box used to be indistinguishable from the words around
 * it: "@טלפון" was the same colour, weight and shape as "make required", so the
 * one part of the sentence with machinery behind it looked like ordinary
 * writing. Authors could not tell a tag the editor had resolved from a name
 * they had typed by hand and misspelled, and the confirmation row below the box
 * was doing all the work of saying which was which.
 *
 * The runs returned here are painted behind the textarea by a mirror element
 * that carries pill backgrounds and nothing else — the glyphs stay in the real
 * textarea on top, so the caret, selection, spellcheck, IME composition and RTL
 * behaviour are all still the browser's. Nothing about the text changes; only
 * what sits behind it.
 *
 * @param {string} text
 * @param {Array<{id: string, name: string}>} blocks
 * @returns {Array<{text: string, mention: boolean, id?: string}>}
 */
export function highlightMentions(text, blocks) {
  const value = typeof text === 'string' ? text : ''
  if (!value) return []

  const mentions = resolveMentions(value, blocks)
  if (!mentions.length) return [{ text: value, mention: false }]

  const runs = []
  let cursor = 0

  for (const mention of mentions) {
    if (mention.start > cursor) {
      runs.push({ text: value.slice(cursor, mention.start), mention: false })
    }
    runs.push({ text: value.slice(mention.start, mention.end), mention: true, id: mention.id })
    cursor = mention.end
  }

  if (cursor < value.length) {
    runs.push({ text: value.slice(cursor), mention: false })
  }

  return runs
}

/**
 * A trailing newline collapses in a block element but not in a textarea, so a
 * mirror built from the raw text is one line short the moment someone presses
 * Enter at the end. The component closes every mirror with a zero-width
 * character for that reason; it is exported here so the reason lives with the
 * rest of the mirroring logic.
 */
export const MIRROR_TAIL = '\u200b'
