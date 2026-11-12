<?php

namespace App\Jobs\CashCow;

use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrder;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowOrderIngestor;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/**
 * Finds which store an AppMarket "payment completed" event was about.
 *
 * The event names the order but not the store, so each store with an active
 * rule is asked for that order number; the one that has it is the answer, and
 * its own API's copy of the order is what gets used. Nothing from the event
 * body is trusted, so a forged event is at worst a few cheap lookups.
 */
class LocateCashCowOrderJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 1;

    public int $timeout = 240;

    public function __construct(public readonly int $orderId) {}

    public function handle(CashCowApi $api): void
    {
        if (! CashCowAvailability::enabled()) {
            return;
        }

        $storeIds = CashCowAutomation::query()
            ->where('status', CashCowAutomation::STATUS_ACTIVE)
            ->distinct()
            ->pluck('cashcow_store_id');

        $stores = CashCowStore::query()->whereIn('id', $storeIds)->get();

        foreach ($stores as $store) {
            if (! $store->isLinked() || ! $store->hasApiAccess() || ! CashCowAvailability::storeAllowed((int) $store->cashcow_store_id)) {
                continue;
            }

            try {
                $result = $api->orders((string) $store->account_token, (int) $store->cashcow_store_id, [], $this->orderId);
            } catch (CashCowApiException) {
                continue;
            }

            foreach ($result['orders'] as $order) {
                if ($order->id === $this->orderId) {
                    CashCowOrderIngestor::make()->ingest($store, $order, CashCowOrder::SOURCE_EVENT);
                    Log::info('cashcow.event.located', ['store_id' => $store->id, 'order_id' => $this->orderId]);

                    return;
                }
            }
        }

        Log::info('cashcow.event.unmatched', ['order_id' => $this->orderId, 'stores_checked' => $stores->count()]);
    }
}
