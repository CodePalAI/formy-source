import { stripBidiMarks } from '../bidi.js'

// The description tags a search engine or a social card reads as plain text.
export const HEAD_DESCRIPTION_KEYS = Object.freeze(['description', 'og:description', 'twitter:description'])

const DESCRIPTIONS = new Set(HEAD_DESCRIPTION_KEYS)

const isJsonLd = (tag) => tag?.tag === 'script' && /ld\+json$/i.test(String(tag.props?.type || ''))

/**
 * Removes every bidi mark and control from the head text a machine reads: each ld+json block, and the description,
 * og:description and twitter:description tags. On screen the marks keep each Latin run in its place; in structured
 * data and in a search snippet they are noise. Titles are left alone: a title never carries a mark, and one that
 * needed it would need rewording instead.
 *
 * Only the mark characters go, so a JSON block stays valid. A "<" in a block is then written as \u003C, as unhead
 * writes it for every JSON script: a mark that sat inside "<\u200F/script>" can never close the script once removed.
 *
 * @param {Array<{ tag: string, props?: Record<string, unknown>, innerHTML?: unknown, textContent?: unknown }>} tags
 *   the resolved head tags (unhead's `tags:resolve` context)
 * @returns the same array, changed in place
 */
export function stripHeadBidiMarks(tags) {
  for (const tag of tags || []) {
    if (isJsonLd(tag)) {
      for (const key of ['innerHTML', 'textContent']) {
        if (tag[key] == null) continue
        tag[key] = stripBidiMarks(typeof tag[key] === 'string' ? tag[key] : JSON.stringify(tag[key])).replace(/</g, '\\u003C')
      }
      continue
    }
    if (tag?.tag !== 'meta' || typeof tag.props?.content !== 'string') continue
    if (DESCRIPTIONS.has(tag.props.name ?? tag.props.property)) tag.props.content = stripBidiMarks(tag.props.content)
  }
  return tags
}
