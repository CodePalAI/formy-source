<?php

namespace App\Service\Observability;

use App\Jobs\QueueHeartbeat;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Sentry\Severity;
use Sentry\State\Scope;
use Throwable;

/**
 * Alerting for a queue worker that has stopped consuming jobs.
 *
 * ## Why this exists
 *
 * The queue was the last tier that could fail completely silently, and it
 * failed differently from the scheduler {@see SchedulerWatchdog} covers. A dead
 * scheduler stops *producing* work; a dead worker stops *consuming* it, and
 * every existing signal is blind to that:
 *
 *   - Sentry job transactions report jobs that run. A worker that is gone runs
 *     nothing, so it raises nothing.
 *   - `failed_jobs` collects jobs that threw. A job that is never picked up
 *     never throws, so the table stays empty.
 *   - The service has no target group, so unlike api/client there is no ALB to
 *     answer 503 and no HTTPCode metric to notice. Nothing external observes it.
 *   - The deployment circuit breaker only watches deployments, not steady state.
 *
 * The result is that jobs accumulate in Redis and every dashboard stays green.
 * On 2026-08-18 that mattered: the service ran a *single* task while Spot was
 * actively reclaiming, and since 047fef42a every verification email is queued
 * (`VerifyEmail implements ShouldQueue`). Losing that one task therefore stopped
 * account verification outright, with no error anywhere — accounts kept being
 * created, `requested` telemetry kept being written, and no mail was ever sent.
 *
 * The service now runs two replicas, so a lost task degrades the tier instead
 * of emptying it. Both stay on Spot: queued jobs are durable, so the remaining
 * exposure is delay rather than loss, which is what this watchdog bounds.
 *
 * ## How it detects that
 *
 * A heartbeat job is dispatched from the scheduler and records its timestamp
 * from inside the worker. The watchdog then reports when the newest
 * unacknowledged heartbeat has been outstanding for longer than the threshold.
 * Because the timestamp is written on the far side of the queue, this covers
 * the whole path — Redis reachable, a worker running, the container able to
 * execute a job — rather than any one component's idea of its own health.
 *
 * Reporting goes through the error channel rather than a Sentry cron monitor
 * for the same reason SchedulerWatchdog does: this organisation has one monitor
 * seat and it is already spent. Errors are effectively free here, and
 * `infra/terraform-sentry/alerts.tf` routes the `queue_watchdog_reason` tag to
 * a human — a detail `scripts/check-sentry-wiring.sh` enforces, because an
 * event nobody is notified about is the same silence in a different place.
 */
class QueueWatchdog
{
    /** When a worker last completed a heartbeat job. Written by the worker. */
    private const PROCESSED_KEY = 'queue_watchdog:last_processed_at';

    /**
     * When the oldest still-unacknowledged heartbeat was dispatched. Held at the
     * *original* dispatch time rather than refreshed each sweep, so the reported
     * age reflects how long the queue has actually been stalled.
     */
    private const PENDING_KEY = 'queue_watchdog:pending_since';

    /**
     * Retention for both timestamps. Long enough that a key never expires while
     * the queue is merely idle — an expired "processed" key would otherwise read
     * as a stall the moment traffic went quiet.
     */
    private const RETENTION_DAYS = 7;

    public const REASON_STALLED = 'stalled';

    /**
     * Reported when the cache could not be read, so the watchdog cannot tell a
     * healthy queue from a stalled one.
     */
    public const REASON_BLIND = 'blind';

    /**
     * Distinguishes "the cache threw" from "the key is not set". Without this
     * the two collapse into `null`, and a sweep that could not reach the cache
     * takes the healthy path — reporting `ok` for the one dependency whose loss
     * guarantees the outage this class exists to catch. Worse, it would then
     * rewrite `pending_since`, resetting an accumulating stall clock back to
     * zero and delaying the real alert by another full threshold.
     */
    private const READ_FAILED = '__queue_watchdog_read_failed__';

    /**
     * Called from inside the worker. Cache failures are swallowed: a blip must
     * not fail the job, and a missed write only delays acknowledgement to the
     * next sweep.
     */
    public function recordHeartbeat(?Carbon $at = null): void
    {
        $this->write(self::PROCESSED_KEY, ($at ?? Carbon::now())->getTimestamp());
    }

    public function lastHeartbeatAt(): ?Carbon
    {
        $timestamp = $this->read(self::PROCESSED_KEY);

        return is_int($timestamp) ? Carbon::createFromTimestamp($timestamp) : null;
    }

    /**
     * Advance the heartbeat cycle by one step and describe what it found.
     *
     * Returns the outcome rather than reporting directly so the command can
     * print it and tests can assert on it without a Sentry transport.
     *
     * @return array{status: string, stalled: bool, pending_since: string|null, last_heartbeat: string|null, stalled_for_seconds: int|null, depth: int|null}
     */
    public function sweep(?Carbon $now = null): array
    {
        $now ??= Carbon::now();

        if (! $this->isQueued()) {
            // A `sync` connection runs jobs inline, so there is no worker to
            // lose and nothing meaningful to measure. Local, CI and self-hosted
            // installs land here and stay quiet.
            return $this->outcome('not_queued', false, null, null, null, null);
        }

        $processedRaw = $this->read(self::PROCESSED_KEY);
        $pendingRaw = $this->read(self::PENDING_KEY);

        if ($processedRaw === self::READ_FAILED || $pendingRaw === self::READ_FAILED) {
            // Blind, not healthy. Deliberately returns before touching
            // `pending_since`: rewriting it here would reset an accumulating
            // stall clock every time the cache blipped.
            return $this->outcome(self::REASON_BLIND, false, null, null, null, null);
        }

        $lastHeartbeat = is_int($processedRaw) ? Carbon::createFromTimestamp($processedRaw) : null;
        $pendingSince = is_int($pendingRaw) ? Carbon::createFromTimestamp($pendingRaw) : null;

        // The outstanding heartbeat landed while we were away.
        if ($pendingSince !== null && $lastHeartbeat !== null && $lastHeartbeat->greaterThanOrEqualTo($pendingSince)) {
            $this->forget(self::PENDING_KEY);
            $pendingSince = null;
        }

        $stalledFor = $pendingSince === null ? null : max(0, $now->getTimestamp() - $pendingSince->getTimestamp());
        $stalled = $stalledFor !== null && $stalledFor >= $this->thresholdSeconds();

        // Re-dispatch every sweep, including while stalled. A heartbeat can be
        // lost outright (a flushed Redis, a job dropped by a killed worker), and
        // without a fresh one in flight the watchdog would keep reporting a
        // stall that had already recovered. `pending_since` is left alone so the
        // reported age still measures from the first missed beat.
        $this->dispatchHeartbeat();

        if ($pendingSince === null) {
            $pendingSince = $now;
            $this->write(self::PENDING_KEY, $now->getTimestamp());
        }

        return $this->outcome(
            $stalled ? self::REASON_STALLED : 'ok',
            $stalled,
            $pendingSince,
            $lastHeartbeat,
            $stalledFor,
            $this->depth(),
        );
    }

    /**
     * Send one Sentry error for a stalled — or unobservable — queue.
     *
     * @param  array<string, mixed>  $outcome
     */
    public function report(array $outcome): void
    {
        $status = $outcome['status'] ?? null;

        if ($status === self::REASON_BLIND) {
            $this->capture(
                self::REASON_BLIND,
                'Queue watchdog could not read its cache, so it cannot tell whether the queue is being consumed. In production the cache and the queue broker are the same Redis, so this usually means queued jobs are not moving either.',
                ['connection' => config('queue.default')],
            );

            return;
        }

        if (($outcome['stalled'] ?? false) !== true) {
            return;
        }

        $seconds = $outcome['stalled_for_seconds'] ?? null;
        $minutes = is_int($seconds) ? (int) round($seconds / 60) : null;

        $this->capture(
            self::REASON_STALLED,
            sprintf(
                'Queue worker has not processed a heartbeat for %s. Queued jobs — including email verification — are not being delivered.',
                $minutes === null ? 'longer than the allowed threshold' : "~{$minutes} minutes",
            ),
            [
                'connection' => config('queue.default'),
                'queue' => $this->queueName(),
                'pending_since' => $outcome['pending_since'] ?? null,
                'last_heartbeat' => $outcome['last_heartbeat'] ?? null,
                'stalled_for_seconds' => $seconds,
                'threshold_seconds' => $this->thresholdSeconds(),
                'depth' => $outcome['depth'] ?? null,
            ],
        );
    }

    public function thresholdSeconds(): int
    {
        return max(60, (int) config('formy.queue_watchdog.stall_after_seconds', 900));
    }

    public function isQueued(): bool
    {
        return config('queue.default') !== 'sync';
    }

    private function queueName(): string
    {
        $connection = (string) config('queue.default');

        return (string) config("queue.connections.{$connection}.queue", 'default');
    }

    /**
     * Best-effort backlog size, for context on the reported issue only. Never
     * used to decide whether to alert: depth is legitimately non-zero on a
     * healthy busy queue and zero on a dead one that has drained.
     */
    private function depth(): ?int
    {
        try {
            return Queue::size($this->queueName());
        } catch (Throwable) {
            return null;
        }
    }

    private function dispatchHeartbeat(): void
    {
        try {
            QueueHeartbeat::dispatch();
        } catch (Throwable) {
            // A broker that refuses the push is itself the outage this watches
            // for; the missing acknowledgement reports it on the next sweep.
        }
    }

    /**
     * @return array{status: string, stalled: bool, pending_since: string|null, last_heartbeat: string|null, stalled_for_seconds: int|null, depth: int|null}
     */
    private function outcome(
        string $status,
        bool $stalled,
        ?Carbon $pendingSince,
        ?Carbon $lastHeartbeat,
        ?int $stalledFor,
        ?int $depth,
    ): array {
        return [
            'status' => $status,
            'stalled' => $stalled,
            'pending_since' => $pendingSince?->toIso8601String(),
            'last_heartbeat' => $lastHeartbeat?->toIso8601String(),
            'stalled_for_seconds' => $stalledFor,
            'depth' => $depth,
        ];
    }

    /**
     * @param  array<string, mixed>  $context
     */
    private function capture(string $reason, string $message, array $context = []): void
    {
        try {
            \Sentry\withScope(function (Scope $scope) use ($reason, $message, $context): void {
                // One issue for the condition, not one per sweep: a stall that
                // lasts an hour should be a single issue with a rising event
                // count, not twelve separate ones.
                $scope->setFingerprint(['queue-watchdog', $reason]);
                $scope->setTag('queue_watchdog_reason', $reason);
                $scope->setContext('queue', array_merge(['reason' => $reason], $context));

                \Sentry\captureMessage($message, Severity::error());
            });
        } catch (Throwable) {
            // Reporting must never break the scheduler run that called it. With
            // no DSN configured the SDK is inert anyway.
        }
    }

    private function read(string $key): mixed
    {
        try {
            return Cache::get($key);
        } catch (Throwable) {
            return self::READ_FAILED;
        }
    }

    private function write(string $key, int $timestamp): void
    {
        try {
            Cache::put($key, $timestamp, Carbon::now()->addDays(self::RETENTION_DAYS));
        } catch (Throwable) {
            // A networked cache blip must not fail the caller.
        }
    }

    private function forget(string $key): void
    {
        try {
            Cache::forget($key);
        } catch (Throwable) {
            // Same reasoning as write(): best-effort bookkeeping.
        }
    }
}
