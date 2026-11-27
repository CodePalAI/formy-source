<?php

namespace App\Service\Forms;

use App\Models\Workspace;

/**
 * What a form's analytics setting may load on the public form page.
 *
 * Each provider's id has a fixed, documented shape, checked when the setting
 * changes and again before anything loads. A Google Tag Manager container
 * runs whatever its owner puts in it, outside Formy, so it is treated like the
 * form's custom code: it loads only where custom code may run. That holds for
 * any container id, whichever provider it was saved under.
 *
 * Google Analytics also takes the other ids gtag.js loads: a Google tag
 * (GT-) and a Google Ads tag (AW-). Ids are compared trimmed and upper-cased.
 */
final class FormAnalyticsPolicy
{
    public const PROVIDERS = ['meta_pixel', 'google_analytics', 'gtm'];

    public const OWNER_SCRIPT_PROVIDERS = ['gtm'];

    private const TRACKING_ID_PATTERNS = [
        'meta_pixel' => '/^[0-9]{10,20}$/',
        'google_analytics' => '/^(?:G|GT|AW)-[A-Z0-9]{4,20}$/',
        'gtm' => '/^GTM-[A-Z0-9]{4,12}$/',
    ];

    public static function normalizeTrackingId(?string $provider, mixed $trackingId): mixed
    {
        if (!is_string($trackingId)) {
            return $trackingId;
        }
        $trackingId = trim($trackingId);
        if ($trackingId === '') {
            return null;
        }

        return in_array($provider, ['google_analytics', 'gtm'], true)
            ? strtoupper($trackingId)
            : $trackingId;
    }

    public static function trackingIdIsValid(?string $provider, mixed $trackingId): bool
    {
        $pattern = self::TRACKING_ID_PATTERNS[$provider] ?? null;

        return $pattern !== null && is_string($trackingId) && preg_match($pattern, $trackingId) === 1;
    }

    /**
     * The provider an id actually loads: a container id saved under Google
     * Analytics loads that container, so it is judged as Tag Manager.
     */
    public static function canonicalProvider(?string $provider, mixed $trackingId): ?string
    {
        if ($provider === 'google_analytics' && self::trackingIdIsValid('gtm', $trackingId)) {
            return 'gtm';
        }

        return $provider;
    }

    /**
     * The same gate as the form's custom code (FormCustomDomainPolicy).
     */
    public static function ownerScriptsAllowed(?string $customDomain, ?Workspace $workspace): bool
    {
        return FormCustomDomainPolicy::allowsCustomCode($customDomain, $workspace);
    }

    public static function providerAllowed(?string $provider, ?string $customDomain, ?Workspace $workspace): bool
    {
        if (!in_array($provider, self::PROVIDERS, true)) {
            return false;
        }

        return !in_array($provider, self::OWNER_SCRIPT_PROVIDERS, true)
            || self::ownerScriptsAllowed($customDomain, $workspace);
    }
}
