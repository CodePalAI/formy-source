/**
 * Deciding whether a server-supplied error message is fit to show a reader.
 *
 * Almost every failure path in the app is written the same way:
 *
 *   alert.error(error?.data?.message || t(fallbackKey))
 *
 * which reads as "prefer the specific message, fall back to the generic one".
 * That is the right instinct and the wrong condition. The messages a server
 * sends fall into two very different groups:
 *
 *   - copy this product wrote, for this situation, in the reader's language —
 *     "החתימה כבר נחתמה", "לא נותרו בקשות במסלול" — which is strictly better
 *     than any generic fallback, and
 *   - whatever the framework says when something breaks: Laravel answers an
 *     unhandled exception with `{"message": "Server Error"}` and a 403 with
 *     "This action is unauthorized."
 *
 * `|| t(...)` cannot tell them apart, because both are non-empty strings. So on
 * the day a server actually breaks — the day the message matters most — a
 * Hebrew-only form owner is shown two English words with no punctuation and no
 * indication of what to do. It looks like the product is broken in a language
 * they do not read, which is roughly the worst version of an outage.
 *
 * The rule below is the cheap, honest discriminator: our Hebrew copy contains
 * Hebrew, and framework English does not. It is not a language detector and
 * does not try to be. A false negative costs a slightly less specific message;
 * a false positive is not reachable, because English framework strings have no
 * Hebrew in them.
 *
 * The English locale keeps the old behaviour deliberately: an English reader
 * seeing "Server Error" learns something, and suppressing it would trade a
 * weak message for a weaker one.
 */

const HEBREW = /[\u0590-\u05FF]/

/**
 * Is this particular string fit to put in front of a reader?
 *
 * The whole discriminator, separated out because callers come in two shapes.
 * Some hold the error; some have already unwrapped the response body and hold
 * the message. Both need the same answer, and neither should be reimplementing
 * the Hebrew test.
 *
 * @param  {unknown} message
 * @param  {object}  [options]
 * @param  {string}  [options.locale] active locale; non-Hebrew locales pass
 *                                    messages through unchanged
 * @returns {string|null}
 */
export function readableMessage(message, { locale = 'he' } = {}) {
  if (typeof message !== 'string' || message.trim() === '') return null
  if (locale !== 'he') return message

  return HEBREW.test(message) ? message : null
}

/**
 * Pull a message off an error only when it is fit to read.
 *
 * Handles the three shapes this codebase throws: `$fetch` errors carry
 * `data.message`, `axios`-style ones carry `response.data.message`, and Nuxt's
 * `useFetch` wraps the body in `response._data`.
 *
 * Deliberately does NOT read a bare `error.message`. On a `$fetch` rejection
 * that is the transport's own summary — `[POST] "/x": 500 Internal Server
 * Error` — and on anything else it is a native `Error`, which is a programming
 * detail rather than a message for anyone. A caller holding an unwrapped
 * response body wants {@link readableMessage} instead.
 *
 * @param {unknown} error         the rejection to read
 * @param {object}  [options]
 * @param {string}  [options.locale] active locale; non-Hebrew locales pass
 *                                   messages through unchanged
 * @returns {string|null} the message, or null when the caller should use its
 *                        own translated fallback
 */
export function readableServerMessage(error, { locale = 'he' } = {}) {
  const message
    = error?.data?.message
    ?? error?.response?.data?.message
    ?? error?.response?._data?.message
    ?? error?._data?.message

  return readableMessage(message, { locale })
}

/**
 * Did this request fail before it ever reached a server?
 *
 * The complementary case to everything above: there is no server message to
 * judge, because there was no server. `$fetch` rejects with a `FetchError` that
 * carries no `response` and no status — the same shape whether the phone lost
 * signal mid-answer, the Wi-Fi portal swallowed the request, DNS failed, or a
 * preflight was refused.
 *
 * Worth telling apart because the fallbacks are actively misleading. A
 * respondent on a train who taps "next" is told "an unexpected validation error
 * occurred", which blames answers that are perfectly fine and implies no action.
 * The truthful message — we could not reach the server, check your connection,
 * try again — is the one that gets them through the form.
 *
 * `navigator.onLine` is the weaker signal and is only consulted as a
 * confirmation: it reports true on a Wi-Fi network with no route to the
 * internet, so it cannot be the test on its own. The absence of a response is
 * the fact; being offline is corroboration.
 *
 * @param {unknown} error the rejection to classify
 * @returns {boolean} whether nothing was ever heard back
 */
export function isConnectionFailure(error) {
  if (!error || typeof error !== 'object') return false

  // Anything that produced an HTTP status was answered, however badly.
  const status = error.response?.status ?? error.status ?? error.statusCode
  if (status) return false

  // A response body means the server spoke, even if the status went missing.
  if (error.data != null || error.response?._data != null) return false

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  return offline || error.name === 'FetchError' || error instanceof TypeError
}
