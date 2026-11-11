/**
 * How an integration's registry entry becomes a UI gate.
 *
 * Historically the three gate sites tested `integration.is_pro` — a key that
 * exists in neither registry — so `undefined === true` was always false and
 * Slack, Discord and Telegram were effectively ungated in the UI, relying
 * entirely on the server 403. The registry describes entitlement with
 * `required_feature` (and `required_tier` for copy), so the gate reads that.
 *
 * The server remains authoritative. This only decides what to show.
 */

/** Which upgrade copy to use for a given required feature. */
const SCENARIO_BY_FEATURE = Object.freeze({
  pro_integrations: 'pro_integration',
  morning_integration: 'morning_integration',
})

export function integrationRequiredFeature(integration) {
  return integration?.required_feature || null
}

export function integrationUpgradeScenario(integration) {
  const feature = integrationRequiredFeature(integration)
  if (!feature) return null
  return SCENARIO_BY_FEATURE[feature] || feature
}

/**
 * Whether the plan blocks this integration.
 *
 * An integration with no `required_feature` is available on every plan, so it
 * must never be gated — which is why the feature check is guarded rather than
 * delegated to `workspaceHasPlanFeature(workspace, undefined)`, which returns
 * false and would lock free integrations for everyone.
 */
export function integrationRequiresUpgrade(integration, hasFeature) {
  const feature = integrationRequiredFeature(integration)
  if (!feature) return false
  return hasFeature !== true
}

/**
 * Unlimited is sold as a custom-priced plan, so its gate is a sales
 * conversation rather than a self-serve checkout. The copy has to differ.
 */
export function integrationNeedsSalesContact(integration) {
  return integration?.required_tier === 'enterprise'
}

/**
 * Should this integration appear at all?
 *
 * Distinct from `integrationRequiresUpgrade`, which decides whether a *visible*
 * card is clickable. This one answers the earlier question: some integrations
 * are switched off for the whole deployment, and those are hidden outright
 * rather than shown as upsell.
 *
 * The exception is an account feature flag. When support grants a customer a
 * capability the deployment has switched off, the server opens every gate for
 * them — but the deployment flag payload the client reads is global and still
 * says off, so without this the customer passes every check and never sees the
 * card to configure.
 *
 * `overridden_features` carries only what an override granted, which is why
 * this cannot be collapsed into reading `workspace.features`: on a
 * kill-switched install a legitimately entitled workspace still has the
 * feature in its plan, and showing it the card would reopen the switch for
 * everyone it was meant to close.
 *
 * @param {object|null} integration  Registry entry.
 * @param {boolean} deploymentEnabled  The install-wide flag for this integration.
 * @param {object|null} workspace  The current workspace resource.
 */
export function integrationIsVisible(integration, deploymentEnabled, workspace) {
  const feature = integrationRequiredFeature(integration)
  if (feature === 'morning_integration' && workspace?.is_admin === true
    && (workspace.morning_plan_required === true || workspace.morning_available === true)) return true
  if (deploymentEnabled) return true

  if (!feature) return false

  const overrides = workspace?.overridden_features
  return Array.isArray(overrides) && overrides.includes(feature)
}
