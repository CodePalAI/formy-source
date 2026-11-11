/**
 * Sliding-session helpers for the API's JWT.
 *
 * The token carries its own lifetime (`iat` -> `exp`); we read it locally to
 * decide when to renew rather than tracking expiry in yet another cookie. No
 * verification happens here — the claims are advisory, the server remains the
 * only authority on whether a token is valid.
 */

/** Renew once this much of the token's lifetime has elapsed. */
export const REFRESH_AT_LIFETIME_RATIO = 0.5

function base64UrlDecode(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
  const withPadding = padded + '='.repeat((4 - (padded.length % 4)) % 4)

  if (typeof atob === 'function') {
    return atob(withPadding)
  }

  // Node (SSR / unit tests)
  return Buffer.from(withPadding, 'base64').toString('binary')
}

/**
 * Decode a JWT payload without verifying it. Returns `null` for anything that
 * is not a well-formed token.
 */
export function decodeJwtPayload(token) {
  if (typeof token !== 'string') return null

  const segments = token.split('.')
  if (segments.length !== 3) return null

  try {
    const parsed = JSON.parse(base64UrlDecode(segments[1]))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * Seconds until the token expires, or `null` when the token carries no usable
 * `exp`. Can be negative for an already-expired token.
 */
export function getTokenSecondsRemaining(token, nowMs = Date.now()) {
  const payload = decodeJwtPayload(token)
  if (!payload || typeof payload.exp !== 'number') return null

  return payload.exp - Math.floor(nowMs / 1000)
}

/**
 * Should we renew this token now?
 *
 * True once more than `REFRESH_AT_LIFETIME_RATIO` of the lifetime has elapsed
 * and the token has not already expired. Refreshing an expired token is
 * pointless — the API rejects it — so we leave that to the normal 401 flow.
 */
export function shouldRefreshToken(token, nowMs = Date.now()) {
  const payload = decodeJwtPayload(token)
  if (!payload) return false

  const { iat, exp } = payload
  if (typeof exp !== 'number') return false

  const now = Math.floor(nowMs / 1000)
  if (exp <= now) return false

  if (typeof iat !== 'number' || exp <= iat) {
    // No usable issue time: fall back to renewing inside the last day.
    return exp - now <= 24 * 60 * 60
  }

  return now - iat >= (exp - iat) * REFRESH_AT_LIFETIME_RATIO
}
