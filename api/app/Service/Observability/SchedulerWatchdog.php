<?php

namespace App\Service\Observability;

use Cron\CronExpression;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Sentry\Severity;
use Sentry\State\Scope;
use Throwable;

/**
 * Alerting for scheduled commands that fail or silently stop running.
 *
 * ## Why this exists instead of `->sentryMonitor()` on every command
 *
 * The scheduler is the one tier that can fail completely silently: it runs as a
 * singleton ECS service driving `schedule:work`, and if that task is reclaimed
 * and never rescheduled, every command simply stops while the API and queue stay
 * green. No exception is thrown. The absence of work looks like a quiet period.
 *
 * `->sentryMonitor()` was wired onto all ten scheduled commands to close that
 * hole. It did not work: Sentry bills cron monitors per *monitor seat*, and this
 * organisation has one. Nine of the ten monitors sat in `status: disabled` and
 * their check-ins were rejected `over_quota` — roughly 3,200 a day, about 22,500
 * a week. Dunning mail, activation webhooks, pro grants and submission-file
 * checks were entirely unmonitored, while the test that enforces monitoring
 * stayed green, because it asserts the wiring exists and cannot see that Sentry
 * discards the result. The guardrail was green and the thing it guarded was off.
 *
 * Seats cost money per monitor. Errors do not, and this project's error quota is
 * nearly untouched (tens of accepted events a week, against a monitor channel
 * rejecting thousands a day). So the single seat goes to *this* command — the
 * one that reports all the others — and every other command is covered here,
 * through the error channel, at no additional cost.
 *
 * The seat initially went to the every-minute SES command instead, on the
 * reasoning that a dead scheduler stops it within a minute. That reasoning was
 * sound but unaffordable: every-minute check-ins cost ~29,600 a week against a
 * cron quota shared across the organisation, and 26% came back rejected
 * `over_quota` — the exact silent failure described above, reintroduced by the
 * fix for it. Hourly check-ins cost ~336 a week and always land. A dead
 * scheduler still stops them, so it is still detected; only the latency grows,
 * to at most ~75 minutes.
 *
 * ## How a missed run is detected
 *
 * Each successful run records a timestamp. A sweep then asks the schedule
 * itself, rather than a hand-maintained list, when each command *should* last
 * have run — so a newly added command is covered the moment it is scheduled, and
 * a rescheduled one re-tunes automatically.
 *
 * The deadline is the *second* most recent scheduled time
 * (`getPreviousRunDate($now, 1)`), which grants exactly one full cycle of grace:
 * an hourly command is late only after two hours, a daily one after two days. A
 * run currently in progress, or one skewed by a slow start, is never reported.
 *
 * A command that has never recorded a success is not reported until it has been
 * observed for a full cycle, so a deploy that adds one does not immediately
 * alert on a command that simply has not come due yet.
 */
class SchedulerWatchdog
{
    private const SUCCESS_PREFIX = 'scheduler_watchdog:success:';

    private const SEEN_PREFIX = 'scheduler_watchdog:seen:';

    private const CATCH_UP_PREFIX = 'scheduler_watchdog:catch-up:';

    private const FAILURE_PREFIX = 'scheduler_watchdog:failure:';

    /**
     * The first minute of an hour a catch-up may stand in for its run. The
     * hourly run is the last thing scheduled, so it starts only once the rest
     * of the :00 batch is done (47 seconds in on 27.10), and a catch-up from
     * minute 1 could find it merely late and run beside it: a second sweep and
     * a second check-in. By minute 10 an hour with no run has missed it, and
     * the 15-minute margin still has room for the check-in (R23f).
     */
    public const CATCH_UP_FROM_MINUTE = 10;

    /**
     * Retention for the timestamps. Comfortably longer than the longest cycle in
     * the schedule plus its grace, so a key never expires while the command it
     * describes is still healthy — an expired key would read as "never ran".
     */
    private const RETENTION_DAYS = 40;

    /** Reported when a run threw or exited non-zero. */
    public const REASON_FAILED = 'failed';

    /** Reported when a run never happened. */
    public const REASON_MISSED = 'missed';

    /**
     * Extract the artisan command name from a scheduled event.
     *
     * `$event->command` is a full shell invocation
     * (`'/usr/bin/php' 'artisan' app:scheduler-status --mode=record`), and the
     * binary path varies between local, CI and the container. The artisan name
     * is the stable identity, so keys survive a PHP upgrade or an image change.
     */
    public function commandName(Event $event): ?string
    {
        $command = $event->command;

        if (! is_string($command) || $command === '') {
            return null;
        }

        // First token after `artisan` that is not an option.
        if (preg_match('/artisan[\'"]?\s+(?:-{1,2}\S+\s+)*([^\s\'"]+)/', $command, $matches) !== 1) {
            return null;
        }

        return $matches[1];
    }

    public function lastSuccessAt(string $command): ?Carbon
    {
        $timestamp = self::timestamp($this->read(self::SUCCESS_PREFIX . $command));

        return $timestamp === null ? null : Carbon::createFromTimestamp($timestamp);
    }

    /**
     * When a command last ran to its end, whether it succeeded or failed. A run
     * that failed is reported as failed, and not again as missed: the price and
     * entitlement checks exit non-zero on purpose when they find a problem, and
     * would otherwise read as "has not run" for as long as it lasts (R23e).
     */
    public function lastRunAt(string $command): ?Carbon
    {
        $timestamp = max(
            self::timestamp($this->read(self::SUCCESS_PREFIX . $command)) ?? 0,
            self::timestamp($this->read(self::FAILURE_PREFIX . $command)) ?? 0,
        );

        return $timestamp > 0 ? Carbon::createFromTimestamp($timestamp) : null;
    }

    /**
     * Record a completed run. Cache failures are swallowed: the watchdog must
     * never be the reason a scheduled command reports as failed.
     */
    public function recordSuccess(string $command, ?Carbon $at = null): void
    {
        $this->write(self::SUCCESS_PREFIX . $command, ($at ?? Carbon::now())->getTimestamp());
    }

    /**
     * Whether this hour's run of an hourly command has not happened and can
     * still check in on time: from minute 10 (CATCH_UP_FROM_MINUTE) to the
     * last minute of its monitor's margin, and once an hour at most.
     *
     * The scheduler is a singleton that a deploy stops before it starts the
     * next, so a deploy landing on the hour's turn skipped that hour's run.
     */
    public function claimMissedHourlyRun(string $command, int $marginMinutes, ?Carbon $now = null): bool
    {
        $now ??= Carbon::now();
        if ($now->minute < min(self::CATCH_UP_FROM_MINUTE, $marginMinutes - 1) || $now->minute >= $marginMinutes) {
            return false;
        }

        // A run that failed has happened: it was reported, not skipped.
        $hour = $now->copy()->startOfHour();
        $lastRun = $this->lastRunAt($command);
        if ($lastRun !== null && $lastRun->greaterThanOrEqualTo($hour)) {
            return false;
        }

        try {
            return Cache::add(self::CATCH_UP_PREFIX . $command . ':' . $hour->getTimestamp(), true, $hour->copy()->addHours(2));
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * Report a run that threw or exited non-zero.
     *
     * Laravel's `onFailure` hook fires for a non-zero exit code, which a command
     * can return without ever throwing — precisely the case the exception
     * handler cannot see.
     */
    public function reportFailure(string $command, ?int $exitCode = null): void
    {
        $this->write(self::FAILURE_PREFIX . $command, Carbon::now()->getTimestamp());

        $this->capture(
            self::REASON_FAILED,
            $command,
            "Scheduled command [{$command}] failed" . ($exitCode === null ? '' : " with exit code {$exitCode}"),
            ['exit_code' => $exitCode]
        );
    }

    /**
     * Compare every scheduled command against its own cron expression.
     *
     * @return array<int, array{command: string, expression: string, deadline: string, last_run: string|null, last_success: string|null}>
     */
    public function sweep(?Carbon $now = null): array
    {
        $now ??= Carbon::now();
        $nativelyMonitored = $this->nativelyMonitored();
        $overdue = [];

        foreach (app(Schedule::class)->events() as $event) {
            $command = $this->commandName($event);

            if ($command === null || in_array($command, $nativelyMonitored, true)) {
                continue;
            }

            $deadline = $this->deadlineFor($event, $now);

            if ($deadline === null) {
                continue;
            }

            $lastRun = $this->lastRunAt($command);

            if ($lastRun === null && ! $this->observedLongEnough($command, $deadline, $now)) {
                continue;
            }

            if ($lastRun !== null && $lastRun->greaterThanOrEqualTo($deadline)) {
                continue;
            }

            // A run still going holds its overlap mutex: it is slow to finish,
            // not missing, and records its success when it ends.
            if ($event->withoutOverlapping && $this->running($event)) {
                continue;
            }

            $overdue[] = [
                'command' => $command,
                'expression' => $event->expression,
                'deadline' => $deadline->toIso8601String(),
                'last_run' => $lastRun?->toIso8601String(),
                'last_success' => $this->lastSuccessAt($command)?->toIso8601String(),
            ];
        }

        return $overdue;
    }

    /**
     * Send one Sentry error per overdue command.
     *
     * @param  array<int, array<string, mixed>>  $overdue
     */
    public function report(array $overdue): void
    {
        foreach ($overdue as $entry) {
            $command = (string) $entry['command'];
            $last = $entry['last_run'] ?? $entry['last_success'] ?? null;

            $this->capture(
                self::REASON_MISSED,
                $command,
                "Scheduled command [{$command}] has not run since " . ($last ?? 'the watchdog started tracking it'),
                [
                    'expression' => $entry['expression'] ?? null,
                    'expected_by' => $entry['deadline'] ?? null,
                    'last_run' => $last,
                    'last_success' => $entry['last_success'] ?? null,
                ]
            );
        }
    }

    /**
     * Commands holding one of the organisation's cron-monitor seats. They are
     * skipped here so a single missed run is not reported down two channels.
     *
     * Buying more seats is a config change: add the command here and wrap it in
     * `->sentryMonitor()` in the Kernel.
     *
     * @return array<int, string>
     */
    public function nativelyMonitored(): array
    {
        return array_values(array_filter((array) config('formy.scheduler.native_monitors', [])));
    }

    /**
     * The moment by which a healthy command must have recorded a success: the
     * second most recent scheduled time, i.e. one whole cycle of grace.
     */
    private function deadlineFor(Event $event, Carbon $now): ?Carbon
    {
        try {
            $expression = new CronExpression($event->expression);
            $timezone = $event->timezone ?? config('app.timezone');
            $reference = $now->copy()->setTimezone($timezone);

            return Carbon::instance($expression->getPreviousRunDate($reference, 1, true))
                ->setTimezone($now->getTimezone());
        } catch (Throwable) {
            // An expression Laravel accepts but the parser rejects has no
            // meaningful deadline. Skip rather than alert on it forever.
            return null;
        }
    }

    /**
     * True once a command with no recorded success has been visible to the
     * watchdog for longer than one full cycle, which is what separates "this job
     * is broken" from "this job was deployed ten minutes ago".
     */
    private function observedLongEnough(string $command, Carbon $deadline, Carbon $now): bool
    {
        $key = self::SEEN_PREFIX . $command;
        $seen = self::timestamp($this->read($key));

        if ($seen === null) {
            $this->write($key, $now->getTimestamp());

            return false;
        }

        return Carbon::createFromTimestamp($seen)->lessThan($deadline);
    }

    /**
     * A stored timestamp, whichever store kept it. Laravel's Redis store keeps
     * a number as its digits and hands them back as a string, where the array
     * store of the tests hands back the int. Read as an int only, every
     * timestamp in production came back as "never stored": the sweep never
     * reported a missed run, and the hourly catch-up ran after every hour's own
     * run (FORMY-PHP-26, 27.10).
     */
    private static function timestamp(mixed $value): ?int
    {
        if (is_int($value)) {
            return $value;
        }

        return is_string($value) && ctype_digit($value) ? (int) $value : null;
    }

    private function running(Event $event): bool
    {
        try {
            return $event->mutex->exists($event);
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * @param  array<string, mixed>  $context
     */
    private function capture(string $reason, string $command, string $message, array $context = []): void
    {
        try {
            \Sentry\withScope(function (Scope $scope) use ($reason, $command, $message, $context): void {
                // Group per command *and* per reason, so a job that fails and a
                // job that stopped running never collapse into one issue.
                $scope->setFingerprint(['scheduler-watchdog', $reason, $command]);
                $scope->setTag('scheduled_command', $command);
                $scope->setTag('scheduler_watchdog_reason', $reason);
                $scope->setContext('scheduled_command', array_merge(
                    ['command' => $command, 'reason' => $reason],
                    $context
                ));

                \Sentry\captureMessage($message, Severity::error());
            });
        } catch (Throwable) {
            // Reporting must never break the scheduler. With no DSN configured
            // the SDK is inert anyway, which keeps local and CI quiet.
        }
    }

    private function read(string $key): mixed
    {
        try {
            return Cache::get($key);
        } catch (Throwable) {
            return null;
        }
    }

    private function write(string $key, int $timestamp): void
    {
        try {
            Cache::put($key, $timestamp, Carbon::now()->addDays(self::RETENTION_DAYS));
        } catch (Throwable) {
            // A networked cache blip must not fail the run that just succeeded.
        }
    }
}
