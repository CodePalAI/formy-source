/**
 * @fileoverview The sections of a template page's description, as the page
 * renders it (pages/templates/[slug].vue, `safeTemplateDescription`): each
 * <h2> at the top level of the HTML, with everything after it up to the next
 * one. The figures inside a template page's text (docs/seo/images/README.md,
 * "Figures inside template pages") each sit in the section whose heading they
 * name, at its end or just past the element whose words hold their `after`,
 * so the page cuts the description there. The check reads the same headings,
 * and the words of each block, so a figure's quotes are found where the
 * reader sees them.
 *
 * Plain string work, the same on the server, in the browser and in Node.
 */

const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
// The elements whose text is a block of its own: a quote is found inside one
// of them, never across two.
const BLOCK_ELEMENTS = new Set([
  'address', 'article', 'aside', 'blockquote', 'caption', 'dd', 'details', 'div', 'dl', 'dt',
  'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li',
  'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'tr', 'ul', 'br',
])
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*?(\/?)>/g
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: '\u00A0', shy: '\u00AD', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' }

/** HTML text with its character references decoded. */
export function decodeHtmlText(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : match
    }
    return ENTITIES[name.toLowerCase()] ?? match
  })
}

// A block's tag parts its words; an inline tag (a link, <strong>) does not.
const withoutTags = html => String(html ?? '').replace(TAG, (whole, closing, name) => (name && BLOCK_ELEMENTS.has(name.toLowerCase()) ? ' ' : ''))

/** The words a piece of HTML shows, on one line: tags dropped, references decoded, white space collapsed. */
export function htmlText(html) {
  return decodeHtmlText(withoutTags(html)).replace(/\s+/g, ' ').trim()
}

/**
 * The elements at the top level of `html`, in order: `[{ name, start, end }]`,
 * where `end` is just past the element's closing tag (or the end of the HTML
 * when it is never closed). Text between them, and comments, are left out.
 */
function topLevelElements(html) {
  const text = String(html)
  const found = []
  let depth = 0
  let open = null
  for (const match of text.matchAll(TAG)) {
    const [whole, closing, rawName, selfClosing] = match
    if (!rawName) continue
    const name = rawName.toLowerCase()
    const after = match.index + whole.length
    if (VOID_ELEMENTS.has(name) || selfClosing) {
      if (depth === 0 && !closing) found.push({ name, start: match.index, end: after })
      continue
    }
    if (closing) {
      if (depth === 0) continue
      depth -= 1
      if (depth === 0 && open) {
        found.push({ ...open, end: after })
        open = null
      }
      continue
    }
    if (depth === 0) open = { name, start: match.index }
    depth += 1
  }
  if (open) found.push({ ...open, end: text.length })
  return found
}

/**
 * The description's sections: `[{ heading, start, end, blocks }]`, each from
 * a top-level <h2> up to the next one, where `blocks` are the elements after
 * its heading (`{ text, end }`, the words each shows and where it ends).
 * What comes before the first heading is no section.
 */
function sectionsOf(html) {
  const text = String(html ?? '')
  const elements = topLevelElements(text)
  const headings = elements.filter(element => element.name === 'h2')
  return headings.map((heading, index) => {
    const end = headings[index + 1]?.start ?? text.length
    return {
      heading: htmlText(text.slice(heading.start, heading.end)),
      start: heading.start,
      end,
      blocks: elements
        .filter(element => element.start >= heading.end && element.end <= end)
        .map(element => ({ text: htmlText(text.slice(element.start, element.end)), end: element.end })),
    }
  })
}

/**
 * The description's sections: `[{ heading, blocks }]`, the words of each
 * section's heading and of each element after it, each on one line.
 */
export function descriptionSections(html) {
  return sectionsOf(html).map(({ heading, blocks }) => ({ heading, blocks: blocks.map(block => block.text) }))
}

/** The headings of the description's sections, in order. */
export function descriptionHeadings(html) {
  return sectionsOf(html).map(({ heading }) => heading)
}

/**
 * Where a figure shows in the description: just past the first element of
 * its section (`figure.section`, the words of the heading) whose words hold
 * `figure.after`, or at the end of the section when it gives no `after` or
 * no element holds it. Null when the description has no such section.
 */
function figurePlace(sections, figure) {
  const section = sections.find(entry => entry.heading === figure.section)
  if (!section) return null
  const after = typeof figure.after === 'string' && figure.after ? figure.after : null
  return (after && section.blocks.find(block => block.text.includes(after))?.end) || section.end
}

/**
 * The description cut where its figures show: `[{ html, figures }]`, where
 * each piece's `figures` show after it, in the order given. Null when no
 * figure names a section the description has, so the page renders the
 * description whole, exactly as it would without figures. A figure whose
 * section the description does not have is left out.
 */
export function descriptionWithFigures(html, figures) {
  const text = String(html ?? '')
  const list = Array.isArray(figures) ? figures.filter(figure => typeof figure?.section === 'string') : []
  if (!text || !list.length) return null
  const sections = sectionsOf(text)
  const places = new Map()
  for (const figure of list) {
    const place = figurePlace(sections, figure)
    if (place !== null) places.set(place, [...(places.get(place) || []), figure])
  }
  if (!places.size) return null
  const pieces = []
  let from = 0
  for (const place of [...places.keys()].sort((a, b) => a - b)) {
    pieces.push({ html: text.slice(from, place), figures: places.get(place) })
    from = place
  }
  if (text.slice(from).trim()) pieces.push({ html: text.slice(from), figures: [] })
  return pieces
}

/**
 * The words of each block of the description, each whole and on one line:
 * the text of every element that starts a block of its own (a paragraph, an
 * item, a heading, a table cell), without the text of the blocks inside it.
 */
export function descriptionTextBlocks(html) {
  const text = String(html ?? '')
  const blocks = []
  let current = ''
  const flush = () => {
    const words = htmlText(current)
    if (words) blocks.push(words)
    current = ''
  }
  let last = 0
  for (const match of text.matchAll(TAG)) {
    current += text.slice(last, match.index)
    last = match.index + match[0].length
    const name = match[2]?.toLowerCase()
    if (name && BLOCK_ELEMENTS.has(name)) flush()
  }
  current += text.slice(last)
  flush()
  return blocks
}
