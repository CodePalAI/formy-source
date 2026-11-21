<?php

namespace App\Console\Commands\Enterprise;

use App\Service\Enterprise\EnterpriseQuarterlyReports;
use Illuminate\Console\Command;

/**
 * Once a day: makes the quarterly usage report for every quarter of an
 * enterprise contract year that has closed, and emails the customer's report
 * recipients the ones that closed in the last two weeks.
 */
class EnterpriseQuarterlyReportsCommand extends Command
{
    protected $signature = 'formy:enterprise-quarterly-reports';

    protected $description = 'Make and send the quarterly usage reports of enterprise contracts';

    public function handle(EnterpriseQuarterlyReports $reports): int
    {
        if (! pricing_enabled()) {
            $this->info('enterprise quarterly reports: pricing is off, nothing to do');

            return self::SUCCESS;
        }

        $totals = $reports->runDue(now());
        $this->info("enterprise quarterly reports: {$totals['generated']} generated, {$totals['sent']} sent, {$totals['failed']} failed");

        return $totals['failed'] > 0 ? self::FAILURE : self::SUCCESS;
    }
}
