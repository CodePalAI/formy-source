<?php

namespace App\Service\Reports;

/**
 * Overlapping cells that count workspaces, not events: a workspace that
 * created forms from three templates counts once in each of the three cells,
 * and once in the population. Cells overlap, so none can be recovered from
 * the others by subtraction, and each is published only when it clears the
 * workspace floor on its own.
 */
final class WorkspaceTally
{
    /** @var array<string, array<int, true>> */
    private array $cells = [];

    /** @var array<int, true> */
    private array $population = [];

    public function __construct(
        public readonly string $metric,
        public readonly string $unit,
    ) {
    }

    public function add(string $key, int $workspaceId): void
    {
        $this->cells[$key][$workspaceId] = true;
        $this->population[$workspaceId] = true;
    }

    /**
     * Published cells, largest first; ties in key order so a run is
     * reproducible.
     *
     * @return array{metric: array<string, mixed>, suppressed: list<array<string, string>>}
     */
    public function publish(CohortRules $rules): array
    {
        $workspaces = count($this->population);
        $reason = $workspaces === 0
            ? 'no_data'
            : $rules->failure(array_fill_keys(array_keys($this->population), 1), countsEvents: false);
        if ($reason !== null) {
            return [
                'metric' => ['unit' => $this->unit, 'status' => 'suppressed', 'reason' => $reason],
                'suppressed' => [['metric' => $this->metric, 'key' => '*', 'reason' => $reason]],
            ];
        }

        $published = [];
        $hidden = 0;
        foreach ($this->cells as $key => $members) {
            if ($rules->failure(array_fill_keys(array_keys($members), 1), countsEvents: false) === null) {
                $published[$key] = count($members);
            } else {
                $hidden++;
            }
        }
        uksort($published, fn ($a, $b) => $published[$b] <=> $published[$a] ?: strcmp((string) $a, (string) $b));
        // Which templates a handful of workspaces used is itself a small
        // cell (a niche template can point at a business), so the hidden
        // ones are counted, never named.
        $suppressed = $hidden === 0 ? [] : [[
            'metric' => $this->metric,
            'key' => 'other',
            'reason' => 'min_workspaces',
            'cells' => $hidden,
        ]];
        if ($published === []) {
            return [
                'metric' => ['unit' => $this->unit, 'status' => 'suppressed', 'reason' => 'min_workspaces', 'workspaces' => $workspaces],
                'suppressed' => $suppressed,
            ];
        }

        return [
            'metric' => [
                'unit' => $this->unit,
                'status' => 'published',
                'overlapping' => true,
                'workspaces' => $workspaces,
                'cells' => array_map(
                    fn (string $key, int $count) => ['key' => $key, 'workspaces' => $count, 'share' => round($count / $workspaces, 3)],
                    array_map('strval', array_keys($published)),
                    array_values($published),
                ),
            ],
            'suppressed' => $suppressed,
        ];
    }
}
