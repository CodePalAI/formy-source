/**
 * @fileoverview The small markup the help-center articles are written in
 * (client/data/help/articles/*.js). Plain strings, so a test can read every
 * label, link and value an article quotes:
 *
 *   [[key]]          an interface label, by its key in data/help/ui-labels.js:
 *                    an i18n key of client/i18n/lang/he.json, a block type
 *                    (`block.<type>`), or a label a component spells out
 *                    itself (`ui:<name>`)
 *   [[ext:Label]]    a label in another company's product, as it appears
 *                    there (English), shown left to right
 *   [text](/path)    a link to a page on the site; [text](https://…) leaves it
 *   `value`          something the reader types, pastes or copies, shown
 *                    left to right
 *
 * Everything else is text. Nothing is ever read as HTML: the renderer
 * (components/pages/help/HelpRichText.vue) builds elements from these parts.
 */

const TOKEN = /\[\[ext:([^\]\n]+)\]\]|\[\[([A-Za-z0-9_.:-]+)\]\]|\[([^\]\n]+)\]\(((?:\/|https:\/\/)[^)\s]*)\)|`([^`\n]+)`/g

/**
 * The text as parts: `{ type: 'text', text }`, `{ type: 'label', key }`,
 * `{ type: 'ext', text }`, `{ type: 'link', text, to, external }` and
 * `{ type: 'code', text }`.
 */
export function parseHelpRichText(value) {
  const text = String(value ?? '')
  const parts = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > last) parts.push({ type: 'text', text: text.slice(last, match.index) })
    if (match[1]) parts.push({ type: 'ext', text: match[1] })
    else if (match[2]) parts.push({ type: 'label', key: match[2] })
    else if (match[3]) parts.push({ type: 'link', text: match[3], to: match[4], external: match[4].startsWith('https://') })
    else parts.push({ type: 'code', text: match[5] })
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) })
  return parts
}

/** The text as a reader hears it: labels resolved, link and value markup dropped. */
export function helpRichTextPlain(value, resolveLabel = (key) => key) {
  return parseHelpRichText(value)
    .map((part) => (part.type === 'label' ? resolveLabel(part.key) : part.text))
    .join('')
}

/** Every label key the text quotes. */
export const helpRichTextLabelKeys = (value) => parseHelpRichText(value)
  .filter((part) => part.type === 'label')
  .map((part) => part.key)

/** Every link target the text holds, internal and external. */
export const helpRichTextLinks = (value) => parseHelpRichText(value)
  .filter((part) => part.type === 'link')
  .map((part) => part.to)

/**
 * Every string inside an article body, wherever it sits (steps, problems,
 * tables), so the checks and the search see all of them.
 */
export function collectHelpStrings(node, out = []) {
  if (typeof node === 'string') out.push(node)
  else if (Array.isArray(node)) node.forEach((item) => collectHelpStrings(item, out))
  else if (node && typeof node === 'object') Object.values(node).forEach((item) => collectHelpStrings(item, out))
  return out
}
