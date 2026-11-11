<?php

namespace App\Service\OAuth;

use App\Integrations\OAuth\OAuthProviderService as OAuthProviderServiceEnum;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\Auth\NativeOAuthLoginException;
use App\Service\Auth\OAuthIdentityMutex;
use App\Service\Auth\UserAuthorizationLock;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use SensitiveParameter;

class OAuthProviderService
{
    public function __construct(private UserAuthorizationLock $actors, private OAuthIdentityMutex $identities)
    {
    }

    /**
     * A sign-in ($signIn) proves who someone is; it grants Formy no API access.
     * Its token was needed only to read the profile during the callback, and
     * Google sends no refresh token on a repeat sign-in (nor does One Tap,
     * which returns an ID token in place of an access token). The row it lands
     * on may be the one a Sheets or Drive integration runs on, so a sign-in
     * stores credentials only on a row it creates and never replaces the ones
     * an integration connection put there.
     */
    public function createOrUpdateProvider(User $user, OAuthProviderServiceEnum $providerService, #[SensitiveParameter] array $userData, bool $signIn = false): OAuthProvider
    {
        $providerName = $providerService->getDatabaseProvider();
        $subject = $this->identities->subject($userData['provider_user_id'] ?? null);
        $key = $this->identities->key($providerName, $subject);
        try {
            return DB::transaction(function () use ($user, $providerService, $providerName, $subject, $key, $userData, $signIn): OAuthProvider {
                $actor = $this->actors->acquire($user->id);
                $this->identities->lock($key);
                $provider = $this->identities->sole($providerName, $subject);
                if ($provider !== null && (int) $provider->user_id !== $actor->id) {
                    throw new HttpResponseException(response()->json([
                        'message' => __('messages.oauth.provider_account_taken', ['provider' => $providerService->displayName()]),
                        'error' => 'oauth_provider_already_linked',
                    ], 409));
                }
                $provider = $provider === null
                    ? new OAuthProvider(['user_id' => $actor->id, 'provider' => $providerName, 'provider_user_id' => $subject])
                    : OAuthProvider::query()->whereKey($provider->id)->lockForUpdate()->firstOrFail();
                $provider->identity_key = $key;
                $provider->fill([
                    'name' => $userData['name'],
                    'email' => $userData['email'],
                ]);
                $replacesCredentials = ! $signIn || ! $provider->exists;
                if ($replacesCredentials) {
                    $provider->fill([
                        'access_token' => $userData['access_token'],
                        'refresh_token' => $userData['refresh_token'] ?? '',
                        'scopes' => $userData['scopes'] ?? [],
                    ]);
                }
                // GoogleOAuthClient dates the stored access token by updated_at,
                // so a write that kept the token must not make an expired one
                // look an hour fresh.
                $saved = $replacesCredentials
                    ? $provider->save()
                    : OAuthProvider::withoutTimestamps(fn () => $provider->save());
                if (! $saved) {
                    throw new RuntimeException('Native OAuth provider persistence was cancelled.');
                }

                return $provider;
            });
        } catch (UniqueConstraintViolationException $exception) {
            if (! str_contains($exception->getMessage(), 'oauth_provider_identity_key_unique')
                && ! str_contains($exception->getMessage(), 'oauth_providers.identity_key')) {
                throw $exception;
            }
            throw new NativeOAuthLoginException('oauth_identity_ambiguous');
        }
    }
}
