import { ACTIVATION_COUNTS, ACTIVATION_HORIZONS } from '../../lib/backoffice/creator-activation.js'

export const activationBounds = {
  from: '2026-07-31T21:00:00Z',
  to: '2026-08-28T21:00:00Z',
  as_of: '2026-09-09T12:00:00Z',
}

type Stage = [number, number, number, number]

export function activationGroup(cohort: number, stages: { as_of: Stage, d7: Stage, d30: Stage }) {
  return {
    cohort_accounts: cohort,
    ...Object.fromEntries(ACTIVATION_HORIZONS.map((horizon) => {
      const [eligible, created, published, completed] = stages[horizon as keyof typeof stages]
      return [horizon, {
        ...Object.fromEntries(ACTIVATION_COUNTS.map((key: string) => [key, 0])),
        eligible_accounts: eligible,
        immature_accounts: cohort - eligible,
        accounts_created: created,
        accounts_published: published,
        accounts_completed_response: completed,
        accounts_without_observed_activation: eligible - completed,
        created_forms: created,
        published_forms: published,
        completed_response_forms: completed,
        forms_without_creation_actor_audit: created,
        forms_without_publication_evidence: created - published,
        accounts_with_missing_publication_evidence: created - published,
        undated_completed_responses: created - published,
        accounts_with_undated_completed_responses: created - published,
        activation: {
          status: eligible ? 'observed_lower_bound' : 'no_eligible_accounts',
          numerator: completed,
          denominator: eligible,
          rate: eligible ? Math.round(completed / eligible * 10000) / 10000 : null,
        },
      }]
    })),
  } as Record<string, any>
}

export function activationSegment(
  cohort = 1,
  acquisition: Record<string, unknown> = {},
  stages = { as_of: [cohort, cohort, cohort, cohort], d7: [cohort, cohort, cohort, cohort], d30: [0, 0, 0, 0] },
) {
  return {
    ...activationGroup(cohort, stages as { as_of: Stage, d7: Stage, d30: Stage }),
    acquisition: {
      source: 'google.com',
      source_basis: 'first_referrer_domain',
      channel: 'organic',
      landing_family: 'blog',
      capture_coverage: 'captured',
      payload_source: 'first_touch',
      ...acquisition,
    },
  }
}

export function creatorActivationPayload(bounds = activationBounds, segments = [
  activationSegment(4, {}, { as_of: [4, 4, 2, 1], d7: [4, 3, 1, 1], d30: [1, 1, 1, 1] }),
  activationSegment(3, {
    source: 'chatgpt.com', channel: 'social', landing_family: 'tools',
    capture_coverage: 'legacy_or_unknown', payload_source: 'legacy_utm',
  }, { as_of: [3, 3, 2, 1], d7: [2, 2, 2, 1], d30: [1, 1, 0, 0] }),
  activationSegment(3, {
    source: 'unknown', source_basis: 'unknown', channel: 'direct',
    landing_family: 'home', capture_coverage: 'missing', payload_source: 'none',
  }, { as_of: [3, 1, 0, 0], d7: [2, 1, 0, 0], d30: [0, 0, 0, 0] }),
]) {
  const cohort = segments.reduce((sum, row) => sum + row.cohort_accounts, 0)
  const totals = activationGroup(cohort, { as_of: [cohort, 0, 0, 0], d7: [0, 0, 0, 0], d30: [0, 0, 0, 0] })
  for (const horizon of ACTIVATION_HORIZONS) {
    for (const field of ACTIVATION_COUNTS) {
      totals[horizon][field] = segments.reduce((sum, row) => sum + row[horizon][field], 0)
    }
    const eligible = totals[horizon].eligible_accounts
    const numerator = totals[horizon].accounts_completed_response
    totals[horizon].activation = {
      status: eligible ? 'observed_lower_bound' : 'no_eligible_accounts',
      numerator,
      denominator: eligible,
      rate: eligible ? Math.round(numerator / eligible * 10000) / 10000 : null,
    }
  }
  return {
    contract: 'completed-response-activation-v1',
    metric: 'completed-response activation',
    signup_from: bounds.from.replace('Z', '+00:00'),
    signup_to_exclusive: bounds.to.replace('Z', '+00:00'),
    observed_at: bounds.as_of.replace('Z', '+00:00'),
    exclusion_policy: 'completed-response-creators-v1',
    base_exclusion_policy: 'seo-eligible-users-v1',
    excluded_accounts: { base_policy: 2, retained_staff_role: 1 },
    totals,
    segments,
    evidence_policy: { consistency: 'best_effort_current_local_reads' },
    audit_coverage: {
      enabled_now: true,
      form_enabled_now: true,
      submission_enabled_now: false,
      form_sample_rate_now: 1,
      submission_sample_rate_now: 0.5,
      form_retention_days: 365,
      submission_retention_days: 180,
    } as Record<string, any>,
    limitations: ['Current audit settings do not establish past delivery.'],
  }
}
