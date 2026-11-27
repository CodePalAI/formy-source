/**
 * @fileoverview The small markup the developer docs are written in
 * (client/data/developers/*.js), the help center's markup
 * (lib/help/rich-text.js) with the docs' own label registry and mailto links:
 *
 *   [[key]]          a Formy interface label, by its key in
 *                    data/developers/ui-labels.js, shown in Hebrew as the
 *                    product shows it
 *   [[ext:Label]]    a label in another product, as it appears there
 *   [text](/path)    a link on the site; https:// and mailto: leave it
 *   `value`          code, a path or something the reader types
 *
 * Everything else is text. Nothing is ever read as HTML.
 */

import { developerLabel } from '../../data/developers/ui-labels.js'

const TOKEN = /\[\[ext:([^\]\n]+)\]\]|\[\[([A-Za-z0-9_.:-]+)\]\]|\[([^\]\n]+)\]\(((?:\/|https:\/\/|mailto:)[^)\s]*)\)|`([^`\n]+)`/g

/**
 * The text as parts: `{ type: 'text', text }`, `{ type: 'label', key, label }`,
 * `{ type: 'ext', text }`, `{ type: 'link', text, to, external }` and
 * `{ type: 'code', text }`. An unknown label key throws, so a typo fails the
 * tests rather than printing a raw key on the page.
 */
export function parseDeveloperRichText(value) {
  const text = String(value ?? '')
  const parts = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > last) parts.push({ type: 'text', text: text.slice(last, match.index) })
    if (match[1]) {
      parts.push({ type: 'ext', text: match[1] })
    } else if (match[2]) {
      const label = developerLabel(match[2])
      if (label === null) throw new Error(`Unknown developer-docs label [[${match[2]}]]`)
      parts.push({ type: 'label', key: match[2], label })
    } else if (match[3]) {
      parts.push({ type: 'link', text: match[3], to: match[4], external: match[4].startsWith('https://') })
    } else {
      parts.push({ type: 'code', text: match[5] })
    }
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) })
  return parts
}

/** The text as a reader hears it: labels resolved, markup dropped. For JSON-LD. */
export function developerRichTextPlain(value) {
  return parseDeveloperRichText(value)
    .map((part) => (part.type === 'label' ? part.label : part.text))
    .join('')
}

/** Every link target in the text. */
export const developerRichTextLinks = (value) => parseDeveloperRichText(value)
  .filter((part) => part.type === 'link')
  .map((part) => part.to)

/** Every label key in the text. */
export const developerRichTextLabelKeys = (value) => parseDeveloperRichText(value)
  .filter((part) => part.type === 'label')
  .map((part) => part.key)

/** Every string inside a page body, wherever it sits. */
export function collectDeveloperStrings(node, out = []) {
  if (typeof node === 'string') out.push(node)
  else if (Array.isArray(node)) node.forEach((item) => collectDeveloperStrings(item, out))
  else if (node && typeof node === 'object') Object.values(node).forEach((item) => collectDeveloperStrings(item, out))
  return out
}
