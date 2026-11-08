<?php

namespace App\Service\OAuth;

use App\Integrations\OAuth\OAuthProviderService;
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
use App\Service\Auth\EmailVerificationSender;
use App\Service\Auth\ExternalUserFactory;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\Auth\RegistrationPolicy;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\WorkspaceInviteService;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * OAuthUserService
 *
 * Handles OAuth user creation and lookup.
 * Responsibilities:
 * - Finding existing users by email and OAuth provider
 * - Creating new user accounts from OAuth data
 * - Assigning users to workspaces (default or invited)
 * - Retrieving and storing UTM tracking data
 * - Preventing duplicate account creation and account takeover
 *
 * Retrieves UTM data from OAuthContextService for consistent tracking
 * across both redirect-based and widget-based OAuth flows.
 */
class OAuthUserService
{
    public function __construct(
        private OAuthContextService $contextService,
        private ExternalUserFactory $userFactory,
    ) {
    }

    /**
     * Find existing user or create new one from OAuth data
     *
     * @param array $userData OAuth user data (name, email, provider_user_id, etc.)
     * @param OAuthProviderService $providerService The OAuth provider (Google, GitHub, etc.)
     * @param string|null $inviteToken Workspace invitation token if applicable
     * @return User Created or existing user with new_user flag if newly created
     * @throws HttpResponseException If email already exists under different provider
     */
    public function findOrCreateUser(array $userData, OAuthProviderService $providerService, ?string $inviteToken = null): User
    {
        $email = strtolower($userData['email']);
        $user = User::whereEmail($email)->first();

        if ($user) {
            return $this->resolveExistingUser($user, $userData, $providerService);
        }

        // No existing user - create new account, if this deployment accepts one.
        // Shared with the email/password path so the two cannot disagree; the
        // hosted deployment runs self-hosted=true *with* public registration
        // opted in, and reading only the former is what made every new-user
        // Google sign-up fail with a 422 in production.
        if (! app(RegistrationPolicy::class)->allowsNewAccount(! empty($inviteToken))) {
            abort(422, __('messages.oauth.registration_not_allowed'));
        }

        // Retrieve UTM data from context service (works for both redirect and widget flows)
        // For redirect flows: gets from state token
        // For widget flows: gets from session context
        $utmData = $this->contextService->getUtmData() ?? $this->contextService->getWidgetContext()['utm_data'] ?? null;
        // First-touch acquisition payload (channel / landing page attribution).
        $acquisition = $this->contextService->getAcquisition() ?? $this->contextService->getWidgetContext()['acquisition'] ?? null;
        // The marketing CTA ref, classified when the flow started. The widget
        // route reads only its own context so a stray redirect `state` in the
        // same request cannot lend it another flow's ref. A context stored
        // before capture shipped has none and is recorded as not sent.
        $signupRef = request()->routeIs('oauth.widget.callback')
            ? $this->contextService->getWidgetContext()['signup_ref'] ?? null
            : $this->contextService->getSignupRef() ?? $this->contextService->getWidgetContext()['signup_ref'] ?? null;

        try {
            // One transaction around account + workspace. Previously the user
            // row was inserted first and the invite token was only validated
            // afterwards by getWorkspaceAndRole(), so an invalid or expired
            // token left a committed account behind with no workspace at all.
            // That account cannot be re-registered (the address is taken) and
            // cannot be used (every workspace-scoped screen needs a workspace),
            // so it takes an operator to clear. Either both land or neither does.
            $user = app(WorkspaceInviteService::class)->registration(
                ['email' => $email, 'invite_token' => $inviteToken],
                function () use ($userData, $email, $providerService, $inviteToken, $utmData, $acquisition, $signupRef) {
                $user = $this->userFactory->createExternalUser(
                    name: $userData['name'],
                    email: $email,
                    provider: $providerService->value,
                    providerUserId: $userData['provider_user_id'] ?? null,
                    utmData: $utmData,
                    acquisition: $acquisition,
                    signupRef: is_array($signupRef) ? $signupRef : null,
                    // Only claim the address is verified when the provider
                    // actually said so. Marking every OAuth account verified on
                    // arrival hands a pre-verified Formy account to anyone whose
                    // provider let them assert an address they do not own - the
                    // same takeover the existing-user branch above is careful to
                    // refuse. An unverified arrival still gets an account; it
                    // just has to clear our own verification email before it can
                    // publish, exactly like a password sign-up does.
                    emailVerified: $this->providerVerifiedEmail($userData),
                );

                [$workspace, $role] = app(WorkspaceInviteService::class)->getWorkspaceAndRole([
                    'email' => $email,
                    'invite_token' => $inviteToken,
                ]);

                $user->workspaces()->sync([
                    $workspace->id => [
                        'role' => $role,
                    ],
                ], false);

                return $user;
                },
            );
        } catch (UniqueConstraintViolationException $exception) {
            // Two callbacks for the same brand-new address can race between the
            // lookup at the top of this method and the insert here - a double
            // click on the Google button is enough, since each popup completes
            // its own callback. The row the winner created is the account this
            // person wanted, so adopt it rather than 500-ing the loser. It is
            // returned without `new_user`, so the winning request owns the
            // welcome/onboarding path and it does not run twice.
            $existing = User::whereEmail($email)->first();

            if (! $existing) {
                throw $exception;
            }

            // Re-run the linking guard rather than trusting the row we lost to:
            // adopting it unconditionally would be the one path into an account
            // that never checks whether this provider is allowed to claim it.
            return $this->resolveExistingUser($existing, $userData, $providerService);
        }

        $user->new_user = true;

        // An account we could not mark verified (the provider declined to vouch
        // for the address) still needs a way to become verified, or it can never
        // publish a form. Mirror RegisterController::registered() and send the
        // link now, non-fatally: the row is already committed and the JWT is
        // minted by the caller, so letting a transport error bubble would strand
        // an account that exists, cannot be re-registered, and was never
        // verified. /welcome carries a resend button as the backstop.
        if (! $user->hasVerifiedEmail()) {
            try {
                $user->sendEmailVerificationNotification(EmailVerificationSender::SOURCE_REGISTRATION);
            } catch (\Throwable $exception) {
                Log::error('Verification email failed to send on OAuth registration', [
                    'user_id' => $user->id,
                    'provider' => $providerService->value,
                    'exception' => $exception::class,
                    'message' => $exception->getMessage(),
                ]);
            }
        }

        return $user;
    }

    /**
     * Decide whether an already-existing account may be signed into through
     * this provider.
     *
     * Formy: upstream rejected every such attempt with a 409 to block account
     * takeover, which also permanently locked every password-registered user
     * out of the "sign in with Google" button they are shown on the login page,
     * with no way to recover from the UI.
     *
     * The takeover risk is specifically a provider that lets someone claim an
     * address they do not control. So link only when the provider itself
     * asserts the address is verified (Google sets `email_verified` on the ID
     * token / userinfo response); that is the same proof our own verification
     * email buys. The caller
     * (OAuthFlowOrchestrator::handleAuthenticationFlow) persists the link
     * immediately afterwards via createOrUpdateProvider().
     *
     * An account whose address was never verified is not linked as it
     * stands: anyone can register an address they do not own with a password
     * and wait for its owner to arrive through Google. The provider's proof
     * makes this sign-in the address's owner, so it claims the account
     * instead (claimUnverifiedAccount).
     */
    private function resolveExistingUser(
        User $user,
        array $userData,
        OAuthProviderService $providerService
    ): User {
        $hasOAuthProvider = $user->oauthProviders()
            ->where('provider', $providerService->getDatabaseProvider())
            ->where('provider_user_id', $userData['provider_user_id'])
            ->exists();

        if ($hasOAuthProvider) {
            // This exact provider identity is already linked - allow.
            return $user;
        }

        if ($this->providerVerifiedEmail($userData)) {
            if ($user->email_verified_at === null) {
                return $this->claimUnverifiedAccount($user, $providerService);
            }

            return $user;
        }

        // Provider does not vouch for the address - refuse to link.
        throw new HttpResponseException(
            response()->json([
                'message' => __('messages.oauth.email_taken'),
                'error' => 'email_already_exists_different_provider'
            ], 409)
        );
    }

    /**
     * Hand an account whose address was never verified to the person who just
     * proved they own that address, and end every way into it that whoever
     * registered it may still hold.
     *
     * Linking it as it stood let anyone take over a future account: register
     * the victim's address with a password (it signs in at once, unverified),
     * wait for the victim to choose "Continue with Google", then keep reading
     * everything they build there through the password, an open JWT, a
     * personal access token or an MCP connection. So the claim:
     * - clears the password, as on any account Google created;
     * - deletes every personal access token;
     * - revokes every MCP connection;
     * - turns 2FA off, so the owner is not asked for someone else's code;
     * - unlinks every other OAuth identity (the caller links this one next);
     * - ends every JWT issued until now, through `tokens_valid_after`
     *   (RevocableJwtGuard);
     * - cancels the pending invites to the workspaces it administers, so none
     *   can still be accepted.
     * Afterwards it emails the owner what was cut off (AccountClaimedEmail).
     * The forms, submissions and workspaces stay; they are the owner's now.
     * So do the members of those workspaces and their connections (payment
     * and invoicing accounts, form integrations, Zapier hooks): a genuine
     * owner who never verified set them up, and removing them would break
     * that owner's work. The warning counts them instead, so a claim that
     * leaves someone else's access behind can be found and cleaned up, and the
     * dashboard asks the owner to review them (`claim_review_pending_at`). Since
     * an unverified account cannot add a member or send an invite
     * (WorkspacePolicy::inviteUser), the members can only predate that rule.
     */
    private function claimUnverifiedAccount(User $user, OAuthProviderService $providerService): User
    {
        $revoked = DB::transaction(function () use ($user): array {
            app(UserAuthorizationLock::class)->acquire($user->id);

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

            return [
                'personal_access_tokens' => $tokens,
                'mcp_connections' => $connections->count(),
                'two_factor_disabled' => $twoFactor,
                'oauth_identities' => $identities,
                ...$access,
            ];
        });

        Log::warning('OAuth sign-in claimed an account whose address was unverified', [
            'user_id' => $user->id,
            'provider' => $providerService->value,
            ...$revoked,
        ]);

        // Queued after the commit: the email tells the owner what was cut off
        // and where to check who else can still reach the account. Non-fatal,
        // like the verification email above: the claim has already committed,
        // so a queue error must not turn the owner's sign-in into a failure.
        try {
            Mail::to($user)->queue(new AccountClaimedEmail($user, $providerService->displayName()));
        } catch (\Throwable $exception) {
            Log::error('Account-claimed email failed to queue', [
                'user_id' => $user->id,
                'provider' => $providerService->value,
                'exception' => $exception::class,
                'message' => $exception->getMessage(),
            ]);
        }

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

    /**
     * Whether the OAuth provider itself vouches for the address it just handed
     * us. Only a positive assertion counts: a driver that omits the claim is
     * treated as unverified so the account-takeover guard stays closed.
     */
    private function providerVerifiedEmail(array $userData): bool
    {
        return ($userData['email_verified'] ?? false) === true;
    }
}
