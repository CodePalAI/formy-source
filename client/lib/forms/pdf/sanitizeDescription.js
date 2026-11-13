/**
 * Sanitize a form description before rendering it as HTML inside the PDF
 * preview / export iframe.
 *
 * Form descriptions are authored by the form owner (typically through a
 * Quill rich-text editor that emits `<p>`, `<strong>`, `<em>`, `<a>`,
 * `<ul>`, `<ol>`, `<li>`, `<br>`). We allow common formatting markup but
 * strip anything that could execute JavaScript (script/style/iframe tags,
 * `on*` attributes, `javascript:` URLs) so the print iframe stays safe.
 *
 * Pure string transform — runs in both Node (SSR / unit tests) and the
 * browser without DOM access.
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a',
  'ul', 'ol', 'li', 'span', 'div',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'hr', 'pre', 'code',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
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

function decodeHtmlEntities(value) {
  if (!value || value.indexOf('&') === -1) return value

  return value
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec)
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m
    })
    .replace(/&(lt|gt|amp|quot|apos|nbsp|#39);/g, (_m, name) => BASIC_ENTITIES[name] || _m)
}

const stripTags = (html) => String(html).replace(/<[^>]*>/g, '')
const collapseWs = (text) => text.replace(/\s+/g, ' ').trim()

/**
 * Strip a leading heading whose plain-text content matches `title`. Quill
 * descriptions often start with the form's own title duplicated as `<h1>`,
 * which would print twice (once as the page title, once at the top of the
 * description).
 */
function dropDuplicateLeadingTitle(html, title) {
  if (!title) return html
  const wanted = collapseWs(title)
  if (!wanted) return html
  return html.replace(
    /^\s*<\s*(h[1-6]|p)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>\s*/i,
    (full, _tag, inner) => {
      const text = collapseWs(stripTags(inner))
      return text === wanted ? '' : full
    },
  )
}

/**
 * Collapse empty / whitespace-only block tags so they don't add phantom
 * vertical gaps when printed (Quill emits `<p><br></p>` for empty lines).
 */
function collapseEmptyBlocks(html) {
  let prev
  let next = html
  do {
    prev = next
    next = prev.replace(/<\s*(p|div|h[1-6]|blockquote)\b[^>]*>(?:\s|<br\s*\/?>|&nbsp;)*<\s*\/\s*\1\s*>/gi, '')
  } while (next !== prev)
  return next
}

export function sanitizePdfDescription(input, { title = '' } = {}) {
  if (input === null || input === undefined) return ''
  // Decode legacy whole-document escaping, not text inside real markup:
  // Markdown code samples deliberately contain escaped HTML that must stay text.
  let html = String(input)
  if (!/<[a-zA-Z][^>]*>/.test(html)) {
    html = decodeHtmlEntities(html)
  }

  // Remove script/style/iframe/object/embed blocks entirely (with content).
  html = html.replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  html = html.replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*\/?\s*>/gi, '')

  // HTML comments.
  html = html.replace(/<!--[\s\S]*?-->/g, '')

  // Process tags: keep allowed ones, strip attributes we don't trust.
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (match, slash, tagRaw, attrsRaw) => {
    const tag = tagRaw.toLowerCase()
    if (!ALLOWED_TAGS.has(tag)) return ''
    if (slash) return `</${tag}>`

    const allowedAttrs = ALLOWED_ATTRS_PER_TAG[tag]
    if (!allowedAttrs) return `<${tag}>`

    const cleanAttrs = []
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g
    let m
    while ((m = attrRe.exec(attrsRaw)) !== null) {
      const name = m[1].toLowerCase()
      if (!allowedAttrs.has(name)) continue
      const value = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5] || ''
      if (name === 'href' && !SAFE_URL_RE.test(value.trim())) continue
      cleanAttrs.push(`${name}="${value.replace(/"/g, '&quot;')}"`)
    }

    // For external links, force safe rel/target.
    if (tag === 'a') {
      const hasHref = cleanAttrs.some((a) => a.startsWith('href='))
      if (hasHref) {
        if (!cleanAttrs.some((a) => a.startsWith('rel='))) cleanAttrs.push('rel="noopener noreferrer"')
        if (!cleanAttrs.some((a) => a.startsWith('target='))) cleanAttrs.push('target="_blank"')
      }
    }

    return cleanAttrs.length ? `<${tag} ${cleanAttrs.join(' ')}>` : `<${tag}>`
  })

  html = dropDuplicateLeadingTitle(html, title)
  html = collapseEmptyBlocks(html)
  return html.trim()
}
