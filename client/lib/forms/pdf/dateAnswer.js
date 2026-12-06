/**
 * Shared date-answer parsing for the two PDF pipelines (the on-screen
 * `PdfDocumentRenderer` and the string-building `buildPdfHtml`). They must stay
 * pixel-identical, so they read the answer through this one function instead of
 * keeping hand-synced copies of the same regexes.
 *
 * A date field answer can be any of:
 *   - `2026-08-06T00:00:00+03:00`            → the designed D / M / Y boxes
 *   - the same, `with_time`                  → boxes plus the clock time
 *   - `14:30` (`time_only`, hours only)      → no date at all, just the time
 *   - `[start, end]` (`date_range`)          → both endpoints, as plain text
 *
 * Only the first shape used to be handled: everything else fell through to
 * three empty boxes, so hours-only answers and range end dates printed blank.
 *
 * Whether a clock time is shown comes from the field's `with_time` flag, never
 * from the stored string: a plain date field still stores a full ISO timestamp
 * whose clock v-calendar zeroes, so sniffing the value would print `00:00`.
 */

import { formatTimeOnlyValue } from '../time-only.js'

/** Pull `dd`, `MM`, `yyyy` out of an ISO or D/M/Y string. */
function splitDateParts(value) {
  const text = String(value)
  const iso = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (iso) return [iso[3].padStart(2, '0'), iso[2].padStart(2, '0'), iso[1]]
  const dmy = text.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/)
  if (dmy) return [dmy[1].padStart(2, '0'), dmy[2].padStart(2, '0'), dmy[3]]
  return null
}

/** `HH:mm` from an ISO timestamp or a `dd/MM/yyyy HH:mm` string, else `''`. */
function extractTime(value) {
  const stamped = String(value).match(/[T\s](\d{2}):(\d{2})/)
  return stamped ? `${stamped[1]}:${stamped[2]}` : ''
}

const isBlank = (value) =>
  value === null || value === undefined || String(value).trim() === ''

/** One endpoint of a range, rendered the way a single answer would be. */
function formatEndpoint(value, field) {
  const parts = splitDateParts(value)
  if (!parts) return String(value ?? '').trim()
  const time = field.withTime ? extractTime(value) : ''
  return time ? `${parts.join('/')} ${time}` : parts.join('/')
}

/**
 * Describe how a date answer should be drawn.
 *
 * @param {*} value - the stored answer.
 * @param {{ withTime?: boolean, timeOnly?: boolean, timeFormat?: string }} [field]
 *   the block's date-field shape, as carried by `buildPdfBlock`.
 * @returns {{ parts: string[] | null, text: string }}
 *   `parts` non-null → render the D / M / Y boxes, then `text` (a clock time)
 *   beside them if present. `parts` null → render `text` on its own (an
 *   hours-only answer, or a range). An unanswered field draws blank boxes.
 */
export function pdfDateAnswer(value, field = {}) {
  if (Array.isArray(value)) {
    const endpoints = value.filter((entry) => !isBlank(entry))
    if (endpoints.length === 0) return { parts: ['', '', ''], text: '' }
    if (endpoints.length === 1) return pdfDateAnswer(endpoints[0], field)

    const rendered = endpoints
      .map((entry) => (field.timeOnly
        ? formatTimeOnlyValue(entry, field.timeFormat)
        : formatEndpoint(entry, field)))
      // An endpoint the field's own format can't render drops out rather than
      // leaving a dangling separator behind it.
      .filter((entry) => entry !== '')

    if (rendered.length === 0) return { parts: ['', '', ''], text: '' }
    return { parts: null, text: rendered.join(' - ') }
  }

  if (isBlank(value)) return { parts: ['', '', ''], text: '' }

  if (field.timeOnly) {
    // No raw-string fallback: an unparseable value renders blank here exactly
    // as it does in the dashboard, the API formatter and the range branch
    // below. A `time_only` field toggled on after it already had timestamped
    // submissions is the one way to reach this, and the builder now warns
    // about it — printing `2026-08-06T09:00` in an hours-only box would just
    // be a fourth way to render the same answer.
    return { parts: null, text: formatTimeOnlyValue(value, field.timeFormat) }
  }

  const parts = splitDateParts(value)
  if (!parts) return { parts: null, text: String(value).trim() }

  return { parts, text: field.withTime ? extractTime(value) : '' }
}
