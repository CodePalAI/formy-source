/**
 * Pure helpers behind the support-desk lookup tab (`/admin/lookup`).
 *
 * Kept out of the components so the parts that are easy to get subtly wrong —
 * which identifier a deep link carries, and which in-flight response is still
 * allowed to render — can be tested without mounting anything.
 */

/**
 * Mirrors `UserLookupController::MIN_TERM_LENGTH`. Shorter non-numeric terms
 * are refused server-side, so the UI says so instead of firing the request.
 */
export const LOOKUP_MIN_TERM_LENGTH = 2

/** Canonical query parameter for the selected account. */
export const LOOKUP_USER_PARAM = 'user'

/**
 * Historic deep-link parameters, newest first. Six other console tabs link
 * here with `?identifier=<email>`, and Slack alerts still link with
 * `?user_id=`/`?impersonate=`, so all of them keep working.
 */
export const LOOKUP_LEGACY_PARAMS = ['identifier', 'user_id', 'impersonate']

export function normalizeLookupTerm(value) {
  return String(value ?? '').trim()
}

/**
 * Can this term be searched at all? A bare id is always searchable — it is an
 * exact match — while a single letter is not.
 */
export function isSearchableTerm(value) {
  const term = normalizeLookupTerm(value)
  if (!term) return false
  return term.length >= LOOKUP_MIN_TERM_LENGTH || /^\d+$/.test(term)
}

/** An identifier `fetch-user` can resolve directly, with no chooser step. */
export function isDirectIdentifier(value) {
  const term = normalizeLookupTerm(value)
  if (!term) return false
  return /^\d+$/.test(term) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(term)
}

/**
 * Read the account a deep link points at, from a route query object.
 * Returns `null` when the link carries no account.
 */
export function readLookupTarget(query = {}) {
  for (const key of [LOOKUP_USER_PARAM, ...LOOKUP_LEGACY_PARAMS]) {
    const raw = query?.[key]
    const value = normalizeLookupTerm(Array.isArray(raw) ? raw[0] : raw)
    if (value) return value
  }
  return null
}

/**
 * Guard against a slow response overwriting a newer one.
 *
 * Every request takes a ticket; only the holder of the newest ticket may
 * write. Typing "dan" then "dana" used to leave the "dan" results on screen
 * whenever the first request happened to land second.
 */
export function createRequestSequence() {
  let current = 0

  return {
    next() {
      current += 1
      return current
    },
    isCurrent(ticket) {
      return ticket === current
    },
    /** Invalidate everything in flight (used when the operator clears out). */
    cancel() {
      current += 1
    },
  }
}

/**
 * Pull a human-readable message out of whatever the API layer threw.
 * `error.data.message` alone throws its own TypeError on a network failure,
 * which is how a failed request used to surface as a blank panel.
 */
export function lookupErrorMessage(error, fallback = '') {
  return (
    error?.data?.message
    || error?.response?._data?.message
    || error?.response?.data?.message
    || error?.message
    || fallback
  )
}

/** HTTP status of a failed request, when the transport exposed one. */
export function lookupErrorStatus(error) {
  return error?.statusCode || error?.status || error?.response?.status || null
}

/** A rejection the operator's role cannot fix by retrying. */
export function isPermissionError(error) {
  return [401, 403].includes(lookupErrorStatus(error))
}

/**
 * The API answers "no such account" and "that is an admin account" with the
 * same HTTP 400 the transport uses for everything else, but tags them with a
 * `reason`. Neither is a fault the operator can retry away — they need a
 * different identifier — so the UI has to tell them apart from a real failure.
 */
export function lookupErrorReason(error) {
  return (
    error?.data?.reason
    || error?.response?._data?.reason
    || error?.response?.data?.reason
    || null
  )
}

/** The identifier resolved to nothing. A normal outcome, not an incident. */
export function isMissingUser(error) {
  return lookupErrorReason(error) === 'not_found'
}

/**
 * The billing endpoints answer 400 "Stripe user not created" for every account
 * that never reached checkout — which is most of them. That is an empty state,
 * not a fault, and rendering it red taught operators to ignore the panel.
 *
 * These are GET routes with no validation, so 400 is the only thing they emit
 * besides that one condition; matching on the status is more durable than
 * matching on a translated sentence.
 */
export function isMissingBillingCustomer(error) {
  return lookupErrorStatus(error) === 400
}

/**
 * These billing actions are still handled outside Formy. An enabled control
 * that can only ever fail is worse than a visibly unavailable one, so the UI
 * renders them as unavailable up front.
 */
export const LOOKUP_UNAVAILABLE_ACTIONS = ['extend_trial', 'refund']

export function isActionUnavailable(action) {
  return LOOKUP_UNAVAILABLE_ACTIONS.includes(action)
}
