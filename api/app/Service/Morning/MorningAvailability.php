<?php

namespace App\Service\Morning;

use App\Exceptions\PlanLimitException;
use App\Models\Workspace;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\PlanPolicy;

/**
 * Availability gate for the Morning (חשבונית ירוקה) integration.
 *
 * Morning writes irreversible fiscal documents, so availability is the
 * conjunction of three independent signals and every one of them fails
 * closed:
 *
 *  1. `morning.enabled` — the deployment kill switch, off by default.
 *  2. `morning.workspace_allowlist` — optional pilot allowlist.
 *  3. the `morning_integration` plan feature — Basic (בייסיק) and up.
 *
 * The config gate is load-bearing rather than decorative. PlanPolicy resolves
 * every workspace to `enterprise` whenever `pricing_enabled()` is false (see
 * PlanPolicy::resolveWorkspaceTier), which covers self-hosted installs without
 * Paddle credentials and the whole test suite. Gating on the plan feature
 * alone would therefore hand an irreversible document writer to installs that
 * never bought it.
 *
 * There is one deliberate way past all three: the `morning_integration`
 * account feature flag, granted per customer from the admin panel. It exists
 * because selling Morning to a single customer should not require a redeploy
 * and should not require putting the whole install on the top tier — and the
 * three signals above, being install-wide, cannot express "this account".
 *
 * The flag is not a hole in the design. It is bounded by its own master switch
 * (`feature-flags.enabled`), so the runbook still has a single lever that
 * withdraws every grant at once; and it is per-account rather than global, so
 * turning it on for a pilot customer cannot expose the integration to anyone
 * else. When neither `morning.enabled` nor any flag is set, every path here
 * behaves exactly as it did before the flag existed.
 */
class MorningAvailability
{
    public const FEATURE = 'morning_integration';
    public const INTEGRATION_ID = 'morning';

    /**
     * The config key the account feature flag registry names as this
     * integration's deployment switch. Kept as a constant so the two places
     * that have to agree on it cannot drift apart silently.
     */
    public const DEPLOYMENT_FLAG = 'morning.enabled';

    /**
     * Deployment-level switch. False means the integration does not exist on
     * this install: FormIntegration::getAllIntegrations() drops it from the
     * registry, so it is not configurable, not resolvable and not runnable.
     *
     * This is the raw config value and deliberately knows nothing about
     * account overrides. Almost nothing should call it directly — a caller
     * asking "may this workspace act?" wants `isAvailable()`, and a caller
     * asking "is this worth looking at at all?" wants
     * `deploymentEnabledForAnyone()`. Using this as a standalone gate is how a
     * granted customer gets silently skipped.
     */
    public static function deploymentEnabled(): bool
    {
        return (bool) config(self::DEPLOYMENT_FLAG, false);
    }

    /**
     * Is Morning reachable by *anyone* on this install?
     *
     * The install-wide precondition, for hot paths that want to bail out
     * before doing per-workspace work. It is deliberately permissive: an
     * account override makes it true even with the kill switch off, because
     * the per-workspace gates downstream are the things that decide who may
     * actually act, and a path that stops here never reaches them.
     *
     * Costs no query on an install where nobody holds the flag, which is every
     * install until support grants the first one.
     */
    public static function deploymentEnabledForAnyone(): bool
    {
        return self::deploymentEnabled()
            || FeatureFlags::deploymentFlagOverridden(self::DEPLOYMENT_FLAG);
    }

    /**
     * Does Morning exist for *this* workspace at the deployment level?
     *
     * The per-workspace form of `deploymentEnabled()`, and the correct gate
     * for "should this workspace's Morning work be recorded at all". It stops
     * short of `isAvailable()` on purpose: the allowlist and the plan produce
     * a *paused* record that an admin can review and reprocess after
     * upgrading, whereas a workspace on an install where the integration is
     * switched off should leave no trace, exactly as it did before any flag
     * existed.
     */
    public static function deploymentAllows(Workspace $workspace): bool
    {
        return self::deploymentEnabled() || self::flagOverrides($workspace);
    }

    /**
     * Pilot allowlist. An empty list means "no allowlist restriction"; a
     * populated list restricts the integration to those workspace ids.
     */
    public static function workspaceAllowlisted(Workspace $workspace): bool
    {
        $allowlist = (array) config('morning.workspace_allowlist', []);
        if ($allowlist === []) {
            return true;
        }

        return in_array((int) $workspace->id, array_map('intval', $allowlist), true);
    }

    /**
     * Plan entitlement only. Kept separate from availability so callers can
     * distinguish "your plan does not include this" (an upgrade prompt) from
     * "this install does not offer it" (not an upsell).
     *
     * Note this already returns true for a flagged workspace: PlanPolicy folds
     * account overrides into the same answer, which is what keeps a granted
     * customer from being shown an upgrade prompt for something they were just
     * given.
     */
    public static function planAllows(Workspace $workspace): bool
    {
        return PlanPolicy::workspaceHasFeature($workspace, self::FEATURE);
    }

    /**
     * Has this workspace been granted Morning by an account feature flag?
     *
     * The one signal that reaches past the deployment switch and the pilot
     * allowlist, both of which are install-wide and so cannot describe a
     * single customer.
     *
     * Asked by *plan feature* rather than by flag key. `self::FEATURE` is a
     * `config/plans.php` key — it is what `planAllows()` passes to PlanPolicy —
     * and the registry entry that grants it is free to be called anything.
     * Looking it up as a flag key happens to work only because the two strings
     * are currently equal; renaming the registry entry while keeping its
     * `plan_feature` would silently close the kill-switch bypass, and the
     * symptom would be a granted customer quietly not being invoiced.
     */
    public static function flagOverrides(Workspace $workspace): bool
    {
        return FeatureFlags::workspaceGrantsPlanFeature($workspace, self::FEATURE);
    }

    /**
     * The full gate. Every Morning write path must pass this immediately
     * before touching the provider, not merely at configuration time — a
     * workspace can lose entitlement between saving an integration and a
     * submission arriving.
     */
    public static function isAvailable(Workspace $workspace): bool
    {
        if (self::flagOverrides($workspace)) {
            return true;
        }

        return self::deploymentEnabled()
            && self::workspaceAllowlisted($workspace)
            && self::planAllows($workspace);
    }

    public static function requiresPlanUpgrade(Workspace $workspace): bool
    {
        return self::deploymentEnabled()
            && self::workspaceAllowlisted($workspace)
            && !self::planAllows($workspace);
    }

    /**
     * Assert availability for an authenticated management action.
     *
     * A missing plan feature raises the structured plan-limit denial the
     * frontend upgrade composable understands. A disabled deployment or a
     * workspace outside the pilot allowlist is deliberately *not* an upsell:
     * there is nothing the customer can buy to change it, so it renders as a
     * plain unavailability instead of an upgrade prompt.
     */
    public static function assertAvailable(Workspace $workspace): void
    {
        if (self::flagOverrides($workspace)) {
            return;
        }

        if (!self::deploymentEnabled() || !self::workspaceAllowlisted($workspace)) {
            throw new MorningUnavailableException();
        }

        if (!self::planAllows($workspace)) {
            throw new PlanLimitException(
                limitCode: 'morning_integration',
                feature: self::FEATURE,
                targetPlan: PlanPolicy::minimumTierForFeature(self::FEATURE),
                context: ['integration_id' => self::INTEGRATION_ID],
            );
        }
    }
}
