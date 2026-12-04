<?php

namespace App\Service\Forms;

use App\Models\User;
use App\Service\Acquisition\ActivationAcquisitionDimensions;
use App\Service\Acquisition\SignupRefAttribution;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use InvalidArgumentException;

/**
 * Signups → activated → first signed document → paid, by the marketing CTA
 * ref recorded at signup (users.signup_ref).
 *
 * The cohort and the activation definition are CreatorActivationReport's, so
 * the two reports count the same accounts. Signed documents use the
 * recipient-completion proxy (SignedDocumentEvidence) and paid uses the
 * revenue report's positive completed transaction evidence. Every stage is a
 * share of the signups that reached the horizon, not of the previous stage:
 * a paying account need not have activated first.
 *
 * Compare mode splits two equal-length signup windows at a date and observes
 * each with the same follow-up lag, so the later window is not credited with
 * time the earlier one never had.
 */
class SignupRefFunnelReport
{
    public const CONTRACT = 'signup-ref-funnel-v1';

    /** A horizon with fewer eligible accounts is flagged small_sample. */
    public const SMALL_SAMPLE_THRESHOLD = 30;

    public const MAX_WINDOW_DAYS = 93;

    public const STAGES = ['activated', 'signed_document', 'paid'];

    private const Z_95 = 1.959964;

    public function __construct(
        private CreatorActivationReport $activation,
        private ActivationAcquisitionDimensions $acquisition,
        private SignedDocumentEvidence $signed,
        private RevenueMetricsReport $revenue,
    ) {
    }

    public function range(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf, ?string $prefix = null): array
    {
        $prefix = self::prefix($prefix);

        return [
            'contract' => self::CONTRACT,
            'mode' => 'range',
            ...$this->scope($prefix),
            'window' => $this->window($from, $to, $asOf, $prefix),
            ...$this->policy(),
        ];
    }

    /**
     * After = [split, split + days) clipped to as-of; before = the same
     * length immediately preceding the split. Each window is observed with
     * the after window's follow-up lag.
     */
    public function compare(CarbonInterface $splitAt, int $windowDays, CarbonInterface $asOf, ?string $prefix = null): array
    {
        $prefix = self::prefix($prefix);
        $split = CarbonImmutable::instance($splitAt)->utc();
        $observed = CarbonImmutable::instance($asOf)->utc();
        if ($windowDays < 1 || $windowDays > self::MAX_WINDOW_DAYS) {
            throw new InvalidArgumentException('Require 1 to '.self::MAX_WINDOW_DAYS.' window days.');
        }
        if (!$split->lessThan($observed)) {
            throw new InvalidArgumentException('Require split < as-of: the after window needs at least one second of signups.');
        }
        $afterTo = $split->addDays($windowDays)->min($observed);
        $seconds = (int) $split->diffInSeconds($afterTo);
        $before = $this->window($split->subSeconds($seconds), $split, $observed->subSeconds($seconds), $prefix);
        $after = $this->window($split, $afterTo, $observed, $prefix);

        $befores = array_column($before['rows'], null, 'signup_ref');
        $afters = array_column($after['rows'], null, 'signup_ref');
        $refs = array_unique([...array_keys($befores), ...array_keys($afters)]);
        $rows = [];
        foreach ($refs as $ref) {
            $b = $befores[$ref] ?? $this->finalize(['signup_ref' => $ref] + $this->emptyGroup());
            $a = $afters[$ref] ?? $this->finalize(['signup_ref' => $ref] + $this->emptyGroup());
            $rows[] = ['signup_ref' => (string) $ref, 'before' => $b, 'after' => $a, 'delta' => $this->delta($b, $a)];
        }
        usort($rows, fn ($x, $y) => [$y['before']['signups'] + $y['after']['signups'], $x['signup_ref']]
            <=> [$x['before']['signups'] + $x['after']['signups'], $y['signup_ref']]);

        return [
            'contract' => self::CONTRACT,
            'mode' => 'compare',
            ...$this->scope($prefix),
            'split_at' => $split->toIso8601String(),
            'window_days' => $windowDays,
            'window_seconds' => $seconds,
            'window_clipped' => $seconds < $windowDays * 86400,
            'follow_up_seconds' => (int) $afterTo->diffInSeconds($observed),
            'before' => $before,
            'after' => $after,
            'comparison' => [
                'totals' => $this->delta($before['totals'], $after['totals']),
                'rows' => $rows,
            ],
            ...$this->policy(),
        ];
    }

    /**
     * A ref prefix filter, canonicalised like the refs it matches.
     */
    public static function prefix(?string $prefix): ?string
    {
        if ($prefix === null || trim($prefix) === '') {
            return null;
        }
        $canonical = SignupRefAttribution::canonicalPrefix($prefix);
        if ($canonical === null) {
            throw new InvalidArgumentException('A ref prefix is lowercase letters, digits and underscores, starting with a letter.');
        }

        return $canonical;
    }

    private function window(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf, ?string $prefix): array
    {
        $cohort = $this->activation->cohort($from, $to, $asOf);
        $window = $cohort['window'];
        $users = $cohort['users'];
        $ids = $users->keys()->map(fn ($id) => (int) $id)->all();
        $signed = $this->signed->firstSignedAt($ids, $window->asOf);
        $paid = $this->revenue->firstPositiveCompletedTransactions($ids, $window->asOf);

        $totals = $this->emptyGroup();
        $groups = [];
        $unknown = 0;
        foreach ($users as $user) {
            $ref = $this->acquisition->signupRef($user);
            $unknown += (int) ($ref === SignupRefAttribution::UNKNOWN);
            if (!self::matches($ref, $prefix)) {
                continue;
            }
            $outcomes = $this->outcomes($cohort, $user, $signed[$user->id] ?? null, $paid[$user->id] ?? null);
            $groups[$ref] ??= ['signup_ref' => $ref] + $this->emptyGroup();
            $this->add($groups[$ref], $outcomes);
            $this->add($totals, $outcomes);
        }
        $rows = array_map(fn ($group) => $this->finalize($group), array_values($groups));
        usort($rows, fn ($x, $y) => [$y['signups'], $x['signup_ref']] <=> [$x['signups'], $y['signup_ref']]);

        return [
            'signup_from' => $window->from->toIso8601String(),
            'signup_to_exclusive' => $window->to->toIso8601String(),
            'observed_at' => $window->asOf->toIso8601String(),
            'excluded_accounts' => $this->activation->excludedAccounts($cohort),
            'cohort_accounts' => $users->count(),
            'unknown_ref_accounts' => $unknown,
            'matched_accounts' => $totals['signups'],
            'totals' => $this->finalize($totals),
            'rows' => $rows,
        ];
    }

    /**
     * Per mature horizon: whether the account reached each stage by the
     * horizon cutoff. Paid is only observable at as_of.
     *
     * @return array<string, array{activated: bool, signed_document: bool, paid: ?bool}>
     */
    private function outcomes(array $cohort, User $user, ?CarbonImmutable $signedAt, ?CarbonInterface $paidAt): array
    {
        $asOf = $cohort['window']->asOf;
        $outcomes = [];
        foreach ($this->activation->accountHorizons($cohort, $user) as $horizon => $metrics) {
            $cutoff = CreatorActivationReport::cutoff($user, CreatorActivationReport::HORIZONS[$horizon], $asOf);
            $outcomes[$horizon] = [
                'activated' => $metrics['accounts_completed_response'] > 0,
                'signed_document' => $signedAt !== null && $signedAt->lessThanOrEqualTo($cutoff),
                'paid' => $horizon === 'as_of' ? $paidAt !== null && $paidAt->lessThanOrEqualTo($cutoff) : null,
            ];
        }

        return $outcomes;
    }

    private function add(array &$group, array $outcomes): void
    {
        $group['signups']++;
        foreach ($outcomes as $horizon => $stages) {
            $group[$horizon]['eligible_accounts']++;
            foreach ($stages as $stage => $reached) {
                $group[$horizon][$stage] += (int) $reached;
            }
        }
    }

    private function emptyGroup(): array
    {
        $horizon = ['eligible_accounts' => 0] + array_fill_keys(self::STAGES, 0);

        return ['signups' => 0] + array_fill_keys(array_keys(CreatorActivationReport::HORIZONS), $horizon);
    }

    private function finalize(array $group): array
    {
        foreach (CreatorActivationReport::HORIZONS as $horizon => $days) {
            $counts = $group[$horizon];
            $denominator = $counts['eligible_accounts'];
            $group[$horizon] = [
                'eligible_accounts' => $denominator,
                'immature_accounts' => $group['signups'] - $denominator,
                'small_sample' => $denominator < self::SMALL_SAMPLE_THRESHOLD,
            ];
            foreach (self::STAGES as $stage) {
                $group[$horizon][$stage] = $stage === 'paid' && $days !== null
                    ? self::unavailable('capture_time_not_recorded')
                    : self::stage($counts[$stage], $denominator);
            }
        }

        return $group;
    }

    private static function stage(int $count, int $denominator): array
    {
        if ($denominator === 0) {
            return ['status' => 'no_eligible_accounts', 'reason' => null, 'count' => 0, 'rate' => null, 'interval' => null];
        }

        return [
            'status' => 'observed_lower_bound',
            'reason' => null,
            'count' => $count,
            'rate' => round($count / $denominator, 4),
            'interval' => self::wilson($count, $denominator),
        ];
    }

    private static function unavailable(string $reason): array
    {
        return ['status' => 'unavailable', 'reason' => $reason, 'count' => null, 'rate' => null, 'interval' => null];
    }

    /**
     * Wilson score 95% interval: honest at small n and at 0% / 100%.
     *
     * @return array{low: float, high: float}
     */
    private static function wilson(int $count, int $n): array
    {
        $z2 = self::Z_95 ** 2;
        $p = $count / $n;
        $denominator = 1 + $z2 / $n;
        $centre = ($p + $z2 / (2 * $n)) / $denominator;
        $half = self::Z_95 * sqrt($p * (1 - $p) / $n + $z2 / (4 * $n * $n)) / $denominator;

        return ['low' => round(max(0, $centre - $half), 4), 'high' => round(min(1, $centre + $half), 4)];
    }

    /**
     * After minus before. Rate deltas are in rate units (0.05 = 5 points),
     * computed from counts rather than rounded rates, and marked comparable
     * only when neither side is a small sample.
     */
    private function delta(array $before, array $after): array
    {
        $delta = [
            'signups' => $after['signups'] - $before['signups'],
            'signups_change' => $before['signups'] === 0 ? null
                : round(($after['signups'] - $before['signups']) / $before['signups'], 4),
        ];
        foreach (array_keys(CreatorActivationReport::HORIZONS) as $horizon) {
            foreach (self::STAGES as $stage) {
                $b = $before[$horizon];
                $a = $after[$horizon];
                $observed = $b[$stage]['rate'] !== null && $a[$stage]['rate'] !== null;
                $delta[$horizon][$stage] = [
                    'rate_delta' => $observed
                        ? round($a[$stage]['count'] / $a['eligible_accounts'] - $b[$stage]['count'] / $b['eligible_accounts'], 4)
                        : null,
                    'comparable' => $observed && !$a['small_sample'] && !$b['small_sample'],
                ];
            }
        }

        return $delta;
    }

    private static function matches(string $ref, ?string $prefix): bool
    {
        if ($prefix === null) {
            return true;
        }

        return !in_array($ref, [SignupRefAttribution::UNKNOWN, SignupRefAttribution::NONE, SignupRefAttribution::OTHER], true)
            && str_starts_with($ref, $prefix);
    }

    private function scope(?string $prefix): array
    {
        return [
            'ref_prefix' => $prefix,
            'small_sample_threshold' => self::SMALL_SAMPLE_THRESHOLD,
            'activation_contract' => CreatorActivationReport::CONTRACT,
            'exclusion_policy' => CreatorActivationReport::EXCLUSION_POLICY,
            'base_exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
        ];
    }

    private function policy(): array
    {
        return [
            'definitions' => [
                'signups' => 'eligible accounts created in the window (CreatorActivationReport cohort), by users.signup_ref',
                'activated' => 'completed-response activation: a response completed on a published form the account created',
                'signed_document' => 'a completed signing route with a signature from someone outside the creator\'s workspace',
                'paid' => 'a completed local Cashier transaction with a positive original amount, billed by the cutoff',
                'rates' => 'share of signups that reached the horizon; observed lower bounds, not of the previous stage',
                'interval' => 'Wilson score 95% interval',
                'small_sample' => 'fewer than '.self::SMALL_SAMPLE_THRESHOLD.' accounts reached the horizon',
                'signup_ref' => 'allowlisted CTA ref; other_recorded = ref outside the allowlist; none = signup page had no ref; unknown = signed up before capture shipped',
            ],
            'limitations' => [
                'Refs record the CTA that opened the signup page, not every touch before it; first-touch channel is reported separately.',
                'Accounts created before ref capture shipped are unknown and stay in cohort totals, never reassigned.',
                'D7/D30 count only accounts that reached the horizon; as_of has unequal follow-up within a window.',
                'Paid uses billing time, not payment capture or settlement, so D7/D30 paid is unavailable; positive records can include credited invoices.',
                'Signed documents exclude signers whose email matches the creator or a current workspace member; SMS-only signers are outside the proxy.',
                'Compare mode observes both windows with the same follow-up lag; a deploy inside a window mixes both versions.',
            ],
        ];
    }
}
