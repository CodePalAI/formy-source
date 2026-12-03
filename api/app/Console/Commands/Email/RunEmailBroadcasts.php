<?php

namespace App\Console\Commands\Email;

use App\Service\Email\EmailBroadcastDispatcher;
use Illuminate\Console\Command;

/**
 * Releases scheduled broadcasts and pushes live ones forward.
 *
 * Runs every minute because the throttle is expressed per minute: one tick is
 * one minute's allowance. Slowing the schedule would silently slow every
 * campaign by the same factor.
 */
class RunEmailBroadcasts extends Command
{
    protected $signature = 'formy:email:run-broadcasts';

    protected $description = 'Release scheduled email broadcasts and send the next batch of each live one';

    public function handle(EmailBroadcastDispatcher $dispatcher): int
    {
        if (! config('email.broadcasts.enabled', true)) {
            $this->info('Email broadcasts are disabled.');

            return self::SUCCESS;
        }

        $result = $dispatcher->tick();

        $this->info(sprintf(
            'Released %d broadcast(s); sent %d; %d failed.',
            $result['released'],
            $result['sent'],
            $result['failed'],
        ));

        return self::SUCCESS;
    }
}
