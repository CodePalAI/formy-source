<?php

declare(strict_types=1);

namespace App\Console\Commands\Signing;

use App\Service\Plans\NativeEntitlementFreeze;
use App\Services\Signing\SigningReminderPublisher;
use Illuminate\Console\Command;

final class MaintainSigningReminderPublications extends Command
{
    protected $signature = 'formy:maintain-signing-reminder-publications {--limit=100 : Maximum publications to examine (1-100)}';

    protected $description = 'Recover prepared signing reminders and reconcile admitted delivery evidence without replaying transport';

    public function handle(SigningReminderPublisher $publisher, NativeEntitlementFreeze $freeze): int
    {
        $limit = $this->option('limit');
        if (!is_string($limit) || preg_match('/\A(?:[1-9][0-9]?|100)\z/', $limit) !== 1) {
            $this->error('The limit must be an integer between 1 and 100.');

            return self::INVALID;
        }
        // Publishing admits each reminder under the native entitlement roots,
        // which a re-seal in progress refuses. A success, so the scheduler
        // watchdog does not count a missed run; the next minute catches up.
        if (($frozen = $freeze->current()) !== null) {
            $this->info('Skipped: a native entitlement re-seal holds the entitlement write freeze until '
                .$frozen->until->toIso8601String().'.');

            return self::SUCCESS;
        }
        $result = $publisher->maintain((int) $limit);
        $this->info(sprintf(
            'Examined %d reminder publication(s); queued %d, reconciled %d, failed %d. Queued is not delivered.',
            $result['processed'],
            $result['queued'],
            $result['reconciled'],
            $result['failed'],
        ));

        return $result['failed'] === 0 ? self::SUCCESS : self::FAILURE;
    }
}
