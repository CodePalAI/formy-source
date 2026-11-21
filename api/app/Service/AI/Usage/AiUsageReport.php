<?php

namespace App\Service\AI\Usage;

use App\Service\Forms\ActivationReportWindow;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * What the AI cost over a window, from `ai_usage_events`, grouped one way.
 *
 * The figures are what the provider reported and what the pricing table in
 * `config/ai_usage.php` makes of them. Two kinds of call are counted but not
 * costed, and are reported apart so a total is never silently short:
 * calls the provider reported no usage for (a timeout, a refused connection -
 * possibly billed, unknowable from here) and calls the table has no price for.
 *
 * Completions are counted within a group: grouped by step, a form generation
 * appears under its blueprint step and again under its logic pass, each with
 * that step's share of its cost.
 */
final class AiUsageReport
{
    public const GROUPS = ['operation', 'step', 'model', 'tier', 'day', 'units', 'outcome'];

    public const GUEST_FILTERS = ['all', 'only', 'exclude'];

    /** Longer than the default retention, so the whole of it can be read at once. */
    public const MAX_WINDOW_DAYS = 400;

    /**
     * @return array<string, mixed>
     */
    public function report(CarbonInterface $from, CarbonInterface $to, string $groupBy = 'operation', string $guest = 'all'): array
    {
        $from = CarbonImmutable::instance($from)->utc();
        $to = CarbonImmutable::instance($to)->utc();

        if (! in_array($groupBy, self::GROUPS, true)) {
            throw new InvalidArgumentException('Group by one of: ' . implode(', ', self::GROUPS) . '.');
        }

        if (! in_array($guest, self::GUEST_FILTERS, true)) {
            throw new InvalidArgumentException('The guest filter is one of: ' . implode(', ', self::GUEST_FILTERS) . '.');
        }

        if (! $from->lessThan($to) || $from->diffInSeconds($to) > self::MAX_WINDOW_DAYS * 86400) {
            throw new InvalidArgumentException('Require from < to, at most ' . self::MAX_WINDOW_DAYS . ' days apart.');
        }

        $timezone = (string) config('ai_usage.report_timezone', 'Asia/Jerusalem');
        $totals = self::emptyGroup();
        $groups = [];

        $query = DB::table('ai_usage_events')
            ->select([
                'id', 'ai_form_completion_id', 'operation', 'step', 'plan_tier', 'document_units', 'model',
                'outcome', 'prompt_tokens', 'cached_tokens', 'cache_write_tokens', 'completion_tokens',
                'reasoning_tokens', 'cost_micros', 'duration_ms', 'created_at',
            ])
            ->where('created_at', '>=', ActivationReportWindow::databaseTime($from))
            ->where('created_at', '<', ActivationReportWindow::databaseTime($to));

        if ($guest !== 'all') {
            $query->where('is_guest', $guest === 'only');
        }

        foreach ($query->lazyById(2000) as $row) {
            $key = $this->groupKey($row, $groupBy, $timezone);
            $groups[$key] ??= self::emptyGroup();
            self::add($groups[$key], $row);
            self::add($totals, $row);
        }

        $lifecycles = $this->lifecycles(array_keys($totals['completions']));

        $rows = [];
        foreach ($groups as $key => $group) {
            $rows[] = ['key' => (string) $key] + self::summarize($group, $lifecycles);
        }

        usort($rows, static fn (array $a, array $b) => [$b['cost_usd'], $b['calls'], $a['key']] <=> [$a['cost_usd'], $a['calls'], $b['key']]);

        return [
            'window' => [
                'from' => $from->toIso8601String(),
                'to' => $to->toIso8601String(),
                'group_by' => $groupBy,
                'guest' => $guest,
                'timezone' => $timezone,
            ],
            'pricing' => [
                'version' => config('ai_usage.pricing.version'),
                'source' => config('ai_usage.pricing.source'),
                'read_at' => config('ai_usage.pricing.read_at'),
            ],
            'totals' => ['key' => 'all'] + self::summarize($totals, $lifecycles),
            'groups' => $rows,
            'notes' => [
                'cost_usd counts only calls the provider reported usage for and the pricing table prices; see calls_without_usage and unpriced_calls for the rest.',
                'calls_without_usage were not answered (timeouts, refused connections, provider errors, the cancelled leg of a hedged call): the provider may still have billed some of them.',
                'Completions are counted within each group. Percentiles are nearest-rank.',
                'completion_latency_ms: queue is acceptance to start, processing is start to finish, total is acceptance to finish.',
            ],
        ];
    }

    private function groupKey(object $row, string $groupBy, string $timezone): string
    {
        return match ($groupBy) {
            'operation' => (string) $row->operation,
            'step' => (string) ($row->step ?? 'none'),
            'model' => (string) $row->model,
            'tier' => (string) ($row->plan_tier ?? 'none'),
            'outcome' => (string) $row->outcome,
            'day' => CarbonImmutable::parse((string) $row->created_at, (string) config('app.timezone', 'UTC'))
                ->setTimezone($timezone)
                ->toDateString(),
            'units' => self::unitsBucket($row->document_units === null ? null : (int) $row->document_units),
        };
    }

    /**
     * Document size, in the pages, slices and stretches of text sent: the
     * buckets a per-conversion cost is quoted in.
     */
    public static function unitsBucket(?int $units): string
    {
        return match (true) {
            $units === null, $units === 0 => 'none',
            $units <= 3 => (string) $units,
            $units <= 10 => '4-10',
            default => '11+',
        };
    }

    /**
     * @return array<string, mixed>
     */
    private static function emptyGroup(): array
    {
        return [
            'calls' => 0,
            'completions' => [],
            'tokens' => ['prompt' => 0, 'cached' => 0, 'cache_write' => 0, 'output' => 0, 'reasoning' => 0],
            'cost_micros' => 0,
            'unpriced_calls' => 0,
            'calls_without_usage' => 0,
            'outcomes' => [],
            'durations' => [],
        ];
    }

    private static function add(array &$group, object $row): void
    {
        $group['calls']++;
        $group['outcomes'][$row->outcome] = ($group['outcomes'][$row->outcome] ?? 0) + 1;
        $group['durations'][] = (int) $row->duration_ms;

        $group['tokens']['prompt'] += (int) $row->prompt_tokens;
        $group['tokens']['cached'] += (int) $row->cached_tokens;
        $group['tokens']['cache_write'] += (int) $row->cache_write_tokens;
        $group['tokens']['output'] += (int) $row->completion_tokens;
        $group['tokens']['reasoning'] += (int) $row->reasoning_tokens;

        $reported = $row->prompt_tokens !== null || $row->completion_tokens !== null;
        $priced = $row->cost_micros !== null;

        if (! $reported) {
            $group['calls_without_usage']++;
        } elseif (! $priced) {
            $group['unpriced_calls']++;
        } else {
            $group['cost_micros'] += (int) $row->cost_micros;
        }

        if ($row->ai_form_completion_id !== null) {
            $id = (int) $row->ai_form_completion_id;
            $group['completions'][$id] ??= ['cost_micros' => 0, 'fully_priced' => true];
            $group['completions'][$id]['cost_micros'] += $priced ? (int) $row->cost_micros : 0;

            if ($reported && ! $priced) {
                $group['completions'][$id]['fully_priced'] = false;
            }
        }
    }

    /**
     * @param  array<int, array{queue: ?int, processing: ?int, total: ?int}>  $lifecycles
     * @return array<string, mixed>
     */
    private static function summarize(array $group, array $lifecycles): array
    {
        $costs = array_map(static fn (array $completion) => $completion['cost_micros'], $group['completions']);
        sort($costs);
        $durations = $group['durations'];
        sort($durations);

        $times = ['queue' => [], 'processing' => [], 'total' => []];
        foreach (array_keys($group['completions']) as $id) {
            foreach ($times as $kind => $unused) {
                if (($lifecycles[$id][$kind] ?? null) !== null) {
                    $times[$kind][] = $lifecycles[$id][$kind];
                }
            }
        }
        foreach ($times as &$values) {
            sort($values);
        }
        unset($values);

        ksort($group['outcomes']);

        return [
            'calls' => $group['calls'],
            'completions' => count($group['completions']),
            'tokens' => $group['tokens'],
            'cost_usd' => self::usd($group['cost_micros']),
            'cost_per_completion_usd' => $costs === [] ? null : [
                'mean' => self::usd((int) round(array_sum($costs) / count($costs))),
                'p50' => self::usd(self::percentile($costs, 0.5)),
                'p95' => self::usd(self::percentile($costs, 0.95)),
                'max' => self::usd(end($costs)),
            ],
            'completions_with_unpriced_calls' => count(array_filter(
                $group['completions'],
                static fn (array $completion) => ! $completion['fully_priced'],
            )),
            'unpriced_calls' => $group['unpriced_calls'],
            'calls_without_usage' => $group['calls_without_usage'],
            'outcomes' => $group['outcomes'],
            'call_latency_ms' => $durations === [] ? null : [
                'p50' => self::percentile($durations, 0.5),
                'p95' => self::percentile($durations, 0.95),
                'max' => end($durations),
            ],
            'completion_latency_ms' => $times['total'] === [] && $times['queue'] === [] ? null : [
                'queue_p50' => self::percentile($times['queue'], 0.5),
                'queue_p95' => self::percentile($times['queue'], 0.95),
                'processing_p50' => self::percentile($times['processing'], 0.5),
                'processing_p95' => self::percentile($times['processing'], 0.95),
                'total_p50' => self::percentile($times['total'], 0.5),
                'total_p95' => self::percentile($times['total'], 0.95),
            ],
        ];
    }

    /**
     * Queue, processing and total time of each completion, in milliseconds.
     *
     * @param  list<int>  $ids
     * @return array<int, array{queue: ?int, processing: ?int, total: ?int}>
     */
    private function lifecycles(array $ids): array
    {
        $timezone = (string) config('app.timezone', 'UTC');
        $lifecycles = [];

        foreach (array_chunk($ids, 1000) as $chunk) {
            $rows = DB::table('ai_form_completions')
                ->whereIn('id', $chunk)
                ->get(['id', 'created_at', 'started_at', 'finished_at']);

            foreach ($rows as $row) {
                $created = self::time($row->created_at, $timezone);
                $started = self::time($row->started_at, $timezone);
                $finished = self::time($row->finished_at, $timezone);

                $lifecycles[(int) $row->id] = [
                    'queue' => self::between($created, $started),
                    'processing' => self::between($started, $finished),
                    'total' => self::between($created, $finished),
                ];
            }
        }

        return $lifecycles;
    }

    private static function time(mixed $value, string $timezone): ?CarbonImmutable
    {
        return $value === null ? null : CarbonImmutable::parse((string) $value, $timezone);
    }

    private static function between(?CarbonImmutable $start, ?CarbonImmutable $end): ?int
    {
        if ($start === null || $end === null || $end->lessThan($start)) {
            return null;
        }

        return (int) $start->diffInMilliseconds($end);
    }

    /**
     * Nearest-rank percentile of a sorted list.
     *
     * @param  list<int>  $sorted
     */
    private static function percentile(array $sorted, float $quantile): ?int
    {
        $count = count($sorted);

        if ($count === 0) {
            return null;
        }

        $rank = (int) ceil($quantile * $count);

        return $sorted[max(0, min($count - 1, $rank - 1))];
    }

    private static function usd(?int $micros): ?float
    {
        return $micros === null ? null : round($micros / 1_000_000, 6);
    }
}
