<?php

namespace App\Console\Commands;

use App\Service\Observability\SchedulerWatchdog;
use Illuminate\Console\Command;

/**
 * Reports scheduled commands that have stopped running.
 *
 * Runs hourly. Catches the failure mode neither the exception handler nor a
 * heartbeat can see: the scheduler is alive and most jobs are fine, but one
 * command silently stops — a `withoutOverlapping` mutex left locked by a killed
 * task, a condition that never becomes true, a command removed by accident.
 *
 * See App\Service\Observability\SchedulerWatchdog for why this exists rather
 * than a Sentry cron monitor per command.
 */
class SchedulerWatchdogCommand extends Command
{
    protected $signature = 'scheduler:watchdog {--dry-run : List overdue commands without reporting them to Sentry}';

    protected $description = 'Reports scheduled commands that have not run when they should have.';

    public function handle(SchedulerWatchdog $watchdog): int
    {
        $overdue = $watchdog->sweep();

        if ($overdue === []) {
            $this->info('All scheduled commands have run within their expected window.');

            return self::SUCCESS;
        }

        foreach ($overdue as $entry) {
            $this->warn(sprintf(
                '[%s] (%s) last ran %s, last succeeded %s, expected by %s',
                $entry['command'],
                $entry['expression'],
                $entry['last_run'] ?? 'never',
                $entry['last_success'] ?? 'never',
                $entry['deadline'],
            ));
        }

        if ($this->option('dry-run')) {
            $this->comment('Dry run: nothing reported to Sentry.');

            return self::SUCCESS;
        }

        $watchdog->report($overdue);

        // Deliberately SUCCESS: the watchdog did its job. Returning FAILURE
        // would make the watchdog's own failure hook fire and report a second,
        // misleading issue about the watchdog itself.
        return self::SUCCESS;
    }
}
