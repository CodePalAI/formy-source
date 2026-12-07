/**
 * plan-matrix — the offline mirror of `api/config/plans.php`, plus the
 * normalization every consumer reads tiers through.
 *
 * It lives here rather than inside `usePlanMatrix()` for two reasons. The
 * composable pulls in Vue and Nuxt auto-imports, so a test that wanted the real
 * ladder had to hand-copy it into a fixture — and a hand-copied ladder is a
 * ladder that silently goes stale the first time pricing changes. And the
 * pricing surface is the one place where being out of date is a commercial
 * claim, not a bug.
 *
 * `FALLBACK_PLAN_MATRIX` is what renders before `/content/feature-flags`
 * answers, and on the marketing pages a visitor may never wait for it, so it
 * has to be correct on its own.
 */

/** Mirrors `api/config/plans.php`. Regenerate from it, do not hand-edit. */
export const FALLBACK_PLAN_MATRIX = {
  currency: 'ILS',
  tier_order: ['free', 'lite', 'basic', 'pro', 'enterprise'],
  // Seats must never be cheaper than the upgrade they substitute for; see
  // `config/plans.php` for the arithmetic that pins these two numbers.
  extra_seat_price: {
    monthly: 29,
    yearly: 25,
  },
  tiers: {
    free: {
      name: 'Free',
      price: {
        monthly: 0,
        yearly: 0,
      },
      limits: {
        workspaces: 1,
        forms: null,
        submissions_per_month: null,
        signed_submissions_limit: 5,
        signed_submissions_window: 'month',
        fields_per_form: 30,
        file_size_bytes: 5000000,
        workspace_storage_bytes: 50000000,
        custom_domains: 0,
        team_seats: 1,
        included_seats: 1,
        ai_prompt_chars: 20000,
        ai_generations_per_month: 10,
        ai_attachments_per_request: 3,
        messaging_credits_per_month: 0,
        max_signing_steps: 3,
      },
      features: {
        ai_generation: true,
        secret_input: false,
        file_upload: false,
        seo_meta: false,
        redirect_url: false,
        database_fields_update: false,
        email_appearance: false,
        email_advanced_recipients: false,
        generated_ids: false,
        remove_branding: false,
        custom_code: false,
        custom_css: false,
        custom_smtp: false,
        partial_submissions: false,
        ip_tracking: false,
        editable_submissions: false,
        pro_integrations: false,
        morning_integration: false,
        fireberry_integration: false,
        drive_folder_routing: false,
        signing_flows: true,
        repeatable_groups: false,
        protected_questionnaire: false,
        activity_log: false,
        document_studio: false,
        employee_onboarding: false,
        identity_verification: true,
        evidence_chain: true,
        contacts: true,
        bulk_send: false,
        phone_delivery: false,
        team_invites: false,
        response_summary: true,
        analytics: false,
        priority_support: false,
        sso: false,
      },
    },
    lite: {
      name: 'Lite',
      price: {
        monthly: 35,
        yearly: 29,
      },
      limits: {
        workspaces: 1,
        forms: null,
        submissions_per_month: null,
        signed_submissions_limit: 25,
        signed_submissions_window: 'period',
        fields_per_form: null,
        file_size_bytes: 10000000,
        workspace_storage_bytes: 500000000,
        custom_domains: 0,
        team_seats: 1,
        included_seats: 1,
        ai_prompt_chars: 20000,
        ai_generations_per_month: 100,
        ai_attachments_per_request: 5,
        messaging_credits_per_month: 25,
        max_signing_steps: 5,
      },
      features: {
        ai_generation: true,
        secret_input: true,
        file_upload: true,
        seo_meta: true,
        redirect_url: true,
        database_fields_update: true,
        email_appearance: true,
        email_advanced_recipients: true,
        generated_ids: true,
        remove_branding: true,
        custom_code: false,
        custom_css: false,
        custom_smtp: false,
        partial_submissions: false,
        ip_tracking: false,
        editable_submissions: false,
        pro_integrations: false,
        morning_integration: false,
        fireberry_integration: false,
        drive_folder_routing: false,
        signing_flows: true,
        repeatable_groups: false,
        protected_questionnaire: false,
        activity_log: false,
        document_studio: false,
        employee_onboarding: false,
        identity_verification: true,
        evidence_chain: true,
        contacts: true,
        bulk_send: true,
        phone_delivery: true,
        team_invites: false,
        response_summary: true,
        analytics: false,
        priority_support: false,
        sso: false,
      },
    },
    basic: {
      name: 'Basic',
      price: {
        monthly: 89,
        yearly: 74,
      },
      limits: {
        workspaces: 1,
        forms: null,
        submissions_per_month: null,
        signed_submissions_limit: 150,
        signed_submissions_window: 'period',
        fields_per_form: null,
        file_size_bytes: 25000000,
        workspace_storage_bytes: 5000000000,
        custom_domains: 1,
        team_seats: null,
        included_seats: 3,
        ai_prompt_chars: 20000,
        ai_generations_per_month: 400,
        ai_attachments_per_request: 8,
        messaging_credits_per_month: 150,
        max_signing_steps: 10,
      },
      features: {
        ai_generation: true,
        secret_input: true,
        file_upload: true,
        seo_meta: true,
        redirect_url: true,
        database_fields_update: true,
        email_appearance: true,
        email_advanced_recipients: true,
        generated_ids: true,
        remove_branding: true,
        custom_code: false,
        custom_css: false,
        custom_smtp: false,
        partial_submissions: true,
        ip_tracking: true,
        editable_submissions: true,
        pro_integrations: true,
        morning_integration: true,
        fireberry_integration: true,
        drive_folder_routing: true,
        signing_flows: true,
        repeatable_groups: true,
        protected_questionnaire: true,
        activity_log: false,
        document_studio: false,
        employee_onboarding: false,
        identity_verification: true,
        evidence_chain: true,
        contacts: true,
        bulk_send: true,
        phone_delivery: true,
        team_invites: true,
        response_summary: true,
        analytics: true,
        priority_support: false,
        sso: false,
      },
    },
    pro: {
      name: 'Pro',
      price: {
        monthly: 179,
        yearly: 149,
      },
      limits: {
        workspaces: null,
        forms: null,
        submissions_per_month: null,
        signed_submissions_limit: 500,
        signed_submissions_window: 'period',
        fields_per_form: null,
        file_size_bytes: 50000000,
        workspace_storage_bytes: 20000000000,
        custom_domains: 1,
        team_seats: null,
        included_seats: 10,
        ai_prompt_chars: 20000,
        ai_generations_per_month: 1500,
        ai_attachments_per_request: 10,
        messaging_credits_per_month: 500,
        max_signing_steps: null,
      },
      features: {
        ai_generation: true,
        secret_input: true,
        file_upload: true,
        seo_meta: true,
        redirect_url: true,
        database_fields_update: true,
        email_appearance: true,
        email_advanced_recipients: true,
        generated_ids: true,
        remove_branding: true,
        custom_code: true,
        custom_css: true,
        custom_smtp: true,
        partial_submissions: true,
        ip_tracking: true,
        editable_submissions: true,
        pro_integrations: true,
        morning_integration: true,
        fireberry_integration: true,
        drive_folder_routing: true,
        signing_flows: true,
        repeatable_groups: true,
        protected_questionnaire: true,
        activity_log: false,
        document_studio: false,
        employee_onboarding: false,
        identity_verification: true,
        evidence_chain: true,
        contacts: true,
        bulk_send: true,
        phone_delivery: true,
        team_invites: true,
        response_summary: true,
        analytics: true,
        priority_support: true,
        sso: false,
      },
    },
    enterprise: {
      name: 'Unlimited',
      price: {
        monthly: null,
        yearly: null,
      },
      limits: {
        workspaces: null,
        forms: null,
        submissions_per_month: null,
        signed_submissions_limit: null,
        signed_submissions_window: 'period',
        fields_per_form: null,
        file_size_bytes: 100000000,
        workspace_storage_bytes: null,
        custom_domains: null,
        team_seats: null,
        included_seats: null,
        ai_prompt_chars: 20000,
        ai_generations_per_month: null,
        ai_attachments_per_request: 10,
        messaging_credits_per_month: null,
        max_signing_steps: null,
      },
      features: {
        ai_generation: true,
        secret_input: true,
        file_upload: true,
        seo_meta: true,
        redirect_url: true,
        database_fields_update: true,
        email_appearance: true,
        email_advanced_recipients: true,
        generated_ids: true,
        remove_branding: true,
        custom_code: true,
        custom_css: true,
        custom_smtp: true,
        partial_submissions: true,
        ip_tracking: true,
        editable_submissions: true,
        pro_integrations: true,
        morning_integration: true,
        fireberry_integration: true,
        drive_folder_routing: true,
        signing_flows: true,
        repeatable_groups: true,
        protected_questionnaire: true,
        activity_log: false,
        document_studio: false,
        employee_onboarding: false,
        identity_verification: true,
        evidence_chain: true,
        contacts: true,
        bulk_send: true,
        phone_delivery: true,
        team_invites: true,
        response_summary: true,
        analytics: true,
        priority_support: true,
        sso: false,
      },
    },
  },
}

const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null

  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** Plan limits are declared in bytes; every UI surface talks in MB. */
const bytesToMb = (bytes) => {
  const number = numberOrNull(bytes)
  return number === null ? null : Math.round(number / 1000000)
}

/**
 * Normalized, fallback-merged view of a single tier. A `null` numeric value
 * means "unlimited" and is preserved as null so callers can render ∞.
 *
 * @param {string} key tier key
 * @param {object} [live] the tier as published by /content/feature-flags
 */
export function normalizeTier(key, live = {}) {
  const fallback = FALLBACK_PLAN_MATRIX.tiers[key] || {}
  const limits = { ...(fallback.limits || {}), ...(live.limits || {}) }
  const price = { ...(fallback.price || {}), ...(live.price || {}) }
  const features = { ...(fallback.features || {}), ...(live.features || {}) }

  return {
    key,
    name: live.name || fallback.name || key,
    price: { monthly: price.monthly ?? null, yearly: price.yearly ?? null },
    monthly: price.monthly ?? null,
    yearly: price.yearly ?? null,
    workspaces: numberOrNull(limits.workspaces),
    forms: numberOrNull(limits.forms),
    // Responses without a signature. `null` on every tier today: the meter is
    // signed documents, and the comparison table says so from this value.
    submissions: numberOrNull(limits.submissions_per_month),
    fieldsPerForm: numberOrNull(limits.fields_per_form),
    uploadMb: bytesToMb(limits.file_size_bytes),
    storageMb: bytesToMb(limits.workspace_storage_bytes),
    customDomains: numberOrNull(limits.custom_domains),
    teamSeats: numberOrNull(limits.team_seats),
    includedSeats: numberOrNull(limits.included_seats),
    aiPromptChars: numberOrNull(limits.ai_prompt_chars),
    aiGenerations: numberOrNull(limits.ai_generations_per_month),
    messagingCredits: numberOrNull(limits.messaging_credits_per_month),
    maxSigningSteps: numberOrNull(limits.max_signing_steps),
    // Declared per month. A `period` window means an annual subscription pools
    // twelve months of it, which is what the pricing cards resolve for the
    // cycle the visitor is actually looking at.
    signedLimit: numberOrNull(limits.signed_submissions_limit),
    signedWindow: limits.signed_submissions_window || 'period',
    features,
  }
}

/** Every tier in ladder order, normalized. */
export function normalizeMatrix(matrix = FALLBACK_PLAN_MATRIX) {
  const order = matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  return order.map((key) => normalizeTier(key, matrix?.tiers?.[key] || {}))
}
