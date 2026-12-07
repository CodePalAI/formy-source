/**
 * Dates, sizes and counts as the studio's screens say them.
 *
 * Relative dates name the month once they are a week old, because "לפני 5
 * שבועות" on a form's last change is harder to place than "9 בספט׳".
 */

function toDate(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function localeTag(locale) {
  if (!locale || String(locale).toLowerCase() === 'he') return 'he-IL'
  return String(locale)
}

export function relativeDate(value, locale = 'he', now = Date.now()) {
  const date = toDate(value)
  if (!date) return ''

  const seconds = Math.round((date.getTime() - now) / 1000)
  const abs = Math.abs(seconds)

  try {
    const formatter = new Intl.RelativeTimeFormat(localeTag(locale), { numeric: 'auto' })
    if (abs < 60) return formatter.format(0, 'second')
    if (abs < 3600) return formatter.format(Math.round(seconds / 60), 'minute')
    if (abs < 86400) return formatter.format(Math.round(seconds / 3600), 'hour')
    if (abs < 7 * 86400) return formatter.format(Math.round(seconds / 86400), 'day')
  } catch {
    // Fall through to an absolute date.
  }

  return shortDate(date, locale, { withYear: date.getFullYear() !== new Date(now).getFullYear() })
}

/** "09.09.2026", as Israelis write a date (DD.MM.YYYY); "09.09" within the year when asked. */
export function shortDate(value, locale = 'he', { withYear = true } = {}) {
  const date = toDate(value)
  if (!date) return ''
  try {
    return new Intl.DateTimeFormat(localeTag(locale), {
      day: '2-digit',
      month: '2-digit',
      ...(withYear ? { year: 'numeric' } : {}),
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

export function dateTime(value, locale = 'he') {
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
    return date.toISOString()
  }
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
  const digits = size >= 10 || unit === 0 ? 0 : 1
  try {
    return `${new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: digits }).format(size)} ${units[unit]}`
  } catch {
    return `${size.toFixed(digits)} ${units[unit]}`
  }
}

export function count(value, locale = 'he') {
  const number = Number(value)
  if (!Number.isFinite(number)) return ''
  try {
    return new Intl.NumberFormat(localeTag(locale)).format(number)
  } catch {
    return String(number)
  }
}

const RTL_CHARACTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/

/**
 * A file name as a Hebrew reader expects it: "טופס-972.pdf", not the
 * "pdf.972-טופס" the bidi algorithm makes of it in a right-to-left line. A
 * left-to-right mark before the extension keeps the number and the extension
 * together, in that order. Display only: the name itself is never changed.
 */
export function displayFilename(name) {
  const text = name == null ? '' : String(name)
  if (!RTL_CHARACTER.test(text)) return text
  return text.replace(/\.([^.\s/\\]+)$/, '\u200E.$1')
}

/**
 * A value set inside a sentence of the other direction ("״{find}״ יוחלף ב-״{replace}״")
 * keeps its own order: "*6050" stays "*6050", not "6050*". First-strong
 * isolates let each value take its own direction.
 */
/**
 * A text as runs, numbers apart (a phone number, a form code with a dash):
 * each `{ text, number }`, so a number can be kept whole and left to right
 * inside Hebrew rather than broken at its dash.
 */
export function numberRuns(value) {
  const text = String(value ?? '')
  const runs = []
  let cursor = 0
  for (const match of text.matchAll(/\d[\d-]*\d/g)) {
    if (match.index > cursor) runs.push({ text: text.slice(cursor, match.index), number: false })
    runs.push({ text: match[0], number: true })
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) runs.push({ text: text.slice(cursor), number: false })
  return runs
}

/**
 * A right-to-left line with each number in it (a phone, a dashed code) kept
 * whole and left to right: isolated by Unicode controls in the text itself,
 * its hyphens joined, so the line stays one text node. Not an inline element:
 * Chrome can drop a glyph at the start of a wrapped line when an element with
 * `dir` follows on that line ("בפקס" painted as "בקס" before a phone number in
 * a `<span dir="ltr">`).
 */
export function isolateNumbers(value) {
  return numberRuns(value)
    .map(run => (run.number ? `\u2066${run.text.replace(/-/g, '\u2060-\u2060')}\u2069` : run.text))
    .join('')
}

/**
 * A phrase quoted the Israeli way, in straight quotes ("…"). Gershayim inside
 * it stay as ״, so they never read as the quote's end: "אני הח״מ".
 */
export function quotePhrase(value) {
  const text = String(value ?? '').replace(/(?<=[\u05D0-\u05EA])"(?=[\u05D0-\u05EA])/gu, '״')
  return `"${text}"`
}

/**
 * Typographic quotation marks („“”«») as the straight ones Israelis type, so
 * a model's answer quotes the way the rest of the studio does.
 */
export function straightQuotes(value) {
  return typeof value === 'string' ? value.replace(/[„“”«»]/g, '"') : value
}

/**
 * A short quoted phrase kept on one line ("בדואר, בפקס או" never broken
 * mid-quote); a long one may still wrap, rather than overflow its card.
 */
export function keepTogether(value, max = 26) {
  return typeof value === 'string' && value.length <= max ? value.replace(/ /g, '\u00A0') : value
}

/** A title's spaced dash stays with the words on both its sides, so a line never ends or starts with it. */
export function keepDash(text) {
  return String(text ?? '').replace(/\s+([—–-])\s+/g, '\u00A0$1\u00A0')
}

/**
 * A title as a card shows it: its spaced dash (« – », « — » or « - ») kept
 * with the word before it, so a wrapped title never starts a line with the
 * dash, where it would read as a list's bullet ("בקשה לבדיקת חוב" / "– למעסיק").
 * The line may still break after the dash, which a narrow card needs.
 */
export function keepDashWithWord(title) {
  return String(title ?? '').replace(/ +([-–—]) /g, '\u00A0$1 ')
}

export function isolate(value) {
  return typeof value === 'string' && value ? `\u2068${value}\u2069` : value
}

/**
 * A request as a person wrote it, for display in a right-to-left line. Star
 * codes ("*6050") are written number-first in Israel; a left-to-right mark
 * before the star keeps it in front of the digits.
 */
export function requestText(text) {
  return String(text ?? '').replace(/(^|[^\u200E])\*(?=\d)/g, '$1\u200E*')
}

/**
 * The direction of a label that may begin with a Latin word ("PDF לא נגיש"):
 * any Hebrew or Arabic letter makes it read right to left, where `dir="auto"`
 * would take the first word's direction and turn the phrase around.
 */
export function textDir(text) {
  return /[\u0590-\u05FF\u0600-\u06FF]/u.test(String(text ?? '')) ? 'rtl' : 'auto'
}

// The rule is app-wide, so it lives with the other bidi helpers.
export { fieldDir } from '../bidi.js'
