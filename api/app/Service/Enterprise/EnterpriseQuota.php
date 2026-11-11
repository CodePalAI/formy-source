<?php

namespace App\Service\Enterprise;

use App\Jobs\Enterprise\EvaluateEnterpriseAlerts;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The pooled-quota ledger: counters per contract year, one ledger row per
 * charge, grants on top. Knows nothing about what a unit is; the metric
 * services ({@see EnterpriseAiQuota}, {@see EnterpriseMessagingQuota}) decide
 * that.
 *
 * Two properties carry the whole design:
 *
 *  - No overshoot. The counter is moved by one guarded UPDATE
 *    (`used + n <= quota + granted`), so concurrent charges cannot all read
 *    the same under-limit value and all pass.
 *  - Idempotency. Every charge has a unique key; charging a key twice returns
 *    the first charge, and refunding it twice gives back one charge.
 *
 * Charges run in a nested transaction, a savepoint when the caller already
 * holds one, so a refused charge never takes the caller's work down with it on
 * Postgres.
 */
final class EnterpriseQuota
{
    /**
     * The counter for the contract year `$at` falls in, created on first use
     * with the contract's quota for the metric.
     */
    public function counter(EnterpriseContract $contract, string $metric, ?CarbonInterface $at = null): EnterpriseUsageCounter
    {
        [$start, $end] = $contract->periodFor($at);

        return EnterpriseUsageCounter::query()->firstOrCreate(
            [
                'enterprise_contract_id' => $contract->id,
                'metric' => $metric,
                'period_start' => $start,
            ],
            [
                'period_end' => $end,
                'quota' => (int) ($contract->quota($metric) ?? 0),
                'granted' => 0,
                'used' => 0,
            ],
        );
    }

    /**
     * Take `$units` from the pool under `$key`.
     *
     * @param  array{workspace_id?: ?int, user_id?: ?int, operation: string, parent_key?: ?string, source_type?: ?string, source_id?: ?string, meta?: ?array}  $attributes
     *
     * @throws EnterpriseQuotaExceeded when the pool cannot take the units and overage is not allowed
     */
    public function charge(
        EnterpriseContract $contract,
        string $metric,
        int $units,
        string $key,
        array $attributes,
        bool $allowOverage = false,
        ?CarbonInterface $at = null,
    ): EnterpriseCharge {
        $units = max(0, $units);

        if (($existing = $this->find($key)) !== null) {
            return new EnterpriseCharge($existing, $this->counterFor($existing), replayed: true);
        }

        $counter = $this->counter($contract, $metric, $at);

        try {
            $entry = DB::transaction(function () use ($contract, $metric, $units, $key, $attributes, $allowOverage, $counter): EnterpriseUsageLedgerEntry {
                if ($units > 0) {
                    $moved = DB::table('enterprise_usage_counters')
                        ->where('id', $counter->id)
                        ->when(! $allowOverage, fn ($query) => $query->whereRaw('used + ? <= quota + granted', [$units]))
                        ->update([
                            'used' => DB::raw('used + ' . $units),
                            'updated_at' => now(),
                        ]);

                    if ($moved !== 1) {
                        $fresh = $counter->fresh();

                        throw new EnterpriseQuotaExceeded(
                            $contract->id,
                            $metric,
                            (int) $fresh?->used,
                            (int) $fresh?->limit(),
                            $units,
                        );
                    }
                }

                return EnterpriseUsageLedgerEntry::query()->create([
                    'enterprise_contract_id' => $contract->id,
                    'enterprise_usage_counter_id' => $counter->id,
                    'metric' => $metric,
                    'period_start' => $counter->period_start,
                    'workspace_id' => $attributes['workspace_id'] ?? null,
                    'user_id' => $attributes['user_id'] ?? null,
                    'operation' => (string) $attributes['operation'],
                    'units' => $units,
                    'status' => EnterpriseUsageLedgerEntry::STATUS_CHARGED,
                    'idempotency_key' => $key,
                    'parent_key' => $attributes['parent_key'] ?? null,
                    'source_type' => $attributes['source_type'] ?? null,
                    'source_id' => isset($attributes['source_id']) ? (string) $attributes['source_id'] : null,
                    'meta' => $attributes['meta'] ?? null,
                ]);
            });
        } catch (UniqueConstraintViolationException) {
            // A concurrent charge under the same key won; its savepoint kept
            // the counter, ours rolled back with the insert.
            $existing = $this->find($key);
            if ($existing === null) {
                throw new \RuntimeException('Enterprise charge collided on a key that does not exist: ' . $key);
            }

            return new EnterpriseCharge($existing, $this->counterFor($existing), replayed: true);
        }

        $fresh = $counter->fresh() ?? $counter;
        $this->afterCharge($contract, $metric, $fresh, $units);

        return new EnterpriseCharge($entry, $fresh);
    }

    public function find(string $key): ?EnterpriseUsageLedgerEntry
    {
        return EnterpriseUsageLedgerEntry::query()->where('idempotency_key', $key)->first();
    }

    /**
     * Give back the charge under `$key`, and any top-ups that name it as
     * their parent. Returns the units given back; zero when there was nothing
     * to refund (unknown key, or refunded already).
     */
    public function refund(string $key, string $reason): int
    {
        return DB::transaction(function () use ($key, $reason): int {
            $entries = EnterpriseUsageLedgerEntry::query()
                ->where(fn (Builder $query) => $query->where('idempotency_key', $key)->orWhere('parent_key', $key))
                ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
                ->orderBy('id')
                ->get();

            $refunded = 0;
            foreach ($entries as $entry) {
                $flipped = DB::table('enterprise_usage_ledger')
                    ->where('id', $entry->id)
                    ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
                    ->update([
                        'status' => EnterpriseUsageLedgerEntry::STATUS_REFUNDED,
                        'refunded_at' => now(),
                        'refund_reason' => mb_substr($reason, 0, 64),
                        'updated_at' => now(),
                    ]);

                if ($flipped !== 1 || $entry->units <= 0) {
                    continue;
                }

                $units = (int) $entry->units;
                DB::table('enterprise_usage_counters')
                    ->where('id', $entry->enterprise_usage_counter_id)
                    ->update([
                        'used' => DB::raw("CASE WHEN used >= {$units} THEN used - {$units} ELSE 0 END"),
                        'updated_at' => now(),
                    ]);
                $refunded += $units;
            }

            return $refunded;
        });
    }

    /**
     * Add units to (or, with a negative adjustment, take them from) the
     * contract year `$at` falls in. Alerts re-arm because their period key
     * includes the year's total.
     *
     * @param  array{packs?: ?int, price_agorot?: ?int, invoice_ref?: ?string, reason?: ?string}  $attributes
     */
    public function addGrant(
        EnterpriseContract $contract,
        string $metric,
        string $kind,
        int $units,
        array $attributes = [],
        ?User $actor = null,
        ?CarbonInterface $at = null,
    ): EnterpriseQuotaGrant {
        $counter = $this->counter($contract, $metric, $at);

        return DB::transaction(function () use ($contract, $metric, $kind, $units, $attributes, $actor, $counter): EnterpriseQuotaGrant {
            $grant = EnterpriseQuotaGrant::query()->create([
                'enterprise_contract_id' => $contract->id,
                'metric' => $metric,
                'period_start' => $counter->period_start,
                'kind' => $kind,
                'units' => $units,
                'packs' => $attributes['packs'] ?? null,
                'price_agorot' => $attributes['price_agorot'] ?? null,
                'invoice_ref' => $attributes['invoice_ref'] ?? null,
                'reason' => $attributes['reason'] ?? null,
                'created_by_id' => $actor?->id,
            ]);

            DB::table('enterprise_usage_counters')
                ->where('id', $counter->id)
                ->update([
                    'granted' => DB::raw('granted + ' . (int) $units),
                    'updated_at' => now(),
                ]);

            return $grant;
        });
    }

    /**
     * Carry an edited quota into the counters already written, so the guard
     * and the meters use the contract's current terms.
     */
    public function syncQuotas(EnterpriseContract $contract): void
    {
        foreach (EnterpriseContract::POOLED_METRICS as $metric) {
            EnterpriseUsageCounter::query()
                ->where('enterprise_contract_id', $contract->id)
                ->where('metric', $metric)
                ->update(['quota' => (int) ($contract->quota($metric) ?? 0), 'updated_at' => now()]);
        }
    }

    /**
     * Where the pool stands for the contract year `$at` falls in.
     *
     * @return array{metric: string, limited: bool, quota: ?int, granted: int, limit: ?int, used: int, remaining: ?int, overage: int, percent: ?float, period_start: string, period_end: string}
     */
    public function snapshot(EnterpriseContract $contract, string $metric, ?CarbonInterface $at = null): array
    {
        [$start, $end] = $contract->periodFor($at);
        $quota = $contract->quota($metric);

        $counter = EnterpriseUsageCounter::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric)
            ->where('period_start', $start)
            ->first();

        $used = (int) ($counter?->used ?? 0);
        $granted = (int) ($counter?->granted ?? 0);
        $limit = $quota === null ? null : max(0, $quota + $granted);

        return [
            'metric' => $metric,
            'limited' => $limit !== null,
            'quota' => $quota,
            'granted' => $granted,
            'limit' => $limit,
            'used' => $used,
            'remaining' => $limit === null ? null : max(0, $limit - $used),
            'overage' => $limit === null ? 0 : max(0, $used - $limit),
            'percent' => self::percent($used, $limit),
            'period_start' => $start->toIso8601String(),
            'period_end' => $end->toIso8601String(),
        ];
    }

    /**
     * The share used, rounded down to one decimal so that a percent reads as
     * a threshold only once the units reach it, as the alerts count them:
     * 3,999 of 5,000 is 79.9, not 80, and 4,999 is 99.9, not 100.
     */
    public static function percent(int $used, ?int $limit): ?float
    {
        if ($limit === null) {
            return null;
        }
        if ($limit <= 0) {
            return $used > 0 ? 100.0 : 0.0;
        }

        return intdiv(max(0, $used) * 1000, $limit) / 10;
    }

    /**
     * Charged units grouped by one dimension, for the contract year `$at`
     * falls in (or all years with `$allPeriods`).
     *
     * @return list<array{key: string|int|null, units: int, count: int}>
     */
    public function breakdown(
        EnterpriseContract $contract,
        string $metric,
        string $by,
        ?CarbonInterface $at = null,
        bool $allPeriods = false,
        ?array $workspaceIds = null,
    ): array {
        $query = $this->ledger($contract, $metric, $at, $allPeriods)
            ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
            ->when($workspaceIds !== null, fn (Builder $q) => $q->whereIn('workspace_id', $workspaceIds));

        if ($by === 'month') {
            $months = [];
            foreach ($query->get(['created_at', 'units']) as $row) {
                $month = CarbonImmutable::instance($row->created_at)->setTimezone(EnterpriseAlerts::timezone())->format('Y-m');
                $months[$month] ??= ['key' => $month, 'units' => 0, 'count' => 0];
                $months[$month]['units'] += (int) $row->units;
                $months[$month]['count']++;
            }
            ksort($months);

            return array_values($months);
        }

        $column = match ($by) {
            'user' => 'user_id',
            'workspace' => 'workspace_id',
            default => 'operation',
        };

        return $query
            ->reorder()
            ->selectRaw("{$column} as bucket, SUM(units) as units, COUNT(*) as entries")
            ->groupBy($column)
            ->orderByDesc('units')
            ->get()
            ->map(fn ($row) => [
                'key' => $row->bucket,
                'units' => (int) $row->units,
                'count' => (int) $row->entries,
            ])
            ->values()
            ->all();
    }

    /** The ledger rows of the contract year `$at` falls in, newest first. */
    public function ledger(EnterpriseContract $contract, string $metric, ?CarbonInterface $at = null, bool $allPeriods = false): Builder
    {
        $query = EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric);

        if (! $allPeriods) {
            [$start] = $contract->periodFor($at);
            $query->where('period_start', $start);
        }

        return $query->orderByDesc('id');
    }

    private function counterFor(EnterpriseUsageLedgerEntry $entry): EnterpriseUsageCounter
    {
        return EnterpriseUsageCounter::query()->findOrFail($entry->enterprise_usage_counter_id);
    }

    /**
     * Wake the alert evaluation when this charge crossed a threshold. Never
     * lets an alerting problem fail the charge that triggered it.
     */
    private function afterCharge(EnterpriseContract $contract, string $metric, EnterpriseUsageCounter $counter, int $units): void
    {
        if ($units <= 0 || $contract->quota($metric) === null) {
            return;
        }

        $limit = $counter->limit();
        $after = (int) $counter->used;
        $before = max(0, $after - $units);

        $crossed = false;
        foreach ((array) config('enterprise.thresholds', [80, 100]) as $threshold) {
            $mark = $limit * (int) $threshold;
            if ($before * 100 < $mark && $after * 100 >= $mark) {
                $crossed = true;
                break;
            }
        }

        if (! $crossed) {
            return;
        }

        try {
            EvaluateEnterpriseAlerts::dispatch($contract->id)->afterCommit();
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
