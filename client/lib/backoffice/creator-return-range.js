import { normalizeAnalyticsDate } from '../analytics/admin-analytics.js'
import { zonedDateInput, zonedDayBoundary } from './audit.js'
import { ACTIVATION_TIME_ZONE, activationNow, activationTimestamp, sameActivationBounds } from './activation-range.js'

export const RETURN_TIME_ZONE = ACTIVATION_TIME_ZONE
export const RETURN_MAX_COHORT_DAYS = 93
export const RETURN_MAX_HISTORY_DAYS = 366
export const RETURN_DEFAULT_LOOKBACK_DAYS = 90
const DAY_MS = 86400000

function calendarOffset(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

export function defaultCreatorReturnDraft(now = Date.now()) {
  const asOf = activationNow(now)
  // Cut by elapsed time before rounding to local midnight, including across DST.
  const matureEnd = zonedDateInput(Date.parse(asOf) - 30 * DAY_MS, RETURN_TIME_ZONE)
  const from = calendarOffset(matureEnd, -28)
  return {
    from,
    to: calendarOffset(matureEnd, -1),
    as_of: asOf,
    history_from: calendarOffset(from, -RETURN_DEFAULT_LOOKBACK_DAYS),
  }
}

export function creatorReturnBoundsError(bounds, now = Date.now()) {
  const fields = ['from', 'to', 'as_of', 'history_from']
  const normalized = fields.map((key) => activationTimestamp(bounds?.[key]))
  if (normalized.some((value) => !value)) return 'timestamp'
  const [from, to, asOf, historyFrom] = normalized.map(Date.parse)
  if (historyFrom > from) return 'history_order'
  if (from >= to) return 'order'
  if (to > asOf) return 'observation_before_end'
  if (asOf > now) return 'future'
  if (to - from > RETURN_MAX_COHORT_DAYS * DAY_MS) return 'cohort_span'
  if (asOf - historyFrom > RETURN_MAX_HISTORY_DAYS * DAY_MS) return 'history_span'
  return ''
}

/** Return-report UI days are inclusive; the API end is the following local midnight. */
export function creatorReturnDraftBounds(draft, now = Date.now()) {
  const from = normalizeAnalyticsDate(draft?.from)
  const to = normalizeAnalyticsDate(draft?.to)
  const historyFrom = normalizeAnalyticsDate(draft?.history_from)
  if (!from || !to || !historyFrom) return { bounds: null, error: 'date' }
  const dates = { from, to: calendarOffset(to, 1), history_from: historyFrom }
  const bounds = { as_of: activationTimestamp(draft?.as_of) }
  for (const [field, date] of Object.entries(dates)) {
    bounds[field] = zonedDayBoundary(date, { timeZone: RETURN_TIME_ZONE }).replace('.000Z', 'Z')
    if (zonedDateInput(bounds[field], RETURN_TIME_ZONE) !== date) return { bounds: null, error: 'date' }
  }
  const error = creatorReturnBoundsError(bounds, now)
  return { bounds: error ? null : bounds, error }
}

export function sameCreatorReturnBounds(left, right) {
  const history = activationTimestamp(left?.history_from)
  return history !== '' && history === activationTimestamp(right?.history_from) && sameActivationBounds(left, right)
}
