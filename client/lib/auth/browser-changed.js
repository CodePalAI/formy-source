/**
 * A request refused because this browser no longer looks like the one the
 * session was signed in from: the API binds a session to the browser it began
 * in (the JWT `ua` fingerprint), so a phone showing the desktop site, a tablet
 * switching between its views, or a browser's device emulation is refused. The
 * API answers 401 `{ code: "invalid_origin_user_agent" }` and keeps the session:
 * it still works in the browser view it began in, in other tabs, and in this
 * one once it is back. So only this tab is asked to sign in again (or to go
 * back and reload); the session is not ended, as it is for any other 401.
 */
export const BROWSER_CHANGED_CODE = 'invalid_origin_user_agent'

/** Why a 401 refused a request: `browser_changed` (the session kept), else `expired` (the session is over). */
export function unauthorizedReason(body) {
  return body && typeof body === 'object' && body.code === BROWSER_CHANGED_CODE ? 'browser_changed' : 'expired'
}

/** Whether a request's headers carried a token (`Authorization`): a plain object, as the API layer builds them, or ofetch's Headers. */
export function authorizationSent(headers) {
  if (!headers || typeof headers !== 'object') return false
  if (typeof headers.get === 'function') return Boolean(headers.get('authorization'))
  return Object.keys(headers).some(key => key.toLowerCase() === 'authorization' && Boolean(headers[key]))
}

/**
 * What a 401 means for this tab, which refuses the session's token for its
 * view once the API has (composables/useRefusedToken.js): its requests then go
 * out without the token, so a public form still submits.
 * - `stale`: the request left for a token this tab no longer has (signed in
 *   again, or out, since), or without the token while this tab refused it and
 *   no longer does: it says nothing of the session now;
 * - `refuse`: the API refused the token for this browser view: this tab stops
 *   sending it, the session kept;
 * - `browser_changed`: the request left without the token because this tab
 *   still refuses it: the session kept, the notice shown again;
 * - `expired`: the session is over.
 * `sentFor` is the tab's token when the request left, `withheld` whether it
 * left without it, `current` the token now, `refused` whether the tab refuses
 * it now.
 */
export function unauthorizedOutcome({ body, sentFor = null, withheld = false, current = null, refused = false } = {}) {
  if ((sentFor ?? null) !== (current ?? null)) return 'stale'
  if (unauthorizedReason(body) === 'browser_changed') return 'refuse'
  if (withheld) return refused ? 'browser_changed' : 'stale'
  return 'expired'
}

/**
 * Whether the client bootstrap's 401 (the user and workspaces) ends the
 * session: not for a changed browser view, nor for a request that left without
 * the token (this tab refuses it), nor for a token this tab has replaced since.
 */
export function bootstrapEndsSession({ body, sent = false, tokenAtStart = null, current = null } = {}) {
  return unauthorizedReason(body) !== 'browser_changed' && Boolean(sent) && (tokenAtStart ?? null) === (current ?? null)
}

/**
 * Whether a watch of `[signed in, the token this tab sends]` saw the tab able
 * to act again: signed in after it was not, or with another token it can
 * send (signed in again over a kept session, or its refusal lifted). Not when
 * the tab starts refusing its token (none to send).
 */
export function signedInAgain([authed, token] = [], [wasAuthed, previousToken] = []) {
  if (!authed) return false
  if (!wasAuthed) return true
  return Boolean(token) && token !== previousToken
}

/*
 * The public respondent's requests a tab sends once more without its token
 * when the API refused the token for the tab's view (`refuse`): a form's
 * answer, its uploads, the signer's verification and the payment, all of them
 * public and the same with or without a session. The API's token check runs
 * before any route, so a refused request reached no controller and nothing
 * happened twice. Never the form itself (its owner gets owner-only fields and
 * no password prompt, so without the token an owner previewing it would get
 * a visitor's form), a form's view (it would count the owner's visit as a
 * visitor's), the audit trail (it would record a guest), nor anything that
 * needs the session.
 */
const RESENDABLE_WITHOUT_TOKEN = [
  ['POST', /^\/forms\/[^/]+\/(?:answer|upload-file|signed-storage-url|uploads\/complete)$/],
  ['POST', /^\/forms\/[^/]+\/signer-verification\/(?:request|confirm)$/],
  ['GET', /^\/forms\/[^/]+\/payments\/[^/]+\/?$/],
  ['POST', /^\/forms\/[^/]+\/payments\/[^/]+\/(?:checkout|verify)$/],
]

/** Whether a request is one the public respondent may send again without the tab's token (its path, without query). */
export function resendableWithoutToken(request, method = 'GET') {
  if (typeof request !== 'string') return false
  const path = request.split(/[?#]/)[0]
  const verb = String(method || 'GET').toUpperCase()
  return RESENDABLE_WITHOUT_TOKEN.some(([allowed, pattern]) => allowed === verb && pattern.test(path))
}

/** Whether a request's body can be sent a second time: none, JSON (a plain object, an array or text), FormData or a Blob; never a stream. */
export function resendableBody(body) {
  if (body === undefined || body === null || typeof body === 'string' || Array.isArray(body)) return true
  if (typeof FormData !== 'undefined' && body instanceof FormData) return true
  if (typeof Blob !== 'undefined' && body instanceof Blob) return true
  if (typeof body !== 'object') return false
  const prototype = Object.getPrototypeOf(body)
  return prototype === Object.prototype || prototype === null
}
