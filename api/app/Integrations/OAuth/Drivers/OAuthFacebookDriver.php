<?php

namespace App\Integrations\OAuth\Drivers;

use App\Integrations\OAuth\Drivers\Contracts\OAuthDriver;
use Laravel\Socialite\Contracts\User;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\FacebookProvider;

/**
 * Facebook (Meta) sign-in.
 *
 * Auth only. There is no Facebook counterpart to Sheets or Drive, so the enum
 * refuses the `integration` and `forms_import` intents outright rather than
 * offering a connection that could never be used for anything.
 */
class OAuthFacebookDriver implements OAuthDriver
{
    private ?string $redirectUrl = null;
    private ?array $scopes = [];
    private ?string $state = null;

    protected FacebookProvider $provider;

    public function __construct()
    {
        $this->provider = Socialite::driver('facebook');
    }

    public function getRedirectUrl(): string
    {
        $parameters = [];

        // Socialite's stateless() mode drops the `state` field from
        // getCodeFields(), but that method ends with
        // `array_merge($fields, $this->parameters)`, so a value passed through
        // with() survives. Same mechanism the Google driver relies on — our
        // state token is the key to the cached OAuth context, so losing it
        // turns every callback into "context expired".
        if ($this->state) {
            $parameters['state'] = $this->state;
        }

        return $this->provider
            // setScopes() rather than scopes(): Socialite's Facebook provider
            // ships a default of ['email'], and scopes() merges into it. Asking
            // for exactly what getScopesForIntent() named keeps the consent
            // dialog a function of our code rather than of Socialite's defaults.
            ->setScopes($this->scopes ?? [])
            // Facebook's consent dialog lets people untick email and still
            // return a successful callback, and it will not ask a second time
            // unless told to. Without this, one accidental decline locks the
            // account out of Facebook sign-in permanently — every later attempt
            // silently comes back with no address and gets rejected by
            // OAuthFlowOrchestrator's missing-email guard.
            ->reRequest()
            ->stateless()
            ->redirectUrl($this->redirectUrl ?? config('services.facebook.redirect'))
            ->with($parameters)
            ->redirect()
            ->getTargetUrl();
    }

    public function getUser(): User
    {
        return $this->provider
            ->stateless()
            ->redirectUrl($this->redirectUrl ?? config('services.facebook.redirect'))
            ->user();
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

    /**
     * `public_profile` carries the name we register the account under;
     * `email` carries the address. Both are the minimum Meta will grant, and
     * both require Advanced Access before anyone outside the app's own testers
     * can complete the flow.
     */
    public function getScopesForIntent(string $intent): array
    {
        return ['public_profile', 'email'];
    }

    /**
     * Facebook publishes no `email_verified` claim — not on the Graph
     * response, not on the Limited Login ID token. What it does instead is
     * omit any address the account has not confirmed, so an address arriving
     * here is already one Meta stands behind. Presence is the assertion.
     *
     * That is an inference, not a claim, and a sign-in this driver vouches
     * for can link to, or claim, the account that already holds the address
     * (OAuthUserService). So the default is not to vouch: a new Facebook
     * account clears our own verification email, and an address that already
     * has an account under another sign-in method is refused with a 409.
     *
     * FACEBOOK_TRUST_EMAIL=true restores the inference, for an operator who
     * accepts it, without a code change.
     */
    public function assertsVerifiedEmail(array $rawUser): bool
    {
        return (bool) config('services.facebook.trust_email', false);
    }
}
