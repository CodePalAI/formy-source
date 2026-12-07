import { normalizeAnalyticsDate } from '../analytics/admin-analytics.js'
import { AUDIT_TIME_ZONE, zonedDateInput, zonedDayBoundary } from './audit.js'

export const ACTIVATION_TIME_ZONE = AUDIT_TIME_ZONE
export const MAX_ACTIVATION_SIGNUP_DAYS = 93
export const MAX_ACTIVATION_OBSERVATION_DAYS = 366
const DAY_MS = 86400000

/** Strict calendar timestamps, matching ActivationReportWindow (including whole seconds). */
export function activationTimestamp(value) {
  if (typeof value !== 'string') return ''
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
  if (!match || match[0] !== value || !normalizeAnalyticsDate(match[1])) return ''
  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString().replace('.000Z', 'Z') : ''
}

export function activationNow(now = Date.now()) {
  return new Date(Math.floor(now / 1000) * 1000).toISOString().replace('.000Z', 'Z')
}

export function defaultActivationDraft(now = Date.now()) {
  const to = zonedDateInput(now, ACTIVATION_TIME_ZONE)
  // Shift the calendar date, not the instant: a local day can have 23 or 25 hours.
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 28 * DAY_MS).toISOString().slice(0, 10)
  return { from, to, as_of: activationNow(now) }
}

export function activationBoundsError(bounds, now = Date.now()) {
  const from = activationTimestamp(bounds?.from)
  const to = activationTimestamp(bounds?.to)
  const asOf = activationTimestamp(bounds?.as_of)
  if (!from || !to || !asOf) return 'timestamp'
  const start = Date.parse(from)
  const end = Date.parse(to)
  const observed = Date.parse(asOf)
  if (start >= end) return 'order'
  if (end > observed) return 'observation_before_end'
  if (observed > now) return 'future'
  if (end - start > MAX_ACTIVATION_SIGNUP_DAYS * DAY_MS) return 'signup_span'
  if (observed - start > MAX_ACTIVATION_OBSERVATION_DAYS * DAY_MS) return 'observation_span'
  return ''
}

/** Both date selectors mean start-of-day; `to` is excluded, never end-of-day. */
export function activationDraftBounds(draft, now = Date.now()) {
  const from = normalizeAnalyticsDate(draft?.from)
  const to = normalizeAnalyticsDate(draft?.to)
  if (!from || !to) return { error: 'date', bounds: null }

  const bounds = {
    from: zonedDayBoundary(from, { timeZone: ACTIVATION_TIME_ZONE }).replace('.000Z', 'Z'),
    to: zonedDayBoundary(to, { timeZone: ACTIVATION_TIME_ZONE }).replace('.000Z', 'Z'),
    as_of: activationTimestamp(draft?.as_of),
  }
  if (zonedDateInput(bounds.from, ACTIVATION_TIME_ZONE) !== from || zonedDateInput(bounds.to, ACTIVATION_TIME_ZONE) !== to) {
    return { error: 'date', bounds: null }
  }
  const error = activationBoundsError(bounds, now)
  return { error, bounds: error ? null : bounds }
}

export function sameActivationBounds(left, right) {
  return ['from', 'to', 'as_of'].every((field) => {
    const value = activationTimestamp(left?.[field])
    return value !== '' && value === activationTimestamp(right?.[field])
  })
}
