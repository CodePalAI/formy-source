/**
 * Number formatting for the Summary tab's numeric cards and breakdowns.
 *
 * The API reports how many decimals the answers carry (`decimals`) and what
 * kind of quantity the field holds (`kind`): a `quantity` is added up, a
 * `measure` (a scale, a slider, a date part) is averaged, and a `duration` is a
 * number of seconds shown the way the calculated field itself shows it.
 */
import { formatDuration } from '~/lib/forms/computed/formatDuration.js'
import { isValidDisplayTemplate } from '~/lib/forms/computed/timeDifference.js'

const DISPLAY_TEMPLATE_TOKEN = '{value}'
const CURRENCY_SIGNS = /[₪$€£]/u
const AFFIX_MAX_LENGTH = 6

export const SUMMARY_KINDS = Object.freeze(['quantity', 'measure', 'duration'])

export function summaryKind(data) {
  return SUMMARY_KINDS.includes(data?.kind) ? data.kind : 'measure'
}

function numberLocale(locale) {
  return locale === 'en' ? 'en-US' : 'he-IL'
}

/**
 * A unit worth repeating on a total, read from a calculated field's display
 * template. A template that only wraps the number ("{value} ₪", "₪{value}",
 * "{value} ק״ג") lends its affix; a sentence ("שהיתם אצלנו {value}") describes
 * one response, so only a currency sign in it carries over.
 */
export function unitFromDisplayTemplate(template) {
  if (!isValidDisplayTemplate(template)) return null
  const [before, ...rest] = template.split(DISPLAY_TEMPLATE_TOKEN)
  const after = rest.join(DISPLAY_TEMPLATE_TOKEN)
  const isAffix = rest.length === 1
    && before.trim().length <= AFFIX_MAX_LENGTH
    && after.trim().length <= AFFIX_MAX_LENGTH
  if (isAffix && (before.trim() || after.trim())) {
    return { before: before.trimStart(), after: after.trimEnd() }
  }
  const sign = template.match(CURRENCY_SIGNS)?.[0]
  if (!sign) return null
  return template.indexOf(sign) < template.indexOf(DISPLAY_TEMPLATE_TOKEN)
    ? { before: sign, after: '' }
    : { before: '', after: ` ${sign}` }
}

/**
 * Answers written with two or more decimals (amounts, mostly) keep that many on
 * every total, so a column of sums lines up as 700.00 and 1,200.50. Answers
 * with one decimal only show it where there is one: 700 and 1,200.5, not 700.0.
 */
export function formatSummaryNumber(value, { decimals = 0, locale = 'he', unit = null, maxDecimals = null } = {}) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '–'
  const fraction = Math.max(0, Math.min(Number(decimals) || 0, 6))
  const fixed = maxDecimals === null && fraction >= 2
  const text = new Intl.NumberFormat(numberLocale(locale), {
    minimumFractionDigits: fixed ? fraction : 0,
    maximumFractionDigits: maxDecimals === null ? fraction : Math.max(fraction, maxDecimals),
  }).format(Number(value))
  return unit ? `${unit.before}${text}${unit.after}` : text
}

/**
 * Formats every value of one numeric card or breakdown: totals and extremes
 * with the answers' own decimals, averages with up to two more, durations the
 * way the calculated field formats them.
 *
 * The number comes back without its unit: `unit` is drawn beside the number's
 * LTR isolate rather than inside it, so a shekel sign keeps the place a Hebrew
 * reader expects ("88.80 ₪" reads with the sign at the line's end).
 */
export function summaryValueFormatter(property, data, locale = 'he') {
  const kind = summaryKind(data)
  if (kind === 'duration') {
    const options = {
      format: property?.output_format,
      style: property?.duration_style,
      hideZeroUnits: property?.hide_zero_units,
      locale,
    }
    const format = value => (value === null || value === undefined ? '–' : (formatDuration(value, options) ?? '–'))
    // Only the clock read-out (152:30) is a bare number; the others carry words.
    return { kind, total: format, average: format, extreme: format, ltr: options.format === 'clock', unit: null }
  }
  const unit = property?.type === 'computed' ? unitFromDisplayTemplate(property?.display_template) : null
  // Money is written in agorot, whatever a formula's float left behind.
  const isMoney = Boolean(unit && CURRENCY_SIGNS.test(`${unit.before}${unit.after}`))
  const decimals = isMoney ? 2 : Number(data?.decimals) || 0
  return {
    kind,
    total: value => formatSummaryNumber(value, { decimals, locale }),
    average: value => formatSummaryNumber(value, isMoney ? { decimals: 2, locale } : { decimals: 0, maxDecimals: 2, locale }),
    extreme: value => formatSummaryNumber(value, { decimals, locale }),
    ltr: true,
    unit,
  }
}

export function formatCount(value, locale = 'he') {
  return new Intl.NumberFormat(numberLocale(locale)).format(Number(value) || 0)
}

/** `2026-10` → "אוקטובר 2026" (or "October 2026"). */
export function formatMonthKey(key, locale = 'he') {
  const match = /^(\d{4})-(\d{2})$/.exec(String(key ?? ''))
  if (!match) return String(key ?? '')
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  return new Intl.DateTimeFormat(numberLocale(locale), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
}

/** A breakdown group's label as the owner reads it. */
export function breakdownGroupLabel(group, byType, t, locale = 'he') {
  if (byType === 'boolean') {
    return group?.key === 'true'
      ? t('forms.stats.summary.breakdown_checked')
      : t('forms.stats.summary.breakdown_unchecked')
  }
  if (byType === 'month') return formatMonthKey(group?.key, locale)
  return group?.label ?? group?.key ?? ''
}

/** The share of the total a group holds, as a whole percentage for the bar and the cell. */
export function breakdownShare(value, total) {
  const whole = Number(total)
  const part = Number(value)
  if (!Number.isFinite(whole) || whole <= 0 || !Number.isFinite(part) || part <= 0) return 0
  return Math.min(100, Math.round((part / whole) * 100))
}

/** The browser's IANA time zone, so a picked day means the viewer's day. */
export function viewerTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem'
  } catch {
    return 'Asia/Jerusalem'
  }
}

/** A local calendar day as YYYY-MM-DD; `toISOString()` would give the UTC day. */
export function localDateString(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
