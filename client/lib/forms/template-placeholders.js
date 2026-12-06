// Formy's templates mark what the author fills in before publishing with
// square brackets, as in "הצעת מחיר מ[שם העסק]". Nothing replaces them, so
// before a draft is offered as ready to send, the share page looks for the
// first one still in what the other party will read.
const PLACEHOLDER = /\[[^[\]\n]{1,60}\]/
const FIELD_TEXT_KEYS = ['name', 'help', 'content', 'prefill', 'placeholder']
// What respondents read after the form: the thank-you text, and the closed
// and full notices.
const ENDING_TEXT_KEYS = ['submitted_text', 'closed_text', 'max_submissions_reached_text']
// Blanks sit where a person reads them, well within the start of a value;
// the cap bounds the tag strip below on any value, however long.
const SCAN_MAX = 5000
export const PLACEHOLDER_EXAMPLE_MAX = 40

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' }

// Help and text blocks are stored as HTML; read them as the reader sees them.
function readable(value) {
  if (typeof value !== 'string' || !value) return ''
  return value
    .slice(0, SCAN_MAX)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|amp|quot|#39|lt|gt);/g, entity => ENTITIES[entity])
}

function firstIn(value) {
  const match = readable(value).match(PLACEHOLDER)
  return match ? match[0] : null
}

/** The first [...] left in the title, a visible field or an ending text, or null. */
export function findTemplatePlaceholder(form) {
  if (!form) return null
  const inTitle = firstIn(form.title)
  if (inTitle) return inTitle
  for (const field of Array.isArray(form.properties) ? form.properties : []) {
    if (!field || field.hidden) continue
    for (const key of FIELD_TEXT_KEYS) {
      const found = firstIn(field[key])
      if (found) return found
    }
  }
  for (const key of ENDING_TEXT_KEYS) {
    const found = firstIn(form[key])
    if (found) return found
  }
  return null
}

/** The match as the card quotes it, cut short to fit a phone. */
export function placeholderExample(match) {
  if (!match) return ''
  if (match.length <= PLACEHOLDER_EXAMPLE_MAX) return match
  return `${match.slice(0, PLACEHOLDER_EXAMPLE_MAX - 4).trimEnd()}...]`
}
