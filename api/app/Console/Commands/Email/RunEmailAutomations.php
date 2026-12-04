<?php

namespace App\Console\Commands\Email;

use App\Service\Email\EmailAutomationEngine;
use Illuminate\Console\Command;

/**
 * Moves every due automation run forward one or more steps.
 *
 * The heartbeat of the journey engine. Runs every minute because the unit of
 * lateness people notice is minutes — a "your payment failed" email that goes
 * out fifteen minutes after the window opens is fine; one that waits for a
 * daily sweep is not.
 *
 * Idempotent by construction: the engine claims each step with a conditional
 * update, so two overlapping ticks cannot both send the same email. The
 * scheduler's mutex is a courtesy on top of that, not the guarantee.
 */
class RunEmailAutomations extends Command
{
    protected $signature = 'formy:email:run-automations {--limit= : How many runs to process}';

    protected $description = 'Advance every email automation run that is due';

    public function handle(EmailAutomationEngine $engine): int
    {
        if (! config('email.automations.enabled', true)) {
            $this->info('Email automations are disabled.');

            return self::SUCCESS;
        }

        $limit = (int) ($this->option('limit') ?: config('email.automations.batch_size', 500));

        $result = $engine->tick($limit);

        $this->info(sprintf(
            'Processed %d automation run(s); %d failed.',
            $result['processed'],
            $result['failed'],
        ));

        return self::SUCCESS;
    }
}
