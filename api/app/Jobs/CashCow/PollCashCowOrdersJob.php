<?php

namespace App\Jobs\CashCow;

use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrder;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\CashCowAutomationGuard;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowOrderIngestor;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Support\Facades\Log;

/**
 * Reads one store's recent orders in the statuses its rules send on.
 *
 * The CashCow API is the source of truth for after-purchase sends: AppMarket
 * events carry no store id, and nothing at all announces an order marked paid
 * hours after checkout. Every few minutes this reads the last couple of days;
 * once a night, two weeks, for slow bank transfers.
 */
class PollCashCowOrdersJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    private const MAX_PAGES = 10;

    public int $tries = 1;

    public int $timeout = 240;

    public function __construct(public readonly int $storeId, public readonly int $days = 2) {}

    /** @return list<object> */
    public function middleware(): array
    {
        return [(new WithoutOverlapping('cashcow-poll:'.$this->storeId))->dontRelease()->expireAfter(300)];
    }

    public function handle(CashCowApi $api): void
    {
        $store = CashCowStore::query()->find($this->storeId);

        if ($store === null || ! $store->isLinked() || ! $store->hasApiAccess() || ! CashCowAvailability::availableFor($store)) {
            return;
        }

        $statuses = CashCowAutomation::query()
            ->where('cashcow_store_id', $store->id)
            ->where('status', CashCowAutomation::STATUS_ACTIVE)
            ->pluck('statuses')
            ->flatten()
            ->map(fn ($status) => (int) $status)
            ->unique()
            ->values()
            ->all();

        if ($statuses === []) {
            return;
        }

        $ingestor = CashCowOrderIngestor::make();
        $seen = 0;

        try {
            for ($page = 1; $page <= self::MAX_PAGES; $page++) {
                $result = $api->orders((string) $store->account_token, (int) $store->cashcow_store_id, $statuses, null, $this->days, $page);

                foreach ($result['orders'] as $order) {
                    $ingestor->ingest($store, $order, CashCowOrder::SOURCE_POLL);
                    $seen++;
                }

                if (count($result['orders']) < 20 || $seen >= $result['total']) {
                    break;
                }
            }
        } catch (CashCowApiException $exception) {
            if ($exception->isAccessLost()) {
                CashCowAutomationGuard::make()->accessLost($store);
            }

            Log::warning('cashcow.poll.failed', ['store_id' => $store->id, 'kind' => $exception->kind]);

            return;
        }

        $store->forceFill(['orders_polled_at' => now()])->save();

        Log::info('cashcow.poll.done', ['store_id' => $store->id, 'days' => $this->days, 'orders' => $seen]);
    }
}
