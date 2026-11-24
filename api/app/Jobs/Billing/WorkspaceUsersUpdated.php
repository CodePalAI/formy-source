<?php

namespace App\Jobs\Billing;

use App\Jobs\Middleware\DeferWhileEntitlementWritesFrozen;
use App\Models\Workspace;
use App\Service\BillingHelper;
use App\Service\Plans\NativeEntitlementFreeze;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Cashier;

/**
 * Reflect workspace member-count changes onto the billing rail's
 * "extra_user" Paddle line item.
 *
 * Paddle Billing v2 contract (replaces Cashier-Stripe `subscriptionItems->*`):
 *   PATCH /subscriptions/{id} with the *full* desired `items` array and
 *   `proration_billing_mode = prorated_immediately`. Sending `quantity: 0`
 *   is rejected by Paddle, so we omit the extra_user line entirely when
 *   quantity drops to zero (Paddle removes any item not present in the
 *   PATCH payload).
 *
 * Quantity = active members across the billing owner's workspaces minus 1
 * (the owner itself is bundled into the base "default" plan price).
 *
 * Idempotent: if the recomputed payload matches the subscription's current
 * locally-cached items the request is skipped, so re-runs don't incur a
 * no-op proration charge.
 */
class WorkspaceUsersUpdated implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public function __construct(public Workspace $workspace)
    {
        //
    }

    /** A re-seal's entitlement write freeze puts the seat sync back on the queue. */
    public function middleware(): array
    {
        return [new DeferWhileEntitlementWritesFrozen()];
    }

    public function handle(): void
    {
        if (!pricing_enabled() || app()->environment('testing')) {
            return;
        }
        // A seat change is a billing write: not while a re-seal holds the freeze.
        app(NativeEntitlementFreeze::class)->assertWritable();

        $owner = $this->workspace->billingOwners()->first();
        if (!$owner) {
            return;
        }

        $subscription = $owner->activeDefaultSubscription();
        // Paddle rejects item changes on a past_due subscription, so seats are
        // left as billed until the failed payment is settled.
        if (!$subscription || $subscription->status === 'past_due') {
            return;
        }

        $interval = BillingHelper::getSubscriptionInterval($subscription);
        if (!in_array($interval, ['monthly', 'yearly'], true)) {
            Log::warning('billing.extra_user.unknown_interval', [
                'workspace_id' => $this->workspace->id,
                'subscription_id' => $subscription->id,
            ]);
            return;
        }

        $extraUserPriceId = BillingHelper::getPricing('extra_user')[$interval] ?? null;

        // Read the subscription's actual plan line (lite/basic/pro/legacy) so we
        // re-send it unchanged in the PATCH regardless of tier or interval.
        $planItem = BillingHelper::planItem($subscription);
        if (!$planItem || !$planItem->price_id) {
            Log::error('billing.extra_user.missing_plan_price', [
                'workspace_id' => $this->workspace->id,
                'interval' => $interval,
            ]);
            return;
        }
        $defaultPriceId = $planItem->price_id;

        // Seats bundled into the base price are free; everyone beyond the
        // bundle is metered. Reading the allowance from the plan matrix rather
        // than assuming "one" is what lets Business ship with three seats and
        // Pro with ten without touching this job again.
        //
        // `legacy_default` grandfathers to Unlimited for *access*, but its price
        // only ever bundled the owner's own seat and every colleague has been
        // billed as an extra user since it launched. Reading its seat bundle off
        // the Unlimited row would hand every legacy team its seats for free.
        $productId = $planItem->product_id ?? null;
        $extraQuantity = PlanPolicy::billableExtraSeats(
            $owner,
            BillingHelper::tierForProductId($productId),
            $productId !== null && $productId === BillingHelper::getProductId('legacy_default'),
        );

        // Preserve the owner's currently-billed base-line quantity so we never
        // accidentally downgrade the base plan to 0 (legacy fixtures). Real
        // paid subs always have qty=1.
        $defaultQuantity = $planItem->quantity ?: 1;

        $items = [
            ['price_id' => $defaultPriceId, 'quantity' => $defaultQuantity],
        ];
        if ($extraQuantity > 0) {
            if (!$extraUserPriceId) {
                Log::error('billing.extra_user.missing_extra_user_price', [
                    'workspace_id' => $this->workspace->id,
                    'interval' => $interval,
                ]);
                return;
            }
            $items[] = ['price_id' => $extraUserPriceId, 'quantity' => $extraQuantity];
        }

        if ($this->matchesCurrentItems($subscription, $items, $extraUserPriceId)) {
            return;
        }

        try {
            Cashier::api('PATCH', 'subscriptions/' . $subscription->paddle_id, [
                'items' => $items,
                'proration_billing_mode' => BillingHelper::prorationBillingMode($subscription),
            ]);
        } catch (\Throwable $e) {
            \App\Service\Billing\PaddleFailureReporter::report($e, 'billing.seat_sync', [
                'subscription_id' => $subscription->paddle_id,
            ]);
            Log::error('billing.extra_user.patch_failed', [
                'workspace_id' => $this->workspace->id,
                'subscription_id' => $subscription->id,
                'error' => $e->getMessage(),
            ]);
            throw $e;
        }
    }

    /**
     * Idempotency guard: skip the Paddle PATCH when local item state already
     * matches the desired payload. Cashier-Paddle keeps `subscription_items`
     * in sync via webhooks, so we can compare without an extra API call.
     */
    private function matchesCurrentItems($subscription, array $desired, ?string $extraUserPriceId): bool
    {
        $current = $subscription->items()
            ->get(['price_id', 'quantity'])
            ->mapWithKeys(fn ($item) => [$item->price_id => (int) $item->quantity])
            ->all();

        $want = collect($desired)
            ->mapWithKeys(fn ($item) => [$item['price_id'] => (int) $item['quantity']])
            ->all();

        // Paddle removes any item missing from the PATCH; reflect the same
        // semantic locally before comparing so we don't churn on a stale
        // extra_user row that's about to be deleted.
        if ($extraUserPriceId && !array_key_exists($extraUserPriceId, $want)) {
            unset($current[$extraUserPriceId]);
        }

        ksort($current);
        ksort($want);

        return $current === $want;
    }
}
