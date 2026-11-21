<?php

namespace App\Service\Forms;

use App\Service\Acquisition\ActivationAcquisitionDimensions;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

class CreatorReturnReport
{
    public const CONTRACT = 'completed-response-return-v1';

    private const COVERAGE_METRICS = [
        'forms_without_creation_time', 'forms_without_creation_actor_audit', 'excluded_or_unordered_forms',
        'forms_without_publication_evidence', 'forms_with_excluded_publication_audit', 'unverified_legacy_publication_forms',
        'undated_completed_responses', 'excluded_completed_responses', 'currently_soft_deleted_forms',
        'accounts_with_undated_completed_responses', 'accounts_with_missing_publication_evidence',
        'unlinked_creation_events',
    ];

    public function __construct(
        private CreatorActivityEvidence $evidence,
        private RevenueMetricsReport $eligibility,
        private ActivationAcquisitionDimensions $acquisition,
    ) {
    }

    public function report(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf, CarbonInterface $historyFrom): array
    {
        $window = new CreatorReturnReportWindow($from, $to, $asOf, $historyFrom);
        $candidates = $this->evidence->candidates($window->historyFrom, $window->to);
        $base = $this->eligibility->constrainEligibleUsers(clone $candidates);
        $users = $this->evidence->users($this->evidence->eligibleCreators($base, $window->asOf));
        $observations = $this->evidence->load($users, $window->asOf, $users->min('created_at') ?? $window->historyFrom);
        $selection = array_fill_keys([
            'without_qualifying_activation', 'first_observed_before_history', 'first_observed_between_history_and_cohort',
            'first_observed_in_cohort', 'first_observed_at_or_after_cohort_end',
        ], 0);
        $totals = $this->emptyGroup();
        $segments = [];
        $candidateCoverage = array_fill_keys(self::COVERAGE_METRICS, 0);

        foreach ($users as $user) {
            $forms = $observations['by_creator'][$user->id] ?? [];
            $coverage = array_intersect_key($this->evidence->accountMetrics($forms, $window->asOf), $candidateCoverage);
            $coverage['unlinked_creation_events'] = $observations['unlinked_creations']->get($user->id, collect())
                ->filter(fn ($event) => $event->created_at->betweenIncluded($user->created_at, $window->asOf))->count();
            foreach ($coverage as $metric => $count) {
                $candidateCoverage[$metric] += $count;
            }
            $responses = $this->evidence->qualifyingResponses($forms, $window->asOf);
            $first = $responses[0] ?? null;
            if ($first === null) {
                $selection['without_qualifying_activation']++;
                continue;
            }
            $anchor = CarbonImmutable::instance($first['completed_at'])->utc();
            // The lower bound is not applied before finding the minimum. Any
            // retained earlier positive, even before history_from, vetoes entry.
            $bucket = match (true) {
                $anchor->lessThan($window->historyFrom) => 'first_observed_before_history',
                $anchor->lessThan($window->from) => 'first_observed_between_history_and_cohort',
                $anchor->lessThan($window->to) => 'first_observed_in_cohort',
                default => 'first_observed_at_or_after_cohort_end',
            };
            $selection[$bucket]++;
            if ($bucket !== 'first_observed_in_cohort') {
                continue;
            }

            $earliestReturn = $anchor->addHours(24);
            $latestReturn = $anchor->addDays(30);
            $mature = $latestReturn->lessThanOrEqualTo($window->asOf);
            $returned = false;
            foreach ($responses as $response) {
                if ($response['submission_id'] !== $first['submission_id']
                    && $response['completed_at']->betweenIncluded($earliestReturn, $latestReturn)) {
                    $returned = true;
                    break;
                }
            }
            $dimensions = $this->acquisition->forUser($user);
            $key = json_encode($dimensions, JSON_THROW_ON_ERROR);
            $segments[$key] ??= ['acquisition' => $dimensions] + $this->emptyGroup();
            $counts = [
                'cohort_accounts' => 1,
                'mature_accounts' => (int) $mature,
                'immature_accounts' => (int) !$mature,
                'observed_returning_accounts' => (int) $returned,
                'mature_returning_accounts' => (int) ($mature && $returned),
                'immature_observed_returning_accounts' => (int) (!$mature && $returned),
            ];
            $coverage['left_censored_accounts'] = (int) $user->created_at->lessThan($window->historyFrom);
            $coverage['accounts_with_unlinked_creation_events'] = (int) ($coverage['unlinked_creation_events'] > 0);
            foreach ($counts as $metric => $count) {
                $totals[$metric] += $count;
                $segments[$key][$metric] += $count;
            }
            foreach ($coverage as $metric => $count) {
                $totals['coverage'][$metric] += $count;
                $segments[$key]['coverage'][$metric] += $count;
            }
        }
        $this->finalize($totals);
        foreach ($segments as &$segment) {
            $this->finalize($segment);
        }
        unset($segment);
        ksort($segments);
        $baseCount = (clone $base)->count();
        $candidateCount = (clone $candidates)->count();

        return [
            'contract' => self::CONTRACT,
            'metric' => 'completed-response creator return',
            'activation_from' => $window->from->toIso8601String(),
            'activation_to_exclusive' => $window->to->toIso8601String(),
            'history_from' => $window->historyFrom->toIso8601String(),
            'observed_at' => $window->asOf->toIso8601String(),
            'exclusion_policy' => CreatorActivationReport::EXCLUSION_POLICY,
            'base_exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'population' => [
                'candidate_accounts' => $candidateCount,
                'eligible_candidate_accounts' => $users->count(),
                'excluded_candidate_accounts' => [
                    'base_policy' => $candidateCount - $baseCount,
                    'retained_staff_role' => $baseCount - $users->count(),
                ],
                'selection' => $selection,
                'candidate_coverage' => $candidateCoverage,
                'unseeded_population' => [
                    'status' => 'unavailable',
                    'reason' => 'Accounts without a retained dated completion seed in [history_from, activation_to) are not enumerated or treated as failures.',
                ],
            ],
            'totals' => $totals,
            'segments' => array_values($segments),
            'limits' => [
                'activation_cohort_days' => 93, 'history_observation_days' => 366,
                'eligible_candidate_accounts' => CreatorActivityEvidence::MAX_ACCOUNTS,
                'forms' => CreatorActivityEvidence::MAX_FORMS, 'submissions' => CreatorActivityEvidence::MAX_SUBMISSIONS,
                'audit_rows_per_evidence_source' => CreatorActivityEvidence::MAX_AUDIT_ROWS,
            ],
            'inspected_rows' => $observations['row_counts'],
            'evidence_policy' => [
                'activation_contract' => CreatorActivationReport::CONTRACT,
                'candidate_discovery' => 'Dated completion evidence in [history_from, activation_to); no signup lower bound.',
                'supporting_history' => 'Capped retained records through observed_at, including older supporting rows and staff snapshots before history_from.',
                'anchor' => 'Earliest qualifying retained response completion; older positives veto cohort admission, even before history_from.',
                'first_ever_activation' => 'unavailable: bounded discovery and incomplete retained history cannot establish first-ever activation.',
                'order' => 'signup <= creator-owned form creation <= observed publication <= first completion of that response',
                'return_interval' => 'Inclusive [anchor + 24 elapsed hours, anchor + 30 elapsed days] on another distinct response, on any eligible creator-owned form.',
                'denominator' => 'Only activation-cohort accounts with anchor + 30 elapsed days <= observed_at.',
                'completion' => 'Response finalized, including owner-entered business records; later signing routing is separate.',
                'coverage_scope' => 'Coverage counters inspect currently retained candidate/cohort evidence through observed_at, not only the return interval.',
                'unknown_outcomes' => 'No observed return is not known failure; missing earlier activation can change the cohort and anchor.',
                'rate_basis' => 'Observed-return lower bound conditional on these observed anchors; not first-ever retention or a population-retention lower bound.',
                'consistency' => 'best_effort_current_local_reads',
            ],
            'audit_coverage' => [
                'enabled_now' => (bool) config('audit.enabled'),
                'form_enabled_now' => (bool) config('audit.categories.form'),
                'submission_enabled_now' => (bool) config('audit.categories.submission'),
                'form_sample_rate_now' => config('audit.sample_rates.form', 1),
                'submission_sample_rate_now' => config('audit.sample_rates.submission', 1),
                'form_retention_days' => config('audit.retention_days.form'),
                'submission_retention_days' => config('audit.retention_days.submission'),
            ],
            'limitations' => [
                'Owner business records count; unmarked self-tests cannot always be distinguished from legitimate use.',
                'This measures another completed response, not a login, visitor-cookie return, external signer, revenue or proven genuine customer.',
                'Uses the activation report publication/completion evidence and exclusions unchanged. Edits, retries and duplicate audit rows are not distinct responses.',
                'Missing legacy dates, partial created_at, updated_at, completion_time durations and backfilled publication/email milestones never establish completion timing.',
                'history_from bounds candidate discovery, not signup. Older accounts remain eligible and are flagged as left-censored.',
                'Known earlier qualifying retained responses exclude creators from this activation cohort; absence of earlier records is not proof of first-ever activation.',
                'Current ownership, blocked/configured staff state and retained role snapshots cannot fully reconstruct historical ownership or staff activity.',
                'Soft-deleted forms remain in evidence. Hard-deleted accounts/forms/responses and pruned or disabled audits can change anchors and remove returns.',
                'Unlinked creation events are diagnostics, not resurrected form/response evidence. Deleted responses without surviving eligible rows cannot be recovered.',
                'Raw user/form/submission identifiers, answers, email addresses, arbitrary URLs, click identifiers and respondent identities are not emitted or joined to GA.',
                'First-touch dimensions come from persisted columns; unknown stays unknown. A stored channel whose own source or referrer names an AI assistant is reported as ai_assistant; assistant source labels and bounded landing families are preserved.',
                'This first-party observed-anchor cohort is not GA consented visitors, GSC clicks, or a claim of SEO/population uplift.',
            ],
        ];
    }

    private function emptyGroup(): array
    {
        return [
            ...array_fill_keys([
                'cohort_accounts', 'mature_accounts', 'immature_accounts', 'observed_returning_accounts',
                'mature_returning_accounts', 'immature_observed_returning_accounts',
            ], 0),
            'coverage' => array_fill_keys([...self::COVERAGE_METRICS, 'left_censored_accounts', 'accounts_with_unlinked_creation_events'], 0),
        ];
    }

    private function finalize(array &$group): void
    {
        $denominator = $group['mature_accounts'];
        $group['mature_accounts_without_observed_return'] = $denominator - $group['mature_returning_accounts'];
        $group['return_24h_30d'] = [
            'status' => $denominator === 0 ? 'unavailable' : 'observed_lower_bound',
            'reason' => $denominator === 0 ? 'no_mature_accounts' : null,
            'numerator' => $group['mature_returning_accounts'],
            'denominator' => $denominator,
            'rate' => $denominator === 0 ? null : round($group['mature_returning_accounts'] / $denominator, 4),
        ];
    }
}
