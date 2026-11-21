/**
 * Pure helpers for the enterprise console (/admin/enterprise) and the
 * customer-facing usage meters. Nothing here touches the network or Vue, so
 * every rule the screens depend on is unit-testable on its own.
 */
import { formatAgorot } from '~/lib/backoffice/partner-statement.js'

/**
 * The customer page's sections, in the order the tab bar shows them. `path`
 * is the URL segment after the customer's slug; the overview has none.
 * `contract` marks the sections that show one contract, which can be any of
 * the customer's (`?contract=<id>`); the rest show the customer as it is now.
 */
export const ENTERPRISE_SECTIONS = [
  { key: 'overview', path: '', icon: 'i-heroicons-squares-2x2' },
  { key: 'contract', path: 'contract', icon: 'i-heroicons-document-text', contract: true },
  { key: 'entitlements', path: 'entitlements', icon: 'i-heroicons-adjustments-horizontal', contract: true },
  { key: 'workspaces', path: 'workspaces', icon: 'i-heroicons-rectangle-stack' },
  { key: 'ai', path: 'ai', icon: 'i-heroicons-sparkles', contract: true },
  { key: 'messaging', path: 'messaging', icon: 'i-heroicons-chat-bubble-left-right', contract: true },
  { key: 'hours', path: 'hours', icon: 'i-heroicons-clock', contract: true },
  { key: 'studio', path: 'studio', icon: 'i-heroicons-document-duplicate' },
  { key: 'responses', path: 'responses', icon: 'i-heroicons-inbox-stack' },
  { key: 'alerts', path: 'alerts', icon: 'i-heroicons-bell-alert', contract: true },
  { key: 'reports', path: 'reports', icon: 'i-heroicons-document-chart-bar', contract: true },
  { key: 'notes', path: 'notes', icon: 'i-heroicons-chat-bubble-bottom-center-text' },
  { key: 'profit', path: 'profit', icon: 'i-heroicons-banknotes', contract: true },
]

export const SECTION_KEYS = ENTERPRISE_SECTIONS.map((section) => section.key)

/** The section a URL segment names; unknown segments fall back to the overview. */
export function sectionFromParam(param) {
  const value = Array.isArray(param) ? param[0] : param
  if (!value) return 'overview'
  const match = ENTERPRISE_SECTIONS.find((section) => section.path === value)
  return match ? match.key : 'overview'
}

export function sectionPath(slug, key) {
  const section = ENTERPRISE_SECTIONS.find((item) => item.key === key)
  const base = `/admin/enterprise/${encodeURIComponent(slug)}`
  return section && section.path ? `${base}/${section.path}` : base
}

export function isContractSection(key) {
  return ENTERPRISE_SECTIONS.some((section) => section.key === key && section.contract === true)
}

/**
 * A section's link that keeps another contract open: `contractId` is carried
 * only into the sections that show one contract, so leaving for the
 * workspaces and coming back lands on the current one again.
 */
export function sectionLink(slug, key, contractId = null) {
  const path = sectionPath(slug, key)
  return contractId && isContractSection(key) ? `${path}?contract=${encodeURIComponent(contractId)}` : path
}

/** The route query that opens `id`, or the current contract (no `contract` at all). */
export function withContractQuery(query, id, currentId) {
  const next = { ...(query || {}) }
  delete next.contract
  if (id && id !== currentId) next.contract = String(id)
  return next
}

/**
 * Where a contract stands next to the customer's current one: `current`,
 * `upcoming` (a renewal drafted or scheduled while the current term runs) or
 * `past` (its term is over, it was cancelled, or a newer one took over).
 */
export function contractStanding(contract, currentId) {
  if (!contract) return null
  if (!currentId || contract.id === currentId) return 'current'
  return ['draft', 'scheduled'].includes(contract.phase) ? 'upcoming' : 'past'
}

/**
 * The state a contract is shown in: its phase, except that a cancelled
 * contract reads as cancelled. The API reports it `closed`, because a cancel
 * closes the contract at once and skips the grace period and export window.
 */
export function contractState(contract) {
  if (!contract) return null
  return contract.status === 'cancelled' ? 'cancelled' : contract.phase
}

/** Days to the end count down only while the term is still ahead. */
export function showsDaysLeft(contract) {
  return ['active', 'scheduled'].includes(contractState(contract))
    && Number.isInteger(contract.days_left)
    && contract.days_left >= 0
}

/**
 * Why a contract takes no pack, adjustment or pause, as an i18n key: a draft
 * waits for activation, a past contract sends staff to the current one, and
 * the current contract, once closed, to a new one. Null while it is open.
 */
export function poolNoteKey(contract, currentId) {
  if (!contract || contract.pool_open !== false) return null
  if (contract.phase === 'draft') return 'admin.backoffice.enterprise.history.pool_not_started'
  return contract.id === currentId
    ? 'admin.backoffice.enterprise.history.pool_closed_current'
    : 'admin.backoffice.enterprise.history.pool_closed'
}

export const CONTRACT_FEATURES = ['document_studio', 'sms', 'whatsapp', 'activity_log']
export const QUOTA_KEYS = ['ai_units', 'messages', 'responses_per_month', 'hours']
export const HOURS_CATEGORIES = ['feature', 'customization', 'integration', 'bugfix', 'support', 'onboarding', 'training', 'additional_onboarding', 'additional_training']
export const HOURS_FREE_CATEGORIES = ['bugfix', 'onboarding', 'training']
export const HOURS_STATUSES = ['estimate', 'approved', 'in_progress', 'done', 'cancelled']
export const HOURS_DEDUCT = ['bank', 'overage', 'none', 'support']
export const DOCUMENT_KINDS = ['quote', 'po', 'invoice', 'receipt', 'approval', 'other']
export const PERSON_ROLES = ['customer_admin', 'viewer']
export const CUSTOMER_STATUSES = ['prospect', 'active', 'churned']

/**
 * The next statuses an hours request may move to. Mirrors the server's
 * EnterpriseHoursBank::TRANSITIONS so the screen never offers a move the API
 * refuses.
 */
export const HOURS_TRANSITIONS = {
  estimate: ['approved', 'cancelled'],
  approved: ['estimate', 'in_progress', 'done', 'cancelled'],
  in_progress: ['estimate', 'done', 'cancelled'],
  done: [],
  cancelled: [],
}

export function nextHoursStatuses(status, actualHours = 0) {
  return (HOURS_TRANSITIONS[status] || []).filter((next) => (
    !['estimate', 'cancelled'].includes(next) || Number(actualHours) <= 0
  ))
}

/** Support uses its allowance only when the contract explicitly includes one. */
export function defaultDeductFor(category, supportHours = null) {
  if (category === 'support') return supportHours === null || supportHours === undefined ? 'none' : 'support'
  return HOURS_FREE_CATEGORIES.includes(category) ? 'none' : 'bank'
}

/** Hours are logged in half-hour steps. */
export function isHalfHourStep(value) {
  if (value === null || value === undefined || value === '') return true
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && Math.abs(number * 2 - Math.round(number * 2)) < 1e-9
}

export function money(agorot, locale = 'he') {
  if (agorot === null || agorot === undefined || agorot === '') return '—'
  return formatAgorot(agorot, locale === 'he' ? 'he-IL' : 'en-IL')
}

export function number(value, locale = 'he') {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return '—'
  return new Intl.NumberFormat(locale === 'he' ? 'he-IL' : 'en-US', { maximumFractionDigits: 1 }).format(parsed)
}

export function percent(value, locale = 'he') {
  if (value === null || value === undefined) return '—'
  return `${number(value, locale)}%`
}

export function date(value, locale = 'he', options = { dateStyle: 'medium' }) {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', { timeZone: 'Asia/Jerusalem', ...options }).format(parsed)
}

/**
 * The last moment inside a period whose end the API sends exclusive (the
 * next period's start), so "until" shows the period's real last day.
 */
export function lastMoment(value) {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return new Date(parsed.getTime() - 1).toISOString()
}

export function dateTime(value, locale = 'he') {
  return date(value, locale, { dateStyle: 'medium', timeStyle: 'short' })
}

/**
 * A day of the contract as the contract states it: its term, contract years,
 * quarters and the grace and export windows are cut at UTC midnight, so the
 * day is read in UTC. Read in Israel, an end at midnight (exclusive) shows
 * the next day.
 */
export function contractDay(value, locale = 'he', options = { dateStyle: 'medium' }) {
  return date(value, locale, { ...options, timeZone: 'UTC' })
}

/** The last day of a contract period whose end the API sends exclusive. */
export function contractLastDay(value, locale = 'he', options = { dateStyle: 'medium' }) {
  return contractDay(lastMoment(value), locale, options)
}

const DAY_MS = 86_400_000

/**
 * The contract days a pool's usage series covers, as `YYYY-MM-DD`: index
 * `i` of its lists is day `first_day + i`, counted in UTC as the term is.
 */
export function seriesDays(series) {
  const count = Array.isArray(series?.used) ? series.used.length : 0
  const first = series?.first_day ? Date.parse(`${series.first_day}T00:00:00Z`) : Number.NaN
  if (!count || Number.isNaN(first)) return []
  return Array.from({ length: count }, (_, index) => new Date(first + index * DAY_MS).toISOString().slice(0, 10))
}

/**
 * A usage series in words, for those who cannot read the chart: before the
 * year starts, its first day; while it runs, what was used of the limit by
 * today and where the current rate takes it by the last day; once it is
 * over, what the year used of its limit.
 */
export function seriesSummary(series) {
  const days = seriesDays(series)
  if (!days.length) return null
  const last = days.length - 1
  const running = Number.isInteger(series.today)
  const actual = running ? series.today : (series.used[last] === null ? null : last)
  if (actual === null) return { state: 'upcoming', firstDay: days[0] }
  return {
    state: running ? 'running' : 'closed',
    day: days[actual],
    lastDay: days[last],
    used: series.used[actual],
    limit: series.limit?.[actual] ?? null,
    projected: running ? (series.projected?.[last] ?? null) : null,
  }
}

/** `YYYY-MM-DD` in Israel time, for a date input. */
export function dateInputValue(value) {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(parsed)
}

/** Shekels typed by a person, as integer agorot; null when it is not a number. */
export function shekelsToAgorot(value) {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(String(value).replace(/[,\s₪]/g, ''))
  if (!Number.isFinite(parsed)) return null
  return Math.round(parsed * 100)
}

export function agorotToShekels(agorot) {
  if (agorot === null || agorot === undefined) return ''
  return String(Number(agorot) / 100)
}

/** VAT in basis points (1800) as a percent a person reads (18). */
export function vatPercent(bp) {
  return Number(bp || 0) / 100
}

export function contractTotal(priceAgorot, vatBp) {
  const price = Number(priceAgorot || 0)
  return price + Math.round(price * Number(vatBp || 0) / 10000)
}

/**
 * The fields of `draft` that differ from `original`, compared by value. A
 * contract update must carry only what changed: the server classifies a
 * change to price or entitlements as one that needs a security-key step-up,
 * so echoing back an untouched field would demand one for nothing.
 */
export function changedFields(original, draft, keys = Object.keys(draft || {})) {
  const changes = {}
  for (const key of keys) {
    if (!(key in (draft || {}))) continue
    if (!sameValue(original?.[key], draft[key])) changes[key] = draft[key]
  }
  return changes
}

function sameValue(left, right) {
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right))
}

function normalize(value) {
  if (value === undefined || value === '') return null
  if (Array.isArray(value)) return value.map(normalize)
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((acc, key) => {
      acc[key] = normalize(value[key])
      return acc
    }, {})
  }
  return value
}

/** Colour for a meter level from the API (`ok`, `warn`, `full`, `paused`). */
export function levelColor(level) {
  switch (level) {
    case 'warn':
      return 'warning'
    case 'full':
    case 'paused':
      return 'error'
    default:
      return 'primary'
  }
}

export function phaseColor(phase) {
  switch (phase) {
    case 'active':
      return 'success'
    case 'scheduled':
      return 'info'
    case 'grace':
    case 'export_only':
      return 'warning'
    case 'closed':
    case 'cancelled':
      return 'neutral'
    default:
      return 'neutral'
  }
}

export function hoursStatusColor(status) {
  switch (status) {
    case 'approved':
    case 'in_progress':
      return 'info'
    case 'done':
      return 'success'
    case 'cancelled':
      return 'neutral'
    default:
      return 'warning'
  }
}

/** Width of a meter's fill, clamped to the bar. */
export function meterWidth(percentValue) {
  const value = Number(percentValue)
  if (!Number.isFinite(value) || value <= 0) return '0%'
  return `${Math.min(100, value)}%`
}

/** Was this request refused for want of a security-key step-up? */
export function isStepUpRefusal(error) {
  const data = error?.response?._data || error?.data || {}
  return data.code === 'step_up_required'
}

/** The step-up target each guarded action names, matching the API. */
export function stepUpTarget(kind, id) {
  return `${kind}:${id}`
}

/** A CSV body fetched as text, without the BOM `downloadCsv` adds back. */
export function csvText(value) {
  return String(value ?? '').replace(/^\uFEFF/, '')
}

/** The share of a breakdown row in its total, for the inline bars. */
export function shareOf(units, rows) {
  const total = (rows || []).reduce((sum, row) => sum + Math.max(0, Number(row.units) || 0), 0)
  if (!total) return 0
  return Math.round((Math.max(0, Number(units) || 0) * 1000) / total) / 10
}

/** Action key for an audit row, for the activity label lookup. */
export function activityKey(action) {
  return String(action || '').replace(/^enterprise\./, '').replace(/\./g, '_')
}

/** Badge colour for an alert's level. */
export function alertColor(level) {
  return { critical: 'error', warning: 'warning', info: 'info' }[level] || 'neutral'
}

/**
 * The i18n key and parameters that describe one alert. Usage alerts carry the
 * percent they crossed, the responses alert the monthly count, and a renewal
 * alert the days left (0 once the term has ended).
 */
export function alertMessage(alert, locale = 'he') {
  const payload = alert?.payload || {}
  const metric = alert?.metric || 'renewal'

  if (metric === 'responses') {
    return {
      key: 'admin.backoffice.enterprise.alerts.text.responses',
      params: { count: number(payload.count ?? 0, locale), threshold: number(payload.threshold ?? alert?.threshold, locale) },
    }
  }

  if (metric === 'renewal') {
    const days = Number(payload.days ?? alert?.threshold ?? 0)
    return days <= 0
      ? { key: 'admin.backoffice.enterprise.alerts.text.renewal_ended', params: {} }
      : { key: 'admin.backoffice.enterprise.alerts.text.renewal', params: { days: number(days, locale) }, plural: days }
  }

  const known = ['ai_units', 'messages', 'hours'].includes(metric) ? metric : 'ai_units'
  return {
    key: `admin.backoffice.enterprise.alerts.text.${known}`,
    params: { percent: percent(payload.percent ?? alert?.threshold, locale) },
  }
}

/** Contract fields a change to which needs a money step-up once it is live. */
export const CONTRACT_MONEY_FIELDS = [
  'price_agorot', 'vat_bp', 'quotas', 'ai_weights', 'ai_overage_policy', 'ai_pack_units',
  'ai_pack_price_agorot', 'hour_rate_agorot', 'tier', 'features', 'starts_at', 'ends_at',
  'grace_days', 'export_days', 'readiness',
]

/** Does this update need a money step-up? Drafts never do. */
export function needsMoneyStepUp(contract, changes) {
  if (!contract || contract.status === 'draft') return false
  return Object.keys(changes || {}).some((key) => CONTRACT_MONEY_FIELDS.includes(key))
}

const intOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed) : null
}

/** A contract's billing and term fields as the form edits them. */
export function billingDraft(contract) {
  return {
    quote_number: contract?.quote_number || '',
    po_number: contract?.po_number || '',
    invoice_number: contract?.invoice_number || '',
    payment_terms: contract?.payment_terms || '',
    invoiced_at: dateInputValue(contract?.invoiced_at),
    paid_at: dateInputValue(contract?.paid_at),
    price: agorotToShekels(contract?.price_agorot),
    vat: contract?.vat_bp === null || contract?.vat_bp === undefined ? '' : String(vatPercent(contract.vat_bp)),
    starts_at: dateInputValue(contract?.starts_at),
    ends_at: dateInputValue(contract?.ends_at),
    renewal_notice_days: contract?.renewal_notice_days ?? '',
    grace_days: contract?.grace_days ?? '',
    export_days: contract?.export_days ?? '',
    auto_renew: Boolean(contract?.auto_renew),
    notes: contract?.notes || '',
  }
}

/** The billing form as API fields: integers for money, nulls for blanks. */
export function billingPayload(draft) {
  const vat = draft.vat === '' || draft.vat === null ? null : Number(draft.vat)
  return {
    quote_number: draft.quote_number || null,
    po_number: draft.po_number || null,
    invoice_number: draft.invoice_number || null,
    payment_terms: draft.payment_terms || null,
    invoiced_at: draft.invoiced_at || null,
    paid_at: draft.paid_at || null,
    price_agorot: shekelsToAgorot(draft.price),
    vat_bp: vat === null || !Number.isFinite(vat) ? null : Math.round(vat * 100),
    starts_at: draft.starts_at || null,
    ends_at: draft.ends_at || null,
    renewal_notice_days: intOrNull(draft.renewal_notice_days),
    grace_days: intOrNull(draft.grace_days),
    export_days: intOrNull(draft.export_days),
    auto_renew: Boolean(draft.auto_renew),
    notes: draft.notes || null,
  }
}

/**
 * The billing changes worth sending. Fields the API cannot blank (price,
 * VAT, payment terms, the day counts) are left out when emptied rather than
 * sent as null and refused.
 */
export function billingChanges(contract, draft) {
  const changes = changedFields(billingPayload(billingDraft(contract)), billingPayload(draft))
  for (const key of ['price_agorot', 'vat_bp', 'payment_terms', 'renewal_notice_days', 'grace_days', 'export_days']) {
    if (key in changes && changes[key] === null) delete changes[key]
  }
  return changes
}

/** A contract's entitlements (tier, features, quotas, weights, rates) as the form edits them. */
export function entitlementsDraft(contract) {
  const quotas = contract?.quotas || {}
  const features = contract?.features || {}
  return {
    tier: contract?.tier || 'enterprise',
    features: Object.fromEntries(CONTRACT_FEATURES.map((key) => [key, Boolean(features[key])])),
    quotas: Object.fromEntries(QUOTA_KEYS.map((key) => [key, quotas[key] ?? ''])),
    ai_weights: { ...(contract?.ai_weights || {}) },
    ai_overage_policy: contract?.ai_overage_policy || 'pause',
    ai_pack_units: contract?.ai_pack_units ?? '',
    ai_pack_price: agorotToShekels(contract?.ai_pack_price_agorot),
    hour_rate: agorotToShekels(contract?.hour_rate_agorot),
    auto_link_new_workspaces: Boolean(contract?.auto_link_new_workspaces),
  }
}

export function entitlementsPayload(draft) {
  return {
    tier: draft.tier,
    features: { ...draft.features },
    quotas: Object.fromEntries(Object.entries(draft.quotas || {}).map(([key, value]) => [key, intOrNull(value)])),
    ai_weights: Object.fromEntries(Object.entries(draft.ai_weights || {}).map(([key, value]) => [key, intOrNull(value) ?? 0])),
    ai_overage_policy: draft.ai_overage_policy,
    ai_pack_units: intOrNull(draft.ai_pack_units),
    ai_pack_price_agorot: shekelsToAgorot(draft.ai_pack_price),
    hour_rate_agorot: shekelsToAgorot(draft.hour_rate),
    auto_link_new_workspaces: Boolean(draft.auto_link_new_workspaces),
  }
}

/** The entitlement changes worth sending; a blank rate or pack size is left as it was. */
export function entitlementsChanges(contract, draft) {
  const changes = changedFields(entitlementsPayload(entitlementsDraft(contract)), entitlementsPayload(draft))
  for (const key of ['ai_pack_units', 'ai_pack_price_agorot', 'hour_rate_agorot']) {
    if (key in changes && changes[key] === null) delete changes[key]
  }
  return changes
}

const MIME_EXTENSIONS = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'text/plain': 'txt',
  'message/rfc822': 'eml',
  'application/vnd.ms-outlook': 'msg',
}

/**
 * Where a quarter's report stands: `open` until the quarter closes, `missing`
 * once it has closed with no report, then the report's own status.
 */
export function reportState(row) {
  const status = row?.report?.status
  if (status === 'ready' || status === 'failed' || status === 'pending') return status
  return row?.closed ? 'missing' : 'open'
}

export function reportStateColor(state) {
  switch (state) {
    case 'ready':
      return 'success'
    case 'failed':
      return 'error'
    case 'missing':
      return 'warning'
    default:
      return 'neutral'
  }
}

/** A contract's quarters grouped by contract year, each year with its span. */
export function reportYears(rows) {
  const years = new Map()
  for (const row of rows || []) {
    const group = years.get(row.year)
    if (group) {
      group.quarters.push(row)
      group.end = row.period_end
    } else {
      years.set(row.year, { year: row.year, start: row.period_start, end: row.period_end, quarters: [row] })
    }
  }
  return [...years.values()]
}

/** A quarterly report's file name, as the API names the download. */
export function reportFilename(report, format) {
  const start = report?.period_start ? new Date(report.period_start) : null
  const day = start && !Number.isNaN(start.getTime()) ? start.toISOString().slice(0, 10) : 'report'
  return `formy-usage-report-${day}-y${report?.contract_year ?? 0}-q${report?.quarter ?? 0}.${format}`
}

/** Saves a downloaded blob under `filename`. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** A filename for a contract document saved from a blob, with its extension. */
export function documentFilename(item) {
  const title = String(item?.title || 'document').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'document'
  const extension = MIME_EXTENSIONS[item?.mime]
  if (!extension || title.toLowerCase().endsWith(`.${extension}`)) return title
  return `${title}.${extension}`
}
