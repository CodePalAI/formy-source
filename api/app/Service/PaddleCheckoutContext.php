<?php

namespace App\Service;

use App\Models\User;
use Laravel\Paddle\Cashier;

class PaddleCheckoutContext
{
    private const PURCHASE_STATUSES = ['draft', 'ready'];

    private const MAINTENANCE_STATUSES = ['draft', 'ready', 'past_due'];

    private const MAINTENANCE_ORIGINS = [
        'subscription_charge',
        'subscription_payment_method_change',
        'subscription_recurring',
        'subscription_update',
    ];

    private const PLAN_FAMILIES = ['lite', 'basic', 'pro'];

    /**
     * @param null|callable(string): array $fetchTransaction
     * @param null|callable(array): ?array $resolveItemPlan
     */
    public function __construct(private $fetchTransaction = null, private $resolveItemPlan = null)
    {
        $this->fetchTransaction ??= function (string $transactionId): array {
            return Cashier::api('GET', 'transactions/' . $transactionId)->json('data') ?? [];
        };
        $this->resolveItemPlan ??= fn (array $transaction): ?array => $this->resolvePlanFromItems($transaction);
    }

    public function resolve(User $user, string $transactionId): ?array
    {
        if (!preg_match('/^txn_[a-z0-9]{26}$/', $transactionId)) {
            return null;
        }

        $customerId = $user->customer?->paddle_id;
        if (!$customerId) {
            return null;
        }

        $transaction = ($this->fetchTransaction)($transactionId);
        if (!is_array($transaction) || ($transaction['id'] ?? null) !== $transactionId) {
            return null;
        }
        if (($transaction['customer_id'] ?? null) !== $customerId) {
            return null;
        }

        $customData = is_array($transaction['custom_data'] ?? null)
            ? $transaction['custom_data']
            : [];
        if (!$this->isFormyTransaction($transaction, $customData)) {
            return null;
        }
        if (isset($customData['user_id']) && (string) $customData['user_id'] !== (string) $user->getKey()) {
            return null;
        }
        if (strtolower((string) ($transaction['collection_mode'] ?? '')) !== 'automatic') {
            return null;
        }

        $origin = strtolower((string) ($transaction['origin'] ?? ''));
        $status = strtolower((string) ($transaction['status'] ?? ''));
        if ($origin === 'web' && in_array($status, self::PURCHASE_STATUSES, true)) {
            $plan = $this->resolvePlan($transaction, $customData);
            if ($plan === null) {
                return null;
            }

            // An abandoned trial checkout resumes as a trial only for an
            // account that could still start one; otherwise it would hand out
            // a trial a fresh checkout would refuse.
            $trialDays = null;
            if (($plan['trial'] ?? false) === true) {
                if (!app(\App\Service\Billing\PaddleTrialOffer::class)->eligible($user)) {
                    return null;
                }
                $trialDays = \App\Service\Billing\PaddleTrialOffer::days();
            }

            return [
                'transaction_id' => $transactionId,
                'flow' => 'new_subscription_recovery',
                'plan_family' => $plan['plan_family'],
                'plan' => $plan['plan'],
                'trial' => $trialDays !== null ? ['days' => $trialDays] : null,
            ];
        }

        if (!in_array($origin, self::MAINTENANCE_ORIGINS, true)
            || !in_array($status, self::MAINTENANCE_STATUSES, true)) {
            return null;
        }

        return [
            'transaction_id' => $transactionId,
            'flow' => 'payment_method_update',
            'plan_family' => null,
            'plan' => null,
        ];
    }

    private function isFormyTransaction(array $transaction, array $customData): bool
    {
        $app = $customData['app'] ?? null;
        if (is_string($app) && trim($app) !== '') {
            return strtolower(trim($app)) === 'formy';
        }

        return $this->resolvePlanFromItems($transaction) !== null;
    }

    private function resolvePlan(array $transaction, array $customData): ?array
    {
        $itemPlan = ($this->resolveItemPlan)($transaction);
        if (!is_array($itemPlan)
            || !in_array($itemPlan['plan_family'] ?? null, self::PLAN_FAMILIES, true)
            || !in_array($itemPlan['plan'] ?? null, ['monthly', 'yearly'], true)) {
            return null;
        }

        $planFamily = $customData['plan_family'] ?? null;
        $plan = $customData['plan'] ?? null;
        if ($planFamily === null && $plan === null) {
            return $itemPlan;
        }
        if (in_array($planFamily, self::PLAN_FAMILIES, true)
            && in_array($plan, ['monthly', 'yearly'], true)
            && $planFamily === $itemPlan['plan_family']
            && $plan === $itemPlan['plan']) {
            return $itemPlan;
        }

        return null;
    }

    private function resolvePlanFromItems(array $transaction): ?array
    {
        $formyPrices = [];

        foreach (['test', 'production'] as $environment) {
            foreach (self::PLAN_FAMILIES as $family) {
                foreach (['monthly', 'yearly'] as $interval) {
                    $priceId = config("pricing.{$environment}.{$family}.pricing.{$interval}");
                    if ($priceId) {
                        $formyPrices[$priceId] = [
                            'plan_family' => $family,
                            'plan' => $interval,
                        ];
                    }
                    // The free-trial copy of the same price.
                    $trialPriceId = BillingHelper::trialPriceId($family, $interval, $environment);
                    if ($trialPriceId !== null) {
                        $formyPrices[$trialPriceId] = [
                            'plan_family' => $family,
                            'plan' => $interval,
                            'trial' => true,
                        ];
                    }
                }
            }
        }

        foreach ($transaction['items'] ?? [] as $item) {
            $priceId = data_get($item, 'price.id');
            if (is_string($priceId) && isset($formyPrices[$priceId])) {
                return $formyPrices[$priceId];
            }
        }

        return null;
    }
}
