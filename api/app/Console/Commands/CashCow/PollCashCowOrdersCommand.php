<?php

namespace App\Console\Commands\CashCow;

use App\Jobs\CashCow\PollCashCowOrdersJob;
use App\Models\CashCow\CashCowAutomation;
use App\Service\CashCow\CashCowAvailability;
use Illuminate\Console\Command;

/**
 * Queues an order read for every store with an active after-purchase rule.
 * Scheduled every five minutes (last two days) and nightly (last two weeks).
 */
class PollCashCowOrdersCommand extends Command
{
    protected $signature = 'cashcow:poll-orders {--days=2 : How many days back to read (1-60)}';

    protected $description = 'Read recent CashCow orders for stores with active after-purchase rules';

    public function handle(): int
    {
        if (! CashCowAvailability::enabled()) {
            $this->info('CashCow integration is off.');

            return self::SUCCESS;
        }

        $days = max(1, min(60, (int) $this->option('days')));

        $storeIds = CashCowAutomation::query()
            ->where('status', CashCowAutomation::STATUS_ACTIVE)
            ->distinct()
            ->pluck('cashcow_store_id');

        foreach ($storeIds as $index => $storeId) {
            // Spread the stores over the first minute so CashCow sees a trickle, not a burst.
            PollCashCowOrdersJob::dispatch((int) $storeId, $days)->delay(now()->addSeconds($index % 60));
        }

        $this->info(sprintf('Queued %d store(s), %d day(s) back.', $storeIds->count(), $days));

        return self::SUCCESS;
    }
}
