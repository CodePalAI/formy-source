<?php

namespace App\Service\Billing;

use App\Models\User;
use App\Service\BillingHelper;
use App\Service\Plans\PlanTrialService;

/**
 * The free trial a first-time buyer is offered at checkout.
 *
 * Paddle runs it. The checkout sells a copy of the plan price that carries a
 * trial period: the card is taken and not charged, the subscription starts as
 * `trialing` (which the app already treats as paid access), and Paddle charges
 * the plan price when the trial ends unless it was cancelled first. Nothing
 * here grants anything; it only decides which price the checkout opens with.
 *
 * Offered once per account, and only to an account that has never held a
 * subscription or a trial of any kind. That is the signature-form trial's own
 * rule ({@see PlanTrialService::eligible()}), so neither trial can follow the
 * other, and a cancelled trial cannot be restarted from a new checkout.
 *
 * Switches on per price: a plan with no trial copy configured sells exactly as
 * it did, which is also the state of every instance until the prices exist.
 */
final class PaddleTrialOffer
{
    public function __construct(private readonly PlanTrialService $planTrials)
    {
    }

    public static function days(): int
    {
        return max(1, (int) config('pricing.trial_days', 14));
    }

    /**
     * Whether any checkout would open on a trial. The ids stay configured
     * for as long as subscriptions carry them, so switching the offer off is
     * its own setting.
     */
    public static function configured(): bool
    {
        return (bool) config('pricing.trial_offer_enabled', true) && BillingHelper::trialPriceIds() !== [];
    }

    /**
     * Which self-serve plans have a trial behind them, for the public plan
     * matrix. Null when none do, so the client has one thing to check.
     *
     * @return array{days: int, plans: array<string, array{monthly: bool, yearly: bool}>}|null
     */
    public static function publicOffer(): ?array
    {
        if (!self::configured()) {
            return null;
        }

        $plans = [];
        foreach (BillingHelper::selfServeFamilies() as $family) {
            $plans[$family] = [
                'monthly' => BillingHelper::trialPriceId($family, 'monthly') !== null,
                'yearly' => BillingHelper::trialPriceId($family, 'yearly') !== null,
            ];
        }

        return ['days' => self::days(), 'plans' => $plans];
    }

    /**
     * Whether this account would be offered the trial at checkout. Costs no
     * query until a trial price is configured.
     */
    public function eligible(User $user): bool
    {
        return self::configured()
            && $this->planTrials->eligible($user)
            && !$this->sharesAWorkspaceWithAPastPlan($user);
    }

    /**
     * A workspace takes the best plan of any of its admins, so a trial is
     * per workspace as much as per person: a new admin invited into a
     * workspace that has already had a subscription, a grant or a trial
     * would otherwise start it over, and could again with each new admin.
     */
    private function sharesAWorkspaceWithAPastPlan(User $user): bool
    {
        $workspaceIds = $user->workspaces()->pluck('workspaces.id');
        if ($workspaceIds->isEmpty()) {
            return false;
        }

        $admins = User::query()
            ->whereKeyNot($user->getKey())
            ->whereHas('workspaces', fn ($query) => $query
                ->whereIn('workspaces.id', $workspaceIds)
                ->where('user_workspace.role', 'admin'))
            ->get();

        return $admins->contains(fn (User $admin) => !$this->planTrials->eligible($admin) && !$admin->admin && !$admin->moderator);
    }

    /**
     * The price to open this checkout with, when it should carry the trial.
     * Null means sell the plan price as usual.
     */
    public function priceFor(User $user, string $family, string $interval): ?string
    {
        if (!self::configured()) {
            return null;
        }
        $priceId = BillingHelper::trialPriceId($family, $interval);

        return $priceId !== null && $this->eligible($user) ? $priceId : null;
    }
}
