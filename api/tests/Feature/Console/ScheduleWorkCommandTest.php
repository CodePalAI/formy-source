<?php

namespace Tests\Feature\Console;

use App\Console\Commands\ScheduleWorkCommand;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use RuntimeException;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Component\Process\Process;

/**
 * Starts one tick in place of schedule:run and, as soon as it runs, sends this
 * process a real SIGTERM, the way ECS stops the scheduler task.
 */
class StoppedScheduleWorkCommand extends ScheduleWorkCommand
{
    public int $runsStarted = 0;

    public ?Process $run = null;

    public function __construct(private readonly string $tick, int $stopGraceSeconds = 20)
    {
        parent::__construct();

        $this->stopGraceSeconds = $stopGraceSeconds;
    }

    protected function startScheduleRun(string $command): Process
    {
        $this->runsStarted++;
        $this->run = Process::fromShellCommandline($this->tick);
        $this->run->start();

        // Without the command's handler, SIGTERM would end the test run.
        if (! pcntl_signal_get_handler(SIGTERM) instanceof Closure) {
            throw new RuntimeException('schedule:work installed no SIGTERM handler.');
        }

        posix_kill(getmypid(), SIGTERM);

        if (! $this->stopRequested) {
            throw new RuntimeException('SIGTERM did not ask schedule:work to stop.');
        }

        return $this->run;
    }
}

/**
 * @return array{int, string, float} exit code, output, seconds
 */
function runStoppedScheduleWork(StoppedScheduleWorkCommand $command): array
{
    $command->setLaravel(app());
    $tester = new CommandTester($command);

    $started = hrtime(true);
    $exitCode = $tester->execute([]);

    return [$exitCode, $tester->getDisplay(), (hrtime(true) - $started) / 1e9];
}

$withoutSignals = ! extension_loaded('pcntl') || ! function_exists('posix_kill');

beforeEach(function () {
    // A tick starts at second 0 of a minute.
    Carbon::setTestNow(Carbon::parse('2026-11-11 15:00:00'));
});

it('replaces the framework schedule:work', function () {
    expect(Artisan::all()['schedule:work'])->toBeInstanceOf(ScheduleWorkCommand::class);
});

it('lets the running schedule:run finish on SIGTERM, then exits 0', function () {
    $handlerBefore = pcntl_signal_get_handler(SIGTERM);
    $command = new StoppedScheduleWorkCommand('sleep 1; echo tick finished');

    [$exitCode, $output, $seconds] = runStoppedScheduleWork($command);

    expect($exitCode)->toBe(0)
        ->and($command->runsStarted)->toBe(1)
        ->and($command->run->isSuccessful())->toBeTrue()
        ->and($output)->toContain('tick finished')
        ->and($output)->toContain('Schedule worker stopped.')
        ->and($seconds)->toBeGreaterThan(0.9)
        ->and($seconds)->toBeLessThan(10)
        ->and(pcntl_signal_get_handler(SIGTERM))->toBe($handlerBefore);
})->skip($withoutSignals, 'needs pcntl and posix');

it('stops a schedule:run that outlasts the grace period, then exits 0', function () {
    $command = new StoppedScheduleWorkCommand('sleep 30', stopGraceSeconds: 1);

    [$exitCode, $output, $seconds] = runStoppedScheduleWork($command);

    expect($exitCode)->toBe(0)
        ->and($command->runsStarted)->toBe(1)
        ->and($command->run->isRunning())->toBeFalse()
        ->and($command->run->isSuccessful())->toBeFalse()
        ->and($output)->toContain('It stopped a schedule:run that had not finished')
        ->and($seconds)->toBeLessThan(10);
})->skip($withoutSignals, 'needs pcntl and posix');
