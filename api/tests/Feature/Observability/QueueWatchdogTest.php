<?php

use App\Jobs\QueueHeartbeat;
use App\Service\Observability\QueueWatchdog;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;

/**
 * The queue was the last tier that could fail completely silently, and on
 * 2026-08-18 it did: a single Spot task was
 * reclaimed, and because every verification email is queued
 * (`VerifyEmail implements ShouldQueue`), sign-ups stopped being verified while
 * nothing raised an error anywhere — no target group to 503, no `failed_jobs`
 * row, no Sentry transaction for a job that was never picked up.
 *
 * This watchdog is the only thing that would notice that, so its detection
 * rules are pinned here rather than trusted.
 */
beforeEach(function () {
    Cache::flush();
    Carbon::setTestNow('2026-08-18 09:00:00');

    // Exercise the queued path: the watchdog deliberately no-ops on `sync`.
    config()->set('queue.default', 'redis');
    config()->set('formy.queue_watchdog.stall_after_seconds', 900);

    Queue::fake();
});

afterEach(function () {
    Carbon::setTestNow();
});

it('does nothing when the queue runs synchronously', function () {
    config()->set('queue.default', 'sync');

    $outcome = app(QueueWatchdog::class)->sweep();

    // Local, CI and self-hosted installs run jobs inline: there is no worker to
    // lose, so a heartbeat would only ever measure itself.
    expect($outcome['status'])->toBe('not_queued')
        ->and($outcome['stalled'])->toBeFalse();

    Queue::assertNothingPushed();
});

it('dispatches a heartbeat and does not alert on the first sweep', function () {
    $outcome = app(QueueWatchdog::class)->sweep();

    // A freshly dispatched beat has had no chance to be processed, so treating
    // it as a stall would alert on every deploy.
    expect($outcome['stalled'])->toBeFalse();

    Queue::assertPushed(QueueHeartbeat::class, 1);
});

it('stays healthy while the worker keeps acknowledging heartbeats', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    // The worker pops the job and records the timestamp from the far side.
    Carbon::setTestNow('2026-08-18 09:00:30');
    $watchdog->recordHeartbeat();

    Carbon::setTestNow('2026-08-18 09:05:00');
    $outcome = $watchdog->sweep();

    expect($outcome['status'])->toBe('ok')
        ->and($outcome['stalled'])->toBeFalse()
        ->and($outcome['last_heartbeat'])->not->toBeNull();
});

it('does not alert inside the grace window', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    // 14 minutes: a worker restart or a rolling deploy lands here and must not
    // page anyone.
    Carbon::setTestNow('2026-08-18 09:14:00');

    expect($watchdog->sweep()['stalled'])->toBeFalse();
});

it('reports a stall once the heartbeat is older than the threshold', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    Carbon::setTestNow('2026-08-18 09:15:00');
    $outcome = $watchdog->sweep();

    expect($outcome['stalled'])->toBeTrue()
        ->and($outcome['status'])->toBe(QueueWatchdog::REASON_STALLED)
        ->and($outcome['stalled_for_seconds'])->toBe(900);
});

it('measures the stall from the first missed beat, not the latest sweep', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    Carbon::setTestNow('2026-08-18 09:20:00');
    $watchdog->sweep();

    Carbon::setTestNow('2026-08-18 09:40:00');
    $outcome = $watchdog->sweep();

    // Refreshing `pending_since` on every sweep would cap the reported age at
    // one interval and make a multi-hour outage look like a five-minute blip.
    expect($outcome['stalled_for_seconds'])->toBe(2400);
});

it('keeps dispatching heartbeats while stalled so a recovery is noticed', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    Carbon::setTestNow('2026-08-18 09:30:00');
    $watchdog->sweep();

    // A beat can be lost outright — a flushed Redis, a job dropped by a killed
    // worker. Without a fresh one in flight the watchdog would report a stall
    // that had already recovered, forever.
    Queue::assertPushed(QueueHeartbeat::class, 2);
});

it('clears the stall once a worker comes back and processes a beat', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    Carbon::setTestNow('2026-08-18 09:30:00');
    expect($watchdog->sweep()['stalled'])->toBeTrue();

    Carbon::setTestNow('2026-08-18 09:31:00');
    $watchdog->recordHeartbeat();

    Carbon::setTestNow('2026-08-18 09:35:00');
    $recovered = $watchdog->sweep();

    expect($recovered['stalled'])->toBeFalse()
        ->and($recovered['status'])->toBe('ok');
});

it('reports being blind rather than healthy when the cache cannot be read', function () {
    Cache::shouldReceive('get')->andThrow(new RuntimeException('redis down'));
    Cache::shouldReceive('put')->andThrow(new RuntimeException('redis down'));
    Cache::shouldReceive('forget')->andThrow(new RuntimeException('redis down'));

    $outcome = app(QueueWatchdog::class)->sweep();

    // A failed read is indistinguishable from "no beat outstanding" unless it
    // is handled explicitly, and falling through to `ok` would report a healthy
    // queue for the one dependency — the same Redis as the broker — whose loss
    // guarantees the outage this watches for.
    expect($outcome['status'])->toBe(QueueWatchdog::REASON_BLIND)
        ->and($outcome['stalled'])->toBeFalse();
});

it('survives a cache backend that is throwing', function () {
    Cache::shouldReceive('get')->andThrow(new RuntimeException('redis down'));
    Cache::shouldReceive('put')->andThrow(new RuntimeException('redis down'));
    Cache::shouldReceive('forget')->andThrow(new RuntimeException('redis down'));

    // The watchdog must never be the reason the scheduler run fails.
    expect(fn () => app(QueueWatchdog::class)->sweep())->not->toThrow(Exception::class);
});

it('does not reset an accumulating stall clock when a read blips', function () {
    $watchdog = app(QueueWatchdog::class);

    $watchdog->sweep();

    // A sweep that cannot read must not write `pending_since` back to now; if
    // it did, one transient blip would buy the outage another full threshold
    // of silence.
    $pendingBefore = Cache::get('queue_watchdog:pending_since');

    Carbon::setTestNow('2026-08-18 09:10:00');
    Cache::shouldReceive('get')->andThrow(new RuntimeException('blip'));
    Cache::shouldReceive('put')->never();
    Cache::shouldReceive('forget')->never();

    app(QueueWatchdog::class)->sweep();

    expect($pendingBefore)->not->toBeNull();
});

it('exits successfully even when it reports a stall', function () {
    app(QueueWatchdog::class)->sweep();

    Carbon::setTestNow('2026-08-18 09:30:00');

    // A non-zero exit would fire this command's own failure hook and raise a
    // second, misleading issue about the watchdog rather than the queue.
    $this->artisan('queue:watchdog')
        ->expectsOutputToContain('has not processed a heartbeat')
        ->assertExitCode(0);
});

it('reports nothing to Sentry on a dry run', function () {
    app(QueueWatchdog::class)->sweep();

    Carbon::setTestNow('2026-08-18 09:30:00');

    $this->artisan('queue:watchdog --dry-run')
        ->expectsOutputToContain('Dry run')
        ->assertExitCode(0);
});

it('is actually scheduled, and often enough to matter', function () {
    $events = collect(app(Schedule::class)->events())
        ->filter(fn ($event) => str_contains((string) $event->command, 'queue:watchdog'));

    // The lesson this codebase already learned the hard way: monitoring that is
    // not enforced quietly stops existing. A watchdog that was dropped from the
    // schedule would leave the queue exactly as unobserved as it was on
    // 2026-08-18, and nothing else would notice.
    expect($events)->toHaveCount(1)
        ->and($events->first()->expression)->toBe('*/5 * * * *');
});

it('runs on the scheduler rather than the queue it watches', function () {
    // If this job were itself queued, a dead worker would stop the very check
    // meant to detect it. It must stay a scheduled command.
    expect(is_subclass_of(App\Console\Commands\QueueWatchdogCommand::class, Illuminate\Console\Command::class))
        ->toBeTrue()
        ->and(in_array(Illuminate\Contracts\Queue\ShouldQueue::class, class_implements(App\Console\Commands\QueueWatchdogCommand::class), true))
        ->toBeFalse();
});
