<?php

use Illuminate\Console\Scheduling\Schedule;

/**
 * The scheduler is the one tier that can fail completely silently.
 *
 * It runs as a singleton ECS service on FARGATE_SPOT (infra/terraform/
 * scheduler.tf) driving `php artisan schedule:work`. If that task is reclaimed
 * and fails to reschedule, crash-loops, or is left at desired_count 0, every
 * scheduled command simply stops — activation and dunning webhooks, SES event
 * ingestion, submission-file checks, database cleanup — while the API and queue
 * stay green and no exception is ever thrown to report. The absence of work
 * looks exactly like a quiet period.
 *
 * These assertions make sure a newly added scheduled command cannot quietly
 * skip monitoring. What changed is *how* that monitoring is delivered.
 *
 * ## Why not `->sentryMonitor()` on everything
 *
 * That is what this file used to enforce, and it was green while the thing it
 * guarded was switched off. Sentry bills cron monitors per *monitor seat*, and
 * this organisation has one. Nine of the ten monitors sat in `status: disabled`
 * with their check-ins rejected `over_quota` — ~3,200 a day. The wiring existed,
 * so the test passed; Sentry discarded the result, which the test could not see.
 *
 * Monitoring is now split by channel: the seat-limited native monitor for the
 * every-minute heartbeat, and the watchdog (which reports through the error
 * channel, and is not seat-limited) for everything else. So this file asserts
 * two things instead of one — that every command is covered, and that the
 * native monitors stay inside the seat budget, because exceeding it is silent.
 */
function scheduledEvents(): array
{
    return app(Schedule::class)->events();
}

/**
 * Laravel keeps the scheduled event's hook arrays protected, so read them
 * reflectively. `onSuccess()` and `onFailure()` both append to `afterCallbacks`.
 */
function eventCallbacks(object $event, string $property): array
{
    $reflection = new ReflectionProperty($event, $property);
    $reflection->setAccessible(true);

    return $reflection->getValue($event) ?? [];
}

/**
 * How many of an event's callbacks were declared inside Sentry's scheduling
 * integration — i.e. installed by `->sentryMonitor()` rather than by
 * `withoutOverlapping()` or any other Laravel hook. Matching on the declaring
 * file keeps this honest: a plain `->before()` somewhere else cannot satisfy it.
 *
 * `onSuccess()`/`onFailure()` do not store the given closure directly; Laravel
 * wraps each one in an exit-code guard declared in its own Event class, so the
 * search also looks one level down into the wrapper's captured variables.
 */
function isSentryCallback(Closure $callback): bool
{
    $reflection = new ReflectionFunction($callback);
    $file = $reflection->getFileName();

    if (is_string($file) && str_contains($file, 'ConsoleSchedulingIntegration')) {
        return true;
    }

    foreach ($reflection->getStaticVariables() as $captured) {
        if ($captured instanceof Closure && isSentryCallback($captured)) {
            return true;
        }
    }

    return false;
}

function sentryCallbackCount(object $event, string $property): int
{
    return collect(eventCallbacks($event, $property))
        ->filter(fn (Closure $callback) => isSentryCallback($callback))
        ->count();
}

it('schedules the commands the product depends on', function () {
    $commands = collect(scheduledEvents())
        ->map(fn ($event) => $event->command)
        ->filter()
        ->implode(' ');

    expect($commands)
        ->toContain('forms:database-cleanup')
        ->toContain('formy:send-activation-webhooks')
        ->toContain('formy:consume-ses-email-events')
        ->toContain('submissions:check-files');
});

/**
 * How many of an event's callbacks were declared in the Kernel — i.e. installed
 * by the `monitor()` helper that wires watchdog coverage. Matching on the
 * declaring file keeps this honest in the same way `isSentryCallback` does.
 */
function isWatchdogCallback(Closure $callback): bool
{
    $reflection = new ReflectionFunction($callback);
    $file = $reflection->getFileName();

    if (is_string($file) && str_ends_with($file, 'app/Console/Kernel.php')) {
        return true;
    }

    foreach ($reflection->getStaticVariables() as $captured) {
        if ($captured instanceof Closure && isWatchdogCallback($captured)) {
            return true;
        }
    }

    return false;
}

function watchdogCallbackCount(object $event): int
{
    return collect(eventCallbacks($event, 'afterCallbacks'))
        ->filter(fn (Closure $callback) => isWatchdogCallback($callback))
        ->count();
}

function commandNameOf(object $event): ?string
{
    return app(\App\Service\Observability\SchedulerWatchdog::class)->commandName($event);
}

it('covers every scheduled command with the watchdog', function () {
    $events = scheduledEvents();

    expect($events)->not->toBeEmpty();

    foreach ($events as $event) {
        $label = commandNameOf($event) ?? $event->description ?? 'closure';

        // Both hooks are required and they do different jobs: `onFailure`
        // reports a run that broke, `onSuccess` records the timestamp that makes
        // a *later* missed run detectable. Without the success hook a command
        // that silently stops looks identical to one that never started.
        expect(watchdogCallbackCount($event))
            ->toBe(2, "Scheduled command [{$label}] is missing watchdog coverage: neither its failure nor its disappearance would be reported.");
    }
});

it('keeps bounded operation and native safety maintenance scheduled while MCP exposure is disabled', function () {
    config(['mcp.formy.enabled' => false, 'mcp.formy.oauth.enabled' => false]);
    foreach ([
        'mcp:operations:maintain',
        'mcp:artifacts:maintain',
        'formy:admin-alert-deliveries-maintain',
        'formy:maintain-signing-reminder-publications',
    ] as $name) {
        $events = collect(scheduledEvents())->filter(fn ($event) => commandNameOf($event) === $name);
        expect($events)->toHaveCount(1);
        $event = $events->first();
        expect($event->expression)->toBe('* * * * *')
            ->and($event->command)->toContain('--limit=100')
            ->and($event->withoutOverlapping)->toBeTrue()
            ->and(watchdogCallbackCount($event))->toBe(2)
            ->and(sentryCallbackCount($event, 'beforeCallbacks'))->toBe(0);
    }
});

it('keeps native cron monitors inside the seat budget', function () {
    // Sentry bills cron monitors per seat and does NOT degrade gracefully past
    // the limit: surplus monitors are disabled and their check-ins rejected
    // `over_quota`, which is indistinguishable from healthy silence. Adding a
    // `->sentryMonitor()` without buying a seat therefore *removes* monitoring
    // rather than adding it. Raise this only alongside the actual purchase.
    $seatsOwned = 1;

    $configured = config('formy.scheduler.native_monitors');

    expect($configured)->toBeArray()->not->toBeEmpty();
    expect(count($configured))->toBeLessThanOrEqual(
        $seatsOwned,
        'More commands are configured for native Sentry cron monitors than there are seats; the surplus would be silently disabled.'
    );

    $withNativeMonitor = collect(scheduledEvents())
        ->reject(fn ($event) => isWatchdogCatchUp($event))
        ->filter(fn ($event) => sentryCallbackCount($event, 'beforeCallbacks') === 1)
        ->map(fn ($event) => commandNameOf($event))
        ->values()
        ->all();

    expect($withNativeMonitor)->toEqual($configured);
});

/** The run that stands in for an hour's watchdog run a restart skipped. */
function isWatchdogCatchUp(object $event): bool
{
    return $event->description === \App\Console\Kernel::WATCHDOG_CATCH_UP;
}

/** What the monitor's opening check-in was declared with, read off its closure. */
function sentryCheckInSettings(object $event): array
{
    $opening = collect(eventCallbacks($event, 'beforeCallbacks'))
        ->first(fn (Closure $callback) => isSentryCallback($callback));

    return $opening ? (new ReflectionFunction($opening))->getStaticVariables() : [];
}

it('catches up a skipped watchdog run on the seat it already holds, never as a monitor of its own', function () {
    // FORMY-PHP-26: a deploy that replaced the singleton scheduler across the
    // hour's turn skipped the hourly run, and Sentry opened a missed check-in
    // for a scheduler that was back a minute later. The catch-up checks in to
    // the same monitor, which is the seat, and must never rewrite its hourly
    // schedule to the catch-up's every minute: that would cost ~20,000
    // check-ins a week and miss every minute it does not run.
    $events = collect(scheduledEvents())->filter(fn ($event) => commandNameOf($event) === 'scheduler:watchdog');
    $hourly = $events->reject(fn ($event) => isWatchdogCatchUp($event))->sole();
    $catchUp = $events->filter(fn ($event) => isWatchdogCatchUp($event))->sole();

    expect($catchUp->command)->toBe($hourly->command)
        ->and(sentryCheckInSettings($catchUp))->toMatchArray(['monitorSlug' => \App\Console\Kernel::WATCHDOG_MONITOR, 'updateMonitorConfig' => false, 'checkInMargin' => 15])
        ->and(sentryCheckInSettings($hourly))->toMatchArray(['monitorSlug' => \App\Console\Kernel::WATCHDOG_MONITOR, 'updateMonitorConfig' => true, 'checkInMargin' => 15])
        ->and(sentryCallbackCount($catchUp, 'afterCallbacks'))->toBe(2)
        // One mutex, so a slow hourly run is never joined by its own catch-up.
        ->and($catchUp->mutexName())->toBe($hourly->mutexName())
        ->and($catchUp->withoutOverlapping)->toBeTrue();
});

it('registers the watchdog after every other scheduled command, so its sweep follows them (R23e)', function () {
    // `schedule:run` takes a minute's due commands in registration order: a
    // command registered after the sweep and due in its minute had not run
    // yet when the sweep asked, and one skipped run read as missed.
    $names = collect(scheduledEvents())->map(fn ($event) => commandNameOf($event))->values();
    $watchdogRuns = $names->filter(fn ($name) => $name === 'scheduler:watchdog')->count();

    expect($watchdogRuns)->toBe(2)
        ->and($names->slice(-$watchdogRuns)->unique()->values()->all())->toBe(['scheduler:watchdog']);
});

/**
 * The opening check-in an event's monitor sends, captured from Sentry's own
 * scheduling integration rather than read off the declaration: on 27.10 the
 * declaration said the catch-up must not update its monitor, and the
 * integration, given no slug, sent the catch-up's schedule anyway.
 */
function sentOpeningCheckIn(object $event): \Sentry\CheckIn
{
    $integration = app(\Sentry\Laravel\Features\ConsoleSchedulingIntegration::class);
    $handles = new ReflectionProperty($integration, 'shouldHandleCheckIn');
    $handles->setAccessible(true);
    $handled = $handles->getValue($integration);
    $transport = new class implements \Sentry\Transport\TransportInterface
    {
        public array $sent = [];

        public function send(\Sentry\Event $event): \Sentry\Transport\Result
        {
            $this->sent[] = $event;

            return new \Sentry\Transport\Result(\Sentry\Transport\ResultStatus::success(), $event);
        }

        public function close(?int $timeout = null): \Sentry\Transport\Result
        {
            return new \Sentry\Transport\Result(\Sentry\Transport\ResultStatus::success());
        }
    };
    $client = \Sentry\ClientBuilder::create(['dsn' => 'https://public@sentry.invalid/1'])->setTransport($transport)->getClient();
    $hub = \Sentry\SentrySdk::getCurrentHub();
    \Sentry\SentrySdk::setCurrentHub(new \Sentry\State\Hub($client));
    $handles->setValue($integration, true);

    try {
        collect(eventCallbacks($event, 'beforeCallbacks'))
            ->filter(fn (Closure $callback) => isSentryCallback($callback))
            ->each(fn (Closure $callback) => $callback());
    } finally {
        $handles->setValue($integration, $handled);
        \Sentry\SentrySdk::setCurrentHub($hub);
    }

    return collect($transport->sent)->sole()->getCheckIn();
}

it('sends the hourly schedule with the watchdog\'s check-in and none with its catch-up\'s (FORMY-PHP-26)', function () {
    // Each catch-up replaced the monitor's hourly schedule with every minute,
    // and Sentry reported the minutes it did not run as missed check-ins at
    // :17, :32 and :47 until the next hourly run put it back.
    $events = collect(scheduledEvents())->filter(fn ($event) => commandNameOf($event) === 'scheduler:watchdog');
    $hourly = sentOpeningCheckIn($events->reject(fn ($event) => isWatchdogCatchUp($event))->sole());
    $catchUp = sentOpeningCheckIn($events->filter(fn ($event) => isWatchdogCatchUp($event))->sole());

    expect($hourly->getMonitorSlug())->toBe('scheduled_artisan-scheduler-watchdog')
        ->and($hourly->getMonitorConfig()?->getSchedule()->getValue())->toBe('0 * * * *')
        ->and($catchUp->getMonitorSlug())->toBe('scheduled_artisan-scheduler-watchdog')
        ->and($catchUp->getMonitorConfig())->toBeNull();
});

/**
 * How many check-ins a cron expression costs per week. Sentry opens one check-in
 * at the start of a run and closes it at the end, so each run costs two.
 */
function weeklyCheckIns(string $expression): int
{
    $cron = new Cron\CronExpression($expression);
    $end = new DateTimeImmutable('2026-01-06 00:00:00');
    // Start an instant before the window so a run at exactly 00:00 is counted.
    $cursor = new DateTimeImmutable('2026-01-04 23:59:59');

    $runs = 0;
    while (($cursor = DateTimeImmutable::createFromInterface($cron->getNextRunDate($cursor))) < $end) {
        $runs++;
    }

    return $runs * 7 * 2;
}

it('spends the seat on the command that reports the others', function () {
    // The catastrophic failure is the whole scheduler dying, and a native
    // monitor detects it because its check-ins stop. Putting the seat on the
    // watchdog covers a second hole for free: the watchdog is what reports every
    // other command, so a watchdog that silently stopped being scheduled would
    // otherwise disable all remaining coverage without a sound.
    $monitored = collect(scheduledEvents())
        ->filter(fn ($event) => sentryCallbackCount($event, 'beforeCallbacks') === 1)
        ->map(fn ($event) => commandNameOf($event))
        ->all();

    expect($monitored)->toContain('scheduler:watchdog');
});

it('keeps the seat holder frequent enough to matter and cheap enough to land', function () {
    // The catch-up runs only in an hour whose own run a restart skipped, at
    // most once; its schedule is never the monitor's.
    $expressions = collect(scheduledEvents())
        ->reject(fn ($event) => isWatchdogCatchUp($event))
        ->filter(fn ($event) => sentryCallbackCount($event, 'beforeCallbacks') === 1)
        ->map(fn ($event) => $event->expression)
        ->all();

    expect($expressions)->not->toBeEmpty();

    foreach ($expressions as $expression) {
        // A seat spent on a daily job would let a dead scheduler run unnoticed
        // for a day, which defeats the point of holding a seat at all.
        expect(weeklyCheckIns($expression))->toBeGreaterThanOrEqual(
            168 * 2,
            "The monitored command [{$expression}] runs less than hourly; a dead scheduler could go unnoticed for far too long."
        );

        // The other end of the same trade. This budget is not arbitrary: an
        // every-minute check-in costs ~29,600 a week, the organisation's cron
        // quota is shared across projects and tops out below that, and 26% came
        // back rejected `over_quota` — which is indistinguishable from healthy
        // silence and is the exact failure this file exists to prevent.
        expect(weeklyCheckIns($expression))->toBeLessThanOrEqual(
            2016,
            "The monitored command [{$expression}] checks in often enough to exhaust the shared cron quota, at which point its check-ins are rejected and the monitor silently stops working."
        );
    }
});

it('closes the native check-in with both a success and a failure hook', function () {
    // A run that opens a check-in and never closes it reads as "still in
    // progress" forever rather than as a failure.
    foreach (scheduledEvents() as $event) {
        if (sentryCallbackCount($event, 'beforeCallbacks') !== 1) {
            continue;
        }

        $label = commandNameOf($event) ?? 'closure';

        expect(sentryCallbackCount($event, 'afterCallbacks'))
            ->toBe(2, "Scheduled command [{$label}] does not close its Sentry check-in with both a success and a failure hook.");
    }
});

it('keeps queue jobs traced as their own transactions', function () {
    // The queue worker runs every notification email, webhook, integration
    // call and PDF render in this product. With this off it reports failures
    // but no performance data, and a job dispatched from a request cannot be
    // followed from that request's trace into the worker.
    expect(config('sentry.tracing.queue_job_transactions'))->toBeTrue();
});

it('captures outbound HTTP, cache and notifications as spans', function (string $feature) {
    // api/config/sentry.php replaces the package's `tracing` block wholesale
    // (mergeConfigFrom is a shallow merge), so these have to be declared there
    // rather than inherited.
    expect(config("sentry.tracing.{$feature}"))->toBeTrue();
})->with(['http_client_requests', 'cache', 'notifications', 'continue_after_response']);

it('distinguishes the api, queue and scheduler tiers', function () {
    // All three ECS task definitions run the same image, so without a distinct
    // server_name every event carries a random container hostname and there is
    // no way to tell which tier produced it.
    expect(config('sentry.server_name'))->not->toBeEmpty();
});
