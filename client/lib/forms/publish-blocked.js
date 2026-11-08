import { publishBlockedReason } from '../analytics/journey.js'

/**
 * What to tell an author whose publish the server kept as a draft.
 *
 * Every cause gets its own next step: an unverified address gets the code
 * step, a plan limit gets the limit and the way past it, and anything else
 * still says plainly that the form was saved but is not live. A blocked
 * publish that says nothing reads as a publish that worked.
 *
 * @returns {{ reason: 'email_verification'|'active_form_limit'|'other',
 *   action: 'verify_email'|'plan_limit'|'notice', warning?: object,
 *   titleKey?: string, descriptionKey?: string }}
 */
export function publishBlockedFeedback(response) {
  const reason = publishBlockedReason(response)
  if (reason === 'email_verification') return { reason, action: 'verify_email' }

  const plan = response?.plan_limit_warning
  if (plan && typeof plan === 'object' && plan.code) {
    return { reason, action: 'plan_limit', warning: plan }
  }

  return {
    reason,
    action: 'notice',
    titleKey: 'editor.publish_blocked.other_title',
    descriptionKey: 'editor.publish_blocked.other_description',
  }
}
