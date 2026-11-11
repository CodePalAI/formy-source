<?php

namespace App\Service\OAuth;

use App\Exceptions\OAuth\InvalidWidgetDataException;
use App\Integrations\OAuth\OAuthProviderService;
use App\Integrations\OAuth\Drivers\Contracts\WidgetOAuthDriver;
use Illuminate\Http\Request;

/**
 * OAuthUserDataService
 *
 * Extracts and normalizes user data from OAuth providers.
 * Handles:
 * - Redirect-based OAuth flows (authorization code grant)
 * - Widget-based OAuth flows (Google One Tap)
 * - User data validation and normalization
 * - Missing field detection
 *
 * Normalizes data from different OAuth providers into a consistent format
 * for downstream processing by OAuthUserService.
 */
class OAuthUserDataService
{
    /**
     * Extract user data from OAuth redirect callback
     */
    public function extractFromRedirect(OAuthProviderService $providerService): array
    {
        $driver = $providerService->getDriver();
        $socialiteUser = $driver->getUser();

        return $this->normalizeUserData([
            'id' => $socialiteUser->getId(),
            'name' => $socialiteUser->getName() ?? $socialiteUser->getNickname(),
            'email' => $socialiteUser->getEmail(),
            'provider_user_id' => $socialiteUser->getId(),
            // Whether the provider itself vouches for this address. Asked of
            // the driver rather than read off the payload here, because
            // providers disagree about how they say it: Google publishes an
            // `email_verified` claim, Facebook publishes nothing and instead
            // omits unconfirmed addresses entirely. Reading Google's field name
            // in this generic service answered "unverified" for every other
            // provider, which closes the account-takeover guard on providers
            // that are in fact trustworthy. See OAuthDriver::assertsVerifiedEmail.
            'email_verified' => $driver->assertsVerifiedEmail(
                is_array($socialiteUser->user ?? null) ? $socialiteUser->user : []
            ),
            'access_token' => $socialiteUser->token,
            'refresh_token' => $socialiteUser->refreshToken,
            'avatar' => $socialiteUser->getAvatar(),
            'scopes' => $socialiteUser->approvedScopes ?? [],
        ]);
    }

    /**
     * Extract user data from widget (e.g., Google One Tap)
     */
    public function extractFromWidget(OAuthProviderService $providerService, Request $request): array
    {
        $driver = $providerService->getDriver();

        if (!$driver instanceof WidgetOAuthDriver) {
            abort(400, __('messages.oauth.no_widget_auth'));
        }

        try {
            $driver->verifyWidgetData($request->all());
        } catch (InvalidWidgetDataException $e) {
            // The driver-level English message is technical (JWT/signature/etc.) and not
            // suitable for end users; log it for diagnostics and surface a localized
            // fallback instead.
            \Log::warning('OAuth widget verification failed', [
                'provider' => $providerService->value ?? null,
                'reason' => $e->getMessage(),
            ]);
            abort(400, __('messages.oauth.widget_verification_failed'));
        }

        return $this->normalizeUserData(
            $driver->getUserFromWidgetData($request->all())
        );
    }

    /**
     * Normalize and validate user data from any source
     */
    private function normalizeUserData(array $userData): array
    {
        // Ensure required fields exist
        $required = ['name', 'provider_user_id'];
        foreach ($required as $field) {
            if (empty($userData[$field])) {
                abort(400, __('messages.oauth.missing_required_field', ['field' => $field]));
            }
        }

        // Email is optional (e.g., Telegram widget doesn't provide it)
        if (isset($userData['email']) && !empty($userData['email'])) {
            // Normalize email to lowercase
            $userData['email'] = strtolower($userData['email']);
        }

        // Set defaults for optional fields
        $userData['avatar'] = $userData['avatar'] ?? null;
        // Socialite derives approvedScopes from the token response's `scope`
        // key. Facebook's token response has no such key, so Socialite hands
        // back `['']` — a single empty string that would be persisted to
        // oauth_providers.scopes and read back by any scope check as a granted
        // permission named "". Drop the blanks; harmless for providers that do
        // report their scopes.
        $userData['scopes'] = array_values(array_filter(
            $userData['scopes'] ?? [],
            static fn ($scope) => is_string($scope) && $scope !== '',
        ));
        $userData['access_token'] = $userData['access_token'] ?? null;
        $userData['refresh_token'] = $userData['refresh_token'] ?? null;
        // Closed by default: a driver that says nothing about verification is
        // not trusted to link into an existing account.
        $userData['email_verified'] = ($userData['email_verified'] ?? false) === true;

        return $userData;
    }
}
