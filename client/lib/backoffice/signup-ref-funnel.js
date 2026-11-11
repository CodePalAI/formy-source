import { normalizeAnalyticsDate } from '../analytics/admin-analytics.js'
import { ACTIVATION_TIME_ZONE, activationBoundsError, activationDraftBounds, activationNow, activationTimestamp } from './activation-range.js'
import { zonedDateInput, zonedDayBoundary } from './audit.js'

/**
 * Signups → activated → first signed document → paid by signup CTA ref
 * (`GET /admin/analytics/signup-refs`, SignupRefFunnelReport on the API).
 *
 * The reader rebuilds the aggregate from the known contract before anything
 * renders it: unknown keys are dropped, counts must be non-negative integers,
 * rates must match their counts, and rows must add up to their totals.
 */

export const SIGNUP_REF_FUNNEL_CONTRACT = 'signup-ref-funnel-v1'
export const SIGNUP_REF_FUNNEL_MODES = ['range', 'compare']
export const SIGNUP_REF_HORIZONS = ['d7', 'd30', 'as_of']
export const SIGNUP_REF_STAGES = ['activated', 'signed_document', 'paid']
export const SIGNUP_REF_SPECIAL_LABELS = ['unknown', 'none', 'other_recorded']
export const MAX_SIGNUP_REF_WINDOW_DAYS = 93
const MAX_ROWS = 5000
const DAY_MS = 86400000
const REF_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/
const STAGE_STATUSES = ['observed_lower_bound', 'no_eligible_accounts', 'unavailable']

function invalidReport() {
  return Object.assign(new Error('Invalid signup ref funnel aggregate'), { code: 'invalid_signup_ref_report' })
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalidReport()
  return value
}

function unit(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw invalidReport()
  return value
}

/** The canonical prefix filter (lowercase, `-` folded to `_`), '' for none, or null when invalid. */
export function signupRefPrefix(value) {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string') return null
  const prefix = value.trim().toLowerCase().replaceAll('-', '_')
  if (prefix === '') return ''
  return prefix.length <= 96 && /^[a-z][a-z0-9_]*$/.test(prefix) ? prefix : null
}

function label(value) {
  if (typeof value !== 'string' || !(SIGNUP_REF_SPECIAL_LABELS.includes(value) || (value.length <= 96 && REF_PATTERN.test(value)))) {
    throw invalidReport()
  }
  return value
}

function stage(raw, denominator, unavailable) {
  const status = raw?.status
  if (!STAGE_STATUSES.includes(status)) throw invalidReport()
  if (unavailable || status === 'unavailable') {
    if (!unavailable || status !== 'unavailable' || raw.count !== null || raw.rate !== null) throw invalidReport()
    return { status, reason: typeof raw.reason === 'string' ? raw.reason : null, count: null, rate: null, interval: null }
  }
  if (status !== (denominator === 0 ? 'no_eligible_accounts' : 'observed_lower_bound')) throw invalidReport()
  const value = count(raw.count)
  if (value > denominator) throw invalidReport()
  if (denominator === 0) {
    if (raw.rate !== null || value !== 0) throw invalidReport()
    return { status, reason: null, count: 0, rate: null, interval: null }
  }
  const rate = unit(raw.rate)
  if (Math.abs(rate - value / denominator) > 0.0000501) throw invalidReport()
  const low = unit(raw.interval?.low)
  const high = unit(raw.interval?.high)
  if (low > high) throw invalidReport()
  return { status, reason: null, count: value, rate, interval: { low, high } }
}

function group(raw, threshold) {
  const signups = count(raw?.signups)
  const result = { signups }
  for (const horizon of SIGNUP_REF_HORIZONS) {
    const eligible = count(raw?.[horizon]?.eligible_accounts)
    const immature = count(raw?.[horizon]?.immature_accounts)
    if (eligible + immature !== signups || (horizon === 'as_of' && immature !== 0)) throw invalidReport()
    const small = eligible < threshold
    if (raw[horizon].small_sample !== small) throw invalidReport()
    result[horizon] = { eligible_accounts: eligible, immature_accounts: immature, small_sample: small }
    for (const name of SIGNUP_REF_STAGES) {
      result[horizon][name] = stage(raw[horizon][name], eligible, name === 'paid' && horizon !== 'as_of')
    }
  }
  return result
}

function addsUp(rows, totals) {
  const sum = (pick) => rows.reduce((total, row) => total + pick(row), 0)
  if (sum((row) => row.signups) !== totals.signups) return false
  return SIGNUP_REF_HORIZONS.every((horizon) => sum((row) => row[horizon].eligible_accounts) === totals[horizon].eligible_accounts
    && SIGNUP_REF_STAGES.every((name) => totals[horizon][name].count === null
      || sum((row) => row[horizon][name].count) === totals[horizon][name].count))
}

function window(raw, threshold) {
  if (!Array.isArray(raw?.rows) || raw.rows.length > MAX_ROWS) throw invalidReport()
  const from = activationTimestamp(raw.signup_from)
  const to = activationTimestamp(raw.signup_to_exclusive)
  const observed = activationTimestamp(raw.observed_at)
  if (!from || !to || !observed || Date.parse(from) >= Date.parse(to) || Date.parse(to) > Date.parse(observed)) throw invalidReport()
  const rows = raw.rows.map((row) => ({ signup_ref: label(row?.signup_ref), ...group(row, threshold) }))
  const totals = group(raw.totals, threshold)
  const cohort = count(raw.cohort_accounts)
  const matched = count(raw.matched_accounts)
  const unknown = count(raw.unknown_ref_accounts)
  if (
    new Set(rows.map((row) => row.signup_ref)).size !== rows.length
    || matched !== totals.signups || matched > cohort || unknown > cohort || !addsUp(rows, totals)
  ) throw invalidReport()
  return {
    signup_from: from,
    signup_to_exclusive: to,
    observed_at: observed,
    excluded_accounts: {
      base_policy: count(raw.excluded_accounts?.base_policy),
      retained_staff_role: count(raw.excluded_accounts?.retained_staff_role),
    },
    cohort_accounts: cohort,
    unknown_ref_accounts: unknown,
    matched_accounts: matched,
    totals,
    rows,
  }
}

function delta(raw, before, after) {
  const signups = after.signups - before.signups
  if (raw?.signups !== signups) throw invalidReport()
  const change = before.signups === 0 ? null : signups / before.signups
  if (change === null ? raw.signups_change !== null : (typeof raw.signups_change !== 'number' || Math.abs(raw.signups_change - change) > 0.0000501)) {
    throw invalidReport()
  }
  const result = { signups, signups_change: change === null ? null : raw.signups_change }
  for (const horizon of SIGNUP_REF_HORIZONS) {
    result[horizon] = {}
    for (const name of SIGNUP_REF_STAGES) {
      const b = before[horizon]
      const a = after[horizon]
      const observed = b[name].rate !== null && a[name].rate !== null
      const expected = observed ? a[name].count / a.eligible_accounts - b[name].count / b.eligible_accounts : null
      const value = raw?.[horizon]?.[name]?.rate_delta
      const comparable = raw?.[horizon]?.[name]?.comparable
      if (
        (expected === null ? value !== null : (typeof value !== 'number' || Math.abs(value - expected) > 0.0000501))
        || comparable !== (observed && !a.small_sample && !b.small_sample)
      ) throw invalidReport()
      result[horizon][name] = { rate_delta: value, comparable }
    }
  }
  return result
}

function emptyGroup(threshold) {
  const horizon = { eligible_accounts: 0, immature_accounts: 0, small_sample: threshold > 0 }
  return {
    signups: 0,
    ...Object.fromEntries(SIGNUP_REF_HORIZONS.map((key) => [key, {
      ...horizon,
      ...Object.fromEntries(SIGNUP_REF_STAGES.map((name) => [name, name === 'paid' && key !== 'as_of'
        ? { status: 'unavailable', reason: 'capture_time_not_recorded', count: null, rate: null, interval: null }
        : { status: 'no_eligible_accounts', reason: null, count: 0, rate: null, interval: null }])),
    }])),
  }
}

/**
 * Validate a request: range needs from < to <= as_of <= now within the
 * activation report's spans; compare needs a split before as_of and 1-93 days.
 */
export function signupRefFunnelRequestError(request, now = Date.now()) {
  if (!SIGNUP_REF_FUNNEL_MODES.includes(request?.mode)) return 'mode'
  if (signupRefPrefix(request.ref_prefix) === null) return 'prefix'
  if (request.mode === 'range') return activationBoundsError(request, now)
  const split = activationTimestamp(request.split_at)
  const asOf = activationTimestamp(request.as_of)
  if (!split || !asOf) return 'timestamp'
  const days = Number(request.window_days)
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_SIGNUP_REF_WINDOW_DAYS) return 'window_days'
  if (Date.parse(asOf) > now) return 'future'
  if (Date.parse(split) >= Date.parse(asOf)) return 'split_after_as_of'
  return ''
}

export function defaultSignupRefFunnelDraft(now = Date.now()) {
  const today = zonedDateInput(now, ACTIVATION_TIME_ZONE)
  const shift = (days) => new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10)
  return {
    mode: 'range',
    from: shift(28),
    to: today,
    split: shift(14),
    window_days: '14',
    as_of: activationNow(now),
    ref_prefix: '',
  }
}

/** Turn form input into an API request. Dates mean start of day in the report timezone. */
export function signupRefFunnelDraftRequest(draft, now = Date.now()) {
  const prefix = signupRefPrefix(draft?.ref_prefix)
  if (prefix === null) return { error: 'prefix', request: null }
  if (draft?.mode === 'compare') {
    const split = normalizeAnalyticsDate(draft.split)
    const splitAt = split ? zonedDayBoundary(split, { timeZone: ACTIVATION_TIME_ZONE }).replace('.000Z', 'Z') : ''
    if (!splitAt || zonedDateInput(splitAt, ACTIVATION_TIME_ZONE) !== split) return { error: 'date', request: null }
    const days = /^\d{1,3}$/.test(String(draft.window_days ?? '').trim()) ? Number(String(draft.window_days).trim()) : NaN
    const request = { mode: 'compare', split_at: splitAt, window_days: days, as_of: activationTimestamp(draft.as_of), ref_prefix: prefix }
    const error = signupRefFunnelRequestError(request, now)
    return { error, request: error ? null : request }
  }
  const range = activationDraftBounds(draft, now)
  if (!range.bounds) return { error: range.error, request: null }
  return { error: '', request: { mode: 'range', ...range.bounds, ref_prefix: prefix } }
}

/** Query parameters for the endpoint: only the fields the mode accepts. */
export function signupRefFunnelParams(request) {
  const params = request.mode === 'compare'
    ? { mode: 'compare', split_at: request.split_at, window_days: request.window_days, as_of: request.as_of }
    : { mode: 'range', from: request.from, to: request.to, as_of: request.as_of }
  return request.ref_prefix ? { ...params, ref_prefix: request.ref_prefix } : params
}

export function sameSignupRefFunnelRequest(left, right) {
  if (!left || !right || left.mode !== right.mode || (signupRefPrefix(left.ref_prefix) || '') !== (signupRefPrefix(right.ref_prefix) || '')) return false
  const fields = left.mode === 'compare' ? ['split_at', 'as_of'] : ['from', 'to', 'as_of']
  return fields.every((field) => activationTimestamp(left[field]) !== '' && activationTimestamp(left[field]) === activationTimestamp(right[field]))
    && (left.mode !== 'compare' || Number(left.window_days) === Number(right.window_days))
}

/** Rebuild a bounded aggregate before caching or rendering; never coerce missing counts to zero. */
export function readSignupRefFunnel(raw, request) {
  const threshold = raw?.small_sample_threshold
  if (
    raw?.contract !== SIGNUP_REF_FUNNEL_CONTRACT || raw?.mode !== request?.mode
    || !Number.isSafeInteger(threshold) || threshold < 1
    || (raw.ref_prefix ?? '') !== (signupRefPrefix(request.ref_prefix) || '')
  ) throw invalidReport()
  const scope = { contract: SIGNUP_REF_FUNNEL_CONTRACT, mode: raw.mode, ref_prefix: raw.ref_prefix ?? null, small_sample_threshold: threshold }

  if (raw.mode === 'range') {
    const result = { ...scope, window: window(raw.window, threshold) }
    if (!sameSignupRefFunnelRequest(request, {
      mode: 'range', ref_prefix: request.ref_prefix,
      from: result.window.signup_from, to: result.window.signup_to_exclusive, as_of: result.window.observed_at,
    })) throw invalidReport()
    return result
  }

  const before = window(raw.before, threshold)
  const after = window(raw.after, threshold)
  const seconds = count(raw.window_seconds)
  const followUp = count(raw.follow_up_seconds)
  const span = (part) => (Date.parse(part.signup_to_exclusive) - Date.parse(part.signup_from)) / 1000
  if (
    activationTimestamp(raw.split_at) !== after.signup_from || before.signup_to_exclusive !== after.signup_from
    || raw.window_days !== Number(request.window_days) || span(before) !== seconds || span(after) !== seconds
    || raw.window_clipped !== (seconds < raw.window_days * 86400)
    || (Date.parse(after.observed_at) - Date.parse(after.signup_to_exclusive)) / 1000 !== followUp
    || (Date.parse(before.observed_at) - Date.parse(before.signup_to_exclusive)) / 1000 !== followUp
    || !sameSignupRefFunnelRequest(request, {
      mode: 'compare', ref_prefix: request.ref_prefix, split_at: raw.split_at, window_days: raw.window_days, as_of: after.observed_at,
    })
    || !Array.isArray(raw.comparison?.rows) || raw.comparison.rows.length > MAX_ROWS * 2
  ) throw invalidReport()

  const befores = new Map(before.rows.map((row) => [row.signup_ref, row]))
  const afters = new Map(after.rows.map((row) => [row.signup_ref, row]))
  const refs = new Set([...befores.keys(), ...afters.keys()])
  const rows = raw.comparison.rows.map((row) => {
    const ref = label(row?.signup_ref)
    const b = befores.get(ref) || emptyGroup(threshold)
    const a = afters.get(ref) || emptyGroup(threshold)
    return { signup_ref: ref, before: b, after: a, delta: delta(row?.delta, b, a) }
  })
  if (rows.length !== refs.size || new Set(rows.map((row) => row.signup_ref)).size !== rows.length
    || rows.some((row) => !refs.has(row.signup_ref))) throw invalidReport()

  return {
    ...scope,
    split_at: after.signup_from,
    window_days: raw.window_days,
    window_seconds: seconds,
    window_clipped: raw.window_clipped,
    follow_up_seconds: followUp,
    before,
    after,
    comparison: { totals: delta(raw.comparison.totals, before.totals, after.totals), rows },
  }
}

export function signupRefFunnelError(error) {
  const status = Number(error?.statusCode || error?.status || error?.response?.status)
  if (status === 401 || status === 419) return 'unauthenticated'
  if (status === 403) return 'forbidden'
  if (status === 422) {
    const errors = error?.data?.errors || error?.response?._data?.errors || {}
    const messages = [...(errors.from || []), ...(errors.split_at || [])]
    return messages.some((message) => typeof message === 'string' && /^Narrow the cohort: maximum /.test(message))
      ? 'oversized' : 'bounds'
  }
  if (status === 429) return 'throttled'
  if (error?.code === 'invalid_signup_ref_request') return 'bounds'
  return error?.code === 'invalid_signup_ref_report' ? 'invalid_response' : 'request'
}

/** A rate as a percentage with one decimal, or null. */
export function signupRefPercent(rate) {
  return typeof rate === 'number' && Number.isFinite(rate) ? Math.round(rate * 1000) / 10 : null
}

/** A rate delta in percentage points with one decimal, or null. */
export function signupRefPoints(delta) {
  return typeof delta === 'number' && Number.isFinite(delta) ? Math.round(delta * 1000) / 10 : null
}
