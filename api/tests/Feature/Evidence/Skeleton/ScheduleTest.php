<?php

use App\Service\Observability\SchedulerWatchdog;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * The scheduler watchdog reports every scheduled command that has not recorded
 * a success within one cycle, and it does not evaluate `->when()` filters. A
 * dormant evidence command must therefore be absent from the schedule, not
 * scheduled and skipped: otherwise every production deploy with evidence
 * switched off raises a "missed run" alert for each of them.
 */
function evidenceScheduleFor(array $config): Schedule
{
    config($config);

    $schedule = new Schedule();
    $kernel = app(Kernel::class);
    Closure::bind(fn (Schedule $schedule) => $this->schedule($schedule), $kernel, $kernel::class)($schedule);

    return $schedule;
}

/** @return list<string> */
function evidenceCommandsIn(Schedule $schedule): array
{
    $watchdog = app(SchedulerWatchdog::class);

    return collect($schedule->events())
        ->map(fn ($event) => $watchdog->commandName($event))
        ->filter(fn ($command) => is_string($command) && str_starts_with($command, 'evidence:'))
        ->values()
        ->all();
}

beforeEach(function () {
    Cache::flush();
    Carbon::setTestNow('2026-09-23 09:20:00');
});

afterEach(function () {
    Carbon::setTestNow();
});

it('schedules no evidence command while evidence is disabled', function () {
    $schedule = evidenceScheduleFor([
        'evidence.enabled' => false,
        'evidence.legacy_blinding_secret' => str_repeat('b', 32),
    ]);

    expect(evidenceCommandsIn($schedule))->toBe([]);
});

it('never reports a missed evidence run while evidence is disabled', function () {
    app()->instance(Schedule::class, evidenceScheduleFor(['evidence.enabled' => false]));
    $watchdog = app(SchedulerWatchdog::class);

    $watchdog->sweep(Carbon::now());
    $overdue = collect($watchdog->sweep(Carbon::now()->addDays(3)))->pluck('command');

    expect($overdue->filter(fn (string $command) => str_starts_with($command, 'evidence:'))->values()->all())->toBe([]);
});

it('schedules every evidence command once evidence and legacy blinding are configured', function () {
    $schedule = evidenceScheduleFor([
        'evidence.enabled' => true,
        'evidence.legacy_blinding_secret' => str_repeat('b', 32),
    ]);

    expect(evidenceCommandsIn($schedule))->toBe([
        'evidence:dispatch-outbox',
        'evidence:reconcile',
        'evidence:mirror-roots',
        'evidence:sync-holds',
        'evidence:sweep-scratch',
        'evidence:legacy-freeze',
    ]);
});

it('leaves the legacy freeze unscheduled until its blinding secret exists', function () {
    $schedule = evidenceScheduleFor([
        'evidence.enabled' => true,
        'evidence.legacy_blinding_secret' => '',
    ]);

    expect(evidenceCommandsIn($schedule))->not->toContain('evidence:legacy-freeze')
        ->and(evidenceCommandsIn($schedule))->toContain('evidence:dispatch-outbox');
});

it('keeps each evidence command under watchdog coverage when it is scheduled', function () {
    $schedule = evidenceScheduleFor([
        'evidence.enabled' => true,
        'evidence.legacy_blinding_secret' => str_repeat('b', 32),
    ]);
    $watchdog = app(SchedulerWatchdog::class);

    collect($schedule->events())
        ->filter(fn ($event) => str_starts_with((string) $watchdog->commandName($event), 'evidence:'))
        ->each(function ($event) {
            $after = new ReflectionProperty($event, 'afterCallbacks');

            expect(count($after->getValue($event) ?? []))->toBeGreaterThanOrEqual(2);
        });
});
