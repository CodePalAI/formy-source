import { trackAuditEvent } from '../audit/track.js'

export const CHECKOUT_EVIDENCE_CONTRACT = 'checkout-evidence-v1'
export const CHECKOUT_EVIDENCE_EVENTS = [
  'pricing.viewed',
  'checkout.plan_selected',
  'checkout.open_requested',
  'checkout.opened',
  'checkout.failed',
  'checkout.closed',
  'checkout.completion_reported',
  'checkout.return_viewed',
]

const VALUES = {
  provider: ['paddle'],
  flow: ['new_subscription', 'new_subscription_recovery', 'payment_method_update', 'recovery_unknown'],
  plan_family: ['lite', 'basic', 'pro'],
  billing_interval: ['monthly', 'yearly'],
  source_surface: ['pricing_page', 'home_pricing', 'upgrade_modal', 'plan_limit', 'billing_settings', 'checkout_recovery', 'email', 'discount_request'],
  gate: [
    'pricing_page_cta', 'home_pricing_cta', 'subscription_modal', 'plan_limit', 'billing_settings', 'paddle_recovery_email',
    'signer_blocked_email', 'quota_warning_email', 'quota_exhausted_email', 'trial_email', 'trial_midpoint_email', 'trial_last_day_email',
    'uploads_unavailable_email', 'storage_blocked_email', 'storage_warning_email', 'storage_exhausted_email',
    'discount_approved_email', 'discount_request_cta',
  ],
  stage: ['bootstrap', 'sdk', 'payment'],
  reason: ['bootstrap_failed', 'invalid_plan', 'load_failed', 'provider_error', 'payment_failed', 'timeout'],
  return_status: ['success', 'error'],
}
const PATHS = ['/', '/home', '/pricing', '/settings/billing', '/redirect/checkout', '/subscriptions/success', '/subscriptions/error']

export function checkoutEvidenceProperties(input = {}) {
  const properties = { checkout_contract: CHECKOUT_EVIDENCE_CONTRACT }
  for (const [key, values] of Object.entries(VALUES)) {
    if (values.includes(input[key])) properties[key] = input[key]
  }
  if (typeof input.attempt_id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.attempt_id)) {
    properties.attempt_id = input.attempt_id
  }
  if (typeof input.transaction_id === 'string' && /^txn_[a-z0-9]{26}$/.test(input.transaction_id)) {
    properties.transaction_id = input.transaction_id
  }
  return properties
}

export function createCheckoutEvidence({
  logEvent,
  audit = trackAuditEvent,
  allowed = () => true,
  newId = () => globalThis.crypto?.randomUUID?.(),
}) {
  function begin(context = {}, path = '/redirect/checkout') {
    const attemptId = newId()
    const seen = new Set()
    let properties = checkoutEvidenceProperties({ ...context, attempt_id: attemptId })

    function emit(event, detail = {}) {
      if (!CHECKOUT_EVIDENCE_EVENTS.includes(event) || !PATHS.includes(path)) {
        console.error('[checkout-evidence] Unsupported event or surface')
        return false
      }
      if (!allowed()) return false
      const eventProperties = checkoutEvidenceProperties({ ...properties, ...detail, attempt_id: attemptId })
      if (!eventProperties.attempt_id) {
        console.error('[checkout-evidence] Attempt identifier unavailable')
        return false
      }
      const key = event
      if (seen.has(key)) return false
      seen.add(key)

      if (eventProperties.transaction_id) properties.transaction_id = eventProperties.transaction_id
      const payload = { url: path, path, title: '', properties: eventProperties }
      // Neither telemetry sink may interrupt a checkout, including synchronous
      // vendor errors. Failures are visible without logging the private payload.
      try {
        audit(event, payload)
      } catch {
        console.error('[checkout-evidence] Audit delivery failed')
      }
      try {
        logEvent(event, { ...eventProperties })
      } catch {
        console.error('[checkout-evidence] Product delivery failed')
      }
      return true
    }

    return {
      emit,
      update: (detail) => { properties = checkoutEvidenceProperties({ ...properties, ...detail, attempt_id: attemptId }) },
    }
  }

  function track(event, context = {}, path = '/redirect/checkout') {
    return begin(context, path).emit(event)
  }

  return { begin, track }
}
