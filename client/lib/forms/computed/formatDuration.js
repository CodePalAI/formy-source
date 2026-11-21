/**
 * Duration formatting for computed time-difference fields.
 *
 * The canonical stored value of a time-difference computed field is a plain
 * number of seconds (`{to} - {from}` over two epoch-second date references).
 * Every display surface — fill-time read-out, editor preview, submissions
 * table, CSV export, email, PDF — formats that number here, so changing the
 * display format never invalidates historical submissions.
 *
 * Mirrored server-side by `api/app/Service/Forms/Computed/DurationFormatter.php`.
 * The two implementations are pinned together by
 * `client/test/fixtures/computed-parity.json`.
 *
 * Granularity is minutes: the date picker is `HH:mm`, so emitting a seconds
 * component would imply a precision the form cannot capture. The input is
 * rounded to the nearest minute before formatting.
 */

export const DURATION_FORMATS = Object.freeze([
  'hours_minutes',
  'days_hours',
  'clock',
  'minutes',
  'decimal_hours',
])

export const DURATION_STYLES = Object.freeze(['long', 'short'])

export const DEFAULT_DURATION_FORMAT = 'hours_minutes'
export const DEFAULT_DURATION_STYLE = 'long'

const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR

/**
 * `clock` and `decimal_hours` are numeric read-outs (`03:30`, `3.5`) that must
 * render left-to-right even inside an RTL form. The worded formats are natural
 * language and must follow the form's direction.
 */
const LTR_FORMATS = new Set(['clock', 'decimal_hours'])

export function isLtrDurationFormat(format) {
  return LTR_FORMATS.has(format)
}

function formatNumber(value) {
  if (Number.isInteger(value)) return String(value)
  // Trim trailing zeros so 3.50 reads as 3.5 and 3.00 as 3.
  return String(Number(value.toFixed(2)))
}

/**
 * Hebrew has a dual form: one hour is `שעה`, two is `שעתיים`, three is
 * `3 שעות`. Spelling out 1 and 2 instead of emitting `1 שעות` is what makes
 * the output read as written Hebrew rather than as a machine dump.
 *
 * `דקה` has no living dual, so 2 is spelled `שתי דקות` (feminine numeral).
 *
 * Short style abbreviates only where Hebrew actually has an accepted
 * abbreviation — `שע׳` and `דק׳`. There is none for days, so `יום`/`יומיים`/
 * `N ימים` are spelled out in both styles; `N ימ׳` is not a word a reader
 * recognises.
 */
const UNITS = {
  he: {
    long: {
      day: (n) => (n === 1 ? 'יום' : n === 2 ? 'יומיים' : `${formatNumber(n)} ימים`),
      hour: (n) => (n === 1 ? 'שעה' : n === 2 ? 'שעתיים' : `${formatNumber(n)} שעות`),
      minute: (n) => (n === 1 ? 'דקה' : n === 2 ? 'שתי דקות' : `${formatNumber(n)} דקות`),
    },
    short: {
      day: (n) => (n === 1 ? 'יום' : n === 2 ? 'יומיים' : `${formatNumber(n)} ימים`),
      hour: (n) => `${formatNumber(n)} שע׳`,
      minute: (n) => `${formatNumber(n)} דק׳`,
    },
  },
  en: {
    long: {
      day: (n) => `${formatNumber(n)} ${n === 1 ? 'day' : 'days'}`,
      hour: (n) => `${formatNumber(n)} ${n === 1 ? 'hour' : 'hours'}`,
      minute: (n) => `${formatNumber(n)} ${n === 1 ? 'minute' : 'minutes'}`,
    },
    short: {
      day: (n) => `${formatNumber(n)}d`,
      hour: (n) => `${formatNumber(n)}h`,
      minute: (n) => `${formatNumber(n)}m`,
    },
  },
}

function resolveLocale(locale) {
  const normalized = String(locale || '').trim().toLowerCase().split(/[-_]/)[0]
  return normalized === 'he' ? 'he' : 'en'
}

/**
 * Hebrew joins with the prefix `ו`, which attaches directly to a word
 * (`שעה ודקה`) but takes a hyphen before a numeral (`3 שעות ו-30 דקות`).
 * Getting this wrong is immediately visible to a native reader.
 *
 * Three or more segments read as a list — everything but the last is joined
 * with a comma, so `days_hours` renders `יומיים, 3 שעות ו-30 דקות` rather than
 * the chain of vavs a naive reduce produces.
 */
function joinSegments(segments, locale, style) {
  if (segments.length === 0) return ''
  if (segments.length === 1) return segments[0]
  if (style === 'short') return segments.join(' ')

  const head = segments.slice(0, -1)
  const last = segments[segments.length - 1]

  if (locale === 'he') {
    const connector = /^[0-9]/.test(last) ? ' ו-' : ' ו'
    return `${head.join(', ')}${connector}${last}`
  }

  return `${head.join(', ')} and ${last}`
}

function padClock(value) {
  return String(value).padStart(2, '0')
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/**
 * @param {number|string} seconds Signed duration in seconds.
 * @param {object} [options]
 * @param {string} [options.format] One of DURATION_FORMATS.
 * @param {string} [options.style] One of DURATION_STYLES.
 * @param {boolean} [options.hideZeroUnits] Drop empty components such as `0 דקות`.
 * @param {string} [options.locale] Form language; only `he` and `en` are worded.
 * @returns {string|null} Formatted duration, or null when the input is not a finite number.
 */
export function formatDuration(seconds, options = {}) {
  const numericSeconds = toFiniteNumber(seconds)
  if (numericSeconds === null) return null

  const locale = resolveLocale(options.locale)
  const style = DURATION_STYLES.includes(options.style) ? options.style : DEFAULT_DURATION_STYLE
  const format = DURATION_FORMATS.includes(options.format) ? options.format : DEFAULT_DURATION_FORMAT
  const hideZeroUnits = options.hideZeroUnits !== false

  const sign = numericSeconds < 0 ? '-' : ''
  const totalMinutes = Math.round(Math.abs(numericSeconds) / SECONDS_PER_MINUTE)
  const units = UNITS[locale][style]

  if (format === 'clock') {
    const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR)
    const minutes = totalMinutes % MINUTES_PER_HOUR
    return `${sign}${padClock(hours)}:${padClock(minutes)}`
  }

  if (format === 'minutes') {
    return `${sign}${units.minute(totalMinutes)}`
  }

  if (format === 'decimal_hours') {
    const hours = Number((totalMinutes / MINUTES_PER_HOUR).toFixed(2))
    return `${sign}${units.hour(hours)}`
  }

  /**
   * `days_hours` carries minutes too. Dropping them made a 50h30m stay read
   * "יומיים ושעתיים" — half an hour deleted from the answer — and collapsed
   * anything under an hour to "0 שעות", which reads as broken rather than as
   * a short visit. Empty units are dropped as usual, so a whole-hour
   * duration still reads "יומיים ו-3 שעות".
   */
  const parts = format === 'days_hours'
    ? [
      { unit: 'day', value: Math.floor(totalMinutes / MINUTES_PER_DAY) },
      { unit: 'hour', value: Math.floor((totalMinutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR) },
      { unit: 'minute', value: totalMinutes % MINUTES_PER_HOUR },
    ]
    : [
      { unit: 'hour', value: Math.floor(totalMinutes / MINUTES_PER_HOUR) },
      { unit: 'minute', value: totalMinutes % MINUTES_PER_HOUR },
    ]

  let visible = hideZeroUnits ? parts.filter((part) => part.value !== 0) : parts

  // A zero duration must still read as a duration. Falling through to an empty
  // string here would render a blank label mid-form, which looks broken.
  if (visible.length === 0) visible = [parts[parts.length - 1]]

  const segments = visible.map((part) => units[part.unit](part.value))
  return `${sign}${joinSegments(segments, locale, style)}`
}
