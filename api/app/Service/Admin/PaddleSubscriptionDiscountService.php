<?php

namespace App\Service\Admin;

use App\Models\Billing\Subscription;
use App\Models\User;
use Laravel\Paddle\Cashier;

class PaddleSubscriptionDiscountService
{
    public function configuredDiscountId(): ?string
    {
        $discountId = trim((string) config('pricing.discount_id', ''));

        return $discountId !== '' ? $discountId : null;
    }

    public function activePaddleSubscription(User $user): ?Subscription
    {
        return $user->subscriptions()
            ->where('type', 'default')
            ->whereIn('status', ['active', 'trialing'])
            ->where('paddle_id', 'not like', AdminSubscriptionService::MANUAL_PREFIX . '%')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->first();
    }

    public function apply(Subscription $subscription, string $discountId): void
    {
        Cashier::api('PATCH', 'subscriptions/' . $subscription->paddle_id, [
            'discount' => [
                'id' => $discountId,
                'effective_from' => 'next_billing_period',
            ],
            'proration_billing_mode' => 'do_not_bill',
        ])->throw();
    }
}
