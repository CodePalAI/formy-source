<?php

namespace App\Service\Billing;

use App\Models\Billing\Subscription;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\WorkspaceStorageService;
use App\Service\UserHelper;
use Illuminate\Support\Collection;

class CustomerBillingService
{
    private const HISTORY_LIMIT = 100;

    private const CURRENT_SUBSCRIPTION_STATES = [
        SubscriptionState::ACTIVE,
        SubscriptionState::TRIALING,
        SubscriptionState::PAST_DUE,
        SubscriptionState::PAUSED,
        SubscriptionState::PAUSE_SCHEDULED,
        SubscriptionState::CANCELING,
    ];

    /**
     * Build the customer-facing billing snapshot exclusively from local,
     * webhook-synchronised records and authoritative workspace counters.
     *
     * @return array<string, mixed>
     */
    public function overview(User $user): array
    {
        $workspaces = $this->adminWorkspaces($user);
        $managedBytes = WorkspaceStorageService::managedCommittedBytesFor($workspaces->pluck('id')->all());
        $workspaceUsage = $workspaces
            ->map(fn (Workspace $workspace): array => $this->workspaceUsage($workspace, $managedBytes[$workspace->id]))
            ->values();

        return [
            'customer' => [
                'has_customer' => $user->has_customer_id,
                'name' => $user->customer?->name,
                'email' => $user->customer?->email,
            ],
            'subscription' => $this->subscriptionSummary($user),
            'usage' => [
                'account' => $this->accountUsage($user, $workspaces->first()),
                'totals' => $this->usageTotals($workspaceUsage),
                'workspaces' => $workspaceUsage->all(),
            ],
            'transactions' => $this->transactions($user),
        ];
    }

    private function adminWorkspaces(User $user): Collection
    {
        return $user->workspaces()
            ->wherePivot('role', User::ROLE_ADMIN)
            ->with([
                'users' => fn ($query) => $query
                    ->wherePivot('role', User::ROLE_ADMIN)
                    ->with([
                        'subscriptions.items',
                        'licenses' => fn ($licenseQuery) => $licenseQuery->active(),
                    ]),
            ])
            ->withCount([
                'users as members_count',
                'forms as active_forms_count' => fn ($query) => $query->where('visibility', 'public'),
            ])
            ->orderBy('workspaces.name')
            ->get();
    }

    /**
     * @return array<string, mixed>
     */
    private function subscriptionSummary(User $user): array
    {
        $tier = PlanPolicy::tierForUser($user);
        $license = $user->activeLicense();
        $subscription = $this->preferredSubscription($user);
        $isManual = $subscription
            && str_starts_with($subscription->paddle_id, AdminSubscriptionService::MANUAL_PREFIX);
        $subscriptionState = $subscription ? SubscriptionState::for($subscription) : null;
        $isCurrentSubscription = in_array($subscriptionState, self::CURRENT_SUBSCRIPTION_STATES, true);
        $isCurrentPaddleSubscription = $isCurrentSubscription && !$isManual;
        $isCurrentManualGrant = $isCurrentSubscription && $isManual;
        $hasEmailGrant = in_array($user->email, (array) config('opnform.extra_pro_users_emails', []), true);
        $isCurrentEnterpriseSubscription = $isCurrentPaddleSubscription
            && $subscription?->type === 'enterprise';

        $source = match (true) {
            $isCurrentEnterpriseSubscription => 'enterprise',
            $isCurrentPaddleSubscription => 'paddle',
            $license !== null => 'license',
            $isCurrentManualGrant, $hasEmailGrant => 'grant',
            $subscription !== null && !$isManual => 'paddle',
            default => 'free',
        };
        $timelineSubscription = match (true) {
            in_array($source, ['paddle', 'enterprise'], true) => $subscription,
            $source === 'grant' && $isCurrentManualGrant => $subscription,
            default => null,
        };

        $status = match ($source) {
            'license', 'grant' => 'active',
            'free' => 'free',
            default => $subscriptionState ?? 'free',
        };

        // Which self-serve family (lite/basic/pro) the Paddle plan line maps to.
        // Legacy / enterprise / granted subscriptions resolve to null: they have
        // no catalog price behind them, so an in-app swap would dead-end.
        $family = $isCurrentPaddleSubscription && !$isCurrentEnterpriseSubscription && $subscription
            ? \App\Service\BillingHelper::planFamilyForSubscription($subscription)
            : null;
        $isSelfServeFamily = in_array($family, \App\Service\BillingHelper::selfServeFamilies(), true);

        $canChangePlan = $isSelfServeFamily && in_array($status, [
            SubscriptionState::ACTIVE,
            SubscriptionState::TRIALING,
        ], true) && $subscription?->ends_at === null;

        // Which of the three plan paths the screen should offer. Derived here
        // rather than in the client because "does this customer already pay us"
        // needs the subscription state, its type and its price mapping, and
        // getting it wrong offers a paying customer a second checkout.
        $planAction = match (true) {
            $canChangePlan => 'self_serve',
            // Winding down: resuming comes first and has its own button.
            $isSelfServeFamily && $subscription?->ends_at !== null => 'none',
            // Currently entitled through something with no catalog price behind
            // it — a lifetime license, an admin grant, an enterprise contract,
            // or a legacy Paddle plan that predates the current tiers. Sending
            // any of them to checkout would bill a plan they already have.
            $isCurrentSubscription, $license !== null, $hasEmailGrant => 'support',
            default => 'checkout',
        };

        return [
            'tier' => $tier,
            'status' => $status,
            'source' => $source,
            'plan_action' => $planAction,
            'family' => $isSelfServeFamily ? $family : null,
            'interval' => $source === 'paddle' ? $this->subscriptionInterval($subscription) : null,
            'price' => $isCurrentPaddleSubscription && $subscription
                ? $this->subscriptionPrice($subscription)
                : null,
            'started_at' => $timelineSubscription?->created_at?->toIso8601String(),
            'trial_ends_at' => $timelineSubscription?->trial_ends_at?->toIso8601String(),
            'paused_at' => $timelineSubscription?->paused_at?->toIso8601String(),
            'ends_at' => $timelineSubscription?->ends_at?->toIso8601String(),
            'can_manage_billing' => $user->has_customer_id,
            // Self-serve plan swaps (and the cancel / resume pair) are only
            // offered when the customer is on a real Paddle plan we can price.
            // Everything else — grants, lifetime licenses, enterprise contracts
            // — is handled by us, so the UI routes those to support instead of
            // showing a button that the API would reject.
            //
            // A canceling subscription is excluded too: swapping it would bill
            // the new plan immediately and still lapse at `ends_at`, so those
            // customers are asked to resume first. Past due is excluded because
            // `changePlan` resolves an active/trialing subscription only — the
            // swap has to wait until the failed payment is settled.
            'can_change_plan' => $canChangePlan,
            // Past due is excluded here for a harder reason: Paddle refuses
            // *every* change to a past_due subscription, cancellation included,
            // so the button could only ever fail. Those customers are pointed at
            // the payment-method flow instead, which is the one action Paddle
            // will accept — and its hosted portal can cancel from there.
            'can_cancel' => $isCurrentPaddleSubscription && !$isCurrentEnterpriseSubscription && in_array($status, [
                SubscriptionState::ACTIVE,
                SubscriptionState::TRIALING,
            ], true),
            'can_resume' => $isCurrentPaddleSubscription
                && !$isCurrentEnterpriseSubscription
                && $status === SubscriptionState::CANCELING,
        ];
    }

    private function preferredSubscription(User $user): ?Subscription
    {
        $statePriority = [
            SubscriptionState::ACTIVE => 0,
            SubscriptionState::TRIALING => 1,
            SubscriptionState::PAST_DUE => 2,
            SubscriptionState::CANCELING => 3,
            SubscriptionState::PAUSE_SCHEDULED => 4,
            SubscriptionState::PAUSED => 5,
            SubscriptionState::TRIAL_EXPIRED => 6,
            SubscriptionState::ENDED => 7,
        ];

        return $user->subscriptions()
            ->with('items')
            ->get()
            ->sortBy(function (Subscription $subscription) use ($statePriority): array {
                $state = SubscriptionState::for($subscription);
                $isCurrent = in_array($state, self::CURRENT_SUBSCRIPTION_STATES, true);
                $isManual = str_starts_with(
                    $subscription->paddle_id,
                    AdminSubscriptionService::MANUAL_PREFIX
                );

                $category = match (true) {
                    $isCurrent && !$isManual && $subscription->type === 'enterprise' => 0,
                    $isCurrent && !$isManual => 1,
                    $isCurrent && $isManual => 2,
                    !$isManual => 3,
                    default => 4,
                };

                return [
                    $category,
                    $statePriority[$state] ?? PHP_INT_MAX,
                    -($subscription->created_at?->timestamp ?? 0),
                    -(int) $subscription->id,
                ];
            })
            ->first();
    }

    /**
     * The plan price shown to the customer, annotated with the metered seat
     * count so a team account's headline number is not silently smaller than
     * the invoices listed right below it.
     *
     * @return array<string, mixed>|null
     */
    private function subscriptionPrice(Subscription $subscription): ?array
    {
        $subscription->loadMissing('items');
        $price = SubscriptionPriceBook::forSubscription($subscription);

        if ($price === null) {
            return null;
        }

        $price['extra_seats'] = SubscriptionPriceBook::extraSeatsForSubscription($subscription);

        // An approved nonprofit or student pays less than the catalog price.
        // Quoting them the list price on the screen that bills them reads as
        // the discount having been lost.
        if (app(DiscountEligibility::class)->carriesDiscount($subscription)) {
            $keep = 100 - DiscountEligibility::PERCENT;
            $price['discount'] = [
                'percent' => DiscountEligibility::PERCENT,
                'amount' => (int) round($price['amount'] * $keep / 100),
                'monthly_amount' => (int) round($price['monthly_amount'] * $keep / 100),
            ];
        }

        return $price;
    }

    private function subscriptionInterval(?Subscription $subscription): ?string
    {
        if (!$subscription) {
            return null;
        }

        $subscription->loadMissing('items');
        $price = SubscriptionPriceBook::forSubscription($subscription);

        return match ($price['interval'] ?? null) {
            'month' => 'monthly',
            'year' => 'yearly',
            default => null,
        };
    }

    /**
     * Meters that belong to the billing account rather than to any one
     * workspace: signed documents pool across every workspace the customer
     * administers, and AI generations are counted against the user.
     *
     * Reporting these per workspace would repeat one pooled number under each
     * workspace heading, which reads as "300 left in each" instead of "300 in
     * total" — the exact misconception the pooling fix exists to remove.
     *
     * @return array<string, mixed>
     */
    private function accountUsage(User $user, ?Workspace $workspace): array
    {
        $shown = $workspace === null ? null : PlanPolicy::signedSubmissionsShownWindow($workspace);

        return [
            'signed_submissions' => $workspace === null ? null : [
                'used' => PlanPolicy::signedSubmissionsUsed($workspace),
                // Period allowance, not the per-month matrix figure, so the
                // usage bar measures against what the customer bought.
                'limit' => PlanPolicy::signedSubmissionsAllowance($workspace),
                'window' => PlanPolicy::signedSubmissionsWindow($workspace),
                'window_start' => PlanPolicy::signedSubmissionsWindowStart($workspace)?->toIso8601String(),
                // When the allowance next resets, from the same policy that
                // enforces it, so "renews on <date>" never drifts from the
                // counter. Null for windows that do not reset on a date.
                // During the signature-form trial: the trial's end, with
                // `trial` saying so.
                'window_end' => $shown['resets_at']?->toIso8601String(),
                'trial' => PlanPolicy::signedSubmissionsTrialPayload($shown['trial']),
            ],
            'ai_generations' => [
                'used' => PlanPolicy::aiGenerationsUsed($user),
                'limit' => PlanPolicy::aiGenerationsAllowance($user),
                'window' => 'month',
            ],
            // Seats are an account-level concept: the bundle comes from the
            // subscription's tier and Paddle bills `extra_user` on
            // getActiveMembersCount(), which sums members across every
            // workspace the owner has. Reporting the bundle against a single
            // workspace's headcount told a two-workspace customer they owed
            // nothing while the swap was billing them for extras.
            'members' => $workspace === null ? null : [
                'used' => (new UserHelper($user))->getActiveMembersCount(),
                'included' => PlanPolicy::includedSeats($workspace),
                'billed_extra' => PlanPolicy::billableExtraSeats(
                    $user,
                    PlanPolicy::tierForWorkspace($workspace),
                ),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function workspaceUsage(Workspace $workspace, int $managedCommittedBytes): array
    {
        $limits = PlanPolicy::workspaceLimits($workspace);

        return [
            'id' => $workspace->id,
            'name' => $workspace->name,
            'plan_tier' => PlanPolicy::tierForWorkspace($workspace),
            'metrics' => [
                'active_forms' => [
                    'used' => (int) $workspace->active_forms_count,
                    'limit' => $this->integerLimit($limits, 'forms'),
                ],
                'storage' => [
                    'used' => (int) ($workspace->storage_used_bytes ?? 0) + $managedCommittedBytes,
                    'limit' => $this->integerLimit($limits, 'workspace_storage_bytes'),
                ],
                // Seats live in `usage.account.members`: the allowance is
                // account-wide, so pairing it with one workspace's headcount
                // misreports what the customer is billed.
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $limits
     */
    private function integerLimit(array $limits, string $key): ?int
    {
        $value = $limits[$key] ?? null;

        return $value === null ? null : (int) $value;
    }

    /**
     * @param  Collection<int, array<string, mixed>>  $workspaces
     * @return array<string, int>
     */
    private function usageTotals(Collection $workspaces): array
    {
        // Deliberately excludes signed documents: that meter is pooled across
        // the account, so every workspace reports the same figure and summing
        // it would multiply the customer's real usage by their workspace count.
        return [
            'workspaces' => $workspaces->count(),
            'active_forms' => $workspaces->sum('metrics.active_forms.used'),
            'storage_used_bytes' => $workspaces->sum('metrics.storage.used'),
        ];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function transactions(User $user): array
    {
        return $user->transactions()
            ->limit(self::HISTORY_LIMIT)
            ->get()
            ->map(fn ($transaction): array => [
                'id' => $transaction->paddle_id,
                'invoice_number' => $transaction->invoice_number,
                'status' => $transaction->status,
                'total' => (int) $transaction->total,
                'tax' => (int) $transaction->tax,
                'currency' => strtoupper((string) $transaction->currency),
                'billed_at' => $transaction->billed_at?->toIso8601String(),
                'can_download_invoice' => !empty($transaction->invoice_number),
            ])
            ->all();
    }
}
