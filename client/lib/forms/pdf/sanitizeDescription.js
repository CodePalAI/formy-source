/**
 * Sanitize owner-written rich text (a form description, a block's help text,
 * a static block) before it is placed as HTML in a PDF document or its
 * preview.
 *
 * Contract: the output contains markup only from the allowlist below, emitted
 * by this function itself, with attributes it rebuilt. Every other `<`, `>`,
 * `"`, `'` and stray `&` in the input reaches the output as an escaped
 * character, so the output parses to exactly the allowed elements whatever the
 * input was. The input is read once, left to right, by a tokenizer: nothing
 * is removed from a string and the remainder re-read, so no removal can join
 * two pieces into new markup. Allowed elements are balanced: a close tag with
 * no open one is dropped, and open ones are closed at the end, so the output
 * cannot close the document's own containers.
 *
 * Owner text usually comes from the Quill editor (`<p>`, `<strong>`, `<em>`,
 * `<a>`, lists, `<br>`). Text with no markup at all may be a whole document
 * that was escaped once; it is decoded once and then sanitized like any other
 * input, so the decoded text gets no more trust than markup typed directly.
 *
 * Pure string transform: runs in Node (Nitro, unit tests) and the browser
 * without a DOM.
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a',
  'ul', 'ol', 'li', 'span', 'div',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'hr', 'pre', 'code',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
])

const VOID_TAGS = new Set(['br', 'hr'])

/** Elements whose content is dropped along with them, not kept as text. */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'template',
  'noscript', 'noembed', 'noframes', 'textarea', 'title', 'xmp', 'plaintext',
  'svg', 'math', 'frameset', 'frame', 'applet', 'base', 'head',
])

const ALLOWED_ATTRS_PER_TAG = {
  a: new Set(['href', 'title', 'target', 'rel']),
}

const SAFE_URL_RE = /^(https?:|mailto:|tel:|#|\/)/i

const BASIC_ENTITIES = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
}

function fromCodePoint(code) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null
}

function decodeHtmlEntities(value) {
  if (!value || value.indexOf('&') === -1) return value

  return value
    .replace(/&#(\d+);/g, (match, dec) => fromCodePoint(Number(dec)) ?? match)
    .replace(/&#[xX]([0-9a-fA-F]+);/g, (match, hex) => fromCodePoint(parseInt(hex, 16)) ?? match)
    .replace(/&(lt|gt|amp|quot|apos|nbsp|#39);/g, (match, name) => BASIC_ENTITIES[name] ?? match)
}

const ENTITY_AT = /&(?:#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/y

/**
 * Text as it is written into the output: a complete character reference stays
 * as it is (it can only ever parse to text), and `&`, `<` and `>` are escaped.
 * The output is only ever placed as element content, where quotes are text.
 */
function escapeText(text) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '&') {
      ENTITY_AT.lastIndex = i
      const match = ENTITY_AT.exec(text)
      if (match) {
        out += match[0]
        i += match[0].length - 1
      } else {
        out += '&amp;'
      }
    } else if (char === '<') out += '&lt;'
    else if (char === '>') out += '&gt;'
    else out += char
  }
  return out
}

const escapeAttribute = (value) => value
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

// A complete tag at the current position: name, then attributes (quoted values
// may hold `>`), then `>` or `/>`.
const TAG_AT = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`=]+))?)*)\s*\/?>/y
const COMMENT_AT = /<!--[\s\S]*?(?:-->|$)/y
const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`=]+)))?/g

function buildAttributes(tag, attrsRaw) {
  const allowed = ALLOWED_ATTRS_PER_TAG[tag]
  if (!allowed) return []
  const attrs = []
  const seen = new Set()
  ATTR_RE.lastIndex = 0
  let match
  while ((match = ATTR_RE.exec(attrsRaw)) !== null) {
    const name = match[1].toLowerCase()
    if (!allowed.has(name) || seen.has(name)) continue
    const raw = match[2] ?? match[3] ?? match[4]
    if (raw === undefined) continue
    // Attribute values are decoded by the browser before use, so the check
    // reads the decoded value, and the value is re-escaped on the way out.
    const value = decodeHtmlEntities(raw)
    if (name === 'href' && !SAFE_URL_RE.test(value.trim())) continue
    seen.add(name)
    attrs.push(`${name}="${escapeAttribute(value)}"`)
  }
  if (tag === 'a' && seen.has('href')) {
    if (!seen.has('rel')) attrs.push('rel="noopener noreferrer"')
    if (!seen.has('target')) attrs.push('target="_blank"')
  }
  return attrs
}

/** Index just past the close tag of `tag` from `from`, or -1. */
function endOfElement(html, tag, from) {
  const close = new RegExp(`<\\/\\s*${tag}\\b[^>]*>`, 'ig')
  close.lastIndex = from
  const match = close.exec(html)
  return match ? match.index + match[0].length : -1
}

function sanitizeMarkup(html) {
  let out = ''
  let text = ''
  const open = []
  const flushText = () => {
    if (text) out += escapeText(text)
    text = ''
  }

  let i = 0
  while (i < html.length) {
    const char = html[i]
    if (char !== '<') {
      text += char
      i++
      continue
    }

    COMMENT_AT.lastIndex = i
    const comment = COMMENT_AT.exec(html)
    if (comment) {
      flushText()
      i += comment[0].length
      continue
    }

    TAG_AT.lastIndex = i
    const tagMatch = TAG_AT.exec(html)
    if (!tagMatch) {
      // Not a complete tag: the character is text.
      text += char
      i++
      continue
    }

    flushText()
    const [whole, slash, nameRaw, attrsRaw] = tagMatch
    const tag = nameRaw.toLowerCase()
    i += whole.length

    if (DROP_WITH_CONTENT.has(tag)) {
      if (!slash) {
        const end = endOfElement(html, tag, i)
        if (end !== -1) i = end
      }
      continue
    }
    if (!ALLOWED_TAGS.has(tag)) continue

    if (slash) {
      const at = open.lastIndexOf(tag)
      if (at === -1) continue
      while (open.length > at) out += `</${open.pop()}>`
      continue
    }

    const attrs = buildAttributes(tag, attrsRaw)
    out += attrs.length ? `<${tag} ${attrs.join(' ')}>` : `<${tag}>`
    if (!VOID_TAGS.has(tag)) open.push(tag)
  }

  flushText()
  while (open.length) out += `</${open.pop()}>`
  return out
}

const stripTags = (html) => String(html).replace(/<[^>]*>/g, '')
const collapseWs = (text) => text.replace(/\s+/g, ' ').trim()

/**
 * Strip a leading heading whose plain-text content matches `title`. Quill
 * descriptions often start with the form's own title duplicated as `<h1>`,
 * which would print twice (once as the page title, once at the top of the
 * description). Runs on sanitized output, where every `<` is one of ours.
 */
function dropDuplicateLeadingTitle(html, title) {
  if (!title) return html
  const wanted = collapseWs(title)
  if (!wanted) return html
  return html.replace(
    /^\s*<(h[1-6]|p)>([\s\S]*?)<\/\1>\s*/,
    (full, _tag, inner) => {
      const text = collapseWs(decodeHtmlEntities(stripTags(inner)))
      return text === wanted ? '' : full
    },
  )
}

/**
 * Collapse empty / whitespace-only block tags so they don't add phantom
 * vertical gaps when printed (Quill emits `<p><br></p>` for empty lines).
 * Runs on sanitized output: it removes whole elements of ours only.
 */
function collapseEmptyBlocks(html) {
  let prev
  let next = html
  do {
    prev = next
    next = prev.replace(/<(p|div|h[1-6]|blockquote)>(?:\s|<br>|&nbsp;|\u00a0)*<\/\1>/g, '')
  } while (next !== prev)
  return next
}

export function sanitizePdfDescription(input, { title = '' } = {}) {
  if (input === null || input === undefined) return ''
  let html = String(input)
  // Decode legacy whole-document escaping, not text inside real markup:
  // Markdown code samples deliberately contain escaped HTML that must stay text.
  if (!/<[a-zA-Z][^>]*>/.test(html)) {
    html = decodeHtmlEntities(html)
  }

  html = sanitizeMarkup(html)
  html = dropDuplicateLeadingTitle(html, title)
  html = collapseEmptyBlocks(html)
  return html.trim()
}
