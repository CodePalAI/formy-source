<?php

namespace App\Console\Commands;

use App\Service\Observability\QueueWatchdog;
use Illuminate\Console\Command;

/**
 * Reports a queue worker that has stopped consuming jobs.
 *
 * Runs from the scheduler, which is a different ECS service, so this keeps
 * working when the queue tier is exactly what is broken. See
 * {@see \App\Service\Observability\QueueWatchdog} for why neither Sentry job
 * transactions nor `failed_jobs` can see this failure.
 */
class QueueWatchdogCommand extends Command
{
    protected $signature = 'queue:watchdog {--dry-run : Report the outcome without sending it to Sentry}';

    protected $description = 'Reports when the queue worker has stopped processing jobs.';

    public function handle(QueueWatchdog $watchdog): int
    {
        $outcome = $watchdog->sweep();

        if ($outcome['status'] === 'not_queued') {
            $this->info('Queue connection is `sync`; there is no worker to monitor.');

            return self::SUCCESS;
        }

        if ($outcome['status'] === QueueWatchdog::REASON_BLIND) {
            $this->warn('Queue watchdog could not read its cache; queue health is unknown.');

            if ($this->option('dry-run')) {
                $this->comment('Dry run: nothing reported to Sentry.');

                return self::SUCCESS;
            }

            $watchdog->report($outcome);

            return self::SUCCESS;
        }

        if (! $outcome['stalled']) {
            $this->info(sprintf(
                'Queue worker is processing. Last heartbeat: %s.',
                $outcome['last_heartbeat'] ?? 'not yet recorded',
            ));

            return self::SUCCESS;
        }

        $this->warn(sprintf(
            'Queue worker has not processed a heartbeat since %s (pending for %ds, depth %s).',
            $outcome['last_heartbeat'] ?? 'never',
            $outcome['stalled_for_seconds'] ?? 0,
            $outcome['depth'] === null ? 'unknown' : $outcome['depth'],
        ));

        if ($this->option('dry-run')) {
            $this->comment('Dry run: nothing reported to Sentry.');

            return self::SUCCESS;
        }

        $watchdog->report($outcome);

        // Deliberately SUCCESS, for the same reason scheduler:watchdog is: the
        // watchdog did its job. A non-zero exit would fire this command's own
        // failure hook and raise a second, misleading issue about the watchdog.
        return self::SUCCESS;
    }
}
