/**
 * Mentions as a pure string transform, for the places with no DOM: server
 * rendering, the hydrating render that must reproduce it, and the PDF route.
 */

// A span carrying `mention-field-id`, with quoted attribute values read whole
// so that a `>` or a look-alike attribute inside one cannot end or fake the tag.
const MENTION_SPAN = /<span\b(?=(?:[^>"']|"[^"]*"|'[^']*')*?\smention-field-id\s*=)((?:[^>"']|"[^"]*"|'[^']*')*)>[\s\S]*?<\/span\s*>/gi
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

function decodeAttributeValue(value) {
  return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? entity
    const code = decimal ? Number(decimal) : parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
  })
}

// Text content only: a quote cannot end anything there, so `"` and `'` are
// left as typed.
export const escapeMentionText = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

function attributeValue(attributes, wanted) {
  for (const [, name, doubleQuoted, singleQuoted, bare] of attributes.matchAll(ATTRIBUTE)) {
    if (name.toLowerCase() === wanted) {
      return decodeAttributeValue(doubleQuoted ?? singleQuoted ?? bare ?? '')
    }
  }
  return ''
}

/**
 * Replace the text of every mention with `textFor({ fieldId, fallback })`,
 * escaped. The span and its attributes stay, so the result is still markup and
 * an escaped answer can never be read back as a tag.
 *
 * @param {string} content - HTML content potentially containing mention spans
 * @param {(mention: { fieldId: string, fallback: string }) => unknown} textFor
 * @returns {string}
 */
export function replaceMentions(content, textFor) {
  if (typeof content !== 'string' || !content.includes('mention-field-id')) {
    return content
  }

  return content.replace(MENTION_SPAN, (_span, attributes) => {
    const text = textFor({
      fieldId: attributeValue(attributes, 'mention-field-id'),
      fallback: attributeValue(attributes, 'mention-fallback'),
    })
    return `<span${attributes}>${escapeMentionText(text)}</span>`
  })
}

/**
 * Render every mention as its fallback, escaped, or as nothing when it has
 * none — never as the field name the span holds for the editor.
 *
 * This is what a mention shows until form values can be read into it: on the
 * server, where `useParseMention` has no DOMParser, and in the hydrating render,
 * which has to produce the server's HTML. A pure string transform, so both
 * sides agree on it exactly.
 *
 * @param {string} content - HTML content potentially containing mention spans
 * @returns {string} The content with each mention's text replaced
 */
export function renderMentionFallbacks(content) {
  return replaceMentions(content, ({ fallback }) => fallback)
}

/**
 * The text a mention shows for a formatted answer, or its fallback when there
 * is none. 0 and false are answers. Matches `useParseMention` for the strings
 * and lists a string-output formatter produces.
 */
export function mentionText(value, fallback = '') {
  if (value === undefined || value === null || value === '') return fallback
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? 'כן' : 'לא'
  if (typeof value === 'object') return fallback
  return String(value)
}
