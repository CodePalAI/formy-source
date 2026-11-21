<?php

namespace App\Service\Payments;

use App\Exceptions\PlanLimitException;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;

/**
 * Who may take payments in forms.
 *
 * Evaluated in order, failing closed:
 *
 *  1. `payments.cardcom.enabled` (the kill switch) off: off for everyone.
 *     Verification of money already in flight keeps running regardless; it
 *     never asks this class.
 *  2. The workspace is in `payments.cardcom.workspace_allowlist`: available.
 *     Staff test workspaces and pilots, past the customer switch and the plan.
 *  3. `payments.cardcom.customers_enabled` off: off for this workspace.
 *  4. The plan lacks PlanPolicy::FORM_PAYMENTS_FEATURE: plan required.
 *  5. Otherwise available.
 *
 * The switches are load-bearing, as Morning's are: PlanPolicy resolves every
 * workspace to the top tier wherever pricing is unconfigured (self-hosted and
 * the test suite), so the plan alone would hand payments to everyone there.
 *
 * Plain configuration rather than account feature flags, so every switch here
 * moves without touching the native entitlement seal.
 */
final class PaymentsAvailability
{
    public const PROVIDER = 'cardcom';
    public const LIMIT_CODE = 'form_payments';

    public const STATE_OFF = 'off';
    public const STATE_PLAN_REQUIRED = 'plan_required';
    public const STATE_AVAILABLE = 'available';

    public static function killSwitchOn(): bool
    {
        return (bool) config('payments.cardcom.enabled', false);
    }

    public static function customersEnabled(): bool
    {
        return (bool) config('payments.cardcom.customers_enabled', false);
    }

    /**
     * Open to every customer on a qualifying plan. What the install-wide
     * `payments.cardcom` feature flag reports; in-product UI reads the
     * per-workspace state instead.
     */
    public static function launchedForCustomers(): bool
    {
        return self::killSwitchOn() && self::customersEnabled();
    }

    public static function workspaceAllowlisted(Workspace $workspace): bool
    {
        return in_array(
            (int) $workspace->id,
            array_map('intval', (array) config('payments.cardcom.workspace_allowlist', [])),
            true
        );
    }

    public static function planAllows(Workspace $workspace): bool
    {
        return PlanPolicy::workspaceHasFeature($workspace, PlanPolicy::FORM_PAYMENTS_FEATURE);
    }

    public static function stateFor(Workspace $workspace): string
    {
        if (!self::killSwitchOn()) {
            return self::STATE_OFF;
        }

        if (self::workspaceAllowlisted($workspace)) {
            return self::STATE_AVAILABLE;
        }

        if (!self::customersEnabled()) {
            return self::STATE_OFF;
        }

        return self::planAllows($workspace) ? self::STATE_AVAILABLE : self::STATE_PLAN_REQUIRED;
    }

    public static function isAvailable(Workspace $workspace): bool
    {
        return self::stateFor($workspace) === self::STATE_AVAILABLE;
    }

    public static function requiresPlanUpgrade(Workspace $workspace): bool
    {
        return self::stateFor($workspace) === self::STATE_PLAN_REQUIRED;
    }

    /**
     * For an authenticated management action. "Off" is not an upsell (nothing
     * the customer can buy changes it), so it is a plain 404; a missing plan
     * feature is the structured denial the upgrade prompt understands, named
     * after payments rather than the feature they are sold on.
     */
    public static function assertAvailable(Workspace $workspace): void
    {
        $state = self::stateFor($workspace);

        if ($state === self::STATE_OFF) {
            throw new PaymentsUnavailableException();
        }

        if ($state === self::STATE_PLAN_REQUIRED) {
            throw new PlanLimitException(
                limitCode: self::LIMIT_CODE,
                feature: self::LIMIT_CODE,
                targetPlan: PlanPolicy::minimumTierForFeature(PlanPolicy::FORM_PAYMENTS_FEATURE),
                context: ['provider' => self::PROVIDER],
            );
        }
    }

    /**
     * Cardcom's shared public test terminals are visible to every Cardcom
     * developer, so only Formy staff and the listed user ids may connect one.
     */
    public static function canUseTestTerminal(?User $user): bool
    {
        if ($user === null) {
            return false;
        }

        if ($user->admin || $user->moderator) {
            return true;
        }

        return in_array(
            (int) $user->id,
            array_map('intval', (array) config('payments.cardcom.test_terminal_user_ids', [])),
            true
        );
    }

    public static function isTestTerminal(string|int $terminalNumber): bool
    {
        if (is_string($terminalNumber)) {
            $terminalNumber = trim($terminalNumber);
            if (!ctype_digit($terminalNumber)) {
                return false;
            }
        }

        return in_array(
            (int) $terminalNumber,
            array_map('intval', (array) config('payments.cardcom.test_terminals', [])),
            true
        );
    }
}
