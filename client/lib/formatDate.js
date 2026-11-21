/**
 * Formy MVP dashboard date helpers.
 *
 * Hebrew dashboard cells render dates as `HH:MM | DD.MM.YYYY`
 * parity. We force the `he-IL` locale (regardless of user agent) because the
 * product is Hebrew-first; English/EN-US numbers still appear correctly inside
 * an RTL row when the cell uses `dir="ltr"; unicode-bidi: isolate;`.
 */

import { parseCalendarDate, parseTimestamp } from './timestamps.js'

const dateFormatter = new Intl.DateTimeFormat('he-IL', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const timeFormatter = new Intl.DateTimeFormat('he-IL', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * Format an ISO timestamp as `HH:MM | DD.MM.YYYY`.
 * Returns an empty string for null/invalid input so cells can render `—`
 * via `v-if`/fallback.
 */
export function formatHeDateTime(value) {
  const date = parseTimestamp(value)
  if (!date) return ''
  // Use locale-formatted parts then assemble in the visual order the design
  // calls for. We intentionally do NOT rely on Intl's compact format because
  // that varies between Node and browsers.
  const datePart = dateFormatter.format(date).replace(/\//g, '.')
  const timePart = timeFormatter.format(date)
  return `${timePart} | ${datePart}`
}

/**
 * Format an ISO timestamp as `DD/MM/YYYY HH:MM`.
 *
 * `he-IL` separates date parts with dots, which is what the dashboard cells
 * want, but submission timestamps are shown with slashes — so assemble the
 * parts rather than reusing `formatHeDate`.
 *
 * Two numeric runs joined by a neutral space, so the result reverses under an
 * RTL base direction — the caller MUST render it inside `dir="ltr"` (or
 * `unicode-bidi: isolate`). We isolate at the markup rather than embedding
 * control characters, so the string stays clean for copy, search and export.
 */
export function formatHeDateTimeSlash(value) {
  const date = parseTimestamp(value)
  if (!date) return ''
  const parts = Object.fromEntries(
    dateFormatter.formatToParts(date).map(({ type, value: part }) => [type, part])
  )
  return `${parts.day}/${parts.month}/${parts.year} ${timeFormatter.format(date)}`
}

/**
 * Format an ISO timestamp as just `DD.MM.YYYY` for cases where the time part
 * adds no useful information.
 */
export function formatHeDate(value) {
  const date = parseCalendarDate(value) || parseTimestamp(value)
  if (!date) return ''
  return dateFormatter.format(date).replace(/\//g, '.')
}
