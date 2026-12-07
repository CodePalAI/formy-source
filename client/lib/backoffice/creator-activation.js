import { ACQUISITION_CHANNELS } from './attribution.js'
import { AI_ASSISTANT_SOURCES } from '../ai-assistant-sources.js'
import { ACTIVATION_TIME_ZONE, activationTimestamp, sameActivationBounds } from './activation-range.js'
import { downloadAggregateJson } from './aggregate-report.js'

export const ACTIVATION_HORIZONS = ['d7', 'd30', 'as_of']
export const CREATOR_ACTIVATION_CONTRACT = 'completed-response-activation-v1'
const EXCLUSION_POLICY = 'completed-response-creators-v1'
const BASE_EXCLUSION_POLICY = 'seo-eligible-users-v1'

// Keep this public allowlist aligned with ActivationAcquisitionDimensions, not arbitrary UTMs.
export const ACTIVATION_SOURCES = [
  'google', 'bing', 'duckduckgo', 'yahoo', 'ecosia', 'yandex', 'baidu', 'brave',
  'facebook', 'meta', 'instagram', 'twitter', 'x', 'linkedin', 'reddit',
  'youtube', 'tiktok', 'pinterest', 'whatsapp', 'telegram', 'email', 'newsletter',
  'google.com', 'google.co.il', 'bing.com', 'duckduckgo.com', 'search.yahoo.com',
  'ecosia.org', 'yandex.com', 'yandex.ru', 'baidu.com', 'search.brave.com',
  'facebook.com', 'instagram.com', 't.co', 'x.com', 'linkedin.com',
  'reddit.com', 'youtube.com', 'tiktok.com', 'pinterest.com', 'whatsapp.com',
  't.me', 'com.google.android.googlequicksearchbox',
  // First-party: the "made with Formy" credit on public forms.
  'form',
  ...AI_ASSISTANT_SOURCES,
]

export const ACTIVATION_DIMENSIONS = {
  channel: [...ACQUISITION_CHANNELS, 'unknown'],
  source_basis: ['first_utm_source', 'first_referrer_domain', 'unknown'],
  landing_family: [
    'home', 'features', 'solutions', 'comparisons', 'tools', 'blog', 'pricing',
    'templates_index', 'template_detail_visibility_unknown', 'authentication',
    'application_withheld', 'other_recorded', 'unknown',
  ],
  capture_coverage: ['captured', 'partial', 'missing', 'invalid', 'legacy_or_unknown'],
  payload_source: ['first_touch', 'legacy_utm', 'none', 'unknown'],
}

export const ACTIVATION_EVIDENCE_COUNTS = [
  'forms_without_publication_evidence', 'unverified_legacy_publication_forms',
  'undated_completed_responses', 'accounts_with_missing_publication_evidence',
  'accounts_with_undated_completed_responses', 'forms_without_creation_time',
  'forms_without_creation_actor_audit', 'excluded_or_unordered_forms',
  'forms_with_excluded_publication_audit', 'excluded_completed_responses',
  'currently_soft_deleted_forms', 'unlinked_creation_events',
]

export const ACTIVATION_COUNTS = [
  'eligible_accounts', 'immature_accounts', 'accounts_created', 'accounts_published',
  'accounts_completed_response', 'accounts_without_observed_activation',
  'created_forms', 'published_forms', 'completed_response_forms',
  ...ACTIVATION_EVIDENCE_COUNTS,
]

// Export qualifications from this known contract, never free-form response/error text.
const EXPORT_QUALIFICATIONS = [
  'Signup cohort is [signup_from, signup_to_exclusive). D7/D30 use elapsed UTC days and fully mature eligible accounts only.',
  'Activation requires signup <= creation <= observed publication <= first completed response on the same retained creator-owned form <= horizon.',
  'Rates are observed lower bounds. Unknown outcomes stay in the eligible denominator; absence of observed activation is not proven failure.',
  'as_of has unequal follow-up and is not a mature-window conversion rate.',
  'Publication uses publication_observed_at or qualifying retained publication audit, never inferred legacy published_at.',
  'Completion uses completed_at or qualifying retained completed-at-creation/transition audit. Partial creation, updated_at, completion_time and backfilled email milestones do not establish completion.',
  'Owner-entered business records count; unmarked self-tests may count. This is not proven genuine customers, external-signer activation, completed signing routing, revenue or commercial acceptance.',
  'Historical publication/completion evidence differs across periods. Missing, pruned, disabled and unsupported audit evidence stays unknown; current audit settings do not prove past delivery or uplift.',
  'Durable timestamps do not identify actors. Retained staff/impersonation evidence is excluded, but missing actor history cannot rule out support activity.',
  'Ownership and configured exclusions are current-state evidence. Soft-deleted forms remain eligible; hard deletion and unobserved ownership changes limit history. Unlinked creation events do not restore deleted forms.',
  'Evidence counters may overlap and are not an exhaustive partition. Reads are best_effort_current_local_reads, not an atomic historical snapshot.',
  'Source uses persisted first_utm_source, otherwise first_referrer_domain. Source basis, original channel, landing family and capture provenance remain separate. Arbitrary sources and private paths are withheld.',
  'Unknown source is neither direct nor automatically failed attribution. Recorded direct is a classification, not proof of typed traffic. Channel ai_assistant includes older accounts stored as social, organic or referral whose recorded source or referrer names an AI assistant; a social label is not evidence of Facebook performance. Paid labels do not prove spending.',
  'Segments partition the cohort. No account/model IDs, emails, answers, raw URLs or browser/click identifiers are included. This first-party cohort is not GA consented users or GSC clicks and must not be equated or joined to them.',
]

function invalidReport() {
  return Object.assign(new Error('Invalid creator activation aggregate'), { code: 'invalid_activation_report' })
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalidReport()
  return value
}

export function creatorAcquisitionDimensions(raw = {}) {
  raw = raw && typeof raw === 'object' ? raw : {}
  const source = ACTIVATION_SOURCES.includes(raw.source) || raw.source === 'unknown'
    ? raw.source
    : (raw.source ? 'other_recorded' : 'unknown')
  return {
    source,
    ...Object.fromEntries(Object.entries(ACTIVATION_DIMENSIONS).map(([field, allowed]) => [
      field,
      allowed.includes(raw[field]) ? raw[field] : (
        field === 'capture_coverage' ? 'legacy_or_unknown' : field === 'landing_family' ? 'other_recorded' : 'unknown'
      ),
    ])),
  }
}

function group(raw) {
  const cohort = count(raw?.cohort_accounts)
  const result = { cohort_accounts: cohort }
  for (const horizon of ACTIVATION_HORIZONS) {
    const metrics = Object.fromEntries(ACTIVATION_COUNTS.map((key) => [key, count(raw?.[horizon]?.[key])]))
    const activation = raw?.[horizon]?.activation
    const denominator = count(activation?.denominator)
    const numerator = count(activation?.numerator)
    const status = denominator === 0 ? 'no_eligible_accounts' : 'observed_lower_bound'
    const rate = activation?.rate
    if (
      denominator !== metrics.eligible_accounts || numerator !== metrics.accounts_completed_response
      || denominator > cohort || metrics.immature_accounts !== cohort - denominator
      || (horizon === 'as_of' && denominator !== cohort)
      || metrics.accounts_created > denominator || metrics.accounts_published > metrics.accounts_created
      || numerator > metrics.accounts_published
      || metrics.accounts_without_observed_activation !== denominator - numerator
      || activation?.status !== status
      || (denominator === 0 ? rate !== null : (
        typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1
        || Math.abs(rate - numerator / denominator) > 0.0000501
      ))
    ) throw invalidReport()
    result[horizon] = { ...metrics, activation: { status, numerator, denominator, rate } }
  }
  return result
}

export function creatorAuditCoverage(raw = {}) {
  raw = raw && typeof raw === 'object' ? raw : {}
  const result = {}
  for (const key of ['enabled_now', 'form_enabled_now', 'submission_enabled_now']) {
    result[key] = typeof raw[key] === 'boolean' ? raw[key] : null
  }
  for (const key of ['form_sample_rate_now', 'submission_sample_rate_now', 'form_retention_days', 'submission_retention_days']) {
    const value = raw[key]
    const valid = typeof value === 'number' && Number.isFinite(value) && value >= 0
      && (key.endsWith('_now') ? value <= 1 : Number.isSafeInteger(value))
    result[key] = valid ? value : (key.endsWith('retention_days') && value !== null ? 'unknown' : null)
  }
  return result
}

/** Rebuild a bounded aggregate before caching, rendering or exporting; never coerce missing counts to zero. */
export function readCreatorActivationReport(raw, bounds) {
  if (
    raw?.contract !== CREATOR_ACTIVATION_CONTRACT || raw?.exclusion_policy !== EXCLUSION_POLICY
    || raw?.base_exclusion_policy !== BASE_EXCLUSION_POLICY
    || !Array.isArray(raw?.segments) || raw.segments.length > 10000
    || !sameActivationBounds(bounds, { from: raw.signup_from, to: raw.signup_to_exclusive, as_of: raw.observed_at })
  ) throw invalidReport()

  const totals = group(raw.totals)
  const segments = raw.segments.map((row) => ({ ...group(row), acquisition: creatorAcquisitionDimensions(row?.acquisition) }))
  if (segments.reduce((sum, row) => sum + row.cohort_accounts, 0) !== totals.cohort_accounts) throw invalidReport()
  for (const horizon of ACTIVATION_HORIZONS) {
    for (const metric of ACTIVATION_COUNTS) {
      if (segments.reduce((sum, row) => sum + row[horizon][metric], 0) !== totals[horizon][metric]) throw invalidReport()
    }
  }
  return {
    contract: CREATOR_ACTIVATION_CONTRACT,
    metric: 'completed-response activation',
    signup_from: activationTimestamp(raw.signup_from),
    signup_to_exclusive: activationTimestamp(raw.signup_to_exclusive),
    observed_at: activationTimestamp(raw.observed_at),
    exclusion_policy: EXCLUSION_POLICY,
    base_exclusion_policy: BASE_EXCLUSION_POLICY,
    excluded_accounts: {
      base_policy: count(raw.excluded_accounts?.base_policy),
      retained_staff_role: count(raw.excluded_accounts?.retained_staff_role),
    },
    totals,
    segments,
    audit_coverage: creatorAuditCoverage(raw.audit_coverage),
  }
}

export function activationOutcome(metrics) {
  if (metrics.activation.denominator === 0) return metrics.immature_accounts > 0 ? 'immature' : 'no_eligible'
  return metrics.activation.numerator === 0 ? 'zero_observed' : 'observed'
}

export function creatorActivationError(error) {
  const status = Number(error?.statusCode || error?.status || error?.response?.status)
  if (status === 401 || status === 419) return 'unauthenticated'
  if (status === 403) return 'forbidden'
  if (status === 422) {
    const messages = error?.data?.errors?.from || error?.response?._data?.errors?.from
    return Array.isArray(messages) && messages.some((message) => typeof message === 'string'
      && /^Narrow the cohort: maximum (10000 accounts|50000 forms|100000 submissions|50000 retained audit rows per evidence source|50000 unlinked creation audit rows) per report\.$/.test(message))
      ? 'oversized' : 'bounds'
  }
  if (status === 429) return 'throttled'
  if (['invalid_activation_bounds', 'invalid_return_bounds'].includes(error?.code)) return 'bounds'
  return ['invalid_activation_report', 'invalid_return_report'].includes(error?.code) ? 'invalid_response' : 'request'
}

export function creatorActivationExport(report, bounds) {
  const aggregate = readCreatorActivationReport(report, bounds)
  return {
    ...aggregate,
    selection_timezone: ACTIVATION_TIME_ZONE,
    interpretation: [...EXPORT_QUALIFICATIONS],
  }
}

export function downloadCreatorActivation(report, bounds) {
  const aggregate = creatorActivationExport(report, bounds)
  const stamp = (value) => value.replace(/[-:]/g, '')
  return downloadAggregateJson(aggregate, `creator-activation-${stamp(aggregate.signup_from)}-${stamp(aggregate.signup_to_exclusive)}-asof-${stamp(aggregate.observed_at)}.json`)
}
