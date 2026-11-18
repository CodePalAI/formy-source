<?php

namespace App\Service\Billing;

use App\Models\Billing\Subscription;
use Illuminate\Support\Facades\App;

/**
 * What a subscription costs, resolved locally.
 *
 * The `subscriptions` table stores no money at all — Paddle owns the amounts —
 * so the only way to answer "how much is this customer paying?" without a
 * per-row API round-trip is to map the line item's catalog price id back onto
 * our own price list: ids from `config/pricing.php`, amounts from
 * `config/plans.php`. That is the same pairing the analytics tab's MRR is built
 * from, so the two screens cannot disagree.
 *
 * Amounts are integer **minor units** (agorot) everywhere in and out of this
 * class. Money in floats accumulates error, and money that silently switches
 * between major and minor units is a 100x bug — so there is exactly one
 * convention and it is stated at every boundary.
 *
 * `plans.php` quotes the yearly tier price as the *per-month* rate when billed
 * annually (Pro: 99 monthly / 79 yearly), so `monthly_amount` is that figure and
 * `amount` — what actually leaves the customer's card each cycle — is x12.
 */
class SubscriptionPriceBook
{
    /** Tiers sold self-serve, i.e. the ones with a catalog price we know. */
    private const PRICED_TIERS = ['lite', 'basic', 'pro'];

    public static function currency(): string
    {
        $currency = strtoupper(trim((string) config('plans.currency', 'ILS')));

        // A 3-letter ISO code is what `Intl.NumberFormat` needs on the client;
        // anything else would throw there, so fail back rather than forward.
        return preg_match('/^[A-Z]{3}$/', $currency) === 1 ? $currency : 'ILS';
    }

    /**
     * Catalog price id => what one unit of it costs.
     *
     * @return array<string, array{tier: string, interval: string, amount: int, monthly_amount: int}>
     */
    public static function index(): array
    {
        $env = App::environment('production') ? 'production' : 'test';
        $index = [];

        foreach (self::PRICED_TIERS as $tier) {
            $pricing = config("pricing.{$env}.{$tier}.pricing", []);
            // A subscription started on the free-trial copy of a price keeps
            // that price id for life, and renews at the same amount.
            $trialPricing = config("pricing.trial_prices.{$env}.{$tier}", []);

            foreach (['monthly' => 'month', 'yearly' => 'year'] as $cadence => $interval) {
                $display = config("plans.tiers.{$tier}.price.{$cadence}");

                if ($display === null) {
                    continue;
                }

                $monthly = (int) round(((float) $display) * 100);

                foreach ([$pricing[$cadence] ?? null, $trialPricing[$cadence] ?? null] as $priceId) {
                    if ($priceId === null || $priceId === '') {
                        continue;
                    }

                    $index[(string) $priceId] = [
                        'tier' => $tier,
                        'interval' => $interval,
                        'monthly_amount' => $monthly,
                        'amount' => $interval === 'year' ? $monthly * 12 : $monthly,
                    ];
                }
            }
        }

        return $index;
    }

    /**
     * Extra-seat price id => what one seat costs, from `plans.extra_seat_price`.
     *
     * Kept out of {@see self::index()} so a seat line can never be mistaken for
     * the plan. Same yearly convention as the tiers, and
     * `formy:verify-paddle-prices` holds these amounts to Paddle as well.
     *
     * @return array<string, array{interval: string, amount: int, monthly_amount: int}>
     */
    public static function seatIndex(): array
    {
        $env = App::environment('production') ? 'production' : 'test';
        $index = [];

        foreach (['monthly' => 'month', 'yearly' => 'year'] as $cadence => $interval) {
            $priceId = config("pricing.{$env}.extra_user.pricing.{$cadence}");
            $display = config("plans.extra_seat_price.{$cadence}");

            if ($priceId === null || $priceId === '' || !is_numeric($display)) {
                continue;
            }

            $monthly = (int) round(((float) $display) * 100);
            $index[(string) $priceId] = [
                'interval' => $interval,
                'monthly_amount' => $monthly,
                'amount' => $interval === 'year' ? $monthly * 12 : $monthly,
            ];
        }

        return $index;
    }

    /**
     * The recurring price behind a subscription, read from its already-loaded
     * `items` so a list of 100 rows still costs one query.
     *
     * Null means "we genuinely do not know": an enterprise contract, a legacy
     * grandfathered product or an admin-granted Pro all carry no catalog price,
     * and inventing one for them would put a fictional number on the revenue
     * screen. The caller renders that as "custom", not as zero.
     *
     * @return array{currency: string, amount: int, monthly_amount: int, interval: string, quantity: int, tier: string}|null
     */
    public static function forSubscription(Subscription $subscription): ?array
    {
        if (!$subscription->relationLoaded('items')) {
            return null;
        }

        $index = self::index();

        foreach ($subscription->items as $item) {
            $entry = $index[(string) $item->price_id] ?? null;

            if ($entry === null) {
                continue;
            }

            // Paddle allows a null quantity on non-metered lines; it always
            // bills at least one.
            $quantity = max(1, (int) ($item->quantity ?? 1));

            return [
                'currency' => self::currency(),
                'amount' => $entry['amount'] * $quantity,
                'monthly_amount' => $entry['monthly_amount'] * $quantity,
                'interval' => $entry['interval'],
                'quantity' => $quantity,
                'tier' => $entry['tier'],
            ];
        }

        return null;
    }

    /**
     * How many *extra* member seats the subscription is metered for right now.
     *
     * The seat line is a separate recurring item on the same subscription
     * (`WorkspaceUsersUpdated` keeps its quantity at members - 1), and its price
     * ids are deliberately absent from {@see self::index()} so they never inflate
     * the plan's MRR. That makes {@see self::forSubscription()} the *base plan*
     * price, which is only the customer's whole bill for a solo account — so the
     * seat count is surfaced separately rather than quietly omitted from a number
     * the customer reads as "what I pay".
     *
     * Zero means no seat line. The subscriptions list shows the count, not an
     * amount: next to a real invoice, a list-price figure would read as what the
     * customer was charged. The analytics run rate values seats through
     * {@see self::seatIndex()}.
     */
    public static function extraSeatsForSubscription(Subscription $subscription): int
    {
        if (!$subscription->relationLoaded('items')) {
            return 0;
        }

        $env = App::environment('production') ? 'production' : 'test';
        $seatPriceIds = array_filter([
            (string) config("pricing.{$env}.extra_user.pricing.monthly"),
            (string) config("pricing.{$env}.extra_user.pricing.yearly"),
        ]);

        if ($seatPriceIds === []) {
            return 0;
        }

        foreach ($subscription->items as $item) {
            if (in_array((string) $item->price_id, $seatPriceIds, true)) {
                return max(0, (int) ($item->quantity ?? 0));
            }
        }

        return 0;
    }
}
