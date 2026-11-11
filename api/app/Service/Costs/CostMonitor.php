<?php

namespace App\Service\Costs;

use App\Models\Costs\ApiCostProvider;
use App\Models\Costs\ApiCostSnapshot;
use App\Service\Costs\Providers\CostProvider;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\Client\Pool;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Runs the /admin/costs checks and assembles the page.
 *
 * refresh() asks every vendor that is due at once (one Http::pool), keeps
 * each answer as a snapshot, and hands the judged status to CostAlerts. One
 * vendor failing, timing out or throwing never affects another.
 *
 * overview() reads only the database: it re-judges each vendor's latest
 * snapshot under the thresholds saved now, so editing a threshold shows its
 * effect without asking anyone again.
 */
class CostMonitor
{
    public const SUMMARY_CACHE_KEY = 'costs:summary';

    private const LOCK = 'costs:refresh';

    /**
     * Slack on a minimum interval of an hour or more. The hourly check starts
     * a few seconds later or earlier each time, so without it a vendor last
     * asked at 18:17:22 is not yet due at 00:17:17, and a six-hour interval
     * silently becomes seven.
     */
    private const INTERVAL_SLACK_MINUTES = 5;

    /** @var array<string, CostProvider>|null */
    private ?array $providers = null;

    public function __construct(private CostAlerts $alerts)
    {
    }

    /** @return array<string, CostProvider> */
    public function providers(): array
    {
        if ($this->providers !== null) {
            return $this->providers;
        }

        $providers = [];
        foreach ((array) config('costs.providers', []) as $id => $definition) {
            $class = $definition['adapter'] ?? null;
            if (! is_string($id) || ! is_string($class) || ! is_subclass_of($class, CostProvider::class)) {
                continue;
            }
            $providers[$id] = new $class($id, $definition);
        }

        return $this->providers = $providers;
    }

    public function provider(string $id): ?CostProvider
    {
        return $this->providers()[$id] ?? null;
    }

    /**
     * Check the vendors that are due, in parallel.
     *
     * Due means in use, checkable, and older than `fresh_minutes` (or, when
     * forced, any age); never more often than the vendor's own minimum
     * interval, so a forced refresh still cannot run Cost Explorer up.
     *
     * @param  list<string>|null  $only
     * @return array<string, string> provider => status, for what was checked
     */
    public function refresh(bool $force = false, ?array $only = null, bool $wait = true): array
    {
        if (! config('costs.enabled', true)) {
            return [];
        }

        $lock = Cache::lock(self::LOCK, 60);
        try {
            if (! ($wait ? $lock->block(20) : $lock->get())) {
                return [];
            }
        } catch (LockTimeoutException) {
            return [];
        }

        try {
            return $this->runChecks($force, $only);
        } finally {
            $lock->release();
            Cache::forget(self::SUMMARY_CACHE_KEY);
        }
    }

    /** Re-check whatever a page load finds stale, unless a check is already running. */
    public function ensureFresh(): void
    {
        try {
            if ($this->due(false, null) !== []) {
                $this->refresh(false, null, false);
            }
        } catch (Throwable $exception) {
            Log::warning('costs.refresh_failed', ['exception' => $exception::class]);
        }
    }

    /** @return array<string, string> */
    private function runChecks(bool $force, ?array $only): array
    {
        $due = $this->due($force, $only);
        if ($due === []) {
            return [];
        }

        $now = CarbonImmutable::now();
        $contexts = [];
        foreach ($due as $id => $provider) {
            $contexts[$id] = new CheckContext($now, ApiCostProvider::for($id));
        }

        $failed = [];
        $responses = Http::pool(function (Pool $pool) use ($due, $contexts, &$failed) {
            foreach ($due as $id => $provider) {
                try {
                    $provider->request($pool, $contexts[$id]);
                } catch (CheckFailed $failure) {
                    $failed[$id] = $failure->result;
                } catch (Throwable $exception) {
                    Log::warning('costs.request_failed', ['provider' => $id, 'exception' => $exception::class]);
                    $failed[$id] = CheckResult::error('check_failed');
                }
            }
        });

        $statuses = [];
        foreach ($due as $id => $provider) {
            $result = $failed[$id] ?? $this->parse($provider, $responses, $contexts[$id]);
            $statuses[$id] = $this->record($provider, $contexts[$id], $result);
        }

        return $statuses;
    }

    /** @return array<string, CostProvider> */
    private function due(bool $force, ?array $only): array
    {
        $latest = $this->latestCheckTimes();
        $fresh = max(0, (int) config('costs.fresh_minutes', 15));
        $now = CarbonImmutable::now();

        $due = [];
        foreach ($this->providers() as $id => $provider) {
            if ($only !== null && ! in_array($id, $only, true)) {
                continue;
            }
            if (! $provider->checkable() || ! $this->inUse($provider) || $provider->setupMissing() !== null) {
                continue;
            }

            $minutes = max($force ? 0 : $fresh, $provider->minIntervalMinutes());
            if ($minutes >= 60) {
                $minutes -= self::INTERVAL_SLACK_MINUTES;
            }
            $last = $latest[$id] ?? null;
            if ($last === null || $minutes === 0 || $last->lessThanOrEqualTo($now->subMinutes($minutes))) {
                $due[$id] = $provider;
            }
        }

        return $due;
    }

    /** @param  array<string, mixed>  $responses */
    private function parse(CostProvider $provider, array $responses, CheckContext $context): CheckResult
    {
        try {
            return $provider->parse($responses, $context);
        } catch (CheckFailed $failure) {
            return $failure->result;
        } catch (Throwable $exception) {
            Log::warning('costs.parse_failed', ['provider' => $provider->id(), 'exception' => $exception::class]);

            return CheckResult::error('check_failed');
        }
    }

    private function record(CostProvider $provider, CheckContext $context, CheckResult $result): string
    {
        $state = $context->state;
        $now = $context->now;

        $burn = $this->historicBurn($provider->id(), $result, $now);
        $evaluation = CostEvaluator::evaluate($provider->billing(), $result, $this->thresholds($provider, $state), $burn);

        ApiCostSnapshot::create($result->toSnapshot() + [
            'provider' => $provider->id(),
            'status' => $evaluation['status'],
            'checked_at' => $now,
        ]);

        $succeeded = $result->succeeded();
        $state->forceFill([
            'last_status' => $evaluation['status'],
            'last_checked_at' => $now,
            'last_success_at' => $succeeded ? $now : $state->last_success_at,
            'consecutive_errors' => $result->outcome === CheckResult::OUTCOME_ERROR ? $state->consecutive_errors + 1 : 0,
            'last_exhausted_at' => $this->later($state->last_exhausted_at, $result->exhaustedAt),
        ])->save();

        try {
            $this->alerts->process($provider, $state, $evaluation, $result);
        } catch (Throwable $exception) {
            Log::warning('costs.alert_failed', ['provider' => $provider->id(), 'exception' => $exception::class]);
        }

        return $evaluation['status'];
    }

    /**
     * Everything the page shows. Reads the database only.
     *
     * @return array<string, mixed>
     */
    public function overview(): array
    {
        $now = CarbonImmutable::now();
        $states = ApiCostProvider::query()->get()->keyBy('provider');
        $latest = $this->latestSnapshots();

        $rows = [];
        foreach ($this->providers() as $id => $provider) {
            $state = $states[$id] ?? new ApiCostProvider(['provider' => $id]);
            $rows[] = $this->row($provider, $state, $latest[$id] ?? null, $now);
        }

        usort($rows, fn ($a, $b) => [CostStatus::sortOrder($a['status']), $a['name']] <=> [CostStatus::sortOrder($b['status']), $b['name']]);

        $active = array_values(array_filter($rows, fn ($row) => $row['in_use']));
        $attention = array_values(array_filter($active, fn ($row) => CostStatus::needsAttention($row['status'])));

        $spend = 0.0;
        $forecast = 0.0;
        $other = [];
        foreach ($active as $row) {
            $currency = $row['spend']['currency'] ?? null;
            if ($row['spend']['mtd'] === null) {
                continue;
            }
            if ($currency === null || $currency === 'USD') {
                $spend += $row['spend']['mtd'];
                $forecast += $row['spend']['forecast'] ?? $row['spend']['mtd'];
            } else {
                $other[$currency] = round(($other[$currency] ?? 0) + $row['spend']['mtd'], 2);
            }
        }

        $checkedTimes = array_filter(array_map(fn ($row) => $row['checked_at'], $active));

        return [
            'providers' => $rows,
            'attention' => array_map(fn ($row) => [
                'id' => $row['id'],
                'name' => $row['name'],
                'status' => $row['status'],
                'reasons' => $row['reasons'],
                'top_up_url' => $row['links']['top_up'] ?? null,
            ], $attention),
            'kpis' => [
                'spend_mtd_usd' => round($spend, 2),
                'spend_forecast_usd' => round($forecast, 2),
                'spend_other_currencies' => $other,
                'attention' => count($attention),
                'critical' => count(array_filter($attention, fn ($row) => $row['status'] === CostStatus::CRITICAL)),
                'monitored' => count($active),
                'checked_at' => $checkedTimes === [] ? null : max($checkedTimes),
            ],
            'refresh' => [
                'cooldown_seconds' => (int) config('costs.refresh_cooldown_seconds', 60),
                'fresh_minutes' => (int) config('costs.fresh_minutes', 15),
            ],
            'generated_at' => $now->toIso8601String(),
        ];
    }

    /**
     * The badge and the overview banner: counts only.
     *
     * @return array{attention: int, critical: int, providers: list<array{id: string, name: string, status: string}>}
     */
    public function summary(): array
    {
        return Cache::remember(self::SUMMARY_CACHE_KEY, 60, function () {
            $overview = $this->overview();

            return [
                'attention' => $overview['kpis']['attention'],
                'critical' => $overview['kpis']['critical'],
                'providers' => array_map(fn ($row) => [
                    'id' => $row['id'],
                    'name' => $row['name'],
                    'status' => $row['status'],
                ], $overview['attention']),
            ];
        });
    }

    /**
     * The thresholds in force: the defaults, the provider's own, and what an
     * admin saved, in that order.
     *
     * @return array<string, float|null>
     */
    public function thresholds(CostProvider $provider, ?ApiCostProvider $state): array
    {
        $values = array_merge(
            (array) config('costs.thresholds', []),
            (array) ($provider->definition()['thresholds'] ?? []),
        );
        foreach ((array) ($state?->settings ?? []) as $key => $value) {
            if (array_key_exists($key, self::thresholdRules()) && (is_numeric($value) || $value === null)) {
                $values[$key] = $value;
            }
        }

        return array_map(fn ($value) => is_numeric($value) ? (float) $value : null, $values);
    }

    /**
     * Which thresholds mean something for a billing model, as validation rules.
     *
     * @return array<string, string>
     */
    public static function thresholdRules(?string $billing = null): array
    {
        $balance = [
            'low_balance' => 'nullable|numeric|min:0|max:100000000',
            'critical_balance' => 'nullable|numeric|min:0|max:100000000',
            'runway_low_days' => 'nullable|numeric|min:0|max:365',
            'runway_critical_days' => 'nullable|numeric|min:0|max:365',
        ];
        $quota = [
            'quota_low_percent' => 'nullable|numeric|min:1|max:100',
            'quota_critical_percent' => 'nullable|numeric|min:1|max:100',
        ];
        $budget = ['monthly_budget' => 'nullable|numeric|min:0|max:100000000'];

        return match ($billing) {
            'prepaid' => $balance,
            'postpaid' => $budget + $quota,
            'quota', 'free_quota', 'subscription' => $quota,
            null => $balance + $quota + $budget,
            default => [],
        };
    }

    /**
     * Turns a recorded top-up into a new anchor: what is estimated to remain
     * now, plus what was added.
     */
    public function estimatedBalance(string $id): ?float
    {
        $provider = $this->provider($id);
        $state = ApiCostProvider::query()->where('provider', $id)->first();
        if ($provider === null || $state === null || $state->manual_balance === null) {
            return null;
        }

        $snapshot = ApiCostSnapshot::query()
            ->where('provider', $id)
            ->where('outcome', CheckResult::OUTCOME_OK)
            ->whereNotNull('balance')
            ->where('checked_at', '>=', $state->manual_balance_at)
            ->latest('checked_at')
            ->latest('id')
            ->first();

        return $snapshot?->balance ?? $state->manual_balance;
    }

    public function inUse(CostProvider $provider): bool
    {
        try {
            return $provider->inUse();
        } catch (Throwable) {
            return false;
        }
    }

    /** @return array<string, mixed> */
    private function row(CostProvider $provider, ApiCostProvider $state, ?ApiCostSnapshot $snapshot, CarbonImmutable $now): array
    {
        $id = $provider->id();
        $inUse = $this->inUse($provider);
        $thresholds = $this->thresholds($provider, $state);
        $setup = $inUse ? $provider->setupMissing() : null;

        $checkedAt = null;
        if (! $inUse) {
            $result = null;
        } elseif ($setup !== null) {
            $result = CheckResult::setupNeeded($setup);
        } elseif (! $provider->checkable()) {
            $result = $provider->parse([], new CheckContext($now, $state));
        } elseif ($snapshot !== null) {
            $result = CheckResult::fromSnapshot($snapshot->attributesToArray());
            $checkedAt = $snapshot->checked_at?->toIso8601String();
        } else {
            $result = null;
        }

        if (! $inUse) {
            $evaluation = ['status' => CostStatus::INACTIVE, 'reasons' => [], 'runway_days' => null, 'burn_per_day' => null, 'quota_percent' => null];
        } elseif ($result === null) {
            $evaluation = ['status' => CostStatus::UNKNOWN, 'reasons' => [], 'runway_days' => null, 'burn_per_day' => null, 'quota_percent' => null];
        } else {
            $evaluation = CostEvaluator::evaluate($provider->billing(), $result, $thresholds, $this->historicBurn($id, $result, $now));
        }

        $details = $result?->details ?? [];

        return [
            'id' => $id,
            'name' => $provider->name(),
            'billing' => $provider->billing(),
            'unit' => (string) ($provider->definition()['unit'] ?? 'USD'),
            'in_use' => $inUse,
            'checkable' => $provider->checkable(),
            'env' => array_values((array) ($provider->definition()['env'] ?? [])),
            'links' => $provider->links(),
            'status' => $evaluation['status'],
            'reasons' => $evaluation['reasons'],
            'error_code' => $result?->errorCode,
            'signals' => array_keys($result?->signals ?? []),
            'checked_at' => $checkedAt,
            'last_success_at' => $state->last_success_at?->toIso8601String(),
            'min_interval_minutes' => $provider->minIntervalMinutes(),
            'balance' => $result?->balance !== null ? [
                'amount' => round($result->balance, 2),
                'unit' => $result->balanceUnit,
                'estimated' => $result->balanceEstimated,
            ] : null,
            'quota' => $result?->quotaUsed !== null ? [
                'used' => $result->quotaUsed,
                'limit' => $result->quotaLimit,
                'unit' => $result->quotaUnit,
                'period' => $result->quotaPeriod,
                'percent' => $evaluation['quota_percent'],
                'resets_at' => $result->quotaResetsAt?->toIso8601String(),
            ] : null,
            'spend' => [
                'mtd' => $result?->spendMtd !== null ? round($result->spendMtd, 2) : null,
                'forecast' => $result?->spendForecast !== null ? round($result->spendForecast, 2) : null,
                'per_day' => $result?->spendPerDay !== null ? round($result->spendPerDay, 2) : null,
                'currency' => $result?->spendCurrency,
                'source' => $result?->spendSource,
            ],
            'burn_per_day' => $evaluation['burn_per_day'] !== null ? round($evaluation['burn_per_day'], 2) : null,
            'runway_days' => $evaluation['runway_days'],
            'details' => $details,
            'last_exhausted_at' => $this->later($state->last_exhausted_at, $result?->exhaustedAt)?->toIso8601String(),
            'manual' => [
                'supported' => $provider->acceptsManualBalance(),
                'balance' => $state->manual_balance,
                'recorded_at' => $state->manual_balance_at?->toIso8601String(),
            ],
            'thresholds' => array_intersect_key($thresholds, self::thresholdRules($provider->billing())),
            'threshold_fields' => array_keys(self::thresholdRules($provider->billing())),
            'custom_thresholds' => array_keys(array_intersect_key((array) ($state->settings ?? []), self::thresholdRules())),
            'alert' => [
                'status' => $state->alert_status,
                'sent_at' => $state->alert_sent_at?->toIso8601String(),
            ],
        ];
    }

    /**
     * Burn from the balance history, for a vendor that reports a live balance
     * and no spend rate of its own.
     */
    private function historicBurn(string $id, CheckResult $result, CarbonImmutable $now): ?float
    {
        if ($result->balance === null || $result->balanceEstimated || $result->spendPerDay !== null) {
            return null;
        }

        $window = max(1, (int) config('costs.burn_window_days', 7));
        $points = ApiCostSnapshot::query()
            ->where('provider', $id)
            ->where('outcome', CheckResult::OUTCOME_OK)
            ->whereNotNull('balance')
            ->where('checked_at', '>=', $now->subDays($window))
            ->orderBy('checked_at')
            ->get(['checked_at', 'balance'])
            ->map(fn ($row) => [$row->checked_at->getTimestamp(), (float) $row->balance])
            ->all();

        $points[] = [$now->getTimestamp(), (float) $result->balance];

        return CostEvaluator::burnRate($points, $now->getTimestamp(), $window);
    }

    /** @return array<string, ApiCostSnapshot> */
    private function latestSnapshots(): array
    {
        $ids = ApiCostSnapshot::query()
            ->selectRaw('max(id) as id')
            ->groupBy('provider')
            ->pluck('id');

        return ApiCostSnapshot::query()->whereIn('id', $ids)->get()->keyBy('provider')->all();
    }

    /** @return array<string, CarbonImmutable> */
    private function latestCheckTimes(): array
    {
        return ApiCostSnapshot::query()
            ->selectRaw('provider, max(checked_at) as checked_at')
            ->groupBy('provider')
            ->get()
            ->mapWithKeys(fn ($row) => [$row->provider => CarbonImmutable::parse((string) $row->getAttributes()['checked_at'], (string) (config('app.timezone') ?: 'UTC'))])
            ->all();
    }

    private function later(?\DateTimeInterface $a, ?\DateTimeInterface $b): ?CarbonImmutable
    {
        if ($a === null && $b === null) {
            return null;
        }
        if ($a === null) {
            return CarbonImmutable::instance($b);
        }
        if ($b === null) {
            return CarbonImmutable::instance($a);
        }

        return CarbonImmutable::instance($a > $b ? $a : $b);
    }

    /** Deletes snapshots past retention. */
    public function prune(): int
    {
        $days = max(14, (int) config('costs.snapshot_retention_days', 120));

        return ApiCostSnapshot::query()->where('checked_at', '<', now()->subDays($days))->delete();
    }
}
