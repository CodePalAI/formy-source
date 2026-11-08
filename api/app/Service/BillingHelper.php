<?php

namespace App\Service;

use App\Models\Billing\Subscription;
use Illuminate\Support\Facades\App;
use Laravel\Paddle\Cashier;
use Laravel\Paddle\SubscriptionItem;

/**
 * Billing helpers — translate between Formy's plan model
 * (config/pricing.php → "lite" / "basic" / "pro" / "extra_user", monthly /
 * yearly) and Paddle Billing v2 product / price ids.
 *
 * In the Cashier-Stripe era these helpers walked Stripe Subscription
 * objects to find the active line item for a given product. With Paddle
 * we can answer almost everything from the local `subscription_items`
 * table (cashier-paddle keeps it in sync via webhooks), avoiding API
 * round-trips.
 */
class BillingHelper
{
    /**
     * Prefix of the synthetic product ids stamped on admin-granted
     * subscription items (see
     * {@see \App\Service\Admin\AdminSubscriptionService::grantTier()}).
     */
    public const MANUAL_PRODUCT_PREFIX = 'manual_';

    /**
     * Synthetic product id stamped on admin-granted "free Pro" subscription
     * items. It is not a real Paddle product, so {@see self::tierForProductId()}
     * maps it to the `pro` tier explicitly instead of letting it fall through to
     * the unmapped-default "Unlimited" grandfather path.
     */
    public const MANUAL_PRO_PRODUCT_ID = self::MANUAL_PRODUCT_PREFIX . 'pro';

    /**
     * Tiers an admin grant can put a user on. `free` is absent because it is
     * the absence of a grant, not a grant of its own.
     *
     * @return array<int, string>
     */
    public static function grantableTiers(): array
    {
        return ['lite', 'basic', 'pro', 'enterprise'];
    }

    /**
     * Synthetic product id for an admin-granted tier, or null when the tier
     * cannot be granted (`free` and anything unrecognised).
     */
    public static function manualProductIdForTier(?string $tier): ?string
    {
        return in_array($tier, self::grantableTiers(), true)
            ? self::MANUAL_PRODUCT_PREFIX . $tier
            : null;
    }

    /**
     * Every synthetic product id an admin grant can write.
     *
     * @return array<int, string>
     */
    public static function manualProductIds(): array
    {
        return array_map(
            fn (string $tier) => self::MANUAL_PRODUCT_PREFIX . $tier,
            self::grantableTiers(),
        );
    }

    public static function getPricing($productName = 'default')
    {
        return App::environment() == 'production'
            ? config('pricing.production.' . $productName . '.pricing')
            : config('pricing.test.' . $productName . '.pricing');
    }

    /**
     * Self-serve plan families a customer can buy without talking to us. The
     * top "Unlimited" tier is contact-sales, and "free" has nothing to buy, so
     * neither appears here.
     *
     * @return array<int, string>
     */
    public static function selfServeFamilies(): array
    {
        return ['lite', 'basic', 'pro'];
    }

    /**
     * Configured Paddle price id for a family/interval, or null when it is
     * missing or blank. Blank strings matter: an unset `.env` variable reads
     * back as '' rather than null, and '' is not a usable Paddle price.
     */
    public static function priceId(string $family, string $interval): ?string
    {
        $pricing = self::getPricing($family);
        if (!is_array($pricing)) {
            return null;
        }

        $priceId = $pricing[$interval] ?? null;

        return is_string($priceId) && trim($priceId) !== '' ? $priceId : null;
    }

    /**
     * The free-trial copy of a plan price, or null when none is configured.
     * Same product, amount and cycle as {@see self::priceId()}, plus a Paddle
     * trial period (see `pricing.trial_days`).
     */
    public static function trialPriceId(string $family, string $interval, ?string $environment = null): ?string
    {
        $environment ??= App::environment() == 'production' ? 'production' : 'test';
        $priceId = config("pricing.trial_prices.{$environment}.{$family}.{$interval}");

        return is_string($priceId) && trim($priceId) !== '' ? $priceId : null;
    }

    /**
     * Every configured trial price id, keyed `family.interval`.
     *
     * A subscription started from one of these keeps it for life, so anything
     * that recognises a plan by its price id has to recognise these as well.
     *
     * @return array<string, string>
     */
    public static function trialPriceIds(): array
    {
        $out = [];
        foreach (self::selfServeFamilies() as $family) {
            foreach (['monthly', 'yearly'] as $interval) {
                $priceId = self::trialPriceId($family, $interval);
                if ($priceId !== null) {
                    $out["{$family}.{$interval}"] = $priceId;
                }
            }
        }

        return $out;
    }

    /**
     * How a change to a subscription's items is billed.
     *
     * Immediately and prorated, as a rule. A subscription still in its free
     * trial has no billing period to prorate against, and Paddle refuses any
     * other mode for it: the change simply applies from the first charge.
     */
    public static function prorationBillingMode(Subscription $subscription): string
    {
        // Only while the trial is still running by our own clock too. Once it
        // has ended, Paddle may already have charged month one before the
        // `subscription.updated` webhook lands here; `do_not_bill` would then
        // leave the change unbilled until renewal, whereas a prorated request
        // to a subscription Paddle still calls trialing is refused, which is
        // the safe way to be wrong.
        return $subscription->status === 'trialing' && $subscription->trial_ends_at?->isFuture()
            ? 'do_not_bill'
            : 'prorated_immediately';
    }

    /**
     * Whether a plan can actually be bought. With no interval given, a family
     * counts as purchasable only when *both* billing intervals are configured
     * — the pricing page offers a monthly/yearly toggle for every plan, so a
     * half-configured family is still a dead end for whoever picks the missing
     * interval.
     */
    public static function isPurchasable(string $family, ?string $interval = null): bool
    {
        foreach ($interval !== null ? [$interval] : ['monthly', 'yearly'] as $candidate) {
            if (self::priceId($family, $candidate) === null) {
                return false;
            }
        }

        return true;
    }

    /**
     * Purchasability of every self-serve family, for the public plan matrix.
     *
     * @return array<string, bool>
     */
    public static function purchasableFamilies(): array
    {
        $out = [];
        foreach (self::selfServeFamilies() as $family) {
            $out[$family] = self::isPurchasable($family);
        }

        return $out;
    }

    /**
     * Advertised self-serve families we cannot currently sell, mapped to the
     * intervals that are missing. Anything in here is a plan a customer can
     * click and never buy, so it is treated as an operational alert.
     *
     * `extra_user` is included even though it is not in `selfServeFamilies()`:
     * nobody subscribes to a seat directly, so it must stay out of tier gating
     * and the public plan matrix, but a missing seat price is the more
     * expensive failure of the two. Checkout at least fails visibly; seat
     * billing does not. `WorkspaceUsersUpdated` logs and returns when the price
     * is absent, so an over-bundle team keeps every seat and is billed for
     * none, and the only symptom is a log line nobody is reading.
     *
     * @return array<string, array<int, string>>
     */
    public static function unpurchasableFamilies(): array
    {
        $out = [];
        foreach ([...self::selfServeFamilies(), 'extra_user'] as $family) {
            $missing = [];
            foreach (['monthly', 'yearly'] as $interval) {
                if (self::priceId($family, $interval) === null) {
                    $missing[] = $interval;
                }
            }
            if ($missing !== []) {
                $out[$family] = $missing;
            }
        }

        return $out;
    }

    public static function getProductId($productName = 'default')
    {
        return App::environment() == 'production'
            ? config('pricing.production.' . $productName . '.product_id')
            : config('pricing.test.' . $productName . '.product_id');
    }

    /**
     * Product families that represent a primary paid *plan* line (as opposed
     * to the metered `extra_user` add-on). `legacy_default` is the pre-2026
     * single-tier Pro product, retained so existing subscribers keep access.
     *
     * @return array<int, string>
     */
    public static function planFamilies(): array
    {
        return ['lite', 'basic', 'pro', 'legacy_default'];
    }

    /**
     * Map a Paddle product id to its plan tier (lite / basic / pro /
     * enterprise) or null when the id is not a recognised plan product. The
     * legacy single-tier Pro product grandfathers to the Unlimited
     * (enterprise) tier so existing paying customers keep full access.
     */
    public static function tierForProductId(?string $productId): ?string
    {
        if ($productId === null || $productId === '') {
            return null;
        }
        if (self::getProductId('lite') === $productId) {
            return 'lite';
        }
        if (self::getProductId('basic') === $productId) {
            return 'basic';
        }
        if (self::getProductId('pro') === $productId) {
            return 'pro';
        }
        if (self::getProductId('legacy_default') === $productId) {
            return 'enterprise';
        }
        // Admin grants carry a synthetic, non-Paddle product id and must
        // resolve to the granted tier — never the unmapped-default Unlimited
        // fallback in PlanPolicy::resolveUserTier().
        foreach (self::grantableTiers() as $tier) {
            if ($productId === self::MANUAL_PRODUCT_PREFIX . $tier) {
                return $tier;
            }
        }
        return null;
    }

    /**
     * Local `subscriptions.type` column value for a given product id. Every
     * self-serve paid plan (and the metered seat add-on) lives on a
     * `type = default` subscription; the specific tier is resolved live from
     * the product id. Returns null for unrecognised products.
     */
    public static function subscriptionTypeForProductId(?string $productId): ?string
    {
        if ($productId === null || $productId === '') {
            return null;
        }
        if (self::tierForProductId($productId) !== null) {
            return 'default';
        }
        if (self::getProductId('extra_user') === $productId) {
            return 'default';
        }
        return null;
    }

    /**
     * The subscription's primary plan line item (the one carrying a plan
     * product id). Lets callers read the current price / interval / quantity
     * without assuming a specific tier.
     */
    public static function planItem(Subscription $subscription): ?SubscriptionItem
    {
        $productIds = [];
        foreach (self::planFamilies() as $family) {
            $pid = self::getProductId($family);
            if ($pid) {
                $productIds[] = $pid;
            }
        }
        if (empty($productIds)) {
            return null;
        }
        return $subscription->items()
            ->whereIn('product_id', $productIds)
            ->first();
    }

    /**
     * Resolve the product family ('lite' / 'basic' / 'pro' / 'legacy_default')
     * backing a subscription's primary plan line, or null.
     */
    public static function planFamilyForSubscription(Subscription $subscription): ?string
    {
        $item = self::planItem($subscription);
        if (!$item) {
            return null;
        }
        foreach (self::planFamilies() as $family) {
            if (self::getProductId($family) === $item->product_id) {
                return $family;
            }
        }
        return null;
    }

    /**
     * Resolve "monthly" or "yearly" for a subscription line item by hitting
     * Paddle's Prices endpoint. We cache nothing here; callers should
     * memoise at the workspace/owner level the same way the
     * Workspace::is_yearly_plan accessor already does.
     */
    public static function getLineItemInterval(SubscriptionItem $item): ?string
    {
        // Our own catalog first. The price ids in config/pricing.php already
        // carry the cadence, so the ordinary case needs no network at all.
        //
        // This matters beyond speed: the signed-document allowance is derived
        // from the interval, and it is read on every signed submission. If a
        // Paddle outage made this return null, every annual subscriber would
        // silently drop to one twelfth of the quota they paid for, mid-outage,
        // with no way for them to tell why.
        $local = \App\Service\Billing\SubscriptionPriceBook::index()[(string) $item->price_id] ?? null;
        if ($local !== null) {
            return match ($local['interval']) {
                'year' => 'yearly',
                'month' => 'monthly',
                default => null,
            };
        }

        try {
            $price = Cashier::api('GET', 'prices/' . $item->price_id)->json('data');
            $interval = $price['billing_cycle']['interval'] ?? null;
            return match ($interval) {
                'year' => 'yearly',
                'month' => 'monthly',
                default => null,
            };
        } catch (\Throwable $e) {
            // Returning null here silently downgrades the caller's plan
            // detection, so this must not stay invisible.
            \App\Service\Billing\PaddleFailureReporter::report($e, 'billing.price_lookup', [
                'price_id' => $item->price_id,
            ]);

            return null;
        }
    }

    /**
     * Returns "monthly" / "yearly" / null for the primary plan line of the
     * given subscription, resolved from whichever paid family (lite / basic /
     * pro / legacy_default) backs it. Called from Workspace::is_yearly_plan.
     */
    public static function getSubscriptionInterval(Subscription $subscription): ?string
    {
        $mainItem = self::planItem($subscription);
        if (!$mainItem) {
            return null;
        }

        return self::getLineItemInterval($mainItem);
    }
}
