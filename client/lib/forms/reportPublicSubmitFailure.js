import { captureException, withScope } from '@sentry/core'
import { SubmissionVersionError } from './submission-revision.js'

/**
 * Decide whether a respondent's failed final submit is ours to hear about.
 *
 * A server answer is already reported by the API when it is a defect, and a
 * dropped connection is the respondent's network. What reached nobody was the
 * failure that never left the browser: a submit the client itself refused, or
 * code that threw before the request. That is how an entire multi-page
 * questionnaire collected nothing for days while Sentry stayed silent.
 *
 * @returns {string|null} the reason tag to report, or null to stay quiet
 */
export function publicSubmitFailureReason(error) {
  if (error === null || error === undefined) return 'no_result'
  // A bare string is internal flow control ("Processing" on a double tap).
  if (typeof error !== 'object') return null
  if (error instanceof SubmissionVersionError) return `response_revision:${error.code || 'unknown'}`
  // A declined card, uploads still running: explained to the respondent where
  // it happens, and nothing we could fix.
  if (error.expected === true) return null

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  // Explained to the respondent too, but these can also be ours: a Stripe
  // integration that never loaded, a document hash that never matches. Each
  // gets its own reason, so it is a warning of its own and not a crash.
  if (error.code === 'payment_failed') return offline ? null : `payment:${error.reason || 'unknown'}`
  if (error.code === 'document_template_changed') return 'document_template_changed'

  const status = error.response?.status ?? error.status ?? error.statusCode
  if (status) return null
  if (error.data != null || error.response?._data != null) return null

  if (offline || error.name === 'FetchError') return null

  return 'client_exception'
}

/**
 * Report it, with nothing a respondent typed: the form id and the reason are
 * enough to find the form and reproduce, and answers must never leave the page
 * in a telemetry event.
 */
export function reportPublicSubmitFailure(error, { formId = null } = {}) {
  const reason = publicSubmitFailureReason(error)
  if (!reason) return null

  try {
    withScope((scope) => {
      scope.setLevel(reason === 'client_exception' ? 'error' : 'warning')
      scope.setTag('area', 'public_submit')
      scope.setTag('public_submit.reason', reason)
      if (formId !== null && formId !== undefined) scope.setTag('form_id', String(formId))
      // Which draft state stopped a send the browser refused: enough to tell a
      // moved storage key from a missing or flagged version. No answers.
      if (error instanceof SubmissionVersionError && error.detail && typeof error.detail === 'object') {
        for (const key of ['context', 'version', 'issue']) {
          if (typeof error.detail[key] === 'string') scope.setTag(`public_submit.${key}`, error.detail[key])
        }
      }
      // By error type too, so a new kind of crash opens its own issue instead
      // of joining whatever else was grouped under the same reason.
      scope.setFingerprint(['public-submit', reason, error?.name || 'none'])
      captureException(error instanceof Error ? error : new Error(`Public form submit failed: ${reason}`))
    })
  } catch {
    // Telemetry must never turn a failed submit into a second failure.
  }

  return reason
}
