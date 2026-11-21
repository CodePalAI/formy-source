<?php

namespace App\Service\Zapier;

use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

/**
 * Who may use Formy's Zapier app on this install.
 *
 * `ZAPIER_ENABLED` is the public switch. Besides opening the integration to
 * everyone, it shows the Zapier card in the editor and drops "there is no
 * Formy app on Zapier" from every page that says so, so it stays off until
 * Zapier lists the app. Until then the app is private on Zapier's side, and
 * the Formy accounts testing it - Tomer's own, colleagues building the live
 * test Zaps, and Zapier's review account - are named in
 * `services.zapier.pilot_emails`.
 *
 * The answer is per workspace, because a subscription and its deliveries
 * belong to the workspace that owns the form. A workspace qualifies when one
 * of its admin owners signs in with a listed, verified email: a listed member
 * without the admin role cannot open the integration for somebody else's
 * workspace, which is the same rule account feature flags follow.
 *
 * Enforced where an account acts - subscribing, reading the sample, wiring the
 * integration from the editor's API - and again at delivery, because an
 * account can leave the list after its Zap was switched on.
 */
final class ZapierAvailability
{
    public const INTEGRATION_ID = 'zapier';

    public static function enabled(): bool
    {
        return (bool) config('services.zapier.enabled', false);
    }

    /**
     * @return list<string>
     */
    public static function pilotEmails(): array
    {
        return array_values(array_filter(
            array_map(
                static fn ($email): string => strtolower(trim((string) $email)),
                (array) config('services.zapier.pilot_emails', [])
            ),
            'strlen'
        ));
    }

    /**
     * Is the integration reachable by anyone on this install?
     *
     * The install-wide question the integration registry asks; the
     * per-workspace answer is `allows()`.
     */
    public static function enabledForAnyone(): bool
    {
        return self::enabled() || self::pilotEmails() !== [];
    }

    public static function allows(?Workspace $workspace): bool
    {
        if (self::enabled()) {
            return true;
        }

        $emails = self::pilotEmails();
        if ($workspace === null || $emails === []) {
            return false;
        }

        return $workspace->owners()
            ->whereIn(DB::raw('lower(users.email)'), $emails)
            // An address counts once its owner proved it. A profile can switch
            // to any address nobody has registered yet - Zapier's review
            // account is listed before Zapier signs up - and resets the
            // verification, so an unverified match proves nothing.
            ->whereNotNull('users.email_verified_at')
            ->exists();
    }

    public static function assertAvailable(?Workspace $workspace): void
    {
        if (!self::allows($workspace)) {
            throw new ZapierUnavailableException();
        }
    }
}
