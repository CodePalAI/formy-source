import { formatCalendarDate, parseTimestamp } from '../timestamps.js'

export const DEFAULT_ANALYTICS_RANGE = '30d'

export const ANALYTICS_RANGE_VALUES = [
  '24h',
  '3d',
  '7d',
  '14d',
  '30d',
  '90d',
  '1y',
  'all',
]

/**
 * A hand-picked window. Deliberately *not* in `ANALYTICS_RANGE_VALUES`: that
 * list drives the preset buttons, and "custom" is not a preset — it is the
 * escape hatch from them, with its own control and its own `from`/`to` pair.
 */
export const CUSTOM_ANALYTICS_RANGE = 'custom'

const RANGE_ALIASES = {
  '1d': '24h',
  '12m': '1y',
}

export function normalizeAnalyticsRange(value, fallback = DEFAULT_ANALYTICS_RANGE) {
  const candidate = Array.isArray(value) ? value[0] : value
  if (typeof candidate !== 'string') return fallback

  const normalized = candidate.trim().toLowerCase()
  if (!normalized) return fallback

  const canonical = RANGE_ALIASES[normalized] || normalized
  if (canonical === CUSTOM_ANALYTICS_RANGE) return CUSTOM_ANALYTICS_RANGE

  return ANALYTICS_RANGE_VALUES.includes(canonical) ? canonical : fallback
}

/**
 * `YYYY-MM-DD`, the only shape the server accepts and the only one an
 * `<input type="date">` emits. Anything else is treated as absent rather than
 * guessed at, so a hand-edited URL cannot produce a window nobody chose.
 */
export function normalizeAnalyticsDate(value) {
  const candidate = Array.isArray(value) ? value[0] : value
  if (typeof candidate !== 'string') return ''

  const trimmed = candidate.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return ''

  const parsed = new Date(`${trimmed}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return ''

  // Round-tripping catches the impossible dates the regex happily accepts,
  // like 2026-02-31, which `Date` silently rolls forward into March.
  return parsed.toISOString().slice(0, 10) === trimmed ? trimmed : ''
}

export function compareMetric(currentValue, previousValue, isAvailable = true) {
  const current = Number(currentValue)
  const previous = Number(previousValue)

  if (!isAvailable || !Number.isFinite(current) || !Number.isFinite(previous)) {
    return { status: 'unavailable', percent: null, absolute: null }
  }

  const absolute = current - previous
  if (previous === 0) {
    if (current === 0) {
      return { status: 'flat', percent: 0, absolute }
    }

    return { status: 'new', percent: null, absolute }
  }

  const percent = Math.round((absolute / previous) * 100)
  return {
    status: percent === 0 ? 'flat' : percent > 0 ? 'up' : 'down',
    percent,
    absolute,
  }
}

export function compareRate(
  currentNumerator,
  currentDenominator,
  previousNumerator,
  previousDenominator,
  isAvailable = true,
) {
  const currentBase = Number(currentDenominator)
  const previousBase = Number(previousDenominator)
  if (!isAvailable || currentBase <= 0 || previousBase <= 0) {
    return { status: 'unavailable', points: null }
  }

  const currentRate = Number(currentNumerator) / currentBase
  const previousRate = Number(previousNumerator) / previousBase
  const points = Math.round((currentRate - previousRate) * 1000) / 10

  return {
    status: points === 0 ? 'flat' : points > 0 ? 'up' : 'down',
    points,
  }
}

export function summarizeSeries(points = []) {
  if (!Array.isArray(points) || points.length === 0) {
    return { total: 0, average: 0, peak: 0, peakAt: null, complete: 0, partial: 0 }
  }

  const normalized = points.map((point) => ({
    date: point?.date || null,
    count: Number.isFinite(Number(point?.count)) ? Number(point.count) : 0,
    partial: Boolean(point?.partial),
  }))
  const total = normalized.reduce((sum, point) => sum + point.count, 0)
  // A bucket that is still filling up is not comparable with the finished ones:
  // averaging it in drags the mean down and it can never win the peak fairly.
  const complete = normalized.filter((point) => !point.partial)
  const measurable = complete.length ? complete : normalized
  const measurableTotal = measurable.reduce((sum, point) => sum + point.count, 0)
  const peakPoint = measurable.reduce(
    (peak, point) => (point.count > peak.count ? point : peak),
    measurable[0],
  )

  return {
    total,
    average: Math.round((measurableTotal / measurable.length) * 10) / 10,
    peak: peakPoint.count,
    peakAt: peakPoint.date,
    complete: complete.length,
    partial: normalized.length - complete.length,
  }
}

export function missingAnalyticsSections(payload) {
  if (!payload || typeof payload !== 'object') return []

  return [
    'signups',
    'product',
    'acquisition',
    'funnel',
    'retention',
    'revenue',
    'engagement',
    'email_verification',
    'coverage',
  ].filter((section) => !payload[section] || typeof payload[section] !== 'object')
}

/**
 * Emptiness is a statement about the *selected range*, so it may only consider
 * range-scoped values. MRR and MAU are snapshots of right now: including them
 * meant a quiet week on an install with a single paying customer rendered
 * charts with an empty axis instead of saying "nothing happened here".
 */
export function isAnalyticsEmpty(payload) {
  if (!payload || typeof payload !== 'object') return true

  const values = [
    payload.signups?.total_in_range,
    payload.product?.submissions?.total_in_range,
    payload.product?.forms_created?.total_in_range,
    payload.product?.active_forms,
    payload.funnel?.signed_up,
    payload.revenue?.new_in_range,
    payload.revenue?.churned_in_range,
  ]

  return values.every((value) => Number(value || 0) === 0)
}

const DEFAULT_TIMEZONE = 'Asia/Jerusalem'

function bucketFormatOptions(granularity) {
  if (granularity === 'hour' || /^\d+_hours$/.test(granularity || '')) {
    return { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
  }

  if (['month', 'quarter'].includes(granularity)) {
    return { month: 'short', year: 'numeric' }
  }

  if (granularity === 'year') {
    return { year: 'numeric' }
  }

  return { day: 'numeric', month: 'short' }
}

export function formatBucketLabel(value, granularity, locale = 'he-IL', timeZone = DEFAULT_TIMEZONE) {
  const date = parseTimestamp(value)
  if (!date) return formatCalendarDate(value, locale, bucketFormatOptions(granularity)) || String(value || '')

  return new Intl.DateTimeFormat(locale, {
    ...bucketFormatOptions(granularity),
    timeZone: timeZone || DEFAULT_TIMEZONE,
  }).format(date)
}

/**
 * The unambiguous form used in tooltips and the data-table fallback: a short
 * axis tick reads "30 ביולי", which is not enough to act on when the range
 * spans more than one year.
 */
export function formatBucketTitle(value, granularity, locale = 'he-IL', timeZone = DEFAULT_TIMEZONE) {
  const isHourly = granularity === 'hour' || /^\d+_hours$/.test(granularity || '')
  const options = isHourly
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : ['month', 'quarter'].includes(granularity)
        ? { month: 'long', year: 'numeric' }
        : granularity === 'year'
          ? { year: 'numeric' }
          : { dateStyle: 'full' }

  const date = parseTimestamp(value)
  if (!date) return formatCalendarDate(value, locale, options) || String(value || '')

  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: timeZone || DEFAULT_TIMEZONE,
  }).format(date)
}

/**
 * Pairs the current window with the previous one point-for-point. The two
 * series always carry the same bucket count, but the previous window has its
 * own dates — the overlay must be indexed, never date-matched, or a 30-day
 * comparison across a month boundary silently drops points.
 *
 * @returns {{values: number[], titles: string[]}}
 */
export function alignPreviousSeries(currentPoints = [], previousPoints = []) {
  const current = Array.isArray(currentPoints) ? currentPoints : []
  const previous = Array.isArray(previousPoints) ? previousPoints : []

  return {
    values: current.map((_, index) => {
      const point = previous[index]
      return point === undefined ? null : Number(point?.count || 0)
    }),
    dates: current.map((_, index) => previous[index]?.date || null),
  }
}
