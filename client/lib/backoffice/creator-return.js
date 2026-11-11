import { activationTimestamp } from './activation-range.js'
import { RETURN_TIME_ZONE, sameCreatorReturnBounds } from './creator-return-range.js'
import { ACTIVATION_EVIDENCE_COUNTS, CREATOR_ACTIVATION_CONTRACT, creatorAcquisitionDimensions, creatorAuditCoverage } from './creator-activation.js'
import { downloadAggregateJson } from './aggregate-report.js'

export const CREATOR_RETURN_CONTRACT = 'completed-response-return-v1'
export const CREATOR_RETURN_COUNTS = [
  'cohort_accounts', 'mature_accounts', 'immature_accounts', 'observed_returning_accounts',
  'mature_returning_accounts', 'immature_observed_returning_accounts', 'mature_accounts_without_observed_return',
]
export const CREATOR_RETURN_COVERAGE = [...ACTIVATION_EVIDENCE_COUNTS, 'left_censored_accounts', 'accounts_with_unlinked_creation_events']
export const CREATOR_RETURN_SELECTION = [
  'without_qualifying_activation', 'first_observed_before_history', 'first_observed_between_history_and_cohort',
  'first_observed_in_cohort', 'first_observed_at_or_after_cohort_end',
]
export const CREATOR_RETURN_LIMITS = [
  'activation_cohort_days', 'history_observation_days', 'eligible_candidate_accounts',
  'forms', 'submissions', 'audit_rows_per_evidence_source',
]
export const CREATOR_RETURN_INSPECTED_ROWS = ['forms', 'submissions', 'form_audits', 'submission_audits', 'unlinked_creation_audits']
const EXCLUSION_POLICY = 'completed-response-creators-v1'
const BASE_EXCLUSION_POLICY = 'seo-eligible-users-v1'
const UNSEEDED_REASON = 'Accounts without a retained dated completion seed in [history_from, activation_to) are not enumerated or treated as failures.'

// Known-contract qualifications, not free-form server text that might contain private data.
const EVIDENCE_POLICY = {
  activation_contract: CREATOR_ACTIVATION_CONTRACT,
  candidate_discovery: 'Dated completion evidence in [history_from, activation_to); no signup lower bound.',
  supporting_history: 'Capped retained records through observed_at, including older supporting rows and staff snapshots before history_from.',
  anchor: 'Earliest qualifying retained response completion; older positives veto cohort admission, even before history_from.',
  first_ever_activation: 'unavailable: bounded discovery and incomplete retained history cannot establish first-ever activation.',
  order: 'signup <= creator-owned form creation <= observed publication <= first completion of that response',
  return_interval: 'Inclusive [anchor + 24 elapsed hours, anchor + 30 elapsed days] on another distinct response, on any eligible creator-owned form.',
  denominator: 'Only activation-cohort accounts with anchor + 30 elapsed days <= observed_at.',
  completion: 'Response finalized, including owner-entered business records; later signing routing is separate.',
  coverage_scope: 'Coverage counters inspect currently retained candidate/cohort evidence through observed_at, not only the return interval.',
  unknown_outcomes: 'No observed return is not known failure; missing earlier activation can change the cohort and anchor.',
  rate_basis: 'Observed-return lower bound conditional on these observed anchors; not first-ever retention or a population-retention lower bound.',
  consistency: 'best_effort_current_local_reads',
}
const EXPORT_QUALIFICATIONS = [
  'This cohort is activation-anchored, not signup-anchored. Older signups remain eligible; left_censored_accounts flags signup before history_from, not an automatic exclusion.',
  'First observed is not first-ever. Bounded discovery and missing, deleted, pruned or undated older evidence can change the anchor and cohort. Retained earlier qualifying responses veto admission even before history_from.',
  'The first response, edits, retries and duplicate audit rows do not count as another distinct response. Return may be on any eligible creator-owned form with publication before completion.',
  'Only fully mature 30-day accounts enter the rate denominator. Immature observed returns are provisional counts, not a mature return rate. Zero observed returns are not proven failures.',
  'Owner-entered business records count; unmarked self-tests may count. This is not login/cookie return, external-signer activation, completed signing, revenue or proven genuine customers.',
  'The lower bound is conditional on retained observed anchors, not a population-retention lower bound. Historical evidence differs across periods; no population retention, SEO or uplift claim follows.',
  'Publication/completion evidence and exclusions follow completed-response-activation-v1. Legacy inferred published_at, partial created_at, updated_at, completion_time durations and backfilled email milestones do not establish completion timing.',
  'Current ownership, configured staff/block state and retained role snapshots do not fully reconstruct historical ownership or actors. Soft-deleted forms remain eligible; hard deletion can remove activations and returns. Unlinked creation audits are diagnostics, not resurrected records.',
  'Candidate and cohort coverage counters have different populations, may overlap, and cover retained evidence through observed_at, not only the return interval. Current audit settings are not proof of past capture or complete history.',
  'First-touch source, source basis, original channel, landing family and capture provenance stay separate. Unknown is not direct or automatically failed attribution. Older accounts stored as social, organic or referral whose recorded source or referrer names an AI assistant are reported as ai_assistant; a social label is not Facebook performance. Paid labels do not prove spending.',
  'Only allowlisted public sources and coarse landing families are included. Arbitrary values stay withheld. Segments partition the observed-anchor cohort.',
  'No account/model IDs, emails, answers, raw URLs, click identifiers or respondent identities are included. This first-party cohort is not GA consented users or GSC clicks and is not joined to them.',
]

function invalidReport() {
  return Object.assign(new Error('Invalid creator return aggregate'), { code: 'invalid_return_report' })
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalidReport()
  return value
}

function counts(raw, fields) {
  return Object.fromEntries(fields.map((key) => [key, count(raw?.[key])]))
}

function group(raw) {
  const result = counts(raw, CREATOR_RETURN_COUNTS)
  const metric = raw?.return_24h_30d
  const numerator = count(metric?.numerator)
  const denominator = count(metric?.denominator)
  const rate = metric?.rate
  const status = denominator === 0 ? 'unavailable' : 'observed_lower_bound'
  const reason = denominator === 0 ? 'no_mature_accounts' : null
  if (
    result.cohort_accounts !== result.mature_accounts + result.immature_accounts
    || result.observed_returning_accounts !== result.mature_returning_accounts + result.immature_observed_returning_accounts
    || result.mature_returning_accounts > result.mature_accounts
    || result.immature_observed_returning_accounts > result.immature_accounts
    || result.mature_accounts_without_observed_return !== result.mature_accounts - result.mature_returning_accounts
    || numerator !== result.mature_returning_accounts || denominator !== result.mature_accounts
    || metric?.status !== status || metric?.reason !== reason
    || (denominator === 0 ? rate !== null : (
      typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1
      || Math.abs(rate - numerator / denominator) > 0.0000501
    ))
  ) throw invalidReport()
  result.coverage = counts(raw.coverage, CREATOR_RETURN_COVERAGE)
  for (const key of ['left_censored_accounts', 'accounts_with_unlinked_creation_events', 'accounts_with_undated_completed_responses', 'accounts_with_missing_publication_evidence']) {
    if (result.coverage[key] > result.cohort_accounts) throw invalidReport()
  }
  return { ...result, return_24h_30d: { status, reason, numerator, denominator, rate } }
}

export function readCreatorReturnReport(raw, bounds) {
  if (
    raw?.contract !== CREATOR_RETURN_CONTRACT || raw?.exclusion_policy !== EXCLUSION_POLICY
    || raw?.base_exclusion_policy !== BASE_EXCLUSION_POLICY
    || raw?.evidence_policy?.activation_contract !== CREATOR_ACTIVATION_CONTRACT
    || raw?.population?.unseeded_population?.status !== 'unavailable'
    || !Array.isArray(raw?.segments) || raw.segments.length > 10000
    || !sameCreatorReturnBounds(bounds, {
      from: raw.activation_from, to: raw.activation_to_exclusive, as_of: raw.observed_at, history_from: raw.history_from,
    })
  ) throw invalidReport()
  const totals = group(raw.totals)
  const segments = raw.segments.map((row) => ({ ...group(row), acquisition: creatorAcquisitionDimensions(row?.acquisition) }))
  for (const key of CREATOR_RETURN_COUNTS) {
    if (segments.reduce((sum, row) => sum + row[key], 0) !== totals[key]) throw invalidReport()
  }
  for (const key of CREATOR_RETURN_COVERAGE) {
    if (segments.reduce((sum, row) => sum + row.coverage[key], 0) !== totals.coverage[key]) throw invalidReport()
  }
  const population = {
    ...counts(raw.population, ['candidate_accounts', 'eligible_candidate_accounts']),
    excluded_candidate_accounts: counts(raw.population.excluded_candidate_accounts, ['base_policy', 'retained_staff_role']),
    selection: counts(raw.population.selection, CREATOR_RETURN_SELECTION),
    candidate_coverage: counts(raw.population.candidate_coverage, ACTIVATION_EVIDENCE_COUNTS),
    unseeded_population: { status: 'unavailable', reason: UNSEEDED_REASON },
  }
  if (
    Object.values(population.selection).reduce((sum, value) => sum + value, 0) !== population.eligible_candidate_accounts
    || population.selection.first_observed_in_cohort !== totals.cohort_accounts
    || population.candidate_accounts !== population.eligible_candidate_accounts
      + population.excluded_candidate_accounts.base_policy + population.excluded_candidate_accounts.retained_staff_role
  ) throw invalidReport()
  for (const key of ACTIVATION_EVIDENCE_COUNTS) {
    if (population.candidate_coverage[key] < totals.coverage[key]) throw invalidReport()
  }
  return {
    contract: CREATOR_RETURN_CONTRACT,
    metric: 'completed-response creator return',
    activation_from: activationTimestamp(raw.activation_from),
    activation_to_exclusive: activationTimestamp(raw.activation_to_exclusive),
    history_from: activationTimestamp(raw.history_from),
    observed_at: activationTimestamp(raw.observed_at),
    exclusion_policy: EXCLUSION_POLICY,
    base_exclusion_policy: BASE_EXCLUSION_POLICY,
    population,
    totals,
    segments,
    limits: counts(raw.limits, CREATOR_RETURN_LIMITS),
    inspected_rows: counts(raw.inspected_rows, CREATOR_RETURN_INSPECTED_ROWS),
    evidence_policy: { ...EVIDENCE_POLICY },
    audit_coverage: creatorAuditCoverage(raw.audit_coverage),
  }
}

export function creatorReturnOutcome(group) {
  if (group.return_24h_30d.denominator === 0) return group.cohort_accounts === 0 ? 'no_anchors' : 'immature'
  return group.return_24h_30d.numerator === 0 ? 'zero_observed' : 'observed'
}

export function creatorReturnExport(report, bounds) {
  return {
    ...readCreatorReturnReport(report, bounds),
    selection_timezone: RETURN_TIME_ZONE,
    interpretation: [...EXPORT_QUALIFICATIONS],
  }
}

export function downloadCreatorReturn(report, bounds) {
  const aggregate = creatorReturnExport(report, bounds)
  const stamp = (value) => value.replace(/[-:]/g, '')
  return downloadAggregateJson(aggregate, `creator-return-${stamp(aggregate.activation_from)}-${stamp(aggregate.activation_to_exclusive)}-history-${stamp(aggregate.history_from)}-asof-${stamp(aggregate.observed_at)}.json`)
}
