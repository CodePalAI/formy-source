<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Immediately revoke a user's admin-granted ("manual") free plan access,
 * dropping them back to Free (or whatever real entitlement remains).
 *
 * This is the reverse of {@see ActivateProGrant} — the on-demand "off" switch
 * for testing plan-gated behaviour on a real account. It only cancels the
 * synthetic manual grants created by
 * {@see \App\Service\Admin\AdminSubscriptionService::grantTier()}; genuine
 * Paddle subscriptions, lifetime licenses and enterprise contracts are never
 * touched, so it is safe to run against any account.
 */
class RevokeProGrant extends Command
{
    protected $signature = 'pro-grant:revoke {user_email}
                            {--force : Skip the confirmation prompt}
                            {--allow-admin : Allow revoking for an admin user (e.g. your own account, for testing)}';

    protected $description = 'Revoke a user\'s admin-granted free Pro access, dropping them back to Free (reverse of pro-grant:activate).';

    public function handle(AdminSubscriptionService $service): int
    {
        $email = strtolower(trim((string) $this->argument('user_email')));

        $user = User::whereEmail($email)->first();
        if (!$user) {
            $this->error("User not found: {$email}");

            return Command::FAILURE;
        }

        if ($user->admin && !$this->option('allow-admin')) {
            $this->error('Refusing to modify an admin user. Pass --allow-admin to override (useful for testing on your own admin account).');

            return Command::FAILURE;
        }

        if (!$this->option('force')
            && !$this->confirm("Revoke free Pro access for {$email} now?", true)) {
            $this->info('Cancelled.');

            return Command::SUCCESS;
        }

        $revoked = $service->revokeManualGrants($user);

        $user->flushCache();
        $fresh = $user->fresh();

        if ($revoked === 0) {
            $this->warn("No active manual Pro grant found for {$email}; nothing to revoke.");
            $this->info('plan_tier = ' . $fresh->plan_tier
                . ($fresh->plan_tier !== 'free'
                    ? ' (still entitled via a real subscription / license — not a manual grant).'
                    : '.'));

            return Command::SUCCESS;
        }

        Log::channel('slack_admin')->warning('Via Command: Revoked free Pro grant', [
            'user_id' => $user->id,
            'user_email' => $user->email,
            'grants_revoked' => $revoked,
            'plan_tier' => $fresh->plan_tier,
            'admin_override' => $user->admin && $this->option('allow-admin'),
        ]);

        $this->info("Revoked free Pro access for {$email} ({$revoked} grant(s) canceled).");
        $this->info('plan_tier = ' . $fresh->plan_tier . '.');

        return Command::SUCCESS;
    }
}
