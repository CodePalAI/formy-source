<?php

namespace App\Service\CashCow;

use App\Jobs\CashCow\SendCashCowOrderFormJob;
use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrder;
use App\Models\CashCow\CashCowOrderDispatch;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\Api\CashCowApiOrder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Turns an order CashCow reported — by event or by poll, in any order, any
 * number of times — into at most one send per rule.
 *
 * The (order, rule) unique index is the whole idempotency story: the event
 * nudge and the poller can both see the same order in the same second and the
 * second one simply finds the row.
 */
final class CashCowOrderIngestor
{
    public static function make(): self
    {
        return new self();
    }

    public function ingest(CashCowStore $store, CashCowApiOrder $order, string $source): CashCowOrder
    {
        $row = $this->remember($store, $order, $source);

        $automations = CashCowAutomation::query()
            ->where('cashcow_store_id', $store->id)
            ->where('status', CashCowAutomation::STATUS_ACTIVE)
            ->get();

        foreach ($automations as $automation) {
            if (! self::applies($automation, $order, $row)) {
                continue;
            }

            $this->queue($row, $automation);
        }

        return $row;
    }

    /** Whether this rule sends this order anything at all. */
    public static function applies(CashCowAutomation $automation, CashCowApiOrder $order, ?CashCowOrder $row = null): bool
    {
        if (! in_array($order->status, $automation->statusCodes(), true)) {
            return false;
        }

        // Only orders placed after the rule was switched on. Back-filling a
        // store's old customers with a contract they never expected is the one
        // thing this must never do.
        $placedAt = $order->orderedAt ?? $row?->created_at?->toImmutable();
        if ($placedAt === null || $placedAt->lt($automation->enabled_at->copy()->subMinute())) {
            return false;
        }

        return self::matchesProducts($automation->product_filter, $order);
    }

    /** @param array{ids?:list<string>,names?:list<string>}|null $filter */
    public static function matchesProducts(?array $filter, CashCowApiOrder $order): bool
    {
        $ids = array_map('strval', (array) ($filter['ids'] ?? []));
        $names = array_map(fn ($name) => mb_strtolower(trim((string) $name)), (array) ($filter['names'] ?? []));

        if ($ids === [] && $names === []) {
            return true;
        }

        foreach ($order->products as $product) {
            if (($product['id'] !== null && in_array($product['id'], $ids, true))
                || in_array(mb_strtolower(trim($product['name'])), $names, true)) {
                return true;
            }
        }

        return false;
    }

    private function remember(CashCowStore $store, CashCowApiOrder $order, string $source): CashCowOrder
    {
        $attributes = [
            'status' => $order->status,
            'total' => $order->total,
            'customer_name' => $order->fullName(),
            'ordered_at' => $order->orderedAt,
            'products' => array_map(fn (array $product) => [
                'id' => $product['id'],
                'name' => $product['name'],
                'qty' => $product['qty'],
            ], $order->products),
            'last_seen_at' => now(),
        ];

        try {
            return DB::transaction(function () use ($store, $order, $source, $attributes): CashCowOrder {
                $row = CashCowOrder::query()
                    ->where('cashcow_store_id', $store->id)
                    ->where('cashcow_order_id', $order->id)
                    ->lockForUpdate()
                    ->first();

                if ($row === null) {
                    return CashCowOrder::create([
                        'cashcow_store_id' => $store->id,
                        'cashcow_order_id' => $order->id,
                        'source' => $source,
                        ...$attributes,
                    ]);
                }

                $row->forceFill($attributes)->save();

                return $row;
            });
        } catch (QueryException) {
            // The other path inserted the same order a moment ago.
            $row = CashCowOrder::query()
                ->where('cashcow_store_id', $store->id)
                ->where('cashcow_order_id', $order->id)
                ->firstOrFail();
            $row->forceFill($attributes)->save();

            return $row;
        }
    }

    private function queue(CashCowOrder $row, CashCowAutomation $automation): void
    {
        $exists = CashCowOrderDispatch::query()
            ->where('cashcow_order_id', $row->id)
            ->where('cashcow_automation_id', $automation->id)
            ->exists();

        if ($exists) {
            return;
        }

        try {
            $dispatch = CashCowOrderDispatch::create([
                'cashcow_order_id' => $row->id,
                'cashcow_automation_id' => $automation->id,
                'status' => CashCowOrderDispatch::STATUS_QUEUED,
                'scheduled_for' => now()->addMinutes(max(0, (int) $automation->delay_minutes)),
            ]);
        } catch (QueryException) {
            return;
        }

        Log::info('cashcow.dispatch.queued', [
            'dispatch_id' => $dispatch->id,
            'store_id' => $row->cashcow_store_id,
            'order_id' => $row->cashcow_order_id,
            'automation_id' => $automation->id,
        ]);

        SendCashCowOrderFormJob::dispatch($dispatch->id)
            ->delay($dispatch->scheduled_for)
            ->afterCommit();
    }
}
