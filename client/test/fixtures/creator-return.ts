import {
  CREATOR_RETURN_COUNTS, CREATOR_RETURN_COVERAGE, CREATOR_RETURN_SELECTION,
} from '../../lib/backoffice/creator-return.js'
import { ACTIVATION_EVIDENCE_COUNTS } from '../../lib/backoffice/creator-activation.js'
import { activationSegment, creatorActivationPayload } from './creator-activation'

export const creatorReturnBounds = {
  from: '2026-07-31T21:00:00Z',
  to: '2026-08-28T21:00:00Z',
  as_of: '2026-09-09T12:00:00Z',
  history_from: '2026-06-30T21:00:00Z',
}

export function creatorReturnSegment(
  cohort = 1,
  mature = 1,
  matureReturning = 1,
  immatureReturning = 0,
  acquisition: Record<string, unknown> = {},
  coverage: Record<string, number> = {},
) {
  return {
    cohort_accounts: cohort,
    mature_accounts: mature,
    immature_accounts: cohort - mature,
    observed_returning_accounts: matureReturning + immatureReturning,
    mature_returning_accounts: matureReturning,
    immature_observed_returning_accounts: immatureReturning,
    mature_accounts_without_observed_return: mature - matureReturning,
    return_24h_30d: {
      status: mature ? 'observed_lower_bound' : 'unavailable',
      reason: mature ? null : 'no_mature_accounts',
      numerator: matureReturning,
      denominator: mature,
      rate: mature ? Math.round(matureReturning / mature * 10000) / 10000 : null,
    },
    coverage: { ...Object.fromEntries(CREATOR_RETURN_COVERAGE.map((key) => [key, 0])), ...coverage },
    acquisition: { ...activationSegment().acquisition, ...acquisition },
  } as Record<string, any>
}

export function creatorReturnPayload(bounds = creatorReturnBounds, segments = [
  creatorReturnSegment(4, 3, 1, 1, {}, {
    left_censored_accounts: 2, accounts_with_missing_publication_evidence: 1,
    forms_without_publication_evidence: 2, undated_completed_responses: 1, accounts_with_undated_completed_responses: 1,
  }),
  creatorReturnSegment(3, 2, 2, 0, {
    source: 'chatgpt.com', channel: 'social', landing_family: 'tools',
    capture_coverage: 'legacy_or_unknown', payload_source: 'legacy_utm',
  }, { left_censored_accounts: 1, unlinked_creation_events: 1, accounts_with_unlinked_creation_events: 1 }),
  creatorReturnSegment(2, 0, 0, 1, {
    source: 'unknown', source_basis: 'unknown', channel: 'direct',
    landing_family: 'home', capture_coverage: 'missing', payload_source: 'none',
  }),
]) {
  const totals = creatorReturnSegment(0, 0, 0)
  delete totals.acquisition
  for (const field of CREATOR_RETURN_COUNTS) totals[field] = segments.reduce((sum, row) => sum + row[field], 0)
  for (const field of CREATOR_RETURN_COVERAGE) totals.coverage[field] = segments.reduce((sum, row) => sum + row.coverage[field], 0)
  totals.return_24h_30d = {
    status: totals.mature_accounts ? 'observed_lower_bound' : 'unavailable',
    reason: totals.mature_accounts ? null : 'no_mature_accounts',
    numerator: totals.mature_returning_accounts,
    denominator: totals.mature_accounts,
    rate: totals.mature_accounts ? Math.round(totals.mature_returning_accounts / totals.mature_accounts * 10000) / 10000 : null,
  }
  const selection = {
    ...Object.fromEntries(CREATOR_RETURN_SELECTION.map((key) => [key, 0])),
    without_qualifying_activation: 2,
    first_observed_before_history: 2,
    first_observed_between_history_and_cohort: 1,
    first_observed_at_or_after_cohort_end: 1,
    first_observed_in_cohort: totals.cohort_accounts,
  }
  const eligible = Object.values(selection).reduce((sum, value) => sum + value, 0)
  return {
    contract: 'completed-response-return-v1',
    metric: 'completed-response creator return',
    activation_from: bounds.from.replace('Z', '+00:00'),
    activation_to_exclusive: bounds.to.replace('Z', '+00:00'),
    history_from: bounds.history_from.replace('Z', '+00:00'),
    observed_at: bounds.as_of.replace('Z', '+00:00'),
    exclusion_policy: 'completed-response-creators-v1',
    base_exclusion_policy: 'seo-eligible-users-v1',
    totals,
    segments,
    population: {
      candidate_accounts: eligible + 4,
      eligible_candidate_accounts: eligible,
      excluded_candidate_accounts: { base_policy: 3, retained_staff_role: 1 },
      selection,
      candidate_coverage: Object.fromEntries(ACTIVATION_EVIDENCE_COUNTS.map((key) => [key, totals.coverage[key] + 1])),
      unseeded_population: {
        status: 'unavailable',
        reason: 'Accounts without a retained dated completion seed in [history_from, activation_to) are not enumerated or treated as failures.',
      },
    },
    limits: { activation_cohort_days: 93, history_observation_days: 366, eligible_candidate_accounts: 10000, forms: 50000, submissions: 100000, audit_rows_per_evidence_source: 50000 },
    inspected_rows: { forms: 21, submissions: 42, form_audits: 5, submission_audits: 8, unlinked_creation_audits: 1 },
    evidence_policy: {
      activation_contract: 'completed-response-activation-v1',
      first_ever_activation: 'unavailable: bounded discovery and incomplete retained history cannot establish first-ever activation.',
    },
    audit_coverage: creatorActivationPayload().audit_coverage,
  }
}
