/**
 * HTTP status extraction for Sentry event filtering.
 *
 * `beforeSend` drops 401s (handled by the token-expiry flow) and 422s (field
 * validation, surfaced inline). That intent is right; the way it used to be
 * matched was not. It tested the *rendered error message* for the substrings
 * '422' and '401':
 *
 *   errorType === 'FetchError' && (value.includes('422') || value.includes('401'))
 *
 * ofetch builds that message as `[METHOD] "<full url>": <status> <statusText>`,
 * so the request URL is inside the string being searched. Every one of these is
 * a real error the filter threw away:
 *
 *   [POST] "https://api.formy.io/forms/4221/answer": 500 Internal Server Error
 *   [GET]  "https://api.formy.io/submissions/98401": 503 Service Unavailable
 *
 * Any id, slug, cursor or query parameter containing '422' or '401' silenced
 * the report — a filter whose hit rate rises as the id space grows, and which
 * fails in exactly the direction you cannot notice.
 *
 * ofetch defines `status`/`statusCode` getters on FetchError (backed by the
 * Response), so the status is available exactly rather than inferred. Read it
 * from `hint.originalException`, which `beforeSend` receives alongside the
 * serialized event.
 */

/**
 * The HTTP status behind a thrown error, or null when it is not an HTTP error.
 *
 * @param {unknown} error
 * @returns {number|null}
 */
export function httpStatusOf(error) {
  if (!error || typeof error !== 'object') return null

  // `status`/`statusCode` on ofetch's FetchError; `response.status` covers a
  // raw Response and error shapes from other fetch wrappers.
  const candidates = [error.status, error.statusCode, error.response?.status]

  for (const candidate of candidates) {
    const status = Number(candidate)
    if (Number.isInteger(status) && status >= 100 && status <= 599) {
      return status
    }
  }

  return null
}

/**
 * Statuses that are a normal part of using the app rather than a defect:
 * an expired token, or a form submitted with a bad field.
 */
const EXPECTED_CLIENT_STATUSES = new Set([401, 422])

/**
 * Marker for a denial the app raised on purpose.
 *
 * A route guard that turns a visitor away is the authorization layer working,
 * not a defect, but the error it throws is a plain `createError({ statusCode:
 * 403 })` — indistinguishable from a 403 the API returned because a request
 * was wrong. Adding 403 to the set above would silence both, including the
 * genuine ones worth seeing.
 *
 * So the intent is declared at the throw site instead of guessed here. Only an
 * error explicitly carrying this flag is dropped; an unexpected 403 from
 * anywhere else still reports.
 */
export const EXPECTED_DENIAL = { sentryExpectedDenial: true }

/**
 * Whether the app deliberately raised this error to turn a visitor away.
 *
 * @param {unknown} error the value that was thrown
 * @returns {boolean}
 */
export function isIntentionalDenial(error) {
  if (!error || typeof error !== 'object') return false

  // `createError({ data })` hangs the payload off `.data`; Nuxt re-creates the
  // error across the SSR boundary, so read it defensively rather than assuming
  // the same object instance arrives here.
  return error.data?.sentryExpectedDenial === true
}

/**
 * Whether an event should be dropped as expected client-side noise.
 *
 * Deliberately fails *open*: when the status cannot be determined the event is
 * kept. A filter that guesses wrong should cost a little noise, never a missing
 * report — that is the failure mode this whole module exists to undo.
 *
 * @param {unknown} originalException the value that was thrown
 * @returns {boolean}
 */
export function isExpectedClientError(originalException) {
  const status = httpStatusOf(originalException)

  if (status === null) return false

  return EXPECTED_CLIENT_STATUSES.has(status)
}
