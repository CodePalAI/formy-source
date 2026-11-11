<?php

namespace App\Service\Fireberry;

use App\Models\Partners\PartnerConnection;

/**
 * Whether Formy for Fireberry is on, and for whom.
 *
 * Operational gates only: the deployment switch, the runtime pause
 * ({@see FireberryPause}, the faster stop) and, while the app is private, an
 * allowlist of Fireberry organizations. None of them is an input of the
 * native entitlement fingerprint. Plan entitlement is a separate question
 * ({@see Billing\FireberryEntitlement}): an organization can be allowed here
 * and still be in its pre-trial or locked state.
 */
final class FireberryAvailability
{
    /** Off when the deployment switch is off or Fireberry is paused; the pause is read only when the switch is on. */
    public static function enabled(): bool
    {
        return (bool) config('fireberry.enabled', false) && ! FireberryPause::active();
    }

    public static function orgAllowed(?string $orgId): bool
    {
        if ($orgId === null || ! self::isGuid($orgId)) {
            return false;
        }

        $allowlist = (array) config('fireberry.org_allowlist', []);

        return $allowlist === [] || in_array(PartnerConnection::normalizeOrgId($orgId), $allowlist, true);
    }

    public static function availableForOrg(?string $orgId): bool
    {
        return self::enabled() && self::orgAllowed($orgId);
    }

    /**
     * The origins allowed to call the component API: the configured
     * component origins, plus local dev servers outside production.
     *
     * @return list<string>
     */
    public static function componentOrigins(): array
    {
        $origins = (array) config('fireberry.component_origins', []);

        if (! app()->environment('production')) {
            $origins = array_merge($origins, (array) config('fireberry.dev_origins', []));
        }

        return array_values(array_unique(array_map(
            static fn ($origin) => rtrim(strtolower((string) $origin), '/'),
            $origins,
        )));
    }

    public static function originAllowed(?string $origin): bool
    {
        if (! is_string($origin) || $origin === '') {
            return false;
        }

        return in_array(rtrim(strtolower($origin), '/'), self::componentOrigins(), true);
    }

    /** Fireberry ids are GUIDs; anything else is refused before it reaches a query. */
    public static function isGuid(string $value): bool
    {
        return preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', trim($value)) === 1;
    }
}
