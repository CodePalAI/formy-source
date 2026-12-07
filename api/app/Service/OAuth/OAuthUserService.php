<?php

namespace App\Service\OAuth;

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Service\Auth\AccountClaimConflict;
use App\Service\Auth\EmailVerificationSender;
use App\Service\Auth\ExternalUserFactory;
use App\Service\Auth\RegistrationPolicy;
use App\Service\Auth\UnverifiedAccountClaim;
use App\Service\WorkspaceInviteService;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Log;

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
                return $this->claimUnverifiedAccount($user, (string) $userData['email'], $providerService);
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
     * The provider's proof makes this sign-in the address's owner, so the
     * account is claimed for them (UnverifiedAccountClaim) before the caller
     * links this identity.
     */
    private function claimUnverifiedAccount(User $user, string $provenEmail, OAuthProviderService $providerService): User
    {
        try {
            return app(UnverifiedAccountClaim::class)->claim(
                $user,
                $provenEmail,
                $providerService->value,
                $providerService->displayName(),
                'OAuth sign-in claimed an account whose address was unverified',
            );
        } catch (AccountClaimConflict) {
            throw new HttpResponseException(
                response()->json([
                    'message' => __('messages.oauth.email_taken'),
                    'error' => 'email_already_exists_different_provider',
                ], 409)
            );
        }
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
