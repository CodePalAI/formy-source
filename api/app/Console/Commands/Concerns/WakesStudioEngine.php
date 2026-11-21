<?php

namespace App\Console\Commands\Concerns;

use App\Service\Studio\Power\StudioPower;
use Symfony\Component\Console\Output\ConsoleOutputInterface;

/**
 * A command that calls a docs engine itself, outside the queue's gate: under
 * Studio's power switch the engine may be asleep, so it is woken first and
 * the command waits for it (`studio_power.cli_wait_seconds`). Instant when
 * the switch does not manage capacity.
 */
trait WakesStudioEngine
{
    protected function wakeStudioEngine(): bool
    {
        $power = app(StudioPower::class);
        $seconds = (int) config('studio_power.cli_wait_seconds', 180);
        if ($power->engineState() !== StudioPower::READY) {
            $this->waitingForStudioEngine("Waiting for a docs engine to start (up to {$seconds} seconds)…");
        }

        if ($power->wakeAndWait('cli:' . $this->getName(), $seconds)) {
            return true;
        }

        $this->error("No docs engine answered within {$seconds} seconds. Try again in a minute; docs/studio-power-runbook.md says what to check.");

        return false;
    }

    /** On stderr where there is one, so a command's --json output stays JSON. */
    private function waitingForStudioEngine(string $line): void
    {
        $output = $this->output->getOutput();
        if ($output instanceof ConsoleOutputInterface) {
            $output->getErrorOutput()->writeln("<comment>{$line}</comment>");

            return;
        }

        $this->comment($line);
    }
}
