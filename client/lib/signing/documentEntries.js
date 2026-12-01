/**
 * Turns a signing document's stored answers into things a person can read.
 *
 * Shared by the participant page and the panel it renders, so "is there
 * anything to show" and "what is shown" can never disagree — a receipt that
 * decided it had content and then rendered an empty bordered box is the exact
 * failure this avoids.
 *
 * Stored answers are not display values. An upload and a signature are both
 * bare filenames, a matrix is an object, a payment is a Stripe id. Printing
 * any of those raw is what put `sign_48d3475e-….png` in front of a signer
 * where the document should have been.
 */

const IMAGE_PATTERN = /\.(avif|bmp|gif|heic|jpe?g|png|svg|webp)(?:$|[?#])/i

export const isBlankAnswer = (value) =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0)

const looksLikeDate = (value) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}([T ]|$)/.test(value)

// A date answer is a wall-clock fact, not an instant: the respondent picked
// "12/08/2026", not a moment in time. `new Date('2026-08-12')` is parsed as
// UTC midnight, so rendering it in the viewer's timezone shows a signer in
// New York the previous day — on a document they are about to sign. Parsing
// the parts by hand keeps the date the respondent chose, and keeps it out of
// the hands of engine-specific string parsing.
const WALL_CLOCK_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/

const formatDate = (value, locale) => {
  const parts = WALL_CLOCK_PATTERN.exec(value)

  if (parts) {
    const [, year, month, day, hour, minute] = parts
    const hasTime = hour !== undefined

    const parsed = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      hasTime ? Number(hour) : 0,
      hasTime ? Number(minute) : 0,
    )

    if (Number.isNaN(parsed.getTime())) return String(value)

    return parsed.toLocaleString(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    })
  }

  // Anything else carries its own offset, so it really is an instant and is
  // shown in the reader's own timezone.
  const parsed = new Date(value)

  if (Number.isNaN(parsed.getTime())) return String(value)

  return parsed.toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * A rich-text answer arrives as sanitised HTML. It is turned into text rather
 * than markup, because a signing page must never interpret anything a
 * respondent wrote — and printing the tags verbatim is just as unreadable.
 */
export const toPlainText = (value) => {
  if (typeof value !== 'string') return ''

  return value
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const stringify = (value, deps) => {
  const { t, locale } = deps

  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
  if (typeof value === 'number') return String(value)
  if (looksLikeDate(value)) return formatDate(value, locale)
  if (typeof value === 'string') return value

  if (Array.isArray(value)) {
    return value
      .filter((item) => !isBlankAnswer(item))
      .map((item) => stringify(item, deps))
      .join(', ')
  }

  if (value && typeof value === 'object') {
    // A matrix answer: every row that was actually answered, on its own line.
    return Object.entries(value)
      .filter(([, cell]) => !isBlankAnswer(cell))
      .map(([row, cell]) => `${row}: ${stringify(cell, deps)}`)
      .join('\n')
  }

  return ''
}

const fileEntries = (files) =>
  (files || [])
    .filter((file) => file?.url)
    .map((file) => ({
      url: file.url,
      name: file.name || file.url,
      isImage: IMAGE_PATTERN.test(file.name || file.url),
    }))

const entryFor = (field, index, deps) => {
  const key = `${field?.id ?? index}`
  const label = field?.label || field?.id || ''

  // A signature is evidence that something happened, not a value to read —
  // and claiming a document was signed when it was not is the one mistake a
  // signing page must never make.
  if (field?.type === 'signature') {
    return field.signed ? { key, label, kind: 'signature' } : null
  }

  if (field?.type === 'payment') {
    return field.paid ? { key, label, kind: 'payment' } : null
  }

  if (field?.type === 'files') {
    const files = fileEntries(field.files)

    return files.length ? { key, label, kind: 'files', files } : null
  }

  if (isBlankAnswer(field?.value)) return null

  const value = field.type === 'rich_text'
    ? toPlainText(field.value)
    : stringify(field.value, deps)

  return value === '' ? null : { key, label, kind: 'text', value }
}

/**
 * @param {Array|null|undefined} fields - the pinned, typed snapshot fields
 * @param {Object|null|undefined} answers - raw snapshot, used only as a fallback
 * @param {{t: Function, locale: string}} deps
 * @returns {Array<{key: string, label: string, kind: string}>}
 */
export function buildDocumentEntries(fields, answers, deps) {
  if (Array.isArray(fields) && fields.length) {
    return fields.map((field, index) => entryFor(field, index, deps)).filter(Boolean)
  }

  // Fallback for a chain whose pinned labels cannot be read: raw keys are
  // ugly, but an empty document would be worse. The server has already
  // stripped the answers that are meaningless as text.
  if (!answers || typeof answers !== 'object') return []

  return Object.entries(answers)
    .filter(([, value]) => !isBlankAnswer(value))
    .map(([key, value]) => ({ key, label: key, kind: 'text', value: stringify(value, deps) }))
    .filter((entry) => entry.value !== '')
}
