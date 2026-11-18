/**
 * /admin/costs, read for its page (`GET /admin/costs`). Pure: the page, the
 * console wrapper's badge and the tests share it.
 *
 * Every number comes from the server. This file only decides how a status
 * looks, which words explain it, and how an amount is written.
 */

export const COST_STATUSES = ['critical', 'low', 'error', 'setup', 'unknown', 'ok', 'inactive']

export const ATTENTION_STATUSES = ['critical', 'low', 'error']

const STATUS_STYLE = {
  critical: { color: 'error', icon: 'i-heroicons-exclamation-triangle' },
  low: { color: 'warning', icon: 'i-heroicons-exclamation-circle' },
  error: { color: 'error', icon: 'i-heroicons-x-circle' },
  setup: { color: 'info', icon: 'i-heroicons-wrench-screwdriver' },
  unknown: { color: 'neutral', icon: 'i-heroicons-question-mark-circle' },
  ok: { color: 'success', icon: 'i-heroicons-check-circle' },
  inactive: { color: 'neutral', icon: 'i-heroicons-minus-circle' },
}

const BILLING = new Set(['prepaid', 'postpaid', 'quota', 'free_quota', 'subscription'])

const REASONS = new Set([
  'exhausted', 'balance_below_critical', 'balance_below_low', 'runway_critical', 'runway_low',
  'quota_critical', 'quota_low', 'budget_exceeded', 'forecast_over_budget', 'balance_unknown',
  // Signals the provider checks raise.
  'sending_disabled', 'account_shutdown', 'account_probation', 'sandbox', 'quality_red',
  'sending_blocked', 'sending_limited', 'payment_issue', 'quota_exceeded', 'events_dropped',
])

const ERRORS = new Set([
  'unauthorized', 'forbidden', 'not_found', 'rate_limited', 'provider_unavailable', 'connection_failed',
  'no_response', 'invalid_response', 'check_failed', 'missing_token', 'missing_waba_id',
  'missing_permission', 'iam_permission_missing', 'cost_explorer_not_enabled',
  'aws_credentials_missing', 'invalid_account_sid',
])

// The codes a check reports when it cannot run until the owner adds a key or a grant.
const SETUP_CODES = new Set([
  'missing_token', 'missing_waba_id', 'missing_permission', 'iam_permission_missing',
  'cost_explorer_not_enabled', 'aws_credentials_missing', 'invalid_account_sid',
])

const PROVIDERS = new Set([
  'openai', 'aws', 'aws_ses', 'micropay', 'meta_whatsapp', 'ipinfo', 'unsplash', 'sentry',
  'google_cloud', 'twilio', 'green_api', 'postmark', 'mailgun',
])

const THRESHOLDS = [
  'low_balance', 'critical_balance', 'runway_low_days', 'runway_critical_days',
  'quota_low_percent', 'quota_critical_percent', 'monthly_budget',
]

export const LINK_KINDS = ['top_up', 'billing', 'usage', 'keys']

/**
 * What the "top up" link means for a billing model: money in for prepaid
 * credit, the payment method for a monthly bill, a bigger plan for a quota.
 */
export function topUpKey(billing) {
  if (billing === 'postpaid') return 'admin.backoffice.costs.links.payment'
  if (['quota', 'free_quota', 'subscription'].includes(billing)) return 'admin.backoffice.costs.links.upgrade'
  return 'admin.backoffice.costs.links.top_up'
}

/** `{ color, icon }` for a status; an unknown status looks unknown. */
export function statusStyle(status) {
  return STATUS_STYLE[status] || STATUS_STYLE.unknown
}

export function statusKey(status) {
  return `admin.backoffice.costs.status.${STATUS_STYLE[status] ? status : 'unknown'}`
}

export function billingKey(billing) {
  return BILLING.has(billing) ? `admin.backoffice.costs.billing.${billing}` : null
}

export function reasonKey(reason) {
  return REASONS.has(reason) ? `admin.backoffice.costs.reasons.${reason}` : null
}

export function errorKey(code) {
  if (typeof code !== 'string' || code === '') return null
  if (ERRORS.has(code)) return `admin.backoffice.costs.errors.${code}`
  return /^http_\d{3}$/.test(code) ? 'admin.backoffice.costs.errors.http' : 'admin.backoffice.costs.errors.check_failed'
}

/** What a provider is used for in Formy, or null for one this page does not describe. */
export function purposeKey(id) {
  return PROVIDERS.has(id) ? `admin.backoffice.costs.providers.${id}` : null
}

/**
 * The step-by-step instructions for a card that needs setup: the provider's
 * own when the cause is a missing key or grant it alone needs, else the
 * error's. Null when there is nothing to set up.
 */
export function setupKey(provider) {
  if (!provider || provider.status !== 'setup') return null
  const code = provider.error_code
  if (code && SETUP_CODES.has(code)) return `admin.backoffice.costs.setup.${code}`
  if ((provider.reasons || []).includes('balance_unknown')) return 'admin.backoffice.costs.setup.balance_unknown'
  return null
}

export function thresholdKey(field) {
  return THRESHOLDS.includes(field) ? `admin.backoffice.costs.thresholds.${field}` : null
}

export function needsAttention(status) {
  return ATTENTION_STATUSES.includes(status)
}

/** Critical first, then low, then failing checks, then by name. */
export function sortForAttention(rows) {
  if (!Array.isArray(rows)) return []
  const order = (status) => {
    const index = COST_STATUSES.indexOf(status)
    return index === -1 ? COST_STATUSES.length : index
  }
  return [...rows].sort((a, b) => order(a?.status) - order(b?.status) || String(a?.name || '').localeCompare(String(b?.name || '')))
}

/** In use first (sorted for attention), the vendors this deployment does not use last. */
export function splitProviders(rows) {
  const list = Array.isArray(rows) ? rows : []
  return {
    active: sortForAttention(list.filter(row => row?.in_use)),
    inactive: sortForAttention(list.filter(row => !row?.in_use)),
  }
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * An amount with its unit: dollars as currency, SMS and requests as counts.
 * Null when there is no amount.
 */
export function formatAmount(value, unit, locale = 'he') {
  const number = finite(value)
  if (number === null) return null
  const currency = typeof unit === 'string' && /^[A-Z]{3}$/.test(unit) ? unit : null
  if (currency) {
    const digits = Math.abs(number) >= 100 ? 0 : 2
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: Math.abs(number) >= 100 ? 0 : 1 }).format(number)
}

/** A count unit's i18n key (SMS, requests, emails...), or null for a currency. */
export function unitKey(unit) {
  if (typeof unit !== 'string' || /^[A-Z]{3}$/.test(unit)) return null
  return ['sms', 'requests', 'emails', 'recipients', 'errors', 'events'].includes(unit)
    ? `admin.backoffice.costs.units.${unit}`
    : null
}

export function periodKey(period) {
  return ['24h', 'hour', 'month'].includes(period) ? `admin.backoffice.costs.periods.${period}` : null
}

/** The quota bar: a percentage clamped to 0-100 and the colour for it. */
export function quotaBar(quota, thresholds = {}) {
  const percent = finite(quota?.percent)
  if (percent === null) return null
  const low = finite(thresholds?.quota_low_percent) ?? 80
  const critical = finite(thresholds?.quota_critical_percent) ?? 95
  const color = percent >= critical ? 'error' : percent >= low ? 'warning' : 'success'
  return { percent: Math.max(0, Math.min(100, percent)), raw: percent, color }
}

/** Runway in days, rounded for reading: "3.5", "12", or null. */
export function formatRunway(days) {
  const number = finite(days)
  if (number === null) return null
  return number < 10 ? String(Math.round(number * 10) / 10) : String(Math.round(number))
}

/**
 * The page's headline numbers. Dollars only in the total; spend in another
 * currency is listed beside it rather than converted at a guessed rate.
 */
export function kpis(data, locale = 'he') {
  const values = data?.kpis || {}
  const other = Object.entries(values.spend_other_currencies || {})
    .map(([currency, amount]) => formatAmount(amount, currency, locale))
    .filter(Boolean)
  return {
    spend: formatAmount(values.spend_mtd_usd ?? 0, 'USD', locale),
    forecast: formatAmount(values.spend_forecast_usd ?? 0, 'USD', locale),
    other,
    attention: finite(values.attention) ?? 0,
    critical: finite(values.critical) ?? 0,
    monitored: finite(values.monitored) ?? 0,
    checkedAt: values.checked_at || null,
  }
}

/** The Costs tab badge: the number needing attention, capped like the alerts badge. */
export function badge(summary) {
  const count = finite(summary?.attention) ?? 0
  if (count <= 0) return { value: null, color: 'warning' }
  return {
    value: count > 99 ? '99+' : count,
    color: (finite(summary?.critical) ?? 0) > 0 ? 'error' : 'warning',
  }
}

/** Only absolute https links leave the console. */
export function safeLink(url) {
  return typeof url === 'string' && url.startsWith('https://') ? url : null
}

/**
 * The threshold form's payload: numbers as numbers, an emptied field as null
 * (back to the default), and only the fields the provider has.
 */
export function thresholdPayload(fields, values) {
  const payload = {}
  for (const field of Array.isArray(fields) ? fields : []) {
    if (!THRESHOLDS.includes(field)) continue
    const raw = values?.[field]
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      payload[field] = null
      continue
    }
    const number = Number(raw)
    if (Number.isFinite(number)) payload[field] = number
  }
  return payload
}

/** Seconds to wait before the next refresh, from a 429 answer. */
export function retryAfterSeconds(error, fallback = 60) {
  const data = error?.data || error?.response?._data || {}
  const header = error?.response?.headers?.get?.('Retry-After')
  const value = finite(data.retry_after) ?? finite(header)
  return value !== null && value > 0 ? Math.ceil(value) : fallback
}
