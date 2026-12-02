<?php

namespace App\Console\Commands;

use App\Service\Costs\CostMonitor;
use Illuminate\Console\Command;

/**
 * The hourly /admin/costs check: asks every vendor that is due for its
 * balance, quota or spend, keeps the answers, and alerts the owner through
 * the admin alerts when one needs a top-up. See docs/admin-costs-runbook.md.
 *
 * Exits 0 whatever the vendors said: a vendor in trouble is alerted on its
 * own, and a failed exit would add a second, vaguer report through the
 * scheduler watchdog.
 */
class CheckApiCosts extends Command
{
    protected $signature = 'formy:api-costs-check
        {--force : Ask every vendor now, however recent its last check (Cost Explorer still waits its twelve hours)}
        {--provider=* : Only these vendors (ids from config/costs.php)}';

    protected $description = 'Check the balances, quotas and spend of the vendors Formy pays, and alert when one needs a top-up.';

    public function handle(CostMonitor $monitor): int
    {
        if (! config('costs.enabled', true)) {
            $this->info('The cost monitor is switched off (FORMY_COSTS_MONITOR_ENABLED).');

            return self::SUCCESS;
        }

        $only = array_values(array_filter((array) $this->option('provider')));
        $statuses = $monitor->refresh((bool) $this->option('force'), $only === [] ? null : $only);
        $pruned = $monitor->prune();

        if ($statuses === []) {
            $this->info('Nothing was due.');
        }
        foreach ($statuses as $provider => $status) {
            $this->line(str_pad($provider, 16).$status);
        }
        if ($pruned > 0) {
            $this->line("Pruned {$pruned} old snapshots.");
        }

        return self::SUCCESS;
    }
}
