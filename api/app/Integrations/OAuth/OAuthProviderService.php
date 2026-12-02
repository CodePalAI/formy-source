<?php

namespace App\Integrations\OAuth;

use App\Integrations\OAuth\Drivers\Contracts\OAuthDriver;
use App\Integrations\OAuth\Drivers\Contracts\WidgetOAuthDriver;
use App\Integrations\OAuth\Drivers\OAuthAppleDriver;
use App\Integrations\OAuth\Drivers\OAuthFacebookDriver;
use App\Integrations\OAuth\Drivers\OAuthGoogleDriver;
use App\Integrations\OAuth\Drivers\OAuthGoogleOneTapDriver;
use App\Integrations\OAuth\Drivers\OAuthStripeDriver;
use App\Integrations\OAuth\Drivers\OAuthTelegramDriver;
use App\Service\OAuth\OAuthFlowOrchestrator;

enum OAuthProviderService: string
{
    case Google = 'google';
    case GoogleOneTap = 'google_one_tap';
    case Facebook = 'facebook';
    case Apple = 'apple';
    case Stripe = 'stripe';
    case Telegram = 'telegram';

    public function getDriver(): OAuthDriver|WidgetOAuthDriver
    {
        $driverClass = $this->driverClass();

        return new $driverClass();
    }

    /**
     * @return class-string<OAuthDriver>
     */
    private function driverClass(): string
    {
        return match ($this) {
            self::Google => OAuthGoogleDriver::class,
            self::GoogleOneTap => OAuthGoogleOneTapDriver::class,
            self::Facebook => OAuthFacebookDriver::class,
            self::Apple => OAuthAppleDriver::class,
            self::Stripe => OAuthStripeDriver::class,
            self::Telegram => OAuthTelegramDriver::class,
        };
    }

    public function supportsIntent(string $intent): bool
    {
        return match ($this) {
            self::Google => in_array($intent, OAuthFlowOrchestrator::INTENTS),
            self::GoogleOneTap => $intent === OAuthFlowOrchestrator::INTENT_AUTH,
            // Sign-in only. Meta has no counterpart to Sheets or Drive, so an
            // `integration` connection would be a record of nothing.
            self::Facebook => $intent === OAuthFlowOrchestrator::INTENT_AUTH,
            // Sign-in only, for the same reason.
            self::Apple => $intent === OAuthFlowOrchestrator::INTENT_AUTH,
            self::Stripe => $intent === OAuthFlowOrchestrator::INTENT_INTEGRATION,
            self::Telegram => $intent === OAuthFlowOrchestrator::INTENT_INTEGRATION,
        };
    }

    /**
     * Whether this provider signs people in through the redirect flow
     * (/oauth/connect then /oauth/{provider}/callback).
     *
     * Widget providers (Google One Tap, Telegram) never do: their browser
     * widget posts a signed credential to /oauth/widget-callback instead, and
     * their drivers have no authorization URL to send anyone to and no code to
     * exchange. Read from the driver class so there is one source of truth,
     * without constructing the driver (constructors build Socialite clients).
     */
    public function usesRedirectFlow(): bool
    {
        return !is_subclass_of($this->driverClass(), WidgetOAuthDriver::class);
    }

    /**
     * Get the normalized provider name for database storage.
     * Both Google and GoogleOneTap should be stored as 'google' since they use the same OAuth provider.
     */
    public function getDatabaseProvider(): string
    {
        return match ($this) {
            self::GoogleOneTap => 'google', // Override to normalize to 'google'
            default => $this->value, // Use enum value by default
        };
    }

    /**
     * The provider's name as a person would write it, for messages we show to
     * users.
     *
     * Previously those messages interpolated `ucfirst($provider->value)`, which
     * renders the One Tap case as "Google_one_tap" — a string no user should
     * ever be shown. Brand names are also not translated, so this deliberately
     * returns a literal rather than a translation key.
     */
    public function displayName(): string
    {
        return match ($this) {
            self::Google, self::GoogleOneTap => 'Google',
            self::Facebook => 'Facebook',
            self::Apple => 'Apple',
            self::Stripe => 'Stripe',
            self::Telegram => 'Telegram',
        };
    }
}
