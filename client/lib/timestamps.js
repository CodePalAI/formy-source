import { parseISO } from 'date-fns'

/**
 * API event times are instants. Legacy SQL timestamps omitted their UTC zone;
 * native Date would interpret them as the viewer's wall clock instead.
 * Do not use this for date-field answers or datetime-local input.
 */
export function parseTimestamp(value, { allowLegacy = true } = {}) {
  if (value instanceof Date || typeof value === 'number') {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (typeof value !== 'string') return null
  const text = value.trim()
  const timestamp = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text)
  if (!timestamp || (!timestamp[5] && !allowLegacy)) return null
  // parseISO accepts 24:00, but API clocks never emit next-day shorthand.
  if (Number(timestamp[2].slice(0, 2)) > 23) return null
  const offset = timestamp[5]
  if (offset && offset !== 'Z' && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(-2)) > 59)) return null
  const date = parseISO(`${timestamp[1]}T${timestamp[2]}:${timestamp[3] || '00'}${timestamp[4] || ''}${timestamp[5] || 'Z'}`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Calendar-only labels must not move to yesterday west of UTC. */
export function parseCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = parseISO(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatCalendarDate(value, locale, options = {}) {
  if (!parseCalendarDate(value)) return ''
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
    .format(parseISO(`${value}T00:00:00Z`))
}
