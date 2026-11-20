<?php

namespace App\Integrations\OAuth\Drivers;

use App\Integrations\OAuth\Apple\AppleProvider;
use App\Integrations\OAuth\Drivers\Contracts\OAuthDriver;
use App\Integrations\OAuth\OAuthProviderService;
use App\Models\OAuthProvider;
use App\Service\OAuth\OAuthContextService;
use Laravel\Socialite\Contracts\User;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;
use LogicException;

/**
 * Sign in with Apple.
 *
 * Auth only, like Facebook: Apple has no counterpart to Sheets or Drive, so the
 * enum refuses the `integration` and `forms_import` intents outright.
 *
 * Apple comes back differently from every other redirect provider. Asking for
 * the name and email scopes obliges `response_mode=form_post`, so the browser
 * returns with a cross-site POST to an API route, carrying the person's name
 * on the first authorization and never again. App\Service\OAuth\AppleFormPostBridge
 * takes that POST, keeps the name in the OAuth context for the state, and
 * redirects to the ordinary front-end callback page, which completes the
 * sign-in through the same `oauth.callback` route as Google and Facebook.
 */
class OAuthAppleDriver implements OAuthDriver
{
    /**
     * Where AppleFormPostBridge keeps the name Apple sends on the first
     * authorization, in the OAuth context of that flow's state.
     */
    public const CONTEXT_NAME_KEY = 'apple_name';

    private ?string $redirectUrl = null;
    private ?array $scopes = [];
    private ?string $state = null;

    protected AppleProvider $provider;

    public function __construct()
    {
        $this->provider = Socialite::driver('apple');
    }

    public function getRedirectUrl(): string
    {
        if ($this->state === null) {
            throw new LogicException('Sign in with Apple derives its nonce from the OAuth state, so it needs one.');
        }

        return $this->provider
            ->setScopes($this->scopes ?? [])
            ->stateless()
            // The stateless provider refuses a callback with no nonce to check
            // the identity token against. See nonce().
            ->setNonce(self::nonce($this->state))
            ->redirectUrl($this->redirectUrl ?? config('services.apple.redirect'))
            // Stateless mode drops `state` from the provider's own fields, but
            // with() parameters are merged in last, so it survives this way,
            // exactly as in the Google and Facebook drivers. Our state token is
            // the key to the cached OAuth context; without it every callback
            // is "context expired".
            ->with(['state' => $this->state])
            ->redirect()
            ->getTargetUrl();
    }

    public function getUser(): User
    {
        $state = request()->input('state');
        if (! is_string($state) || $state === '') {
            throw new InvalidStateException('An Apple callback must carry the state it was issued with.');
        }

        /** @var \Laravel\Socialite\Two\User $user */
        $user = $this->provider
            ->stateless()
            ->setNonce(self::nonce($state))
            ->redirectUrl($this->redirectUrl ?? config('services.apple.redirect'))
            ->user();

        $user->name = $this->name($user, $state);

        return $user;
    }

    /**
     * The nonce Apple writes into the identity token, derived from the state
     * rather than stored beside it. Only this server can compute it, so a
     * token is accepted only together with the state of the authorization
     * request it was issued for, and the state is single-use.
     */
    public static function nonce(string $state): string
    {
        return hash_hmac('sha256', 'formy:apple-oauth-nonce:' . $state, (string) config('app.key'));
    }

    /**
     * Apple sends the name once, on the first authorization, and a person may
     * decline to share it. Every later sign-in arrives without one, so keep
     * the name this Apple identity already has on record, or else fall back
     * the way ExternalUserFactory does for any provider that gives no name:
     * the address. A sign-in never renames an existing account, and a new one
     * can be renamed in settings.
     */
    private function name(User $user, string $state): string
    {
        $captured = app(OAuthContextService::class)->getContext($state)[self::CONTEXT_NAME_KEY] ?? null;
        if (is_string($captured) && $captured !== '') {
            return $captured;
        }

        // Without this the Connections row of a returning person would turn
        // from their name into their address at the first repeat sign-in.
        $known = OAuthProvider::query()
            ->where('provider', OAuthProviderService::Apple->getDatabaseProvider())
            ->where('provider_user_id', (string) $user->getId())
            ->value('name');
        if (is_string($known) && $known !== '') {
            return $known;
        }

        $email = $user->getEmail();
        if (is_string($email) && $email !== '') {
            return $email;
        }

        // No address either. OAuthFlowOrchestrator refuses this sign-in with
        // a message asking for one before anything is written; a non-empty
        // name is only what gets it that far, instead of stopping at
        // OAuthUserDataService's generic "missing field: name".
        return OAuthProviderService::Apple->displayName();
    }

    public function canCreateUser(): bool
    {
        return true;
    }

    public function setRedirectUrl(string $url): self
    {
        $this->redirectUrl = $url;
        return $this;
    }

    public function setScopes(array $scopes): self
    {
        $this->scopes = $scopes;
        return $this;
    }

    public function setState(string $state): self
    {
        $this->state = $state;
        return $this;
    }

    public function getScopesForIntent(string $intent): array
    {
        return ['name', 'email'];
    }

    /**
     * Apple states verification explicitly, as Google does, so read what it
     * said: `email_verified` in the identity token, sent as a boolean or as
     * the string "true". Private relay addresses (@privaterelay.appleid.com)
     * carry it too; Apple delivers to them, so they prove inbox control as
     * well as any other address. Apple at Work & School accounts can report
     * false, and are then treated like any unverified sign-in.
     */
    public function assertsVerifiedEmail(array $rawUser): bool
    {
        return filter_var($rawUser['email_verified'] ?? false, FILTER_VALIDATE_BOOLEAN);
    }
}
