<?php

namespace App\Console\Commands\Enterprise;

use App\Service\Enterprise\EnterpriseAlerts;
use Illuminate\Console\Command;

/**
 * The backstop for enterprise contract alerts. A charge that crosses 80% or
 * 100% already queues the contract's alerts; this run catches what that
 * missed, the hours bank and the renewal reminders, and once a day (with
 * `--responses`) the public responses watch, which counts a month of
 * submissions and is too heavy for every charge.
 */
class EnterpriseAlertsCommand extends Command
{
    protected $signature = 'formy:enterprise-alerts
                            {--responses : Also check public responses against the month\'s coordination threshold}';

    protected $description = 'Send enterprise contract usage, hours, renewal and responses alerts';

    public function handle(EnterpriseAlerts $alerts): int
    {
        if (! pricing_enabled()) {
            $this->info('enterprise alerts: pricing is off, nothing to do');

            return self::SUCCESS;
        }

        $sent = $alerts->evaluateAll(now(), (bool) $this->option('responses'));
        $this->info("enterprise alerts: {$sent} sent");

        return self::SUCCESS;
    }
}
