import { beforeEach, describe, expect, it, vi } from 'vitest'

const { capture, scope } = vi.hoisted(() => ({
  capture: vi.fn(),
  scope: { setLevel: vi.fn(), setTag: vi.fn(), setFingerprint: vi.fn() },
}))
vi.mock('@sentry/core', () => ({
  captureException: capture,
  withScope: (fn: (s: typeof scope) => void) => fn(scope),
}))

import { publicSubmitFailureReason, reportPublicSubmitFailure } from '../../lib/forms/reportPublicSubmitFailure.js'
import { SubmissionVersionError } from '../../lib/forms/submission-revision.js'

/**
 * A respondent's final submit that fails inside the browser must reach Sentry.
 * Before this, a client-side refusal (the Sep 23 legacy-draft gate) and any
 * exception thrown before the request were invisible: respondents saw a
 * generic error and nobody else saw anything.
 */
describe('public submit failure reporting', () => {
  beforeEach(() => {
    capture.mockReset()
    scope.setTag.mockReset()
    scope.setLevel.mockReset()
  })

  it('reports a client-side response-version refusal as a warning, tagged with its reason and form', () => {
    expect(reportPublicSubmitFailure(new SubmissionVersionError('submission_version_unreviewed'), { formId: 387 }))
      .toBe('response_revision:submission_version_unreviewed')
    expect(capture).toHaveBeenCalledTimes(1)
    expect(scope.setLevel).toHaveBeenCalledWith('warning')
    expect(scope.setTag).toHaveBeenCalledWith('form_id', '387')
  })

  it('reports code that threw before any request as an error', () => {
    expect(reportPublicSubmitFailure(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe('client_exception')
    expect(scope.setLevel).toHaveBeenCalledWith('error')
  })

  it('reports a submit that resolved with no result', () => {
    expect(reportPublicSubmitFailure(null)).toBe('no_result')
  })

  it('stays quiet for anything the server answered, and for dropped connections', () => {
    expect(publicSubmitFailureReason({ response: { status: 422 }, data: { errors: {} } })).toBeNull()
    expect(publicSubmitFailureReason({ status: 500 })).toBeNull()
    expect(publicSubmitFailureReason({ name: 'FetchError', message: 'fetch failed' })).toBeNull()
    expect(reportPublicSubmitFailure({ response: { status: 503 } })).toBeNull()
    expect(capture).not.toHaveBeenCalled()
  })

  it('stays quiet for failures the respondent is already shown, and for internal flow control', () => {
    expect(publicSubmitFailureReason(Object.assign(new Error('כרטיס נדחה'), { code: 'payment_failed', reason: 'stripe:card_error', expected: true }))).toBeNull()
    expect(publicSubmitFailureReason(Object.assign(new Error('uploads'), { code: 'uploads_in_progress', expected: true }))).toBeNull()
    expect(publicSubmitFailureReason('Processing')).toBeNull()
  })

  it('reports payment and document failures that can be ours as warnings of their own', () => {
    // Stripe.js never loaded, or our API refused the intent: the respondent
    // sees "try again", and so does everyone after them.
    expect(reportPublicSubmitFailure(Object.assign(new Error('not ready'), { code: 'payment_failed', reason: 'not_ready' }), { formId: 9 }))
      .toBe('payment:not_ready')
    expect(scope.setLevel).toHaveBeenLastCalledWith('warning')
    expect(scope.setFingerprint).toHaveBeenLastCalledWith(['public-submit', 'payment:not_ready', 'Error'])
    expect(publicSubmitFailureReason(Object.assign(new Error('api'), { code: 'payment_failed', reason: 'stripe:api_error' })))
      .toBe('payment:stripe:api_error')
    expect(publicSubmitFailureReason(Object.assign(new Error('?'), { code: 'payment_failed' }))).toBe('payment:unknown')

    // A document hash that never matches would turn every signer away.
    expect(reportPublicSubmitFailure(Object.assign(new Error('review'), { code: 'document_template_changed' })))
      .toBe('document_template_changed')
    expect(scope.setLevel).toHaveBeenLastCalledWith('warning')
  })

  it('does not report a payment that failed because the respondent went offline', () => {
    vi.stubGlobal('navigator', { onLine: false })
    try {
      expect(publicSubmitFailureReason(Object.assign(new Error('offline'), { code: 'payment_failed', reason: 'create_failed' }))).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('fingerprints a crash by its type so a new kind opens its own issue', () => {
    reportPublicSubmitFailure(new TypeError('boom'))
    expect(scope.setFingerprint).toHaveBeenLastCalledWith(['public-submit', 'client_exception', 'TypeError'])
  })

  it('never sends what the respondent typed', () => {
    reportPublicSubmitFailure(new SubmissionVersionError(), { formId: 1 })
    const tags = scope.setTag.mock.calls.map(([key]) => key)
    expect(tags.sort()).toEqual(['area', 'form_id', 'public_submit.reason'])
  })
})
