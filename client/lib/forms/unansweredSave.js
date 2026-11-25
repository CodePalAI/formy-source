/**
 * A save can be written while its answer is lost on the way back: the
 * connection drops, the editor's deadline ends the wait, a gateway times out.
 * The editor cannot tell that from a save that never arrived. It used to send
 * the next save at the revision it started from, and when the first one had in
 * fact landed, the server answered the author's own write with a 412: autosave
 * stopped and the author was told someone else had changed the form.
 *
 * Instead the editor keeps such a save and sends it again, exactly as it was,
 * before the next one. The server recognises a resend of a write that already
 * landed and answers it as an unchanged save at the current revision (see
 * FormDefinitionOperations::replayed in the API), and the editor carries on
 * from there.
 */

const statusOf = error => Number(error?.response?.status || error?.status || error?.statusCode) || null

/**
 * Whether a failed save may have been written all the same: nothing answered
 * it (a dropped connection or the editor's deadline), or the server failed
 * after receiving it. Any 4xx is a refusal, which writes nothing.
 */
export function saveMayHaveLanded(error, { deadlineExpired = false } = {}) {
  const status = statusOf(error)
  return deadlineExpired || status === null || status >= 500
}

/**
 * Whether a failed resend leaves the first save as unknown as it was: the
 * resend may not have arrived either, or it was turned away before anything
 * looked at it (signed out, throttled). Any other answer settles it.
 */
export function resendLeftSaveUnanswered(error, options = {}) {
  const status = statusOf(error)
  return saveMayHaveLanded(error, options) || status === 401 || status === 429
}
