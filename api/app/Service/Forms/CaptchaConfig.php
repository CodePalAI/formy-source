<?php

namespace App\Service\Forms;

use Illuminate\Support\Facades\Log;

/**
 * Single source of truth for captcha provider configuration.
 *
 * A captcha only works when both halves line up: the API needs the secret key
 * to verify a token, and the respondent's browser needs the public site key to
 * render a widget. When they disagree the form silently breaks — either it
 * demands a token nobody can produce, or it stops protecting itself — so both
 * the submission rules and the payload served to the client resolve their
 * answers here.
 */
class CaptchaConfig
{
    public const PROVIDERS = [
        'recaptcha' => 're_captcha',
        'hcaptcha' => 'h_captcha',
    ];

    /**
     * Can the API verify a token from this provider? Without a secret key
     * every verification call returns `success: false`, so enforcing the rule
     * would reject correctly solved captchas as well as bots.
     */
    public static function isVerifiable(string $provider): bool
    {
        return filled(config('services.' . self::service($provider) . '.secret_key'));
    }

    /**
     * Public site key for a provider we can verify, or null.
     */
    public static function siteKey(string $provider): ?string
    {
        if (!self::isVerifiable($provider)) {
            return null;
        }

        $siteKey = config('services.' . self::service($provider) . '.site_key');

        return filled($siteKey) ? $siteKey : null;
    }

    /**
     * Every usable provider keyed by name, for the client to render with.
     * Site keys are public by design.
     */
    public static function siteKeys(): array
    {
        $keys = [];

        foreach (array_keys(self::PROVIDERS) as $provider) {
            if ($siteKey = self::siteKey($provider)) {
                $keys[$provider] = $siteKey;
            }
        }

        return $keys;
    }

    /**
     * A provider we verify but cannot hand a site key for is a dead end: the
     * respondent gets a form that demands a captcha it never renders. Nothing
     * in the request can repair that, so make the misconfiguration loud
     * instead of letting respondents absorb it silently.
     */
    public static function warnIfUnrenderable(string $provider, ?string $formSlug = null): void
    {
        if (!self::isVerifiable($provider) || self::siteKey($provider)) {
            return;
        }

        Log::warning('Captcha is enforced but no site key is configured, so respondents cannot complete it.', [
            'provider' => $provider,
            'form' => $formSlug,
            'missing_env' => $provider === 'recaptcha' ? 'RE_CAPTCHA_SITE_KEY' : 'H_CAPTCHA_SITE_KEY',
        ]);
    }

    private static function service(string $provider): string
    {
        return self::PROVIDERS[$provider] ?? self::PROVIDERS['recaptcha'];
    }
}
