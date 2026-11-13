<?php

namespace App\Service\Reports;

/**
 * Durations (in seconds) whose quartiles are published. The quartiles are
 * exact, interpolated between the two nearest observations the way
 * PostgreSQL's percentile_cont does, and published only when the observations
 * behind them clear the cohort rules.
 *
 * A sample is usually a subset of a population whose size is published
 * elsewhere (signing-round signatures with an invitation time, of all
 * signing-round signatures). The rows left out are then that size minus n, so
 * they must clear the same rules, or n is not published: addMissing() records
 * them.
 */
final class DurationSample
{
    /** @var list<int> */
    private array $seconds = [];

    /** @var array<int, int> */
    private array $byWorkspace = [];

    /** @var array<int, int> rows of the parent population without a duration */
    private array $missing = [];

    public function __construct(
        public readonly string $metric,
        public readonly string $unit,
    ) {
    }

    public function add(int $seconds, int $workspaceId): void
    {
        $this->seconds[] = $seconds;
        $this->byWorkspace[$workspaceId] = ($this->byWorkspace[$workspaceId] ?? 0) + 1;
    }

    public function addMissing(int $workspaceId): void
    {
        $this->missing[$workspaceId] = ($this->missing[$workspaceId] ?? 0) + 1;
    }

    /**
     * @return array{metric: array<string, mixed>, suppressed: list<array<string, string>>}
     */
    public function publish(CohortRules $rules): array
    {
        $n = count($this->seconds);
        $reason = $n === 0 ? 'no_data' : $rules->failure($this->byWorkspace);
        if ($reason === null && $rules->failure($this->missing) !== null) {
            $reason = 'linked';
        }
        if ($reason !== null) {
            return [
                'metric' => ['unit' => $this->unit, 'status' => 'suppressed', 'reason' => $reason],
                'suppressed' => [['metric' => $this->metric, 'key' => '*', 'reason' => $reason]],
            ];
        }

        $sorted = $this->seconds;
        sort($sorted, SORT_NUMERIC);

        return [
            'metric' => [
                'unit' => $this->unit,
                'status' => 'published',
                'n' => $n,
                'workspaces' => count($this->byWorkspace),
                'minutes' => [
                    'p25' => self::minutes(self::percentile($sorted, 0.25)),
                    'median' => self::minutes(self::percentile($sorted, 0.5)),
                    'p75' => self::minutes(self::percentile($sorted, 0.75)),
                ],
            ],
            'suppressed' => [],
        ];
    }

    /**
     * @param list<int> $sorted ascending, at least one value
     */
    public static function percentile(array $sorted, float $fraction): float
    {
        $rank = $fraction * (count($sorted) - 1);
        $low = (int) floor($rank);
        $high = (int) ceil($rank);

        return $sorted[$low] + ($sorted[$high] - $sorted[$low]) * ($rank - $low);
    }

    private static function minutes(float $seconds): float
    {
        return round($seconds / 60, 1);
    }
}
