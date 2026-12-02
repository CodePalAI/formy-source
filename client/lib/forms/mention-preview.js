/**
 * What a template built out of form answers will actually produce.
 *
 * A mention input shows the author the *fields* they picked and nothing about
 * the result, so the shape of what they are building is left to be imagined.
 * That is how a Drive path meaning "one folder per day" reads exactly like one
 * meaning "one folder per month", and how a perfectly good three-level path
 * leaves its author asking whether it is a tree at all.
 *
 * The sample values are derived from each field's own definition rather than
 * from a real submission: a form with no responses yet is precisely when an
 * author is building these, and answers belong to respondents.
 */

/** Mirrors `FolderPath::MAX_DEPTH`. */
const MAX_DEPTH = 5

const MENTION_PATTERN = /<span[^>]*mention-field-id="([^"]*)"[^>]*>.*?<\/span>/gi

const attribute = (tag, name) => {
  const match = tag.match(new RegExp(`${name}="([^"]*)"`, 'i'))

  return match ? match[1] : null
}

const pad = (value) => String(value).padStart(2, '0')

/**
 * A stand-in for one field, in the shape that field really answers in.
 *
 * Dates are the ones that matter: `year` and `month` are the whole reason the
 * date-part choice exists, and seeing `2026` next to `31.08.2026` is the
 * difference between a folder a year and a folder a day.
 */
export function sampleValueForField(field, datePart = null, now = new Date()) {
  if (!field) return ''

  const type = field.type

  if (type === 'date' && !field.time_only) {
    if (datePart === 'year') return String(now.getFullYear())
    if (datePart === 'month') return pad(now.getMonth() + 1)

    // Spaces, not dots. The server renders `DD/MM/YYYY` and then
    // `FolderPath::clean()` swaps the slashes for spaces, because a slash
    // cannot appear in a folder name — so `12 07 2026` is what a full-date
    // folder is actually called, and this is the case the preview exists to
    // tell apart from a year.
    return `${pad(now.getDate())} ${pad(now.getMonth() + 1)} ${now.getFullYear()}`
  }

  if (type === 'select' || type === 'multi_select') {
    const first = field[type]?.options?.[0]?.name

    if (first) return first
  }

  if (type === 'number' || type === 'rating' || type === 'scale' || type === 'slider') {
    return '1'
  }

  // Nothing about a text field predicts its answers, so the field names
  // itself. Bracketed, because it is the one part of the preview that is
  // standing in rather than showing.
  return `[${field.name ?? ''}]`
}

/**
 * Render a mention template with sample values.
 *
 * Everything that is not a mention is carried through as the author typed it,
 * which is what makes the separators visible — they are the structure.
 */
export function previewMentionTemplate(template, fields, now = new Date()) {
  if (typeof template !== 'string' || template === '') return ''

  const byId = new Map((fields ?? []).map((field) => [field.id, field]))

  const rendered = template.replace(MENTION_PATTERN, (tag, fieldId) => {
    const field = byId.get(fieldId)

    // A field that was deleted after being mentioned leaves its fallback, the
    // same as everywhere else mentions are consumed.
    if (!field) return attribute(tag, 'mention-fallback') || ''

    return sampleValueForField(field, attribute(tag, 'mention-date-part'), now)
  })

  return stripTags(rendered)
}

const stripTags = (value) => value
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ')
  // `&amp;` last, or `&amp;lt;` decodes to `&lt;` and then to `<` — a level
  // named "R&D" is ordinary, and one named "&lt;" should stay written that way.
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&')
  .trim()

/**
 * The same preview, split into the folder levels a path describes.
 *
 * Mirrors `FolderPath::split()` on the server, and for the same reason: a
 * mention is an HTML span, so every one of them carries a `/` inside its
 * closing tag. Splitting the raw string would turn a single mention into two
 * folders. Separators are only looked for in the parts the author typed.
 */
export function previewFolderPath(template, fields, now = new Date()) {
  if (typeof template !== 'string' || template === '') return []

  const parts = template.split(/(<[^>]*>)/)
  const segments = ['']

  for (const part of parts) {
    if (part === '') continue

    if (part[0] === '<') {
      segments[segments.length - 1] += part

      continue
    }

    const pieces = part.split('/')
    segments[segments.length - 1] += pieces.shift()
    segments.push(...pieces)
  }

  return segments
    .map((segment) => previewMentionTemplate(segment, fields, now))
    .filter((segment) => segment !== '')
    // `FolderPath::MAX_DEPTH`. Nothing stops an author writing more levels than
    // this — the only authoring limit is the 255-character one — so without the
    // cap the preview promises folders the run will never create.
    .slice(0, MAX_DEPTH)
}
