const STATUS_COLORS = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  expired: 'neutral',
}

const SUBSCRIPTION_EFFECT_KEYS = {
  none: 'admin.backoffice.discount_requests.subscription_effect_none',
  active: 'admin.backoffice.discount_requests.subscription_effect_active',
  trialing: 'admin.backoffice.discount_requests.subscription_effect_trialing',
  past_due: 'admin.backoffice.discount_requests.subscription_effect_active',
}

export const DISCOUNT_REQUEST_STATUS_OPTIONS = [
  'pending',
  'approved',
  'rejected',
  'withdrawn',
  'expired',
  'all',
]

export function discountRequestStatusColor(status) {
  return STATUS_COLORS[String(status || '').toLowerCase()] || 'neutral'
}

export function discountRequestStatusKey(status) {
  return `admin.backoffice.discount_requests.status_${enumToken(status)}`
}

export function discountRequestTypeKey(type) {
  return `admin.backoffice.discount_requests.type_${enumToken(type)}`
}

export function discountRequestSubscriptionStateKey(state) {
  return `admin.backoffice.discount_requests.subscription_${enumToken(state || 'none')}`
}

export function discountRequestPlanFamilyKey(planFamily) {
  return `admin.backoffice.discount_requests.plan_${enumToken(planFamily || 'unknown')}`
}

export function discountRequestPlanIntervalKey(planInterval) {
  return `admin.backoffice.discount_requests.interval_${enumToken(planInterval || 'unknown')}`
}

export function discountRequestApprovalEffectKey(state) {
  return SUBSCRIPTION_EFFECT_KEYS[String(state || 'none')] || SUBSCRIPTION_EFFECT_KEYS.none
}

export function formatProofSize(size, locale = 'he-IL') {
  if (size === null || size === undefined || size === '') return ''

  const bytes = Number(size)
  if (!Number.isFinite(bytes) || bytes < 0) return ''

  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: bytes >= 1_000_000 ? 1 : 0 })
  if (bytes >= 1_000_000) return `${formatter.format(bytes / 1_000_000)} MB`
  if (bytes >= 1_000) return `${formatter.format(bytes / 1_000)} KB`
  return `${formatter.format(bytes)} B`
}

export function isDecidable(row) {
  return String(row?.status || '') === 'pending'
}

export function discountRequestReviewLink(id) {
  const value = parseRequestQueryParam(id)
  return value ? `/admin/discount-requests?request=${encodeURIComponent(value)}` : '/admin/discount-requests'
}

export function parseRequestQueryParam(value) {
  const raw = Array.isArray(value) ? value[0] : value
  const text = String(raw ?? '').trim()
  return /^\d+$/.test(text) ? text : ''
}

export function duplicateWarnings(row) {
  const duplicates = row?.duplicates || {}

  return [
    duplicateWarning('registration_number', duplicates.registration_number),
    duplicateWarning('proof', duplicates.proof),
  ].filter(Boolean)
}

export function hasDuplicateWarnings(row) {
  return duplicateWarnings(row).length > 0
}

function duplicateWarning(kind, entries) {
  const rows = Array.isArray(entries) ? entries.filter(Boolean) : []
  if (!rows.length) return null

  return {
    kind,
    count: rows.length,
    entries: rows,
    emails: rows.map((entry) => entry.email).filter(Boolean),
    statuses: [...new Set(rows.map((entry) => entry.status).filter(Boolean))],
  }
}

function enumToken(value) {
  return String(value || 'unknown').trim().toLowerCase().replace(/[.\-\s]+/g, '_')
}
