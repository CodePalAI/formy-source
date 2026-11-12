import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'

/**
 * The lowest plan family that clears each limit scenario, used as the client
 * fallback when a response arrives without a `target_plan`.
 *
 * Mirrors `api/config/plans.php`. When a limit moves there, it has to move
 * here too, or the upgrade modal will recommend a plan that does not actually
 * lift the block the user just hit.
 */
export const SCENARIO_MIN_FAMILY = Object.freeze({
  remove_branding: 'lite',
  secret_input: 'lite',
  file_upload: 'lite',
  // A company stamp under a signature, sold on `file_upload`.
  signature_stamp: 'lite',
  seo_meta: 'lite',
  redirect_url: 'lite',
  database_fields_update: 'lite',
  email_appearance: 'lite',
  email_recipients: 'lite',
  generated_ids: 'lite',
  ai_generation: 'free',
  active_forms: 'lite',
  active_forms_soft: 'lite',
  signed_submissions: 'lite',
  ai_generations: 'lite',
  messaging_credits: 'lite',
  phone_delivery: 'lite',
  workspace_storage: 'lite',
  file_upload_size: 'lite',
  partial_submissions: 'basic',
  ip_tracking: 'basic',
  editable_submissions: 'basic',
  pro_integration: 'basic',
  analytics: 'basic',
  // Reading your own answers is free; `analytics` above (views, completion,
  // drop-off, traffic) stays paid. See api/config/plans.php for the split.
  response_summary: 'free',
  ai_prompt_chars: 'free',
  bulk_send: 'lite',
  batch_fill: 'lite',
  form_payments: 'lite',
  included_seats: 'basic',
  fields_per_form: 'lite',
  custom_smtp: 'pro',
  custom_code: 'pro',
  custom_css: 'pro',
  team_seats: 'basic',
  workspaces: 'pro',
  custom_domain: 'basic',
  sso: 'enterprise',
  morning_integration: 'basic',
  fireberry_integration: 'basic',
  drive_folder_routing: 'basic',
  repeatable_groups: 'basic',
  protected_questionnaire: 'basic',
  signing_steps: 'pro',
})

const FEATURE_SCENARIOS = Object.freeze({
  pro_integrations: 'pro_integration',
  email_advanced_recipients: 'email_recipients',
  team_invites: 'team_seats',
})

/**
 * The plan feature a capability is sold on, when it has none of its own.
 * Batch fill is sold on bulk send's (Lite and up, withheld by the trial),
 * mirroring PlanPolicy::BATCH_FILL_FEATURE. Payments in forms are sold on the
 * redirect URL's (Lite and up), mirroring PlanPolicy::FORM_PAYMENTS_FEATURE.
 *
 * TODO(post-demo re-seal): when api/config/plans.php gains a dedicated
 * `batch_fill` key, drop it from here (and point the PHP constant at it).
 * A dedicated `form_payments` key rides along with whichever re-seal happens
 * next; nothing schedules one for it, and payments launch on this mapping.
 */
export const PLAN_FEATURE_FOR = Object.freeze({
  batch_fill: 'bulk_send',
  form_payments: 'redirect_url',
})

/** The plan feature that decides `capability`: its own, or the one it is sold on. */
export function planFeatureFor(capability) {
  return PLAN_FEATURE_FOR[capability] ?? capability
}

export function scenarioForPlanFeature(feature) {
  return FEATURE_SCENARIOS[feature] || feature
}

export function formPlanWorkspace(form, workspace, workspaces = []) {
  const workspaceId = form?.workspace_id || form?.workspace?.id
  if (workspace && (!workspaceId || String(workspaceId) === String(workspace.id))) {
    return workspace
  }
  const ownedWorkspace = Array.isArray(workspaces)
    ? workspaces.find(candidate => workspaceId && String(candidate.id) === String(workspaceId))
    : null
  if (ownedWorkspace) return ownedWorkspace
  if (!form?.workspace) return form ? { ...form, id: workspaceId ?? null } : null
  if (form.workspace.features || form.workspace.plan_tier) return form.workspace
  return { ...form, ...form.workspace }
}

export function workspaceHasPlanFeature(workspace, feature) {
  if (!workspace || !feature) return false
  if (feature === 'phone_delivery' && workspace.plan_tier === 'free') return false

  const features = workspace.features
  if (features && Object.prototype.hasOwnProperty.call(features, feature)) {
    return features[feature] === true
  }

  const tierFeatures = FALLBACK_PLAN_MATRIX.tiers[workspace.plan_tier]?.features
  if (tierFeatures && Object.prototype.hasOwnProperty.call(tierFeatures, feature)) {
    return tierFeatures[feature] === true
  }

  // Older resources can omit both the feature map and the tier.
  return workspace.is_pro === true
}

export function workspaceCanUsePlanLimit(workspace, limitKey) {
  if (!workspace || !limitKey || !workspace.limits) return false
  if (!Object.prototype.hasOwnProperty.call(workspace.limits, limitKey)) return false

  const limit = workspace.limits[limitKey]
  return limit === null || Number(limit) > 0
}

/**
 * Whether the workspace's plan includes a feature that a signature-form trial
 * is holding back until someone pays. The server decides, per workspace
 * (`plan_trial_withheld_features`), so a teammate who pays is never told to
 * wait for the trial.
 *
 * A lock like that has to say "after the trial". Naming the cheapest plan with
 * the feature, as every other lock does, told someone visibly on Basic that
 * they needed Lite.
 */
export function workspaceTrialWithholds(workspace, feature) {
  const withheld = workspace?.plan_trial_withheld_features
  return Boolean(feature) && Array.isArray(withheld) && withheld.includes(feature)
}

/**
 * The copy for a lock the trial explains: a title and description for the
 * upgrade modal, specific to the feature where we have words for it.
 */
export function trialWithheldCopy(t, feature) {
  const key = ['bulk_send', 'batch_fill', 'phone_delivery', 'team_invites'].includes(feature) ? feature : 'generic'
  return {
    title: t(`plan_limits.trial_withheld.${key}.title`),
    description: t(`plan_limits.trial_withheld.${key}.description`),
  }
}

export function minimumFamilyForScenario(scenario) {
  const resolvedScenario = scenarioForPlanFeature(scenario)
  if (SCENARIO_MIN_FAMILY[resolvedScenario]) return SCENARIO_MIN_FAMILY[resolvedScenario]

  return FALLBACK_PLAN_MATRIX.tier_order.find(
    tier => FALLBACK_PLAN_MATRIX.tiers[tier].features[scenario] === true,
  ) || 'pro'
}