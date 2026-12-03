/**
 * What an upload field says when the workspace's storage refuses a file.
 *
 * The public upload endpoints answer that refusal with a neutral 403
 * (`type: plan_limit`, `code: workspace_storage`) and a message that the form
 * cannot take files right now. Shown instead of "we couldn't upload it, try
 * again", which sends a respondent off to retry something that will be refused
 * again. Nothing about the owner's plan is ever shown: a payload that carries
 * plan figures (a workspace member's own upload) gets the same neutral words
 * from the app's copy.
 */
import { unref } from 'vue'
import { extractPlanLimitPayload } from '../../composables/usePlanLimitUpgrade.js'
import { readableMessage } from '../server-message.js'

const PLAN_DETAILS = ['limit', 'current', 'target_plan', 'feature', 'context']

/**
 * @returns {string|null} the message for a storage refusal, or null for any
 *                        other failure (the caller keeps its own copy)
 */
export function storageRefusalMessage(error, { t, locale = 'he' } = {}) {
  const payload = extractPlanLimitPayload(error)
  if (payload?.code !== 'workspace_storage') return null

  const neutral = !PLAN_DETAILS.some(key => Object.prototype.hasOwnProperty.call(payload, key))
  // The API answers in Hebrew; a form in another language reads the same
  // words from the app's own copy.
  const server = neutral && String(unref(locale) ?? '').startsWith('he')
    ? readableMessage(payload.message, { locale: 'he' })
    : null

  return server ?? t('forms.fileInput.storageUnavailable')
}
