<?php

namespace App\Console\Commands;

use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\BillingHelper;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;

/**
 * Force-activate a free plan grant for a user without the email-consent step.
 *
 * The normal {@see \App\Http\Controllers\Admin\AdminController::offerPlanSubscription()}
 * flow is consent-based: the user must accept an emailed offer before any
 * access is granted. This command is the admin override for cases where the
 * grant should be applied directly (e.g. the user did not click the link and a
 * moderator wants to activate it on their behalf).
 *
 * It reuses {@see AdminSubscriptionService::grantTier()} so the resulting
 * subscription is identical to an accepted offer (idempotent: an existing
 * active manual grant is extended rather than duplicated), and reconciles any
 * still-pending offer record so admin views and the hourly lifecycle command
 * stay consistent.
 */
class ActivateProGrant extends Command
{
    protected $signature = 'pro-grant:activate {user_email} {days=90}
                            {--tier=pro : Plan to grant (lite, basic, pro, enterprise)}
                            {--force : Skip the confirmation prompt}
                            {--allow-admin : Allow granting a plan to an admin user (e.g. your own account, for testing)}';

    protected $description = 'Force-activate a free plan grant for a user (admin override, bypasses email consent).';

    public function handle(AdminSubscriptionService $service): int
    {
        $email = strtolower(trim((string) $this->argument('user_email')));
        $days = (int) $this->argument('days');
        $tier = strtolower(trim((string) $this->option('tier')));

        if ($days < 1 || $days > 365) {
            $this->error('Days must be between 1 and 365.');

            return Command::FAILURE;
        }

        if (BillingHelper::manualProductIdForTier($tier) === null) {
            $this->error('Unknown plan [' . $tier . ']. Grantable plans: ' . implode(', ', BillingHelper::grantableTiers()) . '.');

            return Command::FAILURE;
        }

        $user = User::whereEmail($email)->first();
        if (!$user) {
            $this->error("User not found: {$email}");

            return Command::FAILURE;
        }

        if ($user->admin && !$this->option('allow-admin')) {
            $this->error('Refusing to grant a plan to an admin user. Pass --allow-admin to override (useful for testing on your own admin account).');

            return Command::FAILURE;
        }

        if (!$this->option('force')
            && !$this->confirm("Activate {$days} days of free {$tier} for {$email} now?", true)) {
            $this->info('Cancelled.');

            return Command::SUCCESS;
        }

        // Create or extend the manual grant. grantTier() is idempotent: it
        // extends (and re-stamps) an existing active manual grant instead of
        // stacking a duplicate subscription.
        $subscription = app(\App\Service\Plans\NativeEntitlementChanges::class)->run([$user->id], [], function () use ($service, $user, $tier, $days) {
            $subscription = $service->grantTier($user, $tier, $days);

        // Reconcile a still-pending offer so the admin UI and the daily
        // lifecycle command (subscriptions:process-pro-grants) reflect reality.
            $offer = $user->proGrantOffers()
                ->where('status', ProGrantOffer::STATUS_PENDING)
                ->latest()->lockForUpdate()
                ->first();
            if ($offer && ! $offer->forceFill([
                    'tier' => $tier,
                    'status' => ProGrantOffer::STATUS_ACCEPTED,
                    'accepted_at' => Carbon::now(),
                    'access_ends_at' => $subscription->ends_at,
                    'subscription_id' => $subscription->id,
                ])->save()) {
                throw new \RuntimeException('Manual grant offer reconciliation was cancelled.');
            }

            return $subscription;
        });

        $user->flushCache();
        $fresh = $user->fresh();

        Log::channel('slack_admin')->warning('Via Command: Force-activated free plan grant', [
            'user_id' => $user->id,
            'user_email' => $user->email,
            'tier' => $tier,
            'days' => $days,
            'access_ends_at' => optional($subscription->ends_at)->toIso8601String(),
            'plan_tier' => $fresh->plan_tier,
            'admin_override' => $user->admin && $this->option('allow-admin'),
        ]);

        $this->info("Activated {$days} days of free {$tier} for {$email}.");
        $this->info('plan_tier = ' . $fresh->plan_tier
            . '; access ends ' . optional($subscription->ends_at)->toDateString());

        return Command::SUCCESS;
    }
}
