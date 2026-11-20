<?php

namespace App\Console\Commands\Enterprise;

use App\Service\Enterprise\EnterpriseAlerts;
use Illuminate\Console\Command;

/**
 * Once a day: tells staff when an enterprise customer's public forms pass
 * the month's coordination threshold (10,000 responses in the BTL quote).
 * Watched, never enforced: nothing is blocked. Its own command, so the
 * scheduler watchdog notices this one missing even while the hourly alerts
 * keep running.
 */
class EnterpriseResponsesWatchCommand extends Command
{
    protected $signature = 'formy:enterprise-responses';

    protected $description = 'Alert staff when an enterprise customer passes its monthly responses threshold';

    public function handle(EnterpriseAlerts $alerts): int
    {
        if (! pricing_enabled()) {
            $this->info('enterprise responses watch: pricing is off, nothing to do');

            return self::SUCCESS;
        }

        $sent = $alerts->evaluateAll(now(), withResponses: true);
        $this->info("enterprise responses watch: {$sent} alerts sent");

        return self::SUCCESS;
    }
}
