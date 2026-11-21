<?php

use App\Service\Observability\SchedulerWatchdog;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * The watchdog is what replaced nine Sentry cron monitors that the
 * organisation's single monitor seat left permanently disabled. It is now the
 * only thing that would notice dunning mail, activation webhooks, pro grants or
 * submission-file checks silently ceasing, so its detection rules are pinned
 * here rather than trusted.
 */
beforeEach(function () {
    Cache::flush();
    Carbon::setTestNow('2026-08-10 09:20:00');
});

afterEach(function () {
    Carbon::setTestNow();
});

/** Replace the schedule with a single command on a known expression. */
function scheduleOnly(string $command, string $expression): void
{
    $schedule = new Schedule();
    $schedule->command($command)->cron($expression);

    app()->instance(Schedule::class, $schedule);
}

it('extracts the artisan name from a full shell invocation', function () {
    $schedule = new Schedule();
    $event = $schedule->command('app:scheduler-status --mode=record')->everyMinute();

    // The PHP binary path varies between local, CI and the container, and the
    // options are not part of the command's identity.
    expect(app(SchedulerWatchdog::class)->commandName($event))->toBe('app:scheduler-status');
});

it('does not report a command that ran within its window', function () {
    scheduleOnly('audit:prune', '15 3 * * *');

    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('audit:prune', Carbon::parse('2026-08-10 03:15:10'));

    expect($watchdog->sweep())->toBeEmpty();
});

it('grants a full cycle of grace before reporting', function () {
    scheduleOnly('forms:database-cleanup', '0 * * * *');

    $watchdog = app(SchedulerWatchdog::class);

    // Now is 09:20. The most recent run was due at 09:00 and the one before at
    // 08:00. A success at 08:30 means it has missed 09:00 but not yet a whole
    // cycle, so it must stay quiet — this is the assertion that keeps a slow or
    // in-progress run from paging anyone.
    $watchdog->recordSuccess('forms:database-cleanup', Carbon::parse('2026-08-10 08:30:00'));
    expect($watchdog->sweep())->toBeEmpty();

    // A success at 07:30 is older than the 08:00 deadline: a full cycle missed.
    $watchdog->recordSuccess('forms:database-cleanup', Carbon::parse('2026-08-10 07:30:00'));

    $overdue = $watchdog->sweep();
    expect($overdue)->toHaveCount(1);
    expect($overdue[0]['command'])->toBe('forms:database-cleanup');
    expect($overdue[0]['expression'])->toBe('0 * * * *');
});

it('scales the grace period to each command\'s own schedule', function () {
    // A daily command is not late merely because it has not run in an hour.
    scheduleOnly('submissions:check-files', '30 4 * * *');

    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('submissions:check-files', Carbon::parse('2026-08-10 04:30:00'));

    expect($watchdog->sweep())->toBeEmpty();

    // Two days stale is late.
    $watchdog->recordSuccess('submissions:check-files', Carbon::parse('2026-08-08 04:30:00'));
    expect($watchdog->sweep())->toHaveCount(1);
});

it('does not alert on a freshly deployed command that has never run', function () {
    scheduleOnly('formy:send-past-due-webhooks', '0 0 * * *');

    $watchdog = app(SchedulerWatchdog::class);

    // First sweep only records that the command now exists. Alerting here would
    // page on every deploy that adds a scheduled command.
    expect($watchdog->sweep())->toBeEmpty();

    // Still within the first cycle.
    Carbon::setTestNow('2026-08-10 12:00:00');
    expect($watchdog->sweep())->toBeEmpty();

    // A full cycle later with still no success recorded, it is genuinely broken.
    Carbon::setTestNow('2026-08-12 12:00:00');
    $overdue = $watchdog->sweep();

    expect($overdue)->toHaveCount(1);
    expect($overdue[0]['last_success'])->toBeNull();
});

it('ignores commands that hold a native Sentry monitor seat', function () {
    // Reporting both ways would raise two issues for one missed run.
    config()->set('formy.scheduler.native_monitors', ['formy:consume-ses-email-events']);
    scheduleOnly('formy:consume-ses-email-events', '* * * * *');

    expect(app(SchedulerWatchdog::class)->sweep())->toBeEmpty();

    config()->set('formy.scheduler.native_monitors', []);

    // Now it is the watchdog's responsibility. The first sweep after it becomes
    // visible only records that fact — deploy grace applies to a command the
    // watchdog has just taken over, exactly as it does to a brand new one.
    expect(app(SchedulerWatchdog::class)->sweep())->toBeEmpty();

    Carbon::setTestNow('2026-08-10 09:22:00');
    expect(app(SchedulerWatchdog::class)->sweep())->toHaveCount(1);
});

it('survives a cache that is unreachable', function () {
    // The watchdog runs against a networked cache. A blip must never turn a
    // healthy run into a failed one, nor make the sweep throw.
    Cache::shouldReceive('get')->andThrow(new RuntimeException('connection refused'));
    Cache::shouldReceive('put')->andThrow(new RuntimeException('connection refused'));

    scheduleOnly('audit:prune', '15 3 * * *');

    $watchdog = app(SchedulerWatchdog::class);

    expect(fn () => $watchdog->recordSuccess('audit:prune'))->not->toThrow(Exception::class);
    expect(fn () => $watchdog->sweep())->not->toThrow(Exception::class);
});

it('reports each overdue command without throwing when no DSN is set', function () {
    scheduleOnly('audit:prune', '15 3 * * *');

    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('audit:prune', Carbon::parse('2026-08-01 03:15:00'));

    $overdue = $watchdog->sweep();
    expect($overdue)->toHaveCount(1);

    expect(fn () => $watchdog->report($overdue))->not->toThrow(Exception::class);
});

it('runs the console command end to end', function () {
    scheduleOnly('audit:prune', '15 3 * * *');

    app(SchedulerWatchdog::class)->recordSuccess('audit:prune', Carbon::parse('2026-08-01 03:15:00'));

    $this->artisan('scheduler:watchdog --dry-run')
        ->expectsOutputToContain('audit:prune')
        ->assertSuccessful();
});

it('reports success when nothing is overdue', function () {
    scheduleOnly('audit:prune', '15 3 * * *');

    app(SchedulerWatchdog::class)->recordSuccess('audit:prune', Carbon::parse('2026-08-10 03:15:00'));

    $this->artisan('scheduler:watchdog')
        ->expectsOutputToContain('within their expected window')
        ->assertSuccessful();
});

it('catches up an hour\'s run once, only while its check-in can still land on time (FORMY-PHP-26)', function () {
    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('scheduler:watchdog', Carbon::parse('2026-08-10 09:00:12'));

    // The hour's own turn belongs to the hourly run, and an hour that had its run needs none.
    expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 10:00:30')))->toBeFalse()
        ->and($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 09:05:00')))->toBeFalse();

    // A deploy replaced the scheduler at 09:59 and it came back at 10:02: the
    // 10:00 run was skipped. From 10:10 it runs once, inside the 15 minutes
    // Sentry allows.
    expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 10:10:00')))->toBeTrue()
        ->and($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 10:11:00')))->toBeFalse();

    // Past the margin the check-in is already missed: a scheduler gone that
    // long is reported, not papered over.
    expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 11:15:00')))->toBeFalse()
        ->and($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 12:14:59')))->toBeTrue();
});

it('keeps the catch-up out of the sweep, whose seat holder Sentry already watches', function () {
    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('scheduler:watchdog', Carbon::parse('2026-08-10 09:00:12'));

    $overdue = collect($watchdog->sweep(Carbon::parse('2026-08-10 09:20:00')))->pluck('command');

    expect($overdue)->not->toContain('scheduler:watchdog');
});

it('reads its timestamps as production\'s Redis returns them: digits in a string (FORMY-PHP-26)', function () {
    // Laravel's Redis store keeps a number as its digits and returns a string.
    // Read as ints only, every timestamp came back as "never stored": no
    // missed run was ever reported, and the catch-up ran after every hour's
    // own run, at 05:01 and 06:01 on 27.10.
    $stored = fn (string $at) => (string) Carbon::parse($at)->getTimestamp();
    $watchdog = app(SchedulerWatchdog::class);

    Cache::put('scheduler_watchdog:success:scheduler:watchdog', $stored('2026-08-10 10:00:47'));
    expect($watchdog->lastSuccessAt('scheduler:watchdog')?->toIso8601String())->toBe(Carbon::parse('2026-08-10 10:00:47')->toIso8601String())
        ->and($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 10:01:22')))->toBeFalse();

    scheduleOnly('forms:database-cleanup', '0 * * * *');
    Cache::put('scheduler_watchdog:success:forms:database-cleanup', $stored('2026-08-10 07:30:00'));
    expect($watchdog->sweep())->toHaveCount(1);
    Cache::put('scheduler_watchdog:success:forms:database-cleanup', $stored('2026-08-10 08:30:00'));
    expect($watchdog->sweep())->toBeEmpty();

    // A command never seen to succeed is reported once it has been watched a
    // full cycle, by the time stored as Redis stores it.
    scheduleOnly('formy:send-past-due-webhooks', '0 0 * * *');
    Cache::put('scheduler_watchdog:seen:formy:send-past-due-webhooks', $stored('2026-08-08 12:00:00'));
    expect($watchdog->sweep())->toHaveCount(1)
        ->and(Cache::get('scheduler_watchdog:seen:formy:send-past-due-webhooks'))->toBe($stored('2026-08-08 12:00:00'));
});

it('does not report a slow run that still holds its overlap mutex', function () {
    $schedule = new Schedule();
    $event = $schedule->command('formy:email:run-broadcasts')->everyMinute()->withoutOverlapping();
    app()->instance(Schedule::class, $schedule);

    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('formy:email:run-broadcasts', Carbon::parse('2026-08-10 09:15:00'));

    // Running since 09:16 and still going: late to finish, not missing.
    $event->mutex->create($event);
    expect($watchdog->sweep())->toBeEmpty();

    $event->mutex->forget($event);
    expect($watchdog->sweep())->toHaveCount(1);
});

it('sweeps after every command due in its minute, so one run a restart skipped is not reported (R23e)', function (string $at) {
    // `schedule:run` runs a minute's due commands in the order they were
    // registered. Sweeping before one that is due in the same minute moves its
    // deadline back a cycle, and the single run a deploy skipped reads as
    // missed. Played here over the Kernel's own schedule.
    Carbon::setTestNow($at);
    $now = Carbon::now();
    $watchdog = app(SchedulerWatchdog::class);
    $events = app(Schedule::class)->events();
    $scheduled = static function (object $event, int $runsBack) use ($now): Carbon {
        $reference = $now->copy()->setTimezone($event->timezone ?? config('app.timezone'));

        return Carbon::instance((new Cron\CronExpression($event->expression))->getPreviousRunDate($reference, $runsBack, true));
    };

    // Each command due now skipped its previous run; every other one ran on time.
    foreach ($events as $event) {
        if (($command = $watchdog->commandName($event)) !== null) {
            $watchdog->recordSuccess($command, $scheduled($event, $event->isDue(app()) ? 2 : 0));
        }
    }

    $swept = null;
    foreach ($events as $event) {
        if (! $event->isDue(app()) || ! $event->filtersPass(app())) {
            continue;
        }
        if (($command = $watchdog->commandName($event)) === 'scheduler:watchdog') {
            $swept = $watchdog->sweep();
            break;
        }
        if ($command !== null) {
            $watchdog->recordSuccess($command, $now->copy()->addSeconds(5));
        }
    }

    expect($swept)->not->toBeNull()
        ->and(collect($swept)->pluck('command')->all())->toBe([]);
})->with(['midnight' => '2026-08-10 00:00:00', 'six' => '2026-08-10 06:00:00', 'ten' => '2026-08-10 10:00:00']);

it('does not report a command that ran and failed as missed: its failure is reported (R23e)', function () {
    // The price and entitlement checks exit non-zero on purpose when they find
    // a problem, so they record no success while the problem lasts.
    scheduleOnly('plans:verify-purchasable', '0 * * * *');
    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('plans:verify-purchasable', Carbon::parse('2026-08-10 06:00:05'));
    foreach (['07:00:05', '08:00:05', '09:00:05'] as $time) {
        Carbon::setTestNow("2026-08-10 {$time}");
        $watchdog->reportFailure('plans:verify-purchasable', 1);
    }

    Carbon::setTestNow('2026-08-10 09:20:00');
    expect($watchdog->sweep())->toBeEmpty()
        ->and($watchdog->lastSuccessAt('plans:verify-purchasable')?->format('H:i'))->toBe('06:00');

    // Once it stops running at all, it is missed, since its last run.
    Carbon::setTestNow('2026-08-10 11:20:00');
    expect(collect($watchdog->sweep())->pluck('last_run')->all())
        ->toBe([Carbon::parse('2026-08-10 09:00:05')->toIso8601String()]);
});

it('does not catch up an hour whose own run failed: that failure was reported', function () {
    $watchdog = app(SchedulerWatchdog::class);
    Carbon::setTestNow('2026-08-10 10:00:40');
    $watchdog->reportFailure('scheduler:watchdog', 1);

    expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 10:01:20')))->toBeFalse();
});

it('waits until minute 10 to stand in for an hour\'s run, which before then may only be late (R23f)', function () {
    // The hourly run is the last thing scheduled, so it starts once the rest
    // of the :00 batch is done. A catch-up at 10:01 would run beside it.
    $watchdog = app(SchedulerWatchdog::class);
    $watchdog->recordSuccess('scheduler:watchdog', Carbon::parse('2026-08-10 09:00:52'));

    foreach (['10:01:20', '10:05:00', '10:09:59'] as $time) {
        expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse("2026-08-10 {$time}")))->toBeFalse();
    }

    // The 10:00 run lands at 10:01:30: there is nothing to stand in for.
    $watchdog->recordSuccess('scheduler:watchdog', Carbon::parse('2026-08-10 10:01:30'));
    expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 10:10:00')))->toBeFalse();

    // 11:00's run never came: from 11:10 it is caught up, once.
    expect($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 11:09:59')))->toBeFalse()
        ->and($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 11:10:00')))->toBeTrue()
        ->and($watchdog->claimMissedHourlyRun('scheduler:watchdog', 15, Carbon::parse('2026-08-10 11:14:00')))->toBeFalse();
});

