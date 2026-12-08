/**
 * The signed-document allowance as the app states it: how much is left, when
 * it resets, how urgent that is, and which plan lifts it next.
 *
 * Pure functions that mirror `App\Service\Plans\SignedAllowance`, so the
 * publish dialog, the share page, the editor, the dashboard cards and the
 * toasts all read one balance the same way. A server `signed_allowance`
 * payload carries its own `state` and `target_plan`, which win. From a
 * workspace record the state is derived here, at the same 80% line the balance
 * emails use (`plans.quota_alert_thresholds` in the API).
 */

import { minimumTierForPlanLimit } from '../plan/limit-gates.js'

export const SIGNED_ALLOWANCE_LOW_PERCENT = 80
export const SIGNED_ALLOWANCE_STATES = Object.freeze(['ok', 'low', 'exhausted'])
export const SELLABLE_PLANS = Object.freeze(['lite', 'basic', 'pro'])

const finite = (value) => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * Whether respondents can be asked to sign this form: a signature field, a
 * signing flow, or the dashboard list's `collects_signatures` flag (the list
 * does not carry the fields themselves).
 */
export function collectsSignedDocuments(form) {
  if (!form || typeof form !== 'object') return false
  if (form.collects_signatures === true || form.signing_flow_enabled === true) return true
  return Array.isArray(form.properties) && form.properties.some(property => property?.type === 'signature')
}

/**
 * The signature-form trial a record or payload states (`trial` or
 * `signed_submissions_trial`): when it ends and Free's monthly allowance
 * after it. Null when no trial supplies the plan.
 */
export function signedAllowanceTrialFrom(value) {
  if (!value || typeof value !== 'object' || !value.ends_at) return null
  return { endsAt: value.ends_at, freeLimit: finite(value.free_limit) }
}

export function signedAllowanceState(used, limit) {
  if (used >= limit) return 'exhausted'
  return used * 100 >= limit * SIGNED_ALLOWANCE_LOW_PERCENT ? 'low' : 'ok'
}

/**
 * Normalize a workspace record (`signed_submissions_*`) or a server
 * `signed_allowance` payload into one shape. Null when there is no meter to
 * state: Unlimited, billing switched off, or a record without the numbers.
 *
 * `targetPlan` is only known from a server payload; it is `undefined` for a
 * workspace record, and `signedAllowanceNextPlan()` works it out instead.
 */
export function signedAllowanceFrom(source) {
  if (!source || typeof source !== 'object') return null
  const fromWorkspace = Object.prototype.hasOwnProperty.call(source, 'signed_submissions_limit')
  const limit = finite(fromWorkspace ? source.signed_submissions_limit : source.limit)
  if (limit === null || limit <= 0) return null

  const used = Math.max(0, finite(fromWorkspace ? source.signed_submissions_used : source.used) ?? 0)
  const state = !fromWorkspace && SIGNED_ALLOWANCE_STATES.includes(source.state)
    ? source.state
    : signedAllowanceState(used, limit)

  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    percent: Math.min(100, Math.floor((used / limit) * 100)),
    state,
    window: (fromWorkspace ? source.signed_submissions_window : source.window) || null,
    resetsAt: (fromWorkspace ? source.signed_submissions_resets_at : source.resets_at) || null,
    trial: signedAllowanceTrialFrom(fromWorkspace ? source.signed_submissions_trial : source.trial),
    targetPlan: fromWorkspace ? undefined : (source.target_plan ?? null),
  }
}

/**
 * The cheapest plan holding one document more than the whole current
 * allowance, so a low balance and an exhausted one point at the same next
 * step. `enterprise` (Unlimited) from Pro; null when nothing lifts it.
 */
export function signedAllowanceNextPlan(allowance, { matrix, currentTier = null, interval = 'monthly' } = {}) {
  if (!allowance) return null
  if (allowance.targetPlan !== undefined) return allowance.targetPlan
  return minimumTierForPlanLimit('signed_submissions_limit', Math.max(allowance.used, allowance.limit) + 1, {
    ...(matrix ? { matrix } : {}),
    currentTier,
    interval: interval || 'monthly',
  })
}

/**
 * A workspace record with a fresh `signed_allowance` payload folded in, for
 * patching cached workspaces after a publish response. Returns the record
 * unchanged when the payload carries no allowance.
 */
export function withSignedAllowance(workspace, payload) {
  if (!workspace || !payload || typeof payload !== 'object') return workspace
  const limit = finite(payload.limit)
  if (limit === null) return workspace
  return {
    ...workspace,
    signed_submissions_limit: limit,
    signed_submissions_used: finite(payload.used) ?? workspace.signed_submissions_used,
    signed_submissions_window: payload.window ?? workspace.signed_submissions_window ?? null,
    signed_submissions_resets_at: payload.resets_at ?? workspace.signed_submissions_resets_at ?? null,
    // A payload that says no trial means the trial is over.
    signed_submissions_trial: Object.prototype.hasOwnProperty.call(payload, 'trial')
      ? (payload.trial ?? null)
      : (workspace.signed_submissions_trial ?? null),
  }
}

/**
 * After a publish response: fold the server's fresh `signed_allowance` into
 * the cached workspace list, so the page the author lands on states it.
 */
export function applySignedAllowanceToCache(queryClient, workspaceId, payload) {
  if (!queryClient || workspaceId == null || !payload) return
  queryClient.setQueryData(['workspaces', 'list'], list => (Array.isArray(list)
    ? list.map(item => (String(item?.id) === String(workspaceId) ? withSignedAllowance(item, payload) : item))
    : list))
}

/**
 * Where an upgrade link opened from an email should go, decided when it is
 * clicked rather than when it was sent: checkout for someone with nothing to
 * change, the in-app plan change for a paying subscriber (checkout refuses a
 * second subscription), a conversation for Unlimited.
 */
export function upgradeDestination(plan, user) {
  if (plan === 'enterprise') return 'contact'
  if (!SELLABLE_PLANS.includes(plan)) return 'pricing'
  return user?.is_subscribed && !user?.active_plan_grant ? 'change' : 'checkout'
}
