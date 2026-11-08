import { isGoogleSheetsSetupPending, isGoogleSheetsMigrationPending } from './googleSheets.js'
import { parseTimestamp } from '../timestamps.js'

/**
 * Is this integration actually doing anything?
 *
 * The list used to answer only "is it switched on", which is a different
 * question. An integration can be active and still deliver nothing — filtered
 * out by its own logic, missing a recipient, or failing every run — and the
 * only way to find that out was to open a modal per row.
 *
 * Pure on purpose: the page, the card and the tests all read the same rules.
 */

export const INTEGRATION_HEALTH = {
  UNAVAILABLE: 'unavailable',
  FAILING: 'failing',
  SKIPPING: 'skipping',
  DELIVERING: 'delivering',
  ACCEPTED: 'accepted',
  UNKNOWN: 'unknown',
  WAITING: 'waiting',
  PREPARING: 'preparing',
  PAUSED: 'paused',
}

const TONES = {
  [INTEGRATION_HEALTH.UNAVAILABLE]: 'warning',
  [INTEGRATION_HEALTH.FAILING]: 'error',
  [INTEGRATION_HEALTH.SKIPPING]: 'warning',
  [INTEGRATION_HEALTH.DELIVERING]: 'success',
  [INTEGRATION_HEALTH.ACCEPTED]: 'neutral',
  [INTEGRATION_HEALTH.UNKNOWN]: 'warning',
  [INTEGRATION_HEALTH.WAITING]: 'neutral',
  [INTEGRATION_HEALTH.PREPARING]: 'neutral',
  [INTEGRATION_HEALTH.PAUSED]: 'neutral',
}

const ICONS = {
  [INTEGRATION_HEALTH.UNAVAILABLE]: 'i-heroicons-exclamation-triangle',
  [INTEGRATION_HEALTH.FAILING]: 'i-heroicons-exclamation-circle',
  [INTEGRATION_HEALTH.SKIPPING]: 'i-heroicons-exclamation-triangle',
  [INTEGRATION_HEALTH.DELIVERING]: 'i-heroicons-check-circle',
  [INTEGRATION_HEALTH.ACCEPTED]: 'i-heroicons-clock',
  [INTEGRATION_HEALTH.UNKNOWN]: 'i-heroicons-exclamation-triangle',
  [INTEGRATION_HEALTH.WAITING]: 'i-heroicons-clock',
  [INTEGRATION_HEALTH.PREPARING]: 'i-heroicons-clock',
  [INTEGRATION_HEALTH.PAUSED]: 'i-heroicons-pause-circle',
}

/**
 * @param {object} integration a form integration row from the API
 * @param {boolean} typeKnown  whether the registry still has its type
 * @returns {{state: string, tone: string, icon: string, lastEvent: object|null, needsAttention: boolean}}
 */
export function resolveIntegrationHealth(integration, typeKnown = true) {
  const lastEvent = normalizeEvent(integration?.last_event)
  const state = resolveState(integration, typeKnown, lastEvent)

  return {
    state,
    tone: TONES[state],
    icon: ICONS[state],
    lastEvent,
    // Rows that are on but not working: what the owner has to look at first.
    needsAttention: state === INTEGRATION_HEALTH.FAILING
      || state === INTEGRATION_HEALTH.UNKNOWN
      || state === INTEGRATION_HEALTH.SKIPPING
      || state === INTEGRATION_HEALTH.UNAVAILABLE,
  }
}

export function integrationListRefreshInterval(query) {
  if (query.state.status === 'error' || !Array.isArray(query.state.data)) return false
  return query.state.data.some(integration => {
    if (integration.integration_id !== 'google_sheets' || integration.status !== 'active') return false
    const summary = integration.sheets_delivery_summary || {}
    return isGoogleSheetsSetupPending(integration.data)
      || isGoogleSheetsMigrationPending(integration.data)
      || Number(summary.pending) > 0 || Number(summary.processing) > 0 || Number(summary.drive_waiting) > 0
  }) ? 15000 : false
}

function resolveState(integration, typeKnown, lastEvent) {
  if (!typeKnown) return INTEGRATION_HEALTH.UNAVAILABLE
  if (integration?.status !== 'active') return INTEGRATION_HEALTH.PAUSED
  if (integration.integration_id === 'google_sheets') {
    if (isGoogleSheetsMigrationPending(integration.data)
      || Number(integration.sheets_delivery_summary?.uncertain) > 0) return INTEGRATION_HEALTH.UNKNOWN
    if (integration.data?.setup_status === 'failed') return INTEGRATION_HEALTH.FAILING
    if (isGoogleSheetsSetupPending(integration.data)) return INTEGRATION_HEALTH.PREPARING
    if (Number(integration.sheets_delivery_summary?.blocked) > 0
      || Number(integration.sheets_delivery_summary?.failed_safe) > 0) return INTEGRATION_HEALTH.FAILING
    if (Number(integration.sheets_delivery_summary?.drive_disabled) > 0) return INTEGRATION_HEALTH.UNAVAILABLE
    if (Number(integration.sheets_delivery_summary?.drive_waiting) > 0
      || Number(integration.sheets_delivery_summary?.pending) > 0
      || Number(integration.sheets_delivery_summary?.processing) > 0) return INTEGRATION_HEALTH.WAITING
    if (lastEvent?.reason === 'sheets_delivery_owned') return INTEGRATION_HEALTH.WAITING
    if (lastEvent?.reason === 'sheets_setup_ready') return INTEGRATION_HEALTH.WAITING
  }
  if (integration.integration_id === 'morning' && integration.status === 'active' && integration.morning_issuance_summary !== undefined) {
    const summary = integration.morning_issuance_summary ?? {}
    if (Number(summary.attention) > 0) return INTEGRATION_HEALTH.FAILING
    if (Number(summary.in_progress) > 0) return INTEGRATION_HEALTH.WAITING
    if (Number(summary.succeeded) > 0) return INTEGRATION_HEALTH.DELIVERING

    return INTEGRATION_HEALTH.WAITING
  }
  // `last_event` is absent (not null) when the relation was not loaded — an
  // older cached payload must not be reported as "never ran".
  if (lastEvent === undefined) return integration?.integration_id === 'sms'
    ? INTEGRATION_HEALTH.UNKNOWN : INTEGRATION_HEALTH.DELIVERING
  if (lastEvent === null) return INTEGRATION_HEALTH.WAITING
  if (lastEvent.status === 'error') return INTEGRATION_HEALTH.FAILING
  if (lastEvent.status === 'skipped') return INTEGRATION_HEALTH.SKIPPING
  if (lastEvent.status === 'unknown') return INTEGRATION_HEALTH.UNKNOWN
  if (lastEvent.status === 'accepted') return INTEGRATION_HEALTH.ACCEPTED

  return INTEGRATION_HEALTH.DELIVERING
}

function normalizeEvent(value) {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object') return null
  if (!value.status) return null

  return {
    status: value.status,
    reason: value.reason ?? null,
    createdAt: value.created_at ?? null,
  }
}

/**
 * How the header summarises a whole form: the counts a person actually asks
 * for — how many are running, how many are off, how many need a look.
 */
export function summarizeIntegrations(integrations = [], isTypeKnown = () => true) {
  let running = 0
  let paused = 0
  let attention = 0

  for (const integration of integrations) {
    const { state, needsAttention } = resolveIntegrationHealth(
      integration,
      isTypeKnown(integration),
    )
    if (needsAttention) attention += 1
    if (state === INTEGRATION_HEALTH.PAUSED) paused += 1
    else running += 1
  }

  return { total: integrations.length, running, paused, attention }
}

const RELATIVE_UNITS = [
  ['year', 365 * 86400000],
  ['month', 30 * 86400000],
  ['week', 7 * 86400000],
  ['day', 86400000],
  ['hour', 3600000],
  ['minute', 60000],
]

/**
 * "לפני 3 שעות" beats a bare timestamp for the scanning an owner actually
 * does on this page. Self-ordering under RTL because the unit name is a
 * strong-direction word.
 */
export function integrationRelativeTime(iso, { locale = 'he', now = Date.now(), justNow = '' } = {}) {
  // `new Date(null)` is the epoch, not an invalid date — a missing timestamp
  // would otherwise render as "57 years ago".
  if (iso === null || iso === undefined || iso === '') return justNow

  const ms = parseTimestamp(iso)?.getTime()
  if (!Number.isFinite(ms)) return justNow

  const diff = ms - now
  if (Math.abs(diff) < 45000) return justNow

  const [unit, size] = RELATIVE_UNITS.find(([, span]) => Math.abs(diff) >= span) || ['minute', 60000]

  try {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
      .format(Math.round(diff / size), unit)
  } catch {
    return justNow
  }
}
