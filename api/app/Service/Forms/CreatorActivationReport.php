<?php

namespace App\Service\Forms;

use App\Models\User;
use App\Service\Acquisition\ActivationAcquisitionDimensions;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;

class CreatorActivationReport
{
    public const CONTRACT = 'completed-response-activation-v1';
    public const EXCLUSION_POLICY = 'completed-response-creators-v1';

    public const HORIZONS = ['as_of' => null, 'd7' => 7, 'd30' => 30];

    public function __construct(
        private RevenueMetricsReport $eligibility,
        private ActivationAcquisitionDimensions $acquisition,
        private CreatorActivityEvidence $evidence,
    ) {
    }

    public function report(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf): array
    {
        $cohort = $this->cohort($from, $to, $asOf);
        $window = $cohort['window'];

        $totals = $this->emptyGroup();
        $segments = [];
        $signupRefs = [];
        foreach ($cohort['users'] as $user) {
            $dimensions = $this->acquisition->forUser($user);
            $key = json_encode($dimensions, JSON_THROW_ON_ERROR);
            $segments[$key] ??= ['acquisition' => $dimensions] + $this->emptyGroup();
            $ref = $this->acquisition->signupRef($user);
            $signupRefs[$ref] ??= ['signup_ref' => $ref] + $this->emptyGroup();
            $totals['cohort_accounts']++;
            $segments[$key]['cohort_accounts']++;
            $signupRefs[$ref]['cohort_accounts']++;
            foreach ($this->accountHorizons($cohort, $user) as $horizon => $metrics) {
                foreach ($metrics as $metric => $count) {
                    $totals[$horizon][$metric] += $count;
                    $segments[$key][$horizon][$metric] += $count;
                    $signupRefs[$ref][$horizon][$metric] += $count;
                }
            }
        }
        $this->finalize($totals);
        foreach ($segments as &$segment) {
            $this->finalize($segment);
        }
        unset($segment);
        ksort($segments);
        foreach ($signupRefs as &$group) {
            $this->finalize($group);
        }
        unset($group);
        ksort($signupRefs, SORT_STRING);

        return [
            'contract' => self::CONTRACT,
            'metric' => 'completed-response activation',
            'signup_from' => $window->from->toIso8601String(),
            'signup_to_exclusive' => $window->to->toIso8601String(),
            'observed_at' => $window->asOf->toIso8601String(),
            'exclusion_policy' => self::EXCLUSION_POLICY,
            'base_exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'excluded_accounts' => $this->excludedAccounts($cohort),
            'totals' => $totals,
            'segments' => array_values($segments),
            // The same cohort partitioned by the marketing CTA that led to
            // signup (users.signup_ref). Pre-capture accounts are `unknown`.
            'signup_refs' => array_values($signupRefs),
            'evidence_policy' => [
                'order' => 'signup <= form creation <= observed publication <= first completion of a response <= horizon',
                'completion' => 'response finalized (status completed), independent of later signing routing',
                'publication_sources' => ['forms.publication_observed_at', 'successful retained form creation/public-visibility audit'],
                'completion_sources' => ['form_submissions.completed_at', 'successful retained completed-at-creation or completion-transition audit'],
                'legacy_published_at' => 'not sufficient: migration inferred values from updated_at',
                'form_first_submission_email_event' => 'not sufficient: migration backfilled MIN(created_at) without provenance',
                'ownership' => 'retained forms.creator_id; contradictory, staff or impersonated creation audit is excluded',
                'acquisition' => 'persisted first-touch columns only; channel reads stored AI-assistant sources and referrers as ai_assistant; public source allowlist and landing families; other values withheld',
                'signup_ref' => 'users.signup_ref recorded at signup; allowlisted CTA refs, other_recorded, none; unknown before capture shipped',
                'unknown_outcomes' => 'accounts without observed activation are not known failures; rates are lower bounds on the retained eligible cohort',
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
                'Owner-entered business records count. Unmarked self-tests cannot always be distinguished from legitimate work.',
                'This is not proven genuine customers, external-signer activation, revenue or commercial acceptance.',
                'Completed responses need not have completed a signing chain; the template recipient-completion proxy is separate.',
                'Legacy publication/completion timestamps are not fabricated from visibility, created_at, updated_at or completion_time (a duration).',
                'Missing, pruned, disabled and unsupported audit evidence stays unknown. Current audit settings do not establish past delivery.',
                'Durable timestamps do not identify the actor; retained staff/impersonation evidence is excluded, but absent actor history cannot rule out support activity.',
                'Creator ownership and configured staff exclusions are current. Retained role snapshots extend exclusions only for this report, not revenue metrics.',
                'Soft-deleted forms remain eligible evidence. Hard-deleted forms/responses/accounts and unobserved ownership changes limit history.',
                'Unknown and withheld acquisition values are never reassigned to direct; recorded direct is a first-touch classification, not proof of typed traffic.',
                'No respondent identity, answers, private URLs, browser identifiers or click identifiers are returned or joined to GA.',
                'This first-party cohort is not the GA consented population or GSC clicks; do not divide or equate these populations.',
                'D7/D30 use elapsed UTC days and only fully mature accounts; as_of has unequal follow-up and is not a mature-window conversion.',
            ],
        ];
    }

    /**
     * The eligible signup cohort and its activation evidence.
     *
     * Shared with SignupRefFunnelReport so both reports count the same
     * accounts against the same activation definition.
     *
     * @return array{window: ActivationReportWindow, signup: \Closure, base: Builder, users: \Illuminate\Support\Collection, observations: array}
     */
    public function cohort(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf): array
    {
        $window = new ActivationReportWindow($from, $to, $asOf);
        $signup = fn (Builder $query) => $query
            ->where('users.created_at', '>=', ActivationReportWindow::databaseTime($window->from))
            ->where('users.created_at', '<', ActivationReportWindow::databaseTime($window->to));
        $base = $signup($this->eligibility->eligibleUsers());
        $users = $this->evidence->users($this->evidence->eligibleCreators($base, $window->asOf));

        return [
            'window' => $window,
            'signup' => $signup,
            'base' => $base,
            'users' => $users,
            'observations' => $this->evidence->load($users, $window->asOf, $window->from),
        ];
    }

    /**
     * Signups in the window that the cohort leaves out, by reason.
     *
     * @return array{base_policy: int, retained_staff_role: int}
     */
    public function excludedAccounts(array $cohort): array
    {
        $baseCount = (clone $cohort['base'])->count();

        return [
            'base_policy' => $cohort['signup'](User::query())->count() - $baseCount,
            'retained_staff_role' => $baseCount - $cohort['users']->count(),
        ];
    }

    /**
     * Activation metrics for one cohort account at each horizon it has
     * reached. Immature horizons are omitted.
     *
     * @return array<string, array<string, int>>
     */
    public function accountHorizons(array $cohort, User $user): array
    {
        $asOf = $cohort['window']->asOf;
        $evidence = $cohort['observations']['by_creator'][$user->id] ?? [];
        $unlinked = $cohort['observations']['unlinked_creations']->get($user->id, collect());
        $horizons = [];
        foreach (self::HORIZONS as $horizon => $days) {
            $cutoff = self::cutoff($user, $days, $asOf);
            if ($cutoff === null) {
                continue;
            }
            $metrics = $this->evidence->accountMetrics($evidence, $cutoff);
            $metrics['unlinked_creation_events'] = $unlinked
                ->filter(fn ($event) => $event->created_at->betweenIncluded($user->created_at, $cutoff))->count();
            $horizons[$horizon] = $metrics;
        }

        return $horizons;
    }

    /**
     * The horizon cutoff for an account, or null while it is immature.
     */
    public static function cutoff(User $user, ?int $days, CarbonImmutable $asOf): ?CarbonImmutable
    {
        $cutoff = $days === null ? $asOf : CarbonImmutable::instance($user->created_at)->utc()->addDays($days);

        return $cutoff->greaterThan($asOf) ? null : $cutoff;
    }

    private function emptyGroup(): array
    {
        return ['cohort_accounts' => 0] + array_map(fn () => $this->evidence->emptyMetrics(), self::HORIZONS);
    }

    private function finalize(array &$group): void
    {
        foreach (self::HORIZONS as $horizon => $days) {
            $metrics = &$group[$horizon];
            $denominator = $metrics['eligible_accounts'];
            $metrics['immature_accounts'] = $days === null ? 0 : $group['cohort_accounts'] - $denominator;
            $metrics['accounts_without_observed_activation'] = $denominator - $metrics['accounts_completed_response'];
            $metrics['activation'] = [
                'status' => $denominator === 0 ? 'no_eligible_accounts' : 'observed_lower_bound',
                'numerator' => $metrics['accounts_completed_response'],
                'denominator' => $denominator,
                'rate' => $denominator === 0 ? null : round($metrics['accounts_completed_response'] / $denominator, 4),
            ];
            unset($metrics);
        }
    }
}
