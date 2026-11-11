<?php

namespace App\Integrations\OAuth\Drivers;

use App\Integrations\OAuth\Drivers\Contracts\OAuthDriver;
use App\Integrations\OAuth\Drivers\Contracts\SupportsEmailRestrictions as SupportsEmailRestrictionsContract;
use App\Integrations\OAuth\Drivers\Traits\HasEmailRestrictions;
use App\Service\OAuth\OAuthFlowOrchestrator;
use Laravel\Socialite\Contracts\User;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\GoogleProvider;

class OAuthGoogleDriver implements OAuthDriver, SupportsEmailRestrictionsContract
{
    use HasEmailRestrictions;

    private ?string $redirectUrl = null;
    private ?array $scopes = [];
    private ?string $state = null;

    protected GoogleProvider $provider;

    public function __construct()
    {
        $this->provider = Socialite::driver('google');
    }

    public function getRedirectUrl(): string
    {
        $parameters = $this->requestsApiAccess()
            // Sheets, Drive and Forms import call Google after the user has
            // left, which takes a refresh token, and Google issues one only on
            // a consent screen it has just shown.
            ? ['access_type' => 'offline', 'prompt' => 'consent select_account']
            // Signing in needs Google for nothing past the callback. Forcing
            // the consent screen here made every sign-in a fresh grant, and
            // Google answers each grant with a "You shared some Google Account
            // data with formy.co.il" email. Google still shows consent itself
            // the first time, or whenever the scopes asked for are new.
            : ['prompt' => 'select_account'];

        // Add state parameter if provided
        if ($this->state) {
            $parameters['state'] = $this->state;
        }

        // Merge email restriction parameters from trait
        $parameters = array_merge($parameters, $this->getEmailRestrictionParameters());

        return $this->provider
            ->scopes($this->scopes ?? [])
            ->stateless()
            ->redirectUrl($this->redirectUrl ?? config('services.google.redirect'))
            ->with($parameters)
            ->redirect()
            ->getTargetUrl();
    }

    public function getUser(): User
    {
        return $this->provider
            ->stateless()
            ->redirectUrl($this->redirectUrl ?? config('services.google.redirect'))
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
     * Whether this request asks for more than a sign-in does: a Google API
     * Formy will call on the user's behalf, not just who they are.
     */
    private function requestsApiAccess(): bool
    {
        return array_diff($this->scopes ?? [], $this->getScopesForIntent(OAuthFlowOrchestrator::INTENT_AUTH)) !== [];
    }

    public function getScopesForIntent(string $intent): array
    {
        return match ($intent) {
            'auth' => ['openid', 'profile', 'email'],
            'integration' => ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/drive.file'],
            'forms_import' => ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/forms.body.readonly'],
            default => ['openid', 'profile', 'email'],
        };
    }

    /**
     * Google states verification explicitly, so read what it said and nothing
     * more: a missing claim means "not asserted", not "assume yes".
     */
    public function assertsVerifiedEmail(array $rawUser): bool
    {
        return filter_var($rawUser['email_verified'] ?? false, FILTER_VALIDATE_BOOLEAN);
    }
}
