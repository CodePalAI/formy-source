/**
 * Relative ("לפני 5 שעות") and absolute ("1 באוג׳ 2026, 12:15") time
 * formatting for the admin console.
 *
 * Operators do not read timestamps, they read distances: "did this person sign
 * up before or after the ticket was opened", "is this account still warm". A
 * grid of `2026-08-03 00:12` strings makes every one of those questions a
 * subtraction the human has to do, which is why the tables render the distance
 * and keep the exact moment one hover away.
 */

import { parseTimestamp } from '../timestamps.js'

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY
// The average Gregorian month/year, so "לפני 12 חודשים" never appears
// alongside a date that is plainly a year old.
const MONTH = 30.436875 * DAY
const YEAR = 365.2425 * DAY

/**
 * Anything inside this window reads as "now" rather than as a countdown of
 * seconds nobody acts on.
 */
export const JUST_NOW_SECONDS = 45

const UNITS = [
  { limit: MINUTE, unit: 'second', size: 1 },
  { limit: HOUR, unit: 'minute', size: MINUTE },
  { limit: DAY, unit: 'hour', size: HOUR },
  { limit: WEEK, unit: 'day', size: DAY },
  { limit: MONTH, unit: 'week', size: WEEK },
  { limit: YEAR, unit: 'month', size: MONTH },
  { limit: Infinity, unit: 'year', size: YEAR },
]

export function toDate(value) {
  return parseTimestamp(value)
}

/**
 * The coarsest unit that still describes the distance honestly, signed the way
 * `Intl.RelativeTimeFormat` wants it (negative = in the past).
 *
 * @returns {{ value: number, unit: string, seconds: number } | null}
 */
export function relativeParts(value, now = Date.now()) {
  const date = toDate(value)
  if (!date) return null

  let seconds = (date.getTime() - now) / 1000

  // The shared ticker lags by up to its own interval, so a row that arrives
  // between ticks is briefly "in the future". Rendering "בעוד 20 שניות" for a
  // sign-up that just happened describes the clock, not the data — anything
  // inside the just-now window is pinned to the past.
  if (seconds > 0 && seconds < JUST_NOW_SECONDS) seconds = -0

  const magnitude = Math.abs(seconds)
  const { unit, size } = UNITS.find((entry) => magnitude < entry.limit) || UNITS[UNITS.length - 1]

  // Truncated, not rounded: 23 hours is "לפני 23 שעות", never "לפני יום אחד"
  // for something that has not been a day yet.
  const scaled = Math.trunc(seconds / size)

  return { value: scaled, unit, seconds }
}

const relativeFormatters = new Map()

function relativeFormatter(locale) {
  const key = locale || 'he'
  if (!relativeFormatters.has(key)) {
    try {
      relativeFormatters.set(key, new Intl.RelativeTimeFormat(key, { numeric: 'always' }))
    } catch {
      relativeFormatters.set(key, new Intl.RelativeTimeFormat('en', { numeric: 'always' }))
    }
  }
  return relativeFormatters.get(key)
}

/**
 * "לפני 5 שעות" / "in 3 days".
 *
 * CLDR's Hebrew singulars come through ICU as `לפני שעה (1)` — the numeric
 * marker is appended because `numeric: 'always'` asks for a count and Hebrew
 * spells the count into the word itself. The parenthetical is stripped, which
 * is a no-op for every locale that does not produce one; no CLDR relative-time
 * pattern legitimately ends in a bare bracketed number.
 *
 * `numeric: 'always'` rather than `'auto'` on purpose: `auto` swaps exact
 * distances for calendar words ("אתמול", "השנה שעברה") that are wrong as often
 * as they are right when the underlying value is a timestamp, not a date.
 */
export function formatRelative(value, { locale = 'he', now = Date.now(), justNow = null } = {}) {
  const parts = relativeParts(value, now)
  if (!parts) return ''

  if (justNow && Math.abs(parts.seconds) < JUST_NOW_SECONDS) return justNow

  return relativeFormatter(locale)
    .format(parts.value, parts.unit)
    .replace(/\s*\(\d+\)\s*$/, '')
}

const absoluteFormatters = new Map()

/**
 * The exact moment, in the timezone the business actually runs in.
 *
 * Month names rather than an all-numeric date: a string like `1.8.2026, 12:15`
 * is two neutral numeric runs with no strong character between them, so a RTL
 * paragraph reverses their order and the operator reads the wrong day. A
 * spelled month carries a strong character and orders itself.
 */
export function formatAbsolute(value, { locale = 'he', timeZone = 'Asia/Jerusalem', withTime = true } = {}) {
  const date = toDate(value)
  if (!date) return ''

  const key = `${locale}|${timeZone}|${withTime}`
  if (!absoluteFormatters.has(key)) {
    const options = withTime
      ? { timeZone, dateStyle: 'medium', timeStyle: 'short' }
      : { timeZone, dateStyle: 'medium' }
    try {
      absoluteFormatters.set(key, new Intl.DateTimeFormat(locale, options))
    } catch {
      absoluteFormatters.set(key, new Intl.DateTimeFormat('en-GB', options))
    }
  }

  try {
    return absoluteFormatters.get(key).format(date)
  } catch {
    return String(value)
  }
}

/** Whole days between `value` and now, or null when there is no usable date. */
export function daysSince(value, now = Date.now()) {
  const date = toDate(value)
  if (!date) return null
  return Math.floor((now - date.getTime()) / (DAY * 1000))
}
