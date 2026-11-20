<?php

namespace App\Console\Commands;

use Closure;
use Illuminate\Console\Application;
use Illuminate\Console\Scheduling\ScheduleWorkCommand as LaravelScheduleWorkCommand;
use Illuminate\Support\Carbon;
use Illuminate\Support\ProcessUtils;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Process\Process;

/**
 * Laravel's schedule:work, made to stop when it is asked to.
 *
 * In production this is the scheduler task's main process (the entrypoint
 * execs it; infra/terraform/scheduler.tf), and a container's PID 1 gets no
 * signal it has not installed a handler for. Laravel's loop installs none, so
 * until Nov 2026 every stop, at each deploy and each Spot reclaim, waited out
 * ECS's default 30-second stopTimeout for a SIGKILL, and could start one more
 * schedule:run while it waited.
 *
 * On SIGTERM, SIGINT or SIGQUIT this loop starts no further schedule:run,
 * gives the one still running up to $stopGraceSeconds to finish and exits 0.
 * A run that finishes releases its withoutOverlapping() mutexes itself. One
 * stopped at the deadline leaves them to the next scheduler start, which
 * releases every mutex left behind (docker/php-fpm-entrypoint), as it always
 * has for a killed run.
 */
#[AsCommand(name: 'schedule:work')]
class ScheduleWorkCommand extends LaravelScheduleWorkCommand
{
    /**
     * How long a running schedule:run may take to finish once a stop is
     * requested: the 30 seconds the old SIGKILL gave it. It must stay below
     * the scheduler's stopTimeout (45 seconds). A second signal ends the wait
     * at once.
     */
    protected int $stopGraceSeconds = 30;

    protected bool $stopRequested = false;

    protected bool $stopWaiting = false;

    public function handle(): int
    {
        $restoreSignalHandlers = $this->stopOnSignals();

        try {
            $this->components->info(
                'Running scheduled tasks.',
                $this->getLaravel()->environment('local') ? OutputInterface::VERBOSITY_NORMAL : OutputInterface::VERBOSITY_VERBOSE
            );

            [$lastExecutionStartedAt, $executions] = [Carbon::now()->subMinutes(10), []];

            $command = $this->scheduleRunCommand();

            while (! $this->stopRequested) {
                usleep(100 * 1000);

                if (! $this->stopRequested && Carbon::now()->second === 0 &&
                    ! Carbon::now()->startOfMinute()->equalTo($lastExecutionStartedAt)) {
                    $executions[] = $this->startScheduleRun($command);

                    $lastExecutionStartedAt = Carbon::now()->startOfMinute();
                }

                $executions = $this->forwardOutput($executions);
            }

            $this->finishRunning($executions);
        } finally {
            $restoreSignalHandlers();
        }

        return self::SUCCESS;
    }

    protected function scheduleRunCommand(): string
    {
        $command = Application::formatCommandString('schedule:run');

        if ($this->option('whisper')) {
            $command .= ' --whisper';
        }

        if ($this->option('run-output-file')) {
            $command .= ' >> '.ProcessUtils::escapeArgument($this->option('run-output-file')).' 2>&1';
        }

        return $command;
    }

    protected function startScheduleRun(string $command): Process
    {
        $execution = Process::fromShellCommandline($command, base_path());

        $execution->start();

        return $execution;
    }

    /**
     * Writes what the runs printed since the last call, and returns the ones
     * still running. A run's status is read before its output, so the output
     * it printed just before it ended is not lost.
     *
     * @param  array<int, Process>  $executions
     * @return array<int, Process>
     */
    protected function forwardOutput(array $executions): array
    {
        foreach ($executions as $key => $execution) {
            $running = $execution->isRunning();

            $this->output->write(ltrim(
                $execution->getIncrementalOutput().$execution->getIncrementalErrorOutput(),
                "\n"
            ));

            if (! $running) {
                unset($executions[$key]);
            }
        }

        return $executions;
    }

    /**
     * @param  array<int, Process>  $executions
     */
    protected function finishRunning(array $executions): void
    {
        $waitingSince = hrtime(true);
        $executions = $this->forwardOutput($executions);

        while ($executions !== [] && ! $this->stopWaiting
            && hrtime(true) - $waitingSince < $this->stopGraceSeconds * 1_000_000_000) {
            usleep(100 * 1000);

            $executions = $this->forwardOutput($executions);
        }

        if ($executions === []) {
            $this->components->info('Schedule worker stopped.');

            return;
        }

        foreach ($executions as $execution) {
            $execution->stop(1);
        }

        $this->forwardOutput($executions);

        $this->components->warn(
            'Schedule worker stopped. It stopped a schedule:run that had not finished; that run\'s withoutOverlapping() mutexes stay until the scheduler next starts.'
        );
    }

    /**
     * Installs the stop handlers and returns what puts the previous ones back.
     *
     * @return Closure(): void
     */
    protected function stopOnSignals(): Closure
    {
        if (! extension_loaded('pcntl')) {
            return static function (): void {};
        }

        $previousHandlers = [];

        foreach ([SIGTERM, SIGINT, SIGQUIT] as $signal) {
            $previousHandlers[$signal] = pcntl_signal_get_handler($signal);

            pcntl_signal($signal, function (): void {
                if ($this->stopRequested) {
                    $this->stopWaiting = true;
                }

                $this->stopRequested = true;
            });
        }

        $wasAsync = pcntl_async_signals(true);

        return static function () use ($previousHandlers, $wasAsync): void {
            foreach ($previousHandlers as $signal => $handler) {
                pcntl_signal($signal, $handler);
            }

            pcntl_async_signals($wasAsync);
        };
    }
}
