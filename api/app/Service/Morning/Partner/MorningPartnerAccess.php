<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Support\Facades\Cache;

/**
 * Who may connect Morning by approval, and to which environment.
 *
 * Layered on top of MorningAvailability (kill switch, allowlist, plan, account
 * flag), which still decides whether Morning exists for a workspace at all:
 *
 * - Sandbox is staff-only. Customers never see it, or the word.
 * - Production needs Formy's production partner code, and then either the
 *   customer switch (`morning.partner.customers_enabled`) or a staff user, so
 *   staff can prove the flow on the live site before customers get it.
 * - Everyone else is in the "help" state: a calm request-help path instead of
 *   a connect button, until the switch flips.
 *
 * Staff means a Formy admin or moderator, or a user id listed in
 * `morning.partner.sandbox_user_ids`. Deliberately not an account feature
 * flag: the flag registry is part of the native entitlement seal.
 */
class MorningPartnerAccess
{
    public const MODE_UNAVAILABLE = 'unavailable';
    public const MODE_ADMIN_REQUIRED = 'admin_required';
    public const MODE_APPROVAL = 'approval';
    public const MODE_HELP = 'help';

    public function __construct(private readonly MorningPartnerClient $client)
    {
    }

    public function isStaff(?User $user): bool
    {
        if ($user === null) {
            return false;
        }

        if ($user->admin || $user->moderator) {
            return true;
        }

        return in_array((int) $user->id, array_map('intval', (array) config('morning.partner.sandbox_user_ids', [])), true);
    }

    public function customersEnabled(): bool
    {
        return (bool) config('morning.partner.customers_enabled', false);
    }

    /**
     * The environments this user may ask Morning to connect, sandbox first for
     * staff so a test never lands on real books by default.
     *
     * @return list<string>
     */
    public function environmentsFor(?User $user): array
    {
        $staff = $this->isStaff($user);
        $environments = [];

        if ($staff && $this->client->isConfigured(MorningConnection::ENVIRONMENT_SANDBOX)) {
            $environments[] = MorningConnection::ENVIRONMENT_SANDBOX;
        }

        if ($this->client->isConfigured(MorningConnection::ENVIRONMENT_PRODUCTION)
            && ($staff || $this->customersEnabled())) {
            $environments[] = MorningConnection::ENVIRONMENT_PRODUCTION;
        }

        if ($this->customersEnabled() && !$this->client->isConfigured(MorningConnection::ENVIRONMENT_PRODUCTION)) {
            $this->reportSwitchWithoutCode();
        }

        return $environments;
    }

    public function allows(?User $user, string $environment): bool
    {
        return in_array($environment, $this->environmentsFor($user), true);
    }

    public function mode(Workspace $workspace, ?User $user): string
    {
        if (!MorningAvailability::isAvailable($workspace)) {
            return self::MODE_UNAVAILABLE;
        }

        if ($user === null || !$workspace->isAdminUser($user)) {
            return self::MODE_ADMIN_REQUIRED;
        }

        return $this->environmentsFor($user) === [] ? self::MODE_HELP : self::MODE_APPROVAL;
    }

    /**
     * The customer switch is on but there is no production code to use: every
     * customer is silently stuck on "ask for help". Report it, at most hourly.
     */
    private function reportSwitchWithoutCode(): void
    {
        if (!Cache::add('morning:partner:switch-without-code', 1, now()->addHour())) {
            return;
        }

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_MISCONFIGURED, [
            'reason' => 'customers_enabled_without_production_code',
        ]);
    }
}
