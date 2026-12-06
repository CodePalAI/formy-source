<?php

namespace App\Service\Auth;

use App\Mail\AccountClaimedEmail;
use App\Models\CashCow\CashCowStore;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormZapierWebhook;
use App\Models\Mcp\McpConnection;
use App\Models\Morning\MorningConnection;
use App\Models\Payments\PaymentConnection;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpRevocationService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Hand an account whose address was never verified to the person who just
 * proved they own that address, and end every way into it that whoever
 * registered it may still hold.
 *
 * Every sign-in that proves an address can reach an existing unverified
 * account: an OAuth provider that vouches for the address
 * (OAuthUserService) and a code mailed to it from Fireberry
 * (FireberryConnectService). Each one claims the account here first, so
 * none of them can hand it to its owner as it stood.
 *
 * Linking it as it stood let anyone take over a future account: register
 * the victim's address with a password (it signs in at once, unverified),
 * wait for the victim to arrive through Google or Fireberry, then keep
 * reading everything they build there through the password, an open JWT, a
 * personal access token or an MCP connection. So the claim:
 * - clears the password, as on any account Google created;
 * - deletes every personal access token;
 * - revokes every MCP connection;
 * - turns 2FA off, so the owner is not asked for someone else's code;
 * - unlinks every OAuth identity (an OAuth caller links its own next);
 * - ends every JWT issued until now, through `tokens_valid_after`
 *   (RevocableJwtGuard);
 * - cancels the pending invites to the workspaces it administers, so none
 *   can still be accepted;
 * - marks the address verified, since the caller just proved it.
 * Once that commits, it emails the owner what was cut off
 * (AccountClaimedEmail).
 * The forms, submissions and workspaces stay; they are the owner's now.
 * So do the members of those workspaces and their connections (payment
 * and invoicing accounts, form integrations, Zapier hooks): a genuine
 * owner who never verified set them up, and removing them would break
 * that owner's work. The warning counts them instead, so a claim that
 * leaves someone else's access behind can be found and cleaned up, and the
 * dashboard asks the owner to review them (`claim_review_pending_at`).
 * Those members need not be the owner's. An unverified account cannot add
 * a member or send an invite (WorkspacePolicy::inviteUser), but an account
 * that verified its own address, added a second account of its holder's,
 * and then changed its address to someone else's is unverified again
 * (ProfileController) with that member still in place. So until the owner
 * has reviewed them, a Fireberry connection is never linked into an
 * existing workspace of theirs (FireberryConnectService::pickWorkspace).
 *
 * The claim reads the account again under its lock and claims it only if it
 * still holds the proven address unverified. An account verified meanwhile
 * has nothing to claim; one whose address changed is not this owner's, and
 * the claim refuses it (AccountClaimConflict).
 */
final class UnverifiedAccountClaim
{
    /**
     * @param string $provenEmail the address the caller just proved
     * @param string $via what proved the address, for the log ("google", "fireberry_code")
     * @param string $viaName how the owner knows it, for the email ("Google", "Fireberry")
     * @param string $logMessage the warning the claim is logged under
     */
    public function claim(User $user, string $provenEmail, string $via, string $viaName, string $logMessage): User
    {
        [$user, $revoked] = DB::transaction(function () use ($user, $provenEmail): array {
            $user = app(UserAuthorizationLock::class)->acquire($user->id);

            if (! hash_equals(strtolower(trim((string) $user->email)), strtolower(trim($provenEmail)))) {
                throw new AccountClaimConflict();
            }

            if ($user->email_verified_at !== null) {
                return [$user, null];
            }

            $connections = McpConnection::query()->where('user_id', $user->id)
                ->whereNull('revoked_at')->pluck('id');
            foreach ($connections as $connection) {
                app(McpRevocationService::class)->connection($connection, 'account_claimed');
            }

            $tokens = $user->tokens()->delete();

            $twoFactor = $user->hasTwoFactorEnabled();
            if ($twoFactor) {
                $user->disableTwoFactorAuth();
            }

            $identities = $user->oauthProviders()->count();
            app(OAuthAuthenticationProvenance::class)->deleteForUserLocked($user);
            $user->unsetRelation('oauthProviders');

            $access = $this->claimWorkspaceAccess($user);

            $user->forceFill([
                'password' => null,
                'email_verified_at' => now(),
                // Whole seconds, matching a JWT's `iat`; see RevocableJwtGuard.
                'tokens_valid_after' => now()->startOfSecond(),
                // The dashboard asks the owner to review what the claim left
                // in place (ClaimReviewNotice), only when something was.
                'claim_review_pending_at' => self::leavesAccessBehind($access) ? now() : null,
            ])->save();

            return [$user, [
                'personal_access_tokens' => $tokens,
                'mcp_connections' => $connections->count(),
                'two_factor_disabled' => $twoFactor,
                'oauth_identities' => $identities,
                ...$access,
            ]];
        });

        if ($revoked === null) {
            return $user;
        }

        // A caller may claim inside its own transaction (Fireberry's
        // entitlement frame): the warning and the email wait for that to
        // commit, so a claim that rolls back reports nothing. With no
        // transaction open they run at once.
        DB::afterCommit(function () use ($user, $via, $viaName, $logMessage, $revoked): void {
            Log::warning($logMessage, [
                'user_id' => $user->id,
                'provider' => $via,
                ...$revoked,
            ]);

            // The email tells the owner what was cut off and where to check
            // who else can still reach the account. Non-fatal: the claim has
            // already committed, so a queue error must not turn the owner's
            // sign-in into a failure.
            try {
                Mail::to($user)->queue(new AccountClaimedEmail($user, $viaName));
            } catch (\Throwable $exception) {
                Log::error('Account-claimed email failed to queue', [
                    'user_id' => $user->id,
                    'provider' => $via,
                    'exception' => $exception::class,
                ]);
            }
        });

        return $user;
    }

    /**
     * Whether the claim kept anything that reaches someone other than the
     * owner: the counts claimWorkspaceAccess() keeps rather than removes.
     *
     * @param array<string, int> $access
     */
    private static function leavesAccessBehind(array $access): bool
    {
        foreach (['workspace_members', 'form_integrations', 'zapier_hooks', 'payment_connections', 'morning_connections', 'cashcow_stores'] as $kept) {
            if (($access[$kept] ?? 0) > 0) {
                return true;
            }
        }

        return false;
    }

    /**
     * Cancel the pending invites to the workspaces a claimed account
     * administers, and count what else in them reaches someone other than its
     * owner. Counts only: the warning carries no address or URL.
     *
     * @return array<string, int>
     */
    private function claimWorkspaceAccess(User $user): array
    {
        $workspaceIds = UserWorkspace::query()->where('user_id', $user->id)
            ->where('role', User::ROLE_ADMIN)->pluck('workspace_id');
        $formIds = Form::query()->whereIn('workspace_id', $workspaceIds)->select('id');

        return [
            'workspace_members' => UserWorkspace::query()->whereIn('workspace_id', $workspaceIds)
                ->where('user_id', '!=', $user->id)->count(),
            'pending_invites' => UserInvite::query()->whereIn('workspace_id', $workspaceIds)
                ->pending()->delete(),
            'form_integrations' => FormIntegration::query()->whereIn('form_id', $formIds)
                ->where('status', FormIntegration::STATUS_ACTIVE)->count(),
            'zapier_hooks' => FormZapierWebhook::query()->whereIn('form_id', $formIds)->count(),
            'payment_connections' => PaymentConnection::query()->whereIn('workspace_id', $workspaceIds)
                ->where('status', '!=', PaymentConnection::STATUS_REVOKED)->count(),
            'morning_connections' => MorningConnection::query()->whereIn('workspace_id', $workspaceIds)
                ->where('status', '!=', MorningConnection::STATUS_REVOKED)->count(),
            'cashcow_stores' => CashCowStore::query()->whereIn('workspace_id', $workspaceIds)
                ->where('status', '!=', CashCowStore::STATUS_DISCONNECTED)->count(),
        ];
    }
}
