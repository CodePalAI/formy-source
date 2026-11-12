<?php

namespace App\Service\Reports;

/**
 * Mutually exclusive cells (every event falls in exactly one), published with
 * primary and complementary suppression.
 *
 * Because the total is published, the suppressed cells add up to something a
 * reader can work out by subtraction. So the suppressed cells together must
 * clear the same thresholds as any single cell; until they do, the smallest
 * published cell is suppressed as well. The combined remainder is then
 * published as one figure, and no small cell can be recovered from it.
 */
final class Distribution
{
    /** @var array<string, array<int, int>> events per workspace, per cell */
    private array $cells = [];

    /**
     * @param list<string> $keys every cell, in display order
     */
    public function __construct(
        public readonly string $metric,
        public readonly string $unit,
        private readonly array $keys,
    ) {
    }

    public function add(string $key, int $workspaceId, int $events = 1): void
    {
        if (!in_array($key, $this->keys, true)) {
            throw new \InvalidArgumentException("Unknown cell {$key} for {$this->metric}.");
        }
        $this->cells[$key][$workspaceId] = ($this->cells[$key][$workspaceId] ?? 0) + $events;
    }

    /**
     * @return array{metric: array<string, mixed>, suppressed: list<array<string, string>>}
     */
    public function publish(CohortRules $rules): array
    {
        $total = [];
        foreach ($this->cells as $byWorkspace) {
            foreach ($byWorkspace as $workspace => $events) {
                $total[$workspace] = ($total[$workspace] ?? 0) + $events;
            }
        }
        $n = array_sum($total);
        $reason = $n === 0 ? 'no_data' : $rules->failure($total);
        if ($reason !== null) {
            return [
                'metric' => ['unit' => $this->unit, 'status' => 'suppressed', 'reason' => $reason],
                'suppressed' => [['metric' => $this->metric, 'key' => '*', 'reason' => $reason]],
            ];
        }

        $suppressed = [];
        foreach ($this->keys as $key) {
            $failure = $rules->failure($this->cells[$key] ?? []);
            if ($failure !== null) {
                $suppressed[$key] = $failure;
            }
        }

        while ($suppressed !== []) {
            if ($rules->failure($this->merged(array_keys($suppressed))) === null) {
                break;
            }
            $candidates = array_values(array_filter(
                $this->keys,
                fn (string $key) => !isset($suppressed[$key]) && $this->events($key) > 0,
            ));
            if ($candidates === []) {
                break;
            }
            usort($candidates, fn (string $a, string $b) => $this->events($a) <=> $this->events($b)
                ?: array_search($a, $this->keys, true) <=> array_search($b, $this->keys, true));
            $suppressed[$candidates[0]] = 'complementary';
        }

        $published = array_values(array_filter($this->keys, fn (string $key) => !isset($suppressed[$key])));
        $remainder = $suppressed === [] ? [] : $this->merged(array_keys($suppressed));
        $publishedEvents = array_sum(array_map(fn (string $key) => $this->events($key), $published));
        if ($publishedEvents === 0 || ($remainder !== [] && $rules->failure($remainder) !== null)) {
            return [
                'metric' => ['unit' => $this->unit, 'status' => 'suppressed', 'reason' => 'complementary', 'n' => $n, 'workspaces' => count($total)],
                'suppressed' => array_map(
                    fn (string $key) => ['metric' => $this->metric, 'key' => $key, 'reason' => $suppressed[$key] ?? 'complementary'],
                    array_values(array_filter($this->keys, fn (string $key) => $this->events($key) > 0)),
                ),
            ];
        }

        // Each cell carries its workspace count, so a reader (and the page's
        // validator) can check the workspace floor; never the dominance share,
        // which would describe the largest customer.
        $metric = [
            'unit' => $this->unit,
            'status' => 'published',
            'n' => $n,
            'workspaces' => count($total),
            'cells' => array_map(fn (string $key) => [
                'key' => $key,
                'n' => $this->events($key),
                'workspaces' => count($this->cells[$key] ?? []),
                'share' => round($this->events($key) / $n, 3),
            ], $published),
        ];
        if ($suppressed !== []) {
            $remainderEvents = array_sum($remainder);
            $metric['remainder'] = [
                'keys' => array_keys($suppressed),
                'n' => $remainderEvents,
                'workspaces' => count($remainder),
                'share' => round($remainderEvents / $n, 3),
            ];
        }

        return [
            'metric' => $metric,
            'suppressed' => array_map(
                fn (string $key) => ['metric' => $this->metric, 'key' => $key, 'reason' => $suppressed[$key]],
                array_keys($suppressed),
            ),
        ];
    }

    private function events(string $key): int
    {
        return array_sum($this->cells[$key] ?? []);
    }

    /**
     * @param list<string> $keys
     * @return array<int, int>
     */
    private function merged(array $keys): array
    {
        $merged = [];
        foreach ($keys as $key) {
            foreach ($this->cells[$key] ?? [] as $workspace => $events) {
                $merged[$workspace] = ($merged[$workspace] ?? 0) + $events;
            }
        }

        return $merged;
    }
}
