/**
 * usePlanLimitUpgrade
 * -------------------
 * Centralizes recognition of backend plan-limit responses (both error and
 * success-with-warning shapes) and surfaces a tailored, conversion-focused
 * upgrade prompt via the shared SubscriptionModal.
 *
 * SSR-safe: only the recognition helpers are pure and safe to call anywhere;
 * `openPlanLimitUpgrade` and `handlePlanLimitError` rely on client-only
 * composables (`useAppModals`, `useAlert`) and bail out on the server. See
 * repo memory `app-modals-ssr-safe-composable-2026-05-13`.
 *
 * Recognized payloads (server contract — Phase A backend):
 *
 *   Hard block — HTTP 403 (PlanLimitException):
 *     { type: 'plan_limit', code, feature, limit, current, target_plan, message, context }
 *
 *   Soft coerce — HTTP 200/201 success with augmented payload:
 *     { ...resourcePayload, plan_limit_warning: { code, feature, limit, current, target_plan, message, context } }
 */
import { minimumFamilyForScenario, scenarioForPlanFeature } from '../lib/plan/feature-gates.js'
import { FALLBACK_PLAN_MATRIX } from '../lib/billing/plan-matrix.js'
import { isAccountLimitScenario } from '../lib/billing/quota-owner.js'
import { invalidateEnterpriseUsage } from '../lib/enterprise/usage-query.js'

// Map server limit codes to scenario keys. Codes that should fall back to a
// generic copy are intentionally absent so the composable defaults to
// `generic`. Keeping this explicit makes the upgrade copy auditable.
const KNOWN_SCENARIOS = new Set([
  'active_forms',
  'active_forms_soft',
  'signed_submissions',
  'workspace_storage',
  'fields_per_form',
  'file_upload_size',
  'custom_domain',
  'team_seats',
  'workspaces',
  'pro_integration',
  'custom_smtp',
  'custom_code',
  'custom_css',
  'analytics',
  'ip_tracking',
  'partial_submissions',
  'editable_submissions',
  'remove_branding',
  'secret_input',
  'file_upload',
  'signature_stamp',
  'drive_folder_routing',
  'seo_meta',
  'redirect_url',
  'database_fields_update',
  'email_appearance',
  'email_recipients',
  'generated_ids',
  'sso',
  'morning_integration',
  'repeatable_groups',
  'ai_prompt_chars',
  'ai_generation',
  'ai_generations',
  'messaging_credits',
  'phone_delivery',
  'bulk_send',
  'batch_fill',
  'form_payments',
  'included_seats',
  'signing_steps',
  'enterprise_ai_quota'
])

const PLAN_LIMIT_TYPE = 'plan_limit'
const ACTIVE_FORMS_SCENARIOS = new Set(['active_forms', 'active_forms_soft'])
const NO_DEFAULT_UPGRADE_SCENARIOS = new Set(['ai_generation', 'ai_prompt_chars', 'sso'])

const getI18nT = () => {
  const i18n = useNuxtApp().$i18n
  return typeof i18n?.t === 'function'
    ? i18n.t.bind(i18n)
    : (key) => key
}

/**
 * Extract a normalized plan-limit payload from anything that might be a
 * structured plan-limit error. Returns null when the input is not a plan-limit.
 *
 * Accepts shapes thrown by `ofetch` / Nuxt `useFetch` (`error.data`), bare
 * `{ data }` envelopes, or a raw payload already at the top level.
 */
export function extractPlanLimitPayload(err) {
  if (!err || typeof err !== 'object') return null

  // ofetch-style: err.data is the JSON body
  const candidates = [err.data, err.response?._data, err.response?.data, err]

  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object' && candidate.type === PLAN_LIMIT_TYPE && candidate.code) {
      return candidate
    }
  }
  return null
}

/**
 * Returns true when the given thrown error/response represents a hard plan
 * limit block (HTTP 403 with structured payload).
 */
export function isPlanLimitError(err) {
  return extractPlanLimitPayload(err) !== null
}

/**
 * Extract the embedded `plan_limit_warning` payload from a successful
 * response body (soft-coerce path). Returns null when missing.
 */
export function extractPlanLimitWarning(response) {
  if (!response || typeof response !== 'object') return null
  const warning = response.plan_limit_warning
  if (warning && typeof warning === 'object' && warning.code) {
    return warning
  }
  return null
}

/**
 * Resolve the scenario key for a payload. Falls back to 'generic' for unknown
 * codes so the upgrade modal still renders sensible copy.
 */
export function getPlanLimitScenario(payload) {
  if (!payload) return 'generic'
  const code = scenarioForPlanFeature(payload.code)
  return KNOWN_SCENARIOS.has(code) ? code : 'generic'
}

function canOfferPlanUpgrade(payload) {
  // An organisation's pooled quota: Formy adds a pack, and no plan lifts it.
  if (getPlanLimitScenario(payload) === 'enterprise_ai_quota') return false
  return payload?.target_plan !== null
    && payload?.context?.reason !== 'feature_unavailable'
    && (typeof payload?.target_plan === 'string'
      || !NO_DEFAULT_UPGRADE_SCENARIOS.has(getPlanLimitScenario(payload)))
}

const getFiniteQuotaValue = (value) => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

const getPlanLimitModalCopy = (payload, scenario, t) => {
  // The organisation's pooled AI quota under its contract. No plan lifts it:
  // Formy adds a pack, so this says what happened and that the rest works.
  if (scenario === 'enterprise_ai_quota') {
    return {
      title: payload?.context?.reason === 'paused'
        ? t('plan_limits.scenarios.enterprise_ai_quota.paused_title')
        : t('plan_limits.scenarios.enterprise_ai_quota.title'),
      description: payload?.message || t('plan_limits.scenarios.enterprise_ai_quota.description'),
      quota: null,
    }
  }

  if (!canOfferPlanUpgrade(payload) && !NO_DEFAULT_UPGRADE_SCENARIOS.has(scenario)) {
    return {
      title: t('plan_limits.unavailable.title'),
      description: payload?.message || t('plan_limits.unavailable.description'),
      quota: null,
    }
  }

  if (NO_DEFAULT_UPGRADE_SCENARIOS.has(scenario)) {
    return {
      title: t(`plan_limits.scenarios.${scenario}.title`),
      description: payload?.message || t(canOfferPlanUpgrade(payload)
        ? 'plan_limits.scenarios.generic.description'
        : `plan_limits.scenarios.${scenario}.description`),
      quota: null,
    }
  }

  const current = getFiniteQuotaValue(payload?.current)
  const limit = getFiniteQuotaValue(payload?.limit)

  // A publish the question cap refused, from outside the editor. The draft
  // is saved; the count and the free way out say more than "unlimited
  // fields". (The editor's own refusals carry no action and word themselves.)
  if (scenario === 'fields_per_form' && payload?.context?.action === 'publish'
    && current !== null && limit !== null && current > limit) {
    return {
      title: t('plan_limits.scenarios.fields_per_form.over_title', { current, limit }),
      description: t('plan_limits.scenarios.fields_per_form.over_description', { limit }),
      quota: null,
    }
  }

  const hasActiveFormsQuota = ACTIVE_FORMS_SCENARIOS.has(scenario)
    && current !== null
    && limit !== null

  if (hasActiveFormsQuota) {
    const interpolation = { current, limit }
    return {
      title: t(`plan_limits.scenarios.${scenario}.quota_title`, interpolation),
      description: t(`plan_limits.scenarios.${scenario}.quota_description`, interpolation),
      quota: { current, limit },
    }
  }

  return {
    title: t(`plan_limits.scenarios.${scenario}.title`),
    description: scenario === 'generic' && payload?.message
      ? payload.message
      : t(`plan_limits.scenarios.${scenario}.description`),
    quota: null,
  }
}

/**
 * Open the SubscriptionModal pre-loaded with scenario-specific copy.
 *
 * @param {object} payload Normalized plan-limit payload (from `extractPlanLimitPayload`/`extractPlanLimitWarning`)
 * @param {object} [options] Optional overrides
 * @param {string} [options.modal_title] Force a specific title (else derived from scenario)
 * @param {string} [options.modal_description] Force a specific description
 * @param {string} [options.recommendedPlan] Lead with this plan when it is above the one that unlocks the feature
 * @param {string} [options.sourceSurface] Checkout attribution surface (defaults to `plan_limit`)
 * @param {string} [options.gate] Checkout attribution gate (defaults to `plan_limit`)
 * @param {Function} [options.onClose] Called when the plan dialog closes
 * @returns {Promise<void>|void}
 */
export function openPlanLimitUpgrade(payload, options = {}) {
  if (import.meta.server) return

  const t = getI18nT()
  const scenario = getPlanLimitScenario(payload)
  const copy = getPlanLimitModalCopy(payload, scenario, t)
  if (scenario === 'enterprise_ai_quota') {
    // The meters on screen still show the pool before this refusal.
    invalidateEnterpriseUsage()
  }
  if (!canOfferPlanUpgrade(payload)) {
    return useAlert().warning(copy.description, 10000, { title: copy.title })
  }

  const { openSubscriptionModal } = useAppModals()
  const targetPlan = payload?.target_plan || minimumFamilyForScenario(scenario)
  const workspaceId = options.workspaceId ?? payload?.context?.workspace_id

  return openSubscriptionModal({
    plan: targetPlan,
    modal_title: options.modal_title || copy.title,
    modal_description: options.modal_description || copy.description,
    scenario,
    sourceSurface: options.sourceSurface || 'plan_limit',
    gate: options.gate || 'plan_limit',
    // An account's own limit (AI usage, workspaces) is bought by whoever hit
    // it, even when the dialog only has generic copy for it.
    ...(isAccountLimitScenario(payload?.code) ? { accountLimit: true } : {}),
    ...(options.recommendedPlan ? { recommendedPlan: options.recommendedPlan } : {}),
    ...(workspaceId != null ? { workspaceId } : {}),
    ...(typeof options.onClose === 'function' ? { onClose: options.onClose } : {}),
    ...(copy.quota ? {
      limit_current: copy.quota.current,
      limit_max: copy.quota.limit,
    } : {}),
  }, { preserveSettings: true })
}

/**
 * High-level error handler suitable for `onError` callbacks in mutations.
 * If the error is a plan-limit, opens the upgrade modal and returns true.
 * Otherwise calls the optional `fallback(err)` and returns false.
 *
 *   onError: (err) => handlePlanLimitError(err, (e) => useAlert().error(e.message))
 */
export function handlePlanLimitError(err, fallback) {
  const payload = extractPlanLimitPayload(err)
  if (payload) {
    openPlanLimitUpgrade(payload)
    return true
  }
  if (typeof fallback === 'function') {
    fallback(err)
  }
  return false
}

/**
 * A save the form editor sent and the field cap refused.
 *
 * Most often the AI or a pasted document produced a few questions more than
 * Free keeps, before the author ever saw the form working. "Upgrade for
 * unlimited fields" alone read as a paywall on a form that was not theirs yet,
 * and they left with nothing saved; the count and the free way out keep them.
 */
export function handleEditorSavePlanLimit(err, { published = false } = {}) {
  const payload = extractPlanLimitPayload(err)
  if (!payload) return false

  const current = getFiniteQuotaValue(payload.current)
  const limit = getFiniteQuotaValue(payload.limit)
  if (getPlanLimitScenario(payload) === 'fields_per_form' && current !== null && limit !== null
    && current > limit && canOfferPlanUpgrade(payload)) {
    // A draft saves at any length, so only a published form loses the edit.
    const t = getI18nT()
    openPlanLimitUpgrade(payload, {
      modal_title: t('plan_limits.scenarios.fields_per_form.over_title', { current, limit }),
      modal_description: t(published
        ? 'plan_limits.scenarios.fields_per_form.over_description_published'
        : 'plan_limits.scenarios.fields_per_form.over_description', { limit }),
    })
    return true
  }

  openPlanLimitUpgrade(payload)
  return true
}

/**
 * For success-path handlers: if a response contains `plan_limit_warning`,
 * show a toast with a "view options" action that opens the upgrade modal
 * and returns true. Otherwise returns false. The resource itself is still
 * committed; this only surfaces the educational nudge.
 */
export function handlePlanLimitWarning(response) {
  if (import.meta.server) return false
  const warning = extractPlanLimitWarning(response)
  if (!warning) return false

  const t = getI18nT()
  const scenario = getPlanLimitScenario(warning)
  const copy = getPlanLimitModalCopy(warning, scenario, t)

  // Surface a non-blocking alert with a CTA that opens the targeted upgrade
  // modal. The form was already saved as a draft (or other soft outcome) so
  // we keep the primary flow unblocked and convert later.
  useAlert().warning(copy.description, 10000, {
    title: copy.title,
    actions: canOfferPlanUpgrade(warning) ? [
      {
        label: t('plan_limits.toast_action'),
        onClick: () => openPlanLimitUpgrade(warning)
      }
    ] : []
  })
  return true
}

/**
 * Every plan-limit warning attached to a *successful* save because a paid value
 * was coerced away, rather than because the action was blocked.
 *
 * This is a list, not the single `plan_limit_warning` above: one save can strip
 * several unrelated things at once (custom CSS, a hidden field, the pictures on
 * a select), and each arrives with the same shape `buildLimitWarning` produces.
 */
export function extractPlanStripWarnings(response) {
  if (!response || typeof response !== 'object') return []
  const warnings = response.plan_strip_warnings
  if (!Array.isArray(warnings)) return []

  return warnings.filter((warning) => warning && typeof warning === 'object' && warning.code)
}

/**
 * Codes already reported in this session, keyed by form.
 *
 * Overlapping edits can resend a setting before canonical save reconciliation
 * takes effect. Announce a deletion once, rather than repeating it while the
 * author types.
 * Cleared on reload by virtue of living here, which is correct: a fresh load
 * sends the stored (already stripped) form, so a warning after that means
 * something new was destroyed.
 */
const reportedStripCodes = new Set()

/**
 * Where a plan sits in the ladder, for picking the dearest of several.
 * An unknown tier ranks below every known one rather than above, so a name we
 * do not recognise cannot win the comparison and send someone to the top plan.
 */
export const tierRank = (plan) => {
  const order = FALLBACK_PLAN_MATRIX.tier_order
  const index = order.indexOf(plan)

  return index === -1 ? -1 : index
}

/**
 * Tell the author what a save just removed from their form.
 *
 * Distinct from `handlePlanLimitWarning` in framing as well as plumbing: that
 * one is an upsell for something they tried to do, and the scenario copy reads
 * "upgrade to…". Here the setting already existed and is now gone, so the copy
 * leads with what was lost. Getting this wrong is worse than saying nothing —
 * "upgrade to add custom CSS" to someone whose custom CSS was just deleted
 * never mentions the deletion.
 */
export function handlePlanStripWarnings(response) {
  if (import.meta.server) return false

  const all = extractPlanStripWarnings(response)
  if (all.length === 0) return false

  // `create`/`update` answer with `form`, `duplicate` with `new_form`, and
  // moving a form between workspaces answers with neither.
  const formId = response?.form?.id ?? response?.new_form?.id ?? null

  // Only the editor's autosave loop can repeat itself. A duplicate or a move
  // is one deliberate action, so with no form to key on the right behaviour is
  // to report every time rather than to swallow the second one.
  const fresh = formId === null
    ? all
    : all.filter((warning) => !reportedStripCodes.has(`${formId}:${warning.code}`))

  if (fresh.length === 0) return false

  if (formId !== null) {
    fresh.forEach((warning) => reportedStripCodes.add(`${formId}:${warning.code}`))
  }

  const t = getI18nT()
  const names = fresh.map((warning) => {
    const key = `plan_limits.strip_features.${warning.code}`
    const label = t(key)
    // An unmapped code is still worth naming; falling back to the server's
    // sentence beats printing `plan_limits.strip_features.something_new`.
    return label === key ? (warning.message || warning.code) : label
  })

  const title = t('plan_limits.strip_warnings_banner.title', { count: fresh.length }, fresh.length)
  const upgradeable = fresh.filter(canOfferPlanUpgrade)
  const description = t(
    upgradeable.length === fresh.length
      ? 'plan_limits.strip_warnings_banner.description'
      : 'plan_limits.strip_warnings_banner.unavailable_description',
    { features: names.join(', ') },
    fresh.length,
  )

  // The dearest of them, not the first. Warnings arrive in the order the
  // coercion tables declare them, which runs cheapest-first — so a Pro form
  // dropping to Free names both its branding and its custom code, and opening
  // on the branding would sell a plan that does not bring the code back.
  const lead = upgradeable.reduce((dearest, warning) => (
    tierRank(warning.target_plan) > tierRank(dearest.target_plan) ? warning : dearest
  ), upgradeable[0])

  useAlert().warning(
    description,
    // Longer than the soft-coerce nudge: this one reports a deletion, and it is
    // the only place the author is ever told about it.
    15000,
    {
      title,
      actions: lead ? [
        {
          label: t('plan_limits.toast_action'),
          // Carried into the modal so it keeps saying what was removed. Left to
          // its own devices it renders the single-feature scenario copy —
          // "upgrade to remove branding" — which is the advertisement this
          // surface was twice removed for.
          onClick: () => openPlanLimitUpgrade(lead, {
            modal_title: title,
            modal_description: description,
          })
        }
      ] : []
    }
  )

  return true
}

/**
 * Format the friendly public-form unavailability message (used on the public
 * form page when the owner has exceeded their plan and the form was coerced
 * to draft or otherwise hidden). A refused signature says that signing is
 * what is unavailable, and a refusal by the owner's file storage says that the
 * files or signature could not be saved. Neither says anything about the
 * owner's plan.
 */
export function formatPublicLimitMessage(payload = null) {
  if (import.meta.server) return ''
  const t = getI18nT()
  if (payload?.code === 'signed_submissions') return t('plan_limits.public_signing_unavailable')
  if (payload?.code === 'workspace_storage') return t('plan_limits.public_storage_unavailable')
  return t('plan_limits.public_form_unavailable')
}

/**
 * Composable wrapper — exposes the same API as a single bag for ergonomic
 * use inside components.
 */
export function usePlanLimitUpgrade() {
  return {
    isPlanLimitError,
    extractPlanLimitPayload,
    extractPlanLimitWarning,
    getPlanLimitScenario,
    openPlanLimitUpgrade,
    handlePlanLimitError,
    handlePlanLimitWarning,
    extractPlanStripWarnings,
    handlePlanStripWarnings,
    formatPublicLimitMessage
  }
}
