import { CREDENTIAL_PATH_PREFIXES } from '../privacy/credential-routes.js'

/**
 * Strips live credentials out of URLs before they are reported to the audit
 * log.
 *
 * The server redacts these as well. Doing it here too is not redundancy for its
 * own sake: it means the token never leaves the browser at all, and a visitor
 * is on these pages during the exact window in which the token still works. A
 * password-reset link sitting in an audit row is an account takeover waiting
 * for anyone with read access to the log.
 *
 * This lives in its own module rather than inside the tracking plugin because
 * it is the part most worth testing, and a Nuxt plugin's internals cannot be
 * reached from a unit test.
 */

/*
 * Routes that carry a one-time secret as a *path segment* rather than in the
 * query string. Re-exported for existing audit tests and callers; the source of
 * truth is shared with tracker/Sentry suppression.
 */
export const REDACTED_PATH_PREFIXES = CREDENTIAL_PATH_PREFIXES

/*
 * Query parameters that carry a secret. `signature` and `expires` are Laravel's
 * signed-URL pair: the signature alone is the credential, but logging `expires`
 * next to a redacted signature is just noise, so both go.
 */
export const REDACTED_QUERY_KEYS = ['token', 'signature', 'expires', 'password', 'api_key', 'apikey', 'secret', 'code', 'access_token', 'signed_request', 'state']

const REDACTED = '[redacted]'

/**
 * Replaces the secret segment of a path, keeping everything around it.
 *
 * The route itself is worth recording — "someone opened a password reset link"
 * is exactly the kind of thing an audit log exists to show. Only the token is
 * removed.
 */
export function redactPath(path) {
  const raw = String(path || '')
  // Routes match case-insensitively, so the prefix comparison does too; the
  // original spelling of the prefix is kept in the output.
  const lowered = raw.toLowerCase()

  for (const prefix of REDACTED_PATH_PREFIXES) {
    const matchedLength = lowered.startsWith(prefix)
      ? prefix.length
      : (lowered.startsWith(`/api${prefix}`) ? prefix.length + 4 : 0)
    if (!matchedLength) continue

    const rest = raw.slice(matchedLength)
    const slash = rest.indexOf('/')

    return `${raw.slice(0, matchedLength)}${REDACTED}${slash === -1 ? '' : rest.slice(slash)}`
  }

  return raw
}

/**
 * A URL with secret path segments and query values replaced, and the fragment
 * dropped entirely.
 *
 * The fragment goes unconditionally because it is never sent to a server in a
 * normal request, so nothing downstream expects it, and OAuth-style flows put
 * access tokens there.
 *
 * On a value that will not parse as a URL, the path rules are still applied to
 * the raw string. Failing to parse is not a reason to log a token verbatim.
 */
export function redactUrl(input, base) {
  const raw = String(input || '')
  if (!raw) return raw

  try {
    const url = new URL(raw, base || undefined)

    url.pathname = redactPath(url.pathname)
    url.hash = ''

    for (const key of REDACTED_QUERY_KEYS) {
      if (url.searchParams.has(key)) url.searchParams.set(key, REDACTED)
    }

    return url.href
  } catch {
    return redactPath(raw)
  }
}
