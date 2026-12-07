<?php

namespace App\Service\Studio\Power;

use App\Models\Studio\StudioRun;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Power\Capacity\ServiceCounts;
use App\Service\Studio\Power\Capacity\StudioCapacity;
use App\Service\Studio\Power\Capacity\StudioCapacityFactory;
use Carbon\CarbonImmutable;
use Illuminate\Cache\Lock as CacheLock;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Contracts\Cache\Repository;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Throwable;

/**
 * Document Studio's power switch at work: how many docs engines and
 * documents workers run, decided by {@see StudioPowerPolicy} every minute
 * (`studio:power`) and woken on the spot by whatever needs an engine.
 *
 * Shared state lives in a cache store of its own ({@see cache()}; a Redis
 * database in production that the cache clear of every API boot leaves
 * alone), so every task sees the same picture, deploy or not: the last
 * observation and decision, the last activity, the engine calls in flight,
 * the job gate's records, the controller's heartbeat. Every change of
 * the counts happens under one lock; a wake only ever adds, and only the
 * controller takes away, after checking again under that lock that nothing
 * arrived in the meantime.
 *
 * In `fixed`, or with no cluster configured, nothing here changes what runs:
 * no wake, no sleep, no gate, and engine calls go out as they always did.
 * One exception: after an engine was started from none ({@see settling()}),
 * work waits for it to answer in every mode, so a switch back to `fixed`
 * while Studio slept does not send documents to an engine still starting.
 */
class StudioPower
{
    public const READY = 'ready';

    public const STARTING = 'starting';

    public const ASLEEP = 'asleep';

    public const STATE_KEY = 'studio:power:state';

    public const ACTIVITY_KEY = 'studio:power:activity';

    public const HEARTBEAT_KEY = 'studio:power:heartbeat';

    public const LOCK_KEY = 'studio:power:scale';

    public const READY_KEY = 'studio:power:engine-ready';

    public const PROBE_FAILED_KEY = 'studio:power:engine-probe-failed';

    public const CRASH_SEEN_KEY = 'studio:power:crash-seen';

    public const SETTLING_KEY = 'studio:power:engine-settling';

    /** An engine started from none is waited for this long at most: the gate's own limit. */
    private const SETTLING_SECONDS = 900;

    private const GATE_PREFIX = 'studio:power:gate:';

    /** An observation this old is still trusted for "already awake enough". */
    private const STATE_FRESH_SECONDS = 150;

    /** A good probe is believed this long. */
    private const READY_SECONDS = 20;

    /** A failed probe is not repeated sooner than this. */
    private const PROBE_RETRY_SECONDS = 5;

    /** Activity is written at most this often by one process. */
    private const TOUCH_SECONDS = 5;

    /** A wake stops making AWS calls past this, whatever is left. */
    private const WAKE_BUDGET_SECONDS = 6.0;

    /** How long a wake waits for the scaling lock. */
    private const WAKE_LOCK_WAIT_SECONDS = 2;

    /** Every hold of the scaling lock ends by itself after this at the least ({@see lockSeconds()}). */
    private const LOCK_SECONDS = 30;

    /** Beyond the controller's slowest ECS calls: the work around them, and the SDK's backoff. */
    private const LOCK_MARGIN_SECONDS = 15;

    private float $touchedAt = 0.0;

    /** @var array{source: string, jobs: int}|null */
    private ?array $deferredWake = null;

    public function __construct(
        private readonly StudioPowerSettings $settings,
        private readonly StudioCapacityFactory $capacity,
        private readonly EngineCalls $calls,
    ) {
    }

    /**
     * The store every task shares this state through: config/studio_power.php
     * `cache_store`, or the default store where none is set.
     */
    public static function cache(): Repository
    {
        $store = config('studio_power.cache_store');

        return Cache::store(is_string($store) && $store !== '' ? $store : null);
    }

    public function settings(): StudioPowerSettings
    {
        return $this->settings;
    }

    public function config(): PowerConfig
    {
        return PowerConfig::fromConfig();
    }

    public function mode(): StudioPowerMode
    {
        return $this->settings->mode();
    }

    /** Whether there is a cluster to manage at all (production). */
    public function configured(): bool
    {
        return $this->capacity->configured();
    }

    /** Whether the switch decides the counts right now: configured, and not `fixed`. */
    public function managed(): bool
    {
        try {
            return $this->mode()->managesCapacity() && $this->configured();
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * `off`: Studio is closed to customers, and so are Proposal Review's new
     * checks; staff and the CLIs still use both. Only where the switch is
     * configured: elsewhere every mode behaves as `fixed`.
     */
    public function pausesCustomers(): bool
    {
        try {
            return $this->mode() === StudioPowerMode::Off && $this->configured();
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * An engine was started from none (a wake, or the controller putting
     * capacity back) and has not answered yet. Until it does, work waits for
     * it whatever the mode: an admin who switches to `fixed` while Studio
     * slept gets the deploy's counts at once, but the engine still takes a
     * minute or two to start, and a job sent to it then would fail for good.
     */
    public function settling(): bool
    {
        try {
            return $this->configured() && self::cache()->get(self::SETTLING_KEY) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * Whether an engine can take a call now: `ready`, `starting` (started
     * from none, not answering yet) or `asleep` (none asked for). Always
     * `ready` when the switch does not manage capacity and no engine is
     * settling.
     *
     * The engine is asked first only while one started from none is
     * settling, or while there is no recent record of the counts asked for
     * (none yet, or the controller has stopped writing it). Otherwise calls
     * go straight out, and a call that finds no engine asks afresh
     * ({@see engineGone()}): a health check that is slow because the engines
     * are busy must never turn work away, least of all a job's one try.
     */
    public function engineState(): string
    {
        if (! $this->managed() && ! $this->settling()) {
            return self::READY;
        }

        try {
            $state = $this->state();
            if (self::asksForNone($state)) {
                return self::ASLEEP;
            }
            if (! $this->settling() && $this->fresh($state)) {
                return self::READY;
            }
            if (self::cache()->get(self::READY_KEY) === true) {
                return self::READY;
            }
            if (self::cache()->get(self::PROBE_FAILED_KEY) === true) {
                return self::STARTING;
            }

            return $this->probe() ? self::READY : self::STARTING;
        } catch (Throwable $exception) {
            Log::warning('studio.power.engine_state_failed', ['exception' => $exception::class, 'error' => $exception->getMessage()]);

            return self::READY;
        }
    }

    /**
     * After a call that could not reach an engine: whether that is because
     * Studio is asleep or starting (so the caller should say "starting"
     * rather than "unavailable"). Asks the engine afresh.
     */
    public function engineGone(): bool
    {
        if (! $this->managed() && ! $this->settling()) {
            return false;
        }

        try {
            return self::asksForNone($this->state()) || ! $this->probe();
        } catch (Throwable $exception) {
            Log::warning('studio.power.engine_state_failed', ['exception' => $exception::class, 'error' => $exception->getMessage()]);

            return false;
        }
    }

    /**
     * The last counts asked for have no engine in them.
     *
     * @param  array<string, mixed>  $state
     */
    private static function asksForNone(array $state): bool
    {
        return is_array($state['engines'] ?? null) && (int) ($state['engines']['desired'] ?? 1) === 0;
    }

    /** One health check, remembered briefly either way; the first answer ends settling. */
    private function probe(): bool
    {
        $ready = app(DocsEngineClient::class)->probe();
        self::cache()->forget($ready ? self::PROBE_FAILED_KEY : self::READY_KEY);
        self::cache()->put($ready ? self::READY_KEY : self::PROBE_FAILED_KEY, true, $ready ? self::READY_SECONDS : self::PROBE_RETRY_SECONDS);
        if ($ready) {
            self::cache()->forget(self::SETTLING_KEY);
        }

        return $ready;
    }

    /** Something needs Studio: keeps it from sleeping. Never throws. */
    public function touch(bool $force = false): void
    {
        $now = microtime(true);
        if (! $force && $now - $this->touchedAt < self::TOUCH_SECONDS) {
            return;
        }

        try {
            self::cache()->put(self::ACTIVITY_KEY, now()->getTimestamp(), now()->addDays(2));
            $this->touchedAt = $now;
        } catch (Throwable) {
            // The controller sees the demand itself within a minute.
        }
    }

    public function lastActivity(): ?CarbonImmutable
    {
        $at = self::cache()->get(self::ACTIVITY_KEY);

        return is_numeric($at) ? CarbonImmutable::createFromTimestamp((int) $at) : null;
    }

    /** An engine call begins; returns its id for {@see callFinished()}. Never throws. */
    public function callStarted(): ?string
    {
        $this->touch();

        return $this->calls->start();
    }

    public function callFinished(?string $id): void
    {
        $this->calls->finish($id);
        $this->touch();
    }

    /**
     * Make sure at least one engine and one worker are asked for, or as
     * many as `$jobs` queued documents need. Only ever adds; a no-op when
     * the switch does not manage capacity. Never throws and never waits long:
     * whatever it cannot do now, the controller does within a minute.
     */
    public function wake(string $source, int $jobs = 0): void
    {
        $started = microtime(true);
        $this->touch();

        try {
            if (! $this->managed()) {
                return;
            }

            $config = $this->config();
            [$engines, $workers] = StudioPowerPolicy::sizeFor($config, $jobs);
            $state = $this->state();
            if ($this->fresh($state)
                && (int) ($state['engines']['desired'] ?? 0) >= $engines
                && (int) ($state['workers']['desired'] ?? 0) >= $workers) {
                return;
            }

            if (! self::cache()->add("studio:power:wake:{$engines}x{$workers}", true, (int) config('studio_power.wake_debounce_seconds', 30))) {
                return;
            }

            $lock = self::cache()->lock(self::LOCK_KEY, self::lockSeconds());
            try {
                $lock->block(self::WAKE_LOCK_WAIT_SECONDS);
            } catch (LockTimeoutException) {
                // The controller or another wake is changing the counts; whatever is still short, the controller adds within a minute.
                return;
            }

            try {
                $this->wakeLocked($source, $engines, $workers, $started);
            } finally {
                $lock->release();
            }
        } catch (Throwable $exception) {
            Log::warning('studio.power.wake_failed', [
                'source' => $source,
                'exception' => $exception::class,
                'error' => mb_substr($exception->getMessage(), 0, 300),
            ]);
        }
    }

    /**
     * {@see wake()}, after the response when inside a web request: the person
     * asking gets an answer at once, and the AWS calls happen after it. In a
     * queue worker or a command it wakes now, since a worker never runs
     * terminating callbacks between jobs.
     */
    public function wakeSoon(string $source, int $jobs = 0): void
    {
        $this->touch();
        if (app()->runningInConsole()) {
            $this->wake($source, $jobs);

            return;
        }

        if ($this->deferredWake !== null) {
            $this->deferredWake['jobs'] = max($this->deferredWake['jobs'], $jobs);

            return;
        }

        $this->deferredWake = ['source' => $source, 'jobs' => $jobs];
        app()->terminating(function (): void {
            $wake = $this->deferredWake;
            $this->deferredWake = null;
            if ($wake !== null) {
                $this->wake($wake['source'], $wake['jobs']);
            }
        });
    }

    private function wakeLocked(string $source, int $engines, int $workers, float $started): void
    {
        $capacity = $this->capacity->make('wake');
        if ($capacity === null) {
            return;
        }

        $state = $this->state();
        $fresh = $this->fresh($state);
        $counts = $fresh ? $this->countsFromState($state) : $capacity->describe();
        $from = [$counts[StudioCapacity::ENGINES]->desired, $counts[StudioCapacity::WORKERS]->desired];
        $to = [max($from[0], $engines), max($from[1], $workers)];
        if ($to === $from) {
            if (! $fresh) {
                // What runs, on record again: calls stop asking the engine first.
                $this->remember($counts, null, null);
            }

            return;
        }

        $applied = $from;
        try {
            foreach ([StudioCapacity::ENGINES => 0, StudioCapacity::WORKERS => 1] as $component => $index) {
                if ($to[$index] <= $from[$index]) {
                    continue;
                }
                if (microtime(true) - $started > self::WAKE_BUDGET_SECONDS) {
                    Log::warning('studio.power.wake_out_of_time', ['source' => $source, 'component' => $component]);

                    break;
                }
                if ($component === StudioCapacity::ENGINES) {
                    $this->startingFrom($from[$index]);
                }
                $capacity->scale($component, $to[$index]);
                $applied[$index] = $to[$index];
            }
        } finally {
            if ($applied !== $from) {
                $change = $this->change($from, $applied, 'woken', $source);
                $this->remember(self::withDesired($counts, $applied), null, $change);
                Log::info('StudioPower change', $change);
            }
        }
    }

    /** For the CLIs: wake, then wait up to `$seconds` for an engine to answer. */
    public function wakeAndWait(string $source, int $seconds): bool
    {
        if (! $this->managed() && ! $this->settling()) {
            return true;
        }

        $deadline = microtime(true) + max(0, $seconds);
        while (true) {
            $this->wake($source);
            if ($this->engineState() === self::READY) {
                return true;
            }
            if (microtime(true) >= $deadline) {
                return false;
            }
            sleep(5);
        }
    }

    /**
     * Until when a Studio job queued now may be put back to wait for an
     * engine (Laravel's retryUntil), or null when nothing manages capacity
     * and no engine is settling: the job then keeps its one try, exactly as
     * before the switch.
     */
    public function jobRetryUntil(): ?CarbonImmutable
    {
        return $this->managed() || $this->settling()
            ? CarbonImmutable::now()->addHours(max(1, (int) config('studio_power.job_retry_hours', 24)))
            : null;
    }

    /**
     * How often this job was put back to wait for an engine, and since when.
     *
     * @return array{releases: int, since: int|null}
     */
    public function gateRecord(string $uuid): array
    {
        $record = self::cache()->get(self::GATE_PREFIX . $uuid);

        return [
            'releases' => (int) (is_array($record) ? ($record['releases'] ?? 0) : 0),
            'since' => is_array($record) && is_numeric($record['since'] ?? null) ? (int) $record['since'] : null,
        ];
    }

    public function noteGateRelease(string $uuid): void
    {
        $record = $this->gateRecord($uuid);
        self::cache()->put(self::GATE_PREFIX . $uuid, [
            'releases' => $record['releases'] + 1,
            'since' => $record['since'] ?? now()->getTimestamp(),
        ], now()->addHours(max(1, (int) config('studio_power.job_retry_hours', 24)) + 1));
    }

    /**
     * One controller tick: observe, decide, change what needs changing, and
     * log the lines CloudWatch turns into metrics. Returns what it did.
     *
     * @return array<string, mixed>
     */
    public function reconcile(?CarbonImmutable $now = null, string $source = 'controller', string $profile = 'controller'): array
    {
        $now ??= CarbonImmutable::now();
        $mode = StudioPowerMode::from($this->settings->fresh()['mode']);
        if ($this->settings->unreadable()) {
            Log::warning('studio.power.skipped', ['reason' => 'settings_unreadable']);

            return ['reason' => 'error', 'error' => 'settings_unreadable'];
        }

        $capacity = $this->capacity->make($profile);
        if ($capacity === null) {
            return ['reason' => 'unmanaged', 'mode' => $mode->value];
        }

        $readAt = microtime(true);
        $counts = $capacity->describe();
        $demand = $this->demand($now);
        if ($demand['backlog'] > 0 || $demand['reserved'] > 0 || $demand['in_flight'] > 0 || $demand['active_runs'] > 0) {
            $this->touch(true);
        }
        $lastActivity = $this->lastActivity();
        $decision = StudioPowerPolicy::decide($this->config(), new PowerInputs(
            mode: $mode,
            now: $now,
            engines: $counts[StudioCapacity::ENGINES]->desired,
            workers: $counts[StudioCapacity::WORKERS]->desired,
            backlog: $demand['backlog'],
            reserved: $demand['reserved'],
            inFlight: $demand['in_flight'],
            activeRuns: $demand['active_runs'],
            lastActivity: $lastActivity,
        ));

        $change = null;
        $after = $counts;
        if (! $decision->same($counts[StudioCapacity::ENGINES]->desired, $counts[StudioCapacity::WORKERS]->desired)) {
            [$after, $change] = $this->apply($capacity, $counts, $readAt, $decision, $lastActivity, $source, $now);
        }

        // Only the scheduler's tick counts crashes, beats and logs the metric
        // lines: their filters read the scheduler's log group alone, so a
        // crash first seen by an admin's save in the api task would be marked
        // seen and never alarm, and its beat would hide a dead controller.
        $tick = $source === 'controller';
        $crashes = $tick ? $this->engineCrashes($capacity) : 0;
        $after = $this->newerOf($after, $readAt);
        $this->remember($after, $decision, $change, $demand);

        if ($tick) {
            self::cache()->put(self::HEARTBEAT_KEY, $now->getTimestamp(), now()->addDay());

            // Read by the metric filters on the scheduler's log group
            // (infra/terraform/alarms.tf): `<name> <number>`, nothing after.
            Log::info('StudioPowerHeartbeat 1');
            Log::info('StudioPowerEngineShortfall ' . $counts[StudioCapacity::ENGINES]->shortfall());
            Log::info('StudioPowerWorkerShortfall ' . $counts[StudioCapacity::WORKERS]->shortfall());
            Log::info('StudioPowerEngineCrashes ' . $crashes);
            Log::info('StudioPowerEngines ' . $after[StudioCapacity::ENGINES]->desired);
            Log::info('StudioPowerWorkers ' . $after[StudioCapacity::WORKERS]->desired);
        }

        return [
            'mode' => $mode->value,
            'decision' => $decision->toArray(),
            'engines' => $counts[StudioCapacity::ENGINES]->toArray(),
            'workers' => $counts[StudioCapacity::WORKERS]->toArray(),
            'demand' => $demand,
            'change' => $change,
            'crashes' => $crashes,
        ];
    }

    /**
     * Whether a stopped engine task died rather than being stopped: it failed
     * to start, its process exited, it ran out of memory or it failed its
     * health checks. Tasks stopped for a scale-in, a deploy or a Spot reclaim
     * never count, though a health-check replacement can carry the same
     * ServiceSchedulerInitiated stop code as they do.
     *
     * @param  array<string, mixed>  $task
     */
    public static function crashed(array $task): bool
    {
        $code = (string) ($task['stop_code'] ?? '');
        if (in_array($code, ['TaskFailedToStart', 'EssentialContainerExited'], true)) {
            return true;
        }

        if (str_contains(strtolower((string) ($task['reason'] ?? '')), 'health check')) {
            return true;
        }

        foreach ((array) ($task['containers'] ?? []) as $container) {
            if (str_contains(strtolower((string) ($container['reason'] ?? '')), 'outofmemory')) {
                return true;
            }
        }

        return false;
    }

    /** @return array<string, mixed> */
    public function state(): array
    {
        $state = self::cache()->get(self::STATE_KEY);

        return is_array($state) ? $state : [];
    }

    /**
     * Everything the admin screen shows.
     *
     * @return array<string, mixed>
     */
    public function status(): array
    {
        $record = $this->settings->record();
        $state = $this->state();
        $config = $this->config();
        $sizes = (array) config('studio_power.sizes', []);
        $hours = (array) config('studio_power.business_hours', []);
        $heartbeat = self::cache()->get(self::HEARTBEAT_KEY);
        $managed = $this->managed();

        return [
            'mode' => $record['mode'],
            'modes' => StudioPowerMode::values(),
            'set_by' => $record['set_by_name'],
            'set_by_id' => $record['set_by_id'],
            'set_at' => $record['set_at'],
            'note' => $record['note'],
            'configured' => $this->configured(),
            'managed' => $managed,
            'unreadable' => $this->settings->unreadable(),
            'engine_state' => $managed || $this->settling() ? $this->engineState() : null,
            'engines' => (is_array($state['engines'] ?? null) ? $state['engines'] : ['desired' => null, 'running' => null, 'pending' => null]) + [
                'fixed' => $config->fixedEngines,
                'max' => $config->maxEngines,
                'cpu' => (int) ($sizes['engine_cpu'] ?? 0),
                'memory' => (int) ($sizes['engine_memory'] ?? 0),
            ],
            'workers' => (is_array($state['workers'] ?? null) ? $state['workers'] : ['desired' => null, 'running' => null, 'pending' => null]) + [
                'fixed' => $config->fixedWorkers,
                'max' => $config->maxWorkers,
                'cpu' => (int) ($sizes['worker_cpu'] ?? 0),
                'memory' => (int) ($sizes['worker_memory'] ?? 0),
            ],
            'observed_at' => $state['observed_at'] ?? null,
            'decision' => $state['decision'] ?? null,
            'last_change' => $state['last_change'] ?? null,
            'demand' => $state['demand'] ?? null,
            'last_activity_at' => $this->lastActivity()?->toIso8601String(),
            'heartbeat_at' => is_numeric($heartbeat) ? CarbonImmutable::createFromTimestamp((int) $heartbeat)->toIso8601String() : null,
            'business_hours' => [
                'timezone' => $config->timezone,
                'days' => $config->days,
                'open' => $config->open,
                'close' => $config->close,
                'open_now' => $config->inBusinessHours(CarbonImmutable::now()),
            ],
            'cool_down_minutes' => $config->coolDownMinutes,
            'sleep_after_minutes' => $config->sleepAfterMinutes,
            'estimates_usd_month' => $this->estimates($config, $sizes, $hours),
        ];
    }

    /**
     * Baseline monthly cost of each position at on-demand list prices,
     * before any scale-out: what the admin screen compares.
     *
     * @param  array<string, mixed>  $sizes
     * @param  array<string, mixed>  $hours
     * @return array{fixed: int, always_on: int, auto: int, off: int}
     */
    private function estimates(PowerConfig $config, array $sizes, array $hours): array
    {
        $prices = (array) config('studio_power.prices', []);
        $vcpu = (float) ($prices['vcpu_hour'] ?? 0);
        $gb = (float) ($prices['gb_hour'] ?? 0);
        $engine = ((int) ($sizes['engine_cpu'] ?? 0) / 1024) * $vcpu + ((int) ($sizes['engine_memory'] ?? 0) / 1024) * $gb;
        $worker = ((int) ($sizes['worker_cpu'] ?? 0) / 1024) * $vcpu + ((int) ($sizes['worker_memory'] ?? 0) / 1024) * $gb;
        [$openH, $openM] = array_map('intval', explode(':', $config->open));
        [$closeH, $closeM] = array_map('intval', explode(':', $config->close));
        $hoursPerWeek = count($config->days) * max(0, ($closeH * 60 + $closeM) - ($openH * 60 + $openM)) / 60;
        $month = 730.0;

        return [
            'fixed' => (int) round(($config->fixedEngines * $engine + $config->fixedWorkers * $worker) * $month),
            'always_on' => (int) round(($engine + $worker) * $month),
            'auto' => (int) round(($engine + $worker) * $hoursPerWeek * 52.18 / 12),
            'off' => 0,
        ];
    }

    /**
     * Change the counts to the decision, under the lock. The change starts
     * from the newest counts: a wake that raised them after the tick read
     * them is a decrease to check, not a base to build on. A decrease
     * happens only if nothing arrived since the decision was made (no new
     * activity, no job queued or held, no engine call in flight) and only
     * while the lock is still this tick's.
     *
     * @param  array{engines: ServiceCounts, workers: ServiceCounts}  $counts
     * @return array{0: array{engines: ServiceCounts, workers: ServiceCounts}, 1: array<string, mixed>|null}
     */
    private function apply(StudioCapacity $capacity, array $counts, float $readAt, PowerDecision $decision, ?CarbonImmutable $lastActivity, string $source, CarbonImmutable $now): array
    {
        $lock = self::cache()->lock(self::LOCK_KEY, self::lockSeconds());
        if (! $lock->get()) {
            return [$counts, null];
        }

        try {
            $counts = $this->newerOf($counts, $readAt);
            $from = [$counts[StudioCapacity::ENGINES]->desired, $counts[StudioCapacity::WORKERS]->desired];
            $to = [$decision->engines, $decision->workers];

            if ($to[0] < $from[0] || $to[1] < $from[1]) {
                $demand = $this->demand($now);
                $activity = $this->lastActivity();
                $arrived = $demand['backlog'] > 0 || $demand['reserved'] > 0 || $demand['in_flight'] > 0
                    || ($activity !== null && ($lastActivity === null || $activity->greaterThan($lastActivity)));
                if ($arrived) {
                    $to = [max($to[0], $from[0]), max($to[1], $from[1])];
                }
            }

            if ($to === $from) {
                return [$counts, null];
            }

            // What a wake reads first: the counts this is about to ask for.
            $this->remember(self::withDesired($counts, $to), $decision, null);

            // More first, engines before workers; then less, workers before
            // engines, and only while the lock is still this tick's: once it
            // has run out, a wake may have added since, and is not undone.
            // The next tick sees what runs and takes away what is still idle.
            $applied = $from;
            if ($to[0] > $from[0]) {
                $this->startingFrom($from[0]);
                $capacity->scale(StudioCapacity::ENGINES, $to[0]);
                $applied[0] = $to[0];
            }
            if ($to[1] > $from[1]) {
                $capacity->scale(StudioCapacity::WORKERS, $to[1]);
                $applied[1] = $to[1];
            }
            foreach ([StudioCapacity::WORKERS => 1, StudioCapacity::ENGINES => 0] as $component => $index) {
                if ($to[$index] >= $from[$index]) {
                    continue;
                }
                if (! self::holds($lock)) {
                    Log::warning('studio.power.lock_lost', ['component' => $component, 'from' => $from[$index], 'to' => $to[$index]]);

                    break;
                }
                $capacity->scale($component, $to[$index]);
                $applied[$index] = $to[$index];
            }

            $change = $this->change($from, $applied, $decision->reason, $source);
            Log::info('StudioPower change', $change);

            return [self::withDesired($counts, $applied), $change];
        } catch (Throwable $exception) {
            // What was asked before the failure stands; the next tick
            // observes it. Not over a wake's newer counts, once the lock
            // has run out.
            if (self::holds($lock)) {
                $this->remember($counts, $decision, null);
            }

            throw $exception;
        } finally {
            $lock->release();
        }
    }

    /**
     * How long a hold of the scaling lock lasts at most: past the
     * controller's two slowest ECS calls, each with its retries at the
     * timeout config/studio_power.php gives it, so a change never outlives
     * its lock. Only a process that dies holding it makes others wait so long.
     */
    private static function lockSeconds(): int
    {
        $aws = (array) config('studio_power.aws.controller', []);
        $call = (1 + max(0, (int) ($aws['retries'] ?? 2))) * max(1, (int) ceil((float) ($aws['timeout'] ?? 10)));

        return max(self::LOCK_SECONDS, 2 * $call + self::LOCK_MARGIN_SECONDS);
    }

    /** Whether the lock is still this process's. No when the store cannot say: nothing is then taken away. */
    private static function holds(Lock $lock): bool
    {
        try {
            return ! $lock instanceof CacheLock || $lock->isOwnedByCurrentProcess();
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * @return array{backlog: int, reserved: int, in_flight: int, active_runs: int}
     */
    private function demand(CarbonImmutable $now): array
    {
        $backlog = 0;
        $reserved = 0;
        $connection = Queue::connection();
        foreach (array_unique(array_filter([config('studio.priority_queue'), config('studio.queue', 'documents')])) as $queue) {
            if (method_exists($connection, 'pendingSize') && method_exists($connection, 'reservedSize')) {
                $backlog += (int) $connection->pendingSize($queue) + (int) $connection->delayedSize($queue);
                $reserved += (int) $connection->reservedSize($queue);
            } else {
                $backlog += (int) $connection->size($queue);
            }
        }

        $activeRuns = StudioRun::query()
            ->whereIn('status', [StudioRun::STATUS_RUNNING, StudioRun::STATUS_PREVIEWING, StudioRun::STATUS_PLANNING])
            ->where('updated_at', '>=', $now->subMinutes(max(1, (int) config('studio_power.active_run_minutes', 15))))
            ->count();

        return [
            'backlog' => $backlog,
            'reserved' => $reserved,
            'in_flight' => $this->calls->count(),
            'active_runs' => $activeRuns,
        ];
    }

    /** Engine tasks that died since the last tick, each counted once. Never throws. */
    private function engineCrashes(StudioCapacity $capacity): int
    {
        try {
            $seen = self::cache()->get(self::CRASH_SEEN_KEY);
            $first = ! is_array($seen);
            $seen = $first ? [] : array_values(array_map('strval', $seen));
            $result = $capacity->stoppedEngineTasks($seen);

            $crashes = 0;
            foreach ($result['stopped'] as $task) {
                // Still stopping: its reason may not be final. Looked at again next minute.
                if (($task['stopped_at'] ?? null) === null) {
                    continue;
                }
                $seen[] = (string) $task['task'];
                if (! $first && self::crashed($task)) {
                    $crashes++;
                    Log::warning('StudioPower engine crashed', $task);
                }
            }

            self::cache()->put(self::CRASH_SEEN_KEY, array_values(array_intersect(array_unique($seen), $result['tasks'])), now()->addHours(3));

            return $crashes;
        } catch (Throwable $exception) {
            Log::warning('studio.power.crash_check_failed', ['exception' => $exception::class, 'error' => mb_substr($exception->getMessage(), 0, 300)]);

            return 0;
        }
    }

    /**
     * Before engines are asked for where there were none: until one answers,
     * {@see settling()} holds work back in every mode. Never throws.
     */
    private function startingFrom(int $engines): void
    {
        if ($engines > 0) {
            return;
        }

        try {
            self::cache()->forget(self::READY_KEY);
            self::cache()->put(self::SETTLING_KEY, true, self::SETTLING_SECONDS);
        } catch (Throwable) {
            // Without the mark, work in `fixed` goes out at once, as it did before the switch.
        }
    }

    /**
     * The counts a tick read, unless a wake or this tick's own change wrote
     * newer ones since: a wake takes the lock but the tick's last write does
     * not, and must not put back counts the wake has just raised.
     *
     * @param  array{engines: ServiceCounts, workers: ServiceCounts}  $counts
     * @return array{engines: ServiceCounts, workers: ServiceCounts}
     */
    private function newerOf(array $counts, float $readAt): array
    {
        $state = $this->state();

        return is_array($state['engines'] ?? null) && is_array($state['workers'] ?? null)
            && is_numeric($state['written_at'] ?? null) && (float) $state['written_at'] > $readAt
            ? $this->countsFromState($state)
            : $counts;
    }

    /**
     * @param  array{engines: ServiceCounts, workers: ServiceCounts}  $counts
     * @param  array<string, int>|null  $demand
     * @param  array<string, mixed>|null  $change
     */
    private function remember(array $counts, ?PowerDecision $decision, ?array $change, ?array $demand = null): void
    {
        $previous = $this->state();
        self::cache()->put(self::STATE_KEY, [
            'engines' => $counts[StudioCapacity::ENGINES]->toArray(),
            'workers' => $counts[StudioCapacity::WORKERS]->toArray(),
            'observed_at' => now()->toIso8601String(),
            'observed_ts' => now()->getTimestamp(),
            // The wall clock, not the app's (tests travel in time): orders writes for newerOf().
            'written_at' => microtime(true),
            'decision' => $decision !== null ? $decision->toArray() + ['at' => now()->toIso8601String()] : ($previous['decision'] ?? null),
            'last_change' => $change ?? ($previous['last_change'] ?? null),
            'demand' => $demand ?? ($previous['demand'] ?? null),
        ], now()->addDay());
    }

    /**
     * @param  array{0: int, 1: int}  $from
     * @param  array{0: int, 1: int}  $to
     * @return array<string, mixed>
     */
    private function change(array $from, array $to, string $reason, string $source): array
    {
        return [
            'at' => now()->toIso8601String(),
            'mode' => $this->mode()->value,
            'from' => ['engines' => $from[0], 'workers' => $from[1]],
            'to' => ['engines' => $to[0], 'workers' => $to[1]],
            'reason' => $reason,
            'source' => $source,
        ];
    }

    /** @param  array<string, mixed>  $state */
    private function fresh(array $state): bool
    {
        return is_array($state['engines'] ?? null)
            && is_array($state['workers'] ?? null)
            && is_numeric($state['observed_ts'] ?? null)
            && now()->getTimestamp() - (int) $state['observed_ts'] <= self::STATE_FRESH_SECONDS;
    }

    /**
     * @param  array<string, mixed>  $state
     * @return array{engines: ServiceCounts, workers: ServiceCounts}
     */
    private function countsFromState(array $state): array
    {
        return [
            StudioCapacity::ENGINES => ServiceCounts::fromArray((array) $state['engines']),
            StudioCapacity::WORKERS => ServiceCounts::fromArray((array) $state['workers']),
        ];
    }

    /**
     * @param  array{engines: ServiceCounts, workers: ServiceCounts}  $counts
     * @param  array{0: int, 1: int}  $to
     * @return array{engines: ServiceCounts, workers: ServiceCounts}
     */
    private static function withDesired(array $counts, array $to): array
    {
        return [
            StudioCapacity::ENGINES => new ServiceCounts($to[0], $counts[StudioCapacity::ENGINES]->running, $counts[StudioCapacity::ENGINES]->pending),
            StudioCapacity::WORKERS => new ServiceCounts($to[1], $counts[StudioCapacity::WORKERS]->running, $counts[StudioCapacity::WORKERS]->pending),
        ];
    }
}
