<?php

namespace App\Integrations\OAuth\Drivers;

use App\Integrations\OAuth\Drivers\Contracts\OAuthDriver;
use Laravel\Socialite\Contracts\User;
use Laravel\Socialite\Facades\Socialite;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use SocialiteProviders\Stripe\Provider as StripeProvider;

class OAuthStripeDriver implements OAuthDriver
{
    private ?string $redirectUrl = null;
    private ?array $scopes = [];
    private ?string $state = null;

    protected StripeProvider $provider;

    public function __construct()
    {
        $this->provider = Socialite::driver('stripe');
    }

    public function getRedirectUrl(): string
    {
        // Socialite will happily build a redirect URL around a null client_id,
        // so an unconfigured deployment sends the owner to Stripe only for
        // Stripe to reject it with its own error page. Failing here keeps the
        // explanation on our side of the handoff, where it can name the cause.
        if (!stripe_connect_enabled()) {
            throw new \RuntimeException('Stripe Connect is not configured on this deployment.');
        }

        $user = Auth::user();

        $params = [
            'stripe_user[email]' => $user->email,
            'stripe_user[url]' => config('app.url'),
            'stripe_user[business_name]' => $user->name,
        ];

        // Add state parameter if provided
        if ($this->state) {
            $params['state'] = $this->state;
        }

        Log::info('Initiating Stripe Connect flow', [
            'user_id' => $user->id
        ]);

        return $this->provider
            ->scopes($this->scopes ?? [])
            ->stateless()
            ->redirectUrl($this->redirectUrl ?? config('services.stripe.redirect'))
            ->with($params)
            ->redirect()
            ->getTargetUrl();
    }

    public function getUser(): User
    {
        return $this->provider
            ->stateless()
            ->redirectUrl($this->redirectUrl ?? config('services.stripe.redirect'))
            ->user();
    }

    public function canCreateUser(): bool
    {
        return false;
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
        return match ($intent) {
            default => ['read_write'],
        };
    }

    /**
     * Stripe Connect never runs the auth intent, so this is inert — but it is
     * answered `false` rather than left to chance, because the one thing this
     * flag must never do is silently open the account-linking guard.
     */
    public function assertsVerifiedEmail(array $rawUser): bool
    {
        return false;
    }
}
