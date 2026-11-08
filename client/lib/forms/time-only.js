import { format } from 'date-fns'
import he from 'date-fns/locale/he/index.js'

/**
 * Formy: the date field can be switched to "hours only" mode (`time_only`),
 * where no date is involved at all. Values are stored as a plain 24h `HH:mm`
 * string so every surface (tables, exports, emails) can render them without
 * inventing a date.
 */

export const TIME_ONLY_STORAGE_FORMAT = 'HH:mm'

export const isTimeOnlyField = (field) => field?.type === 'date' && field?.time_only === true

const TIME_PATTERN = /^(\d{1,2}):(\d{2})/

/**
 * Turns a stored `HH:mm` value into a Date on today's calendar day, which is
 * what v-calendar's time picker binds to and what date-fns formats.
 */
export const timeOnlyValueToDate = (value) => {
  if (typeof value !== 'string') return null
  const match = TIME_PATTERN.exec(value.trim())
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null

  const date = new Date()
  date.setHours(hours, minutes, 0, 0)
  return date
}

/**
 * Formats a stored `HH:mm` value for display, honouring the field's 12/24h
 * preference. Returns an empty string for anything unparseable.
 */
export const formatTimeOnlyValue = (value, timeFormat = '24') => {
  const date = timeOnlyValueToDate(value)
  if (!date) return ''

  return format(date, String(timeFormat) === '12' ? 'hh:mm a' : 'HH:mm', { locale: he })
}

