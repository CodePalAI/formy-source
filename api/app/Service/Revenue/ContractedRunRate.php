<?php

namespace App\Service\Revenue;

use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Billing\BillingSource;
use App\Service\Billing\SubscriptionPriceBook;
use App\Service\Billing\SubscriptionState;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * Contracted recurring revenue: what the live paid Paddle subscriptions are set
 * to bill each month, valued at list price. This is the MRR/ARR an owner reads.
 *
 * It is deliberately not the reconciled `net_mrr` of {@see RevenueMetricContract}.
 * A list price does not prove a capture, and discounts, credits, refunds and tax
 * adjustments live in Paddle. Yearly plans count at their monthly equivalent.
 * Trials of either kind and staff grants are not revenue. A live status whose
 * end date has passed is a stale row, not a customer. The population is the
 * financial evidence's eligible one, so staff and internal/test accounts never
 * inflate it. Subscriptions with no catalog price, such as enterprise contracts,
 * are counted separately instead of being priced by guesswork.
 */
class ContractedRunRate
{
    public const BASIS = 'active_paid_paddle_subscriptions_at_list_price';

    public function __construct(private readonly RevenueMetricsReport $evidence)
    {
    }

    public function report(?CarbonInterface $observedAt = null): array
    {
        $observedAt = Carbon::instance($observedAt ?? Carbon::now())->utc();
        $seats = SubscriptionPriceBook::seatIndex();

        $mrr = 0;
        $priced = 0;
        $unpriced = 0;
        $stale = 0;
        $seatCount = 0;
        $seatMrr = 0;
        $accounts = [];
        $byTier = [];
        $byInterval = [];

        $query = BillingSource::constrainPaying(Subscription::query())
            ->whereHasMorph('billable', [User::class], $this->evidence->constrainEligibleUsers(...))
            ->with('items');

        foreach ($query->lazyById(500) as $subscription) {
            if (SubscriptionState::isStale($subscription, $observedAt)) {
                $stale++;
                continue;
            }

            $plan = SubscriptionPriceBook::forSubscription($subscription);
            if ($plan === null) {
                $unpriced++;
                continue;
            }

            $value = $plan['monthly_amount'];
            foreach ($subscription->items as $item) {
                $seat = $seats[(string) $item->price_id] ?? null;
                if ($seat === null) {
                    continue;
                }
                $count = max(0, (int) ($item->quantity ?? 0));
                $seatCount += $count;
                $seatMrr += $seat['monthly_amount'] * $count;
                $value += $seat['monthly_amount'] * $count;
            }

            $mrr += $value;
            $priced++;
            $accounts[$subscription->billable_id] = true;

            $byTier[$plan['tier']] ??= ['tier' => $plan['tier'], 'subscriptions' => 0, 'mrr' => 0];
            $byTier[$plan['tier']]['subscriptions']++;
            $byTier[$plan['tier']]['mrr'] += $value;

            $byInterval[$plan['interval']] ??= ['interval' => $plan['interval'], 'subscriptions' => 0, 'mrr' => 0];
            $byInterval[$plan['interval']]['subscriptions']++;
            $byInterval[$plan['interval']]['mrr'] += $value;
        }

        $byTier = array_values($byTier);
        usort($byTier, fn (array $a, array $b) => [$b['mrr'], $a['tier']] <=> [$a['mrr'], $b['tier']]);
        ksort($byInterval);

        return [
            'basis' => self::BASIS,
            'observed_at' => $observedAt->toIso8601String(),
            'exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'currency' => SubscriptionPriceBook::currency(),
            'unit' => 'minor',
            'mrr' => $mrr,
            'arr' => $mrr * 12,
            'arpa' => $accounts === [] ? null : (int) round($mrr / count($accounts)),
            'subscriptions' => $priced,
            'accounts' => count($accounts),
            'extra_seats' => $seatCount,
            'extra_seats_mrr' => $seatMrr,
            'unpriced_subscriptions' => $unpriced,
            'stale_subscriptions' => $stale,
            'by_tier' => $byTier,
            'by_interval' => array_values($byInterval),
        ];
    }
}
