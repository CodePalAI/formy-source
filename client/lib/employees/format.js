/**
 * Money, dates, days and names as employee onboarding says them, in the
 * console and the hire's portal alike. Pure functions: every one takes the
 * locale (and, where time matters, "now") so tests can pin them.
 *
 * Dates are Israeli day-month-year ("01.11.2026"). Money is shekels with the
 * sign first ("₪40", "₪42.50"), as on a contract. Callers set the result in a
 * `<bdi>` with tabular numerals.
 */

const DAY_MS = 86_400_000

export function toDate(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  // A bare calendar day ("2026-11-01") is a local day, not UTC midnight,
  // which would print as the previous day west of Greenwich.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function localeTag(locale) {
  const value = String(locale || 'he').toLowerCase()
  return value === 'he' || value.startsWith('he-') ? 'he-IL' : String(locale)
}

export function formatNumber(value, locale = 'he', options = {}) {
  const number = Number(value)
  if (value === null || value === undefined || value === '' || !Number.isFinite(number)) return ''
  try {
    return new Intl.NumberFormat(localeTag(locale), options).format(number)
  } catch {
    return String(number)
  }
}

/** "₪40", "₪42.50": whole shekels stay whole, agorot show two places. */
export function formatMoney(value, locale = 'he') {
  const number = Number(value)
  if (value === null || value === undefined || value === '' || !Number.isFinite(number)) return ''
  const whole = Number.isInteger(number)
  const digits = formatNumber(number, locale, {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
  return `₪${digits}`
}

/** Parses what a person types into a rate field ("40", "42.5", "₪ 40,50"). */
export function parseMoney(value) {
  if (value === null || value === undefined) return null
  const text = String(value).replace(/[₪\s]/g, '').replace(',', '.')
  if (text === '') return null
  const number = Number(text)
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) / 100 : null
}

/** "01.11.2026"; "01.11" when asked to leave the year out. */
export function formatDate(value, locale = 'he', { withYear = true } = {}) {
  const date = toDate(value)
  if (!date) return ''
  try {
    return new Intl.DateTimeFormat(localeTag(locale), {
      day: '2-digit',
      month: '2-digit',
      ...(withYear ? { year: 'numeric' } : {}),
    }).format(date)
  } catch {
    return date.toLocaleDateString()
  }
}

/** "14:05" in the reader's locale. */
export function formatTime(value, locale = 'he') {
  const date = toDate(value)
  if (!date) return ''
  try {
    return new Intl.DateTimeFormat(localeTag(locale), { hour: '2-digit', minute: '2-digit' }).format(date)
  } catch {
    return date.toLocaleTimeString()
  }
}

export function formatDateTime(value, locale = 'he') {
  const date = toDate(value)
  if (!date) return ''
  try {
    return new Intl.DateTimeFormat(localeTag(locale), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return date.toLocaleDateString()
  }
}

/**
 * "לפני 3 ימים", "אתמול", "בעוד שעתיים" from the platform's own wording.
 * Past a week the month is named instead, which is easier to place.
 */
export function relativeTime(value, locale = 'he', now = Date.now()) {
  const date = toDate(value)
  if (!date) return ''
  const seconds = Math.round((date.getTime() - Number(now)) / 1000)
  const abs = Math.abs(seconds)
  try {
    const formatter = new Intl.RelativeTimeFormat(localeTag(locale), { numeric: 'auto' })
    if (abs < 45) return formatter.format(0, 'second')
    if (abs < 3600) return formatter.format(Math.round(seconds / 60), 'minute')
    if (abs < 86_400) return formatter.format(Math.round(seconds / 3600), 'hour')
    if (abs < 7 * 86_400) return formatter.format(Math.round(seconds / 86_400), 'day')
  } catch {
    // An absolute date below.
  }
  const thisYear = new Date(Number(now)).getFullYear() === date.getFullYear()
  return formatDate(date, locale, { withYear: !thisYear })
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** Whole calendar days from `value` until today (positive when it is in the past). */
export function daysSince(value, now = Date.now()) {
  const date = toDate(value)
  if (!date) return null
  return Math.round((startOfDay(new Date(Number(now))) - startOfDay(date)) / DAY_MS)
}

/** Whole calendar days from today until `value` (negative once it has passed). */
export function daysUntil(value, now = Date.now()) {
  const since = daysSince(value, now)
  return since === null ? null : -since
}

/** A calendar day for `<input type="date">` and the API: four-digit year, month, day. */
export function isoDay(value) {
  const date = toDate(value)
  if (!date) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

/**
 * A day typed the Israeli way ("1/11/2026", "01.11.26") or as the API sends
 * it, as an API calendar day; null when it is not a real date.
 */
export function parseIsraeliDay(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  const local = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/)
  let y, m, d
  if (iso) [, y, m, d] = iso.map(Number)
  else if (local) {
    ;[, d, m, y] = local.map(Number)
    if (y < 100) y += 2000
  } else return null
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
  return isoDay(date)
}

export function fileSize(bytes, locale = 'he') {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit++
  }
  return `${formatNumber(size, locale, { maximumFractionDigits: size >= 10 || unit === 0 ? 0 : 1 })} ${units[unit]}`
}

/** Two letters for an avatar: the first letters of the first and last words. */
export function initials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  const first = Array.from(words[0])[0] ?? ''
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? '' : ''
  return `${first}${last}`.toUpperCase()
}

export function firstName(name) {
  return String(name ?? '').trim().split(/\s+/)[0] ?? ''
}

/** An Israeli mobile as people read it ("050-123-4567"), from E.164 or local digits. */
export function formatPhone(value) {
  const digits = String(value ?? '').replace(/\D+/g, '')
  if (!digits) return ''
  const local = digits.startsWith('972') ? `0${digits.slice(3)}` : digits
  if (/^05\d{8}$/.test(local)) return `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`
  return String(value)
}

/** Whether a phone looks like an Israeli mobile (the server is the judge). */
export function isIsraeliMobile(value) {
  const digits = String(value ?? '').replace(/\D+/g, '')
  const local = digits.startsWith('972') ? `0${digits.slice(3)}` : digits
  return /^05\d{8}$/.test(local)
}

/** A message template with its three placeholders filled ({שם}, {ארגון}, {קישור}). */
/** The only placeholders a message template may carry. */
export const TEMPLATE_TOKENS = { name: '{שם}', org: '{ארגון}', link: '{קישור}' }

/**
 * A left-to-right run (a link, an email address) wrapped in Unicode isolates,
 * so inside Hebrew text it reads in its own order instead of being flipped.
 */
export function isolateLtr(text) {
  const value = String(text ?? '')
  return value ? `\u2066${value}\u2069` : ''
}

export function fillTemplate(template, { name = '', org = '', link = '' } = {}) {
  return String(template ?? '')
    .replaceAll(TEMPLATE_TOKENS.name, name)
    .replaceAll(TEMPLATE_TOKENS.org, org)
    .replaceAll(TEMPLATE_TOKENS.link, link)
}

/** Placeholders in a template that are not one of the three allowed. */
export function unknownTokens(template) {
  const allowed = new Set(Object.values(TEMPLATE_TOKENS))
  const found = String(template ?? '').match(/\{[^{}\s]{1,30}\}/g) ?? []
  return [...new Set(found.filter((token) => !allowed.has(token)))]
}

/**
 * How an SMS splits: Hebrew goes as UCS-2, 70 characters in one message or
 * 67 per part when it runs longer; plain GSM text gets 160, or 153 per part.
 */
export function smsSegments(text) {
  const value = String(text ?? '')
  const length = Array.from(value).length
  if (!length) return { length: 0, segments: 0 }
  // eslint-disable-next-line no-control-regex
  const unicode = /[^\x00-\x7F]/.test(value)
  const single = unicode ? 70 : 160
  const part = unicode ? 67 : 153
  return { length, segments: length <= single ? 1 : Math.ceil(length / part) }
}
