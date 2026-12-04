<?php

namespace App\Service\AI;

use App\Service\AI\Guest\GuestAiBudget;
use App\Service\AI\Guest\GuestAiSwitch;
use App\Service\Forms\CaptchaConfig;

/**
 * Public contract for the guest AI surface: the converter that turns a PDF or
 * a photo into a form without an account.
 *
 * A deployment flag alone must never publish an anonymous provider endpoint.
 * The product-readiness constant was set true by the go-live commit, once the
 * ownership handoff had shipped and Tomer Gal approved the token-cost numbers
 * and the privacy text. `FORMY_GUEST_AI_ENABLED` is now what opens and closes
 * the converter; the routes answer 404 while it is off.
 *
 * Open, the converter still closes itself without a CAPTCHA it can verify,
 * while it is paused, and once the day's budget is spent - each with its own
 * reason, so the widget can say which.
 */
final class GuestAiAvailability
{
    public const CAPABILITY_HANDOFF_READY = true;

    public static function deploymentEnabled(): bool
    {
        return (bool) config('formy.guest_ai.enabled', false);
    }

    public static function providerConfigured(): bool
    {
        return filled(config('services.openai.api_key'));
    }

    public static function productReady(): bool
    {
        return self::CAPABILITY_HANDOFF_READY || self::assumedReadyInTests();
    }

    /** Every conversion is behind a reCAPTCHA the API can verify and the browser can draw. */
    public static function captchaConfigured(): bool
    {
        return CaptchaConfig::siteKey('recaptcha') !== null;
    }

    public static function isAvailable(): bool
    {
        return self::status()['enabled'];
    }

    /**
     * @return array{enabled: bool, reason: string|null}
     */
    public static function status(): array
    {
        if (! self::deploymentEnabled()) {
            return ['enabled' => false, 'reason' => 'disabled'];
        }

        if (! self::providerConfigured()) {
            return ['enabled' => false, 'reason' => 'provider_unavailable'];
        }

        if (! self::productReady()) {
            return ['enabled' => false, 'reason' => 'capability_handoff_not_ready'];
        }

        if (! self::captchaConfigured()) {
            return ['enabled' => false, 'reason' => 'captcha_unavailable'];
        }

        if (app(GuestAiSwitch::class)->isPaused()) {
            return ['enabled' => false, 'reason' => 'paused'];
        }

        if (app(GuestAiBudget::class)->exhausted()) {
            return ['enabled' => false, 'reason' => 'budget_exhausted'];
        }

        return ['enabled' => true, 'reason' => null];
    }

    /**
     * The routes and jobs behind the gate are tested with it open. Honoured
     * only when the application runs its tests, so no production setting can
     * stand in for the constant above.
     */
    private static function assumedReadyInTests(): bool
    {
        return app()->runningUnitTests() && config('formy.guest_ai.assume_ready_in_tests') === true;
    }
}
