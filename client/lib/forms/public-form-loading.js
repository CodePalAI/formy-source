/**
 * Telling "this form is gone" apart from "we could not reach the server just
 * now".
 *
 * A visitor usually arrives from a WhatsApp message or an SMS, on a phone, on
 * mobile data. When the request fails because a tunnel dropped or the API was
 * restarting, showing the 404 page is actively harmful: it tells the person the
 * form no longer exists, they close the tab, and they tell whoever sent the
 * link that it is broken. The form was fine the whole time.
 *
 * So only a real 404 is a 404. Anything that a second attempt could plausibly
 * fix is retried and then presented as a temporary failure with a way to try
 * again.
 */

import { plannedMaintenance } from '../api-maintenance.js'

// Timeout, "too early" behind a proxy doing TLS early-data, and rate limiting.
// All three describe a moment, not a state of the form.
const TRANSIENT_RESPONSE_STATUSES = new Set([408, 425, 429])

const MAX_RETRIES = 2

export function validatePublicFormResponse(form) {
  if (!form || typeof form.slug !== 'string' || !form.slug || !Array.isArray(form.properties)) {
    throw new Error('Invalid public form response')
  }
  return form
}

function getErrorStatus(error) {
  const rawStatus = error?.statusCode ?? error?.status ?? error?.response?.status
  const status = Number(rawStatus)

  return Number.isInteger(status) && status > 0 ? status : null
}

export function isPublicFormNotFoundError(error) {
  return getErrorStatus(error) === 404
}

export const FORM_NOT_PUBLISHED_CODE = 'form_not_published'

/**
 * A draft's link: still a 404, but the API says the form exists and is simply
 * not published yet. Returns `{ canEdit, slug }` for that case and null for
 * anything else. `slug` is only ever present for someone who can edit it.
 */
export function getPublicFormNotPublished(error) {
  if (!isPublicFormNotFoundError(error)) return null

  const body = error?.data ?? error?.response?._data
  if (!body || typeof body !== 'object' || body.code !== FORM_NOT_PUBLISHED_CODE) {
    return null
  }

  const canEdit = body.can_edit === true
  const slug = canEdit && typeof body.slug === 'string' && body.slug ? body.slug : null

  return { canEdit: canEdit && slug !== null, slug }
}

/**
 * A refusal the visitor cannot retry their way out of — 401, 403, 410, 422.
 *
 * Upstream funnels everything that is not a 404 into "temporarily unavailable",
 * which hands someone a Try again button that is guaranteed to fail forever.
 * From the visitor's side a form they are not allowed to open is indistinguishable
 * from one that is gone, so we show them the same page: it is honest, and it
 * ends the interaction instead of looping it.
 */
export function isPublicFormPermanentError(error) {
  const status = getErrorStatus(error)

  if (status === null) {
    return false
  }

  return status >= 400 && status < 500 && !TRANSIENT_RESPONSE_STATUSES.has(status)
}

export function shouldRetryPublicFormRequest(failureCount, error) {
  if (failureCount >= MAX_RETRIES) {
    return false
  }

  // Planned maintenance will not be over in a quarter of a second. The page
  // says so at once and asks again on its own schedule (lib/api-maintenance.js).
  if (plannedMaintenance(error)) {
    return false
  }

  const status = getErrorStatus(error)

  // A null status is a network-level failure — no response ever arrived. That
  // is the single most common case on a phone changing cell towers, and the one
  // most worth retrying.
  return status === null || TRANSIENT_RESPONSE_STATUSES.has(status) || status >= 500
}

export function publicFormRetryDelay(attemptIndex) {
  return Math.min(250 * (2 ** attemptIndex), 1_000)
}

/**
 * The HTTP status the page itself should answer with.
 *
 * 503 rather than 404 for transient failures keeps search engines from dropping
 * a live form out of the index because our API blipped while a crawler happened
 * to be reading. 503 means "come back", 404 means "forget this URL".
 */
export function getPublicFormResponseStatus(error) {
  if (isPublicFormNotFoundError(error) || isPublicFormPermanentError(error)) {
    return 404
  }

  return 503
}

/**
 * Paired with the 503 above. Without a Retry-After a crawler picks its own
 * backoff, which for Google can mean days away from a form that was down for
 * seconds.
 */
export const PUBLIC_FORM_RETRY_AFTER_SECONDS = 30
