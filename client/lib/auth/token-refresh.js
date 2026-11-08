import { shouldRefreshToken } from './jwt.js'

/**
 * Interval between renewal checks. The check itself is cheap (decode + compare),
 * the network call only happens once the token is past its half-life.
 */
export const REFRESH_CHECK_INTERVAL_MS = 15 * 60 * 1000

/**
 * Build a single-flight token renewer.
 *
 * Kept free of Nuxt/Pinia imports so the scheduling logic is unit-testable and
 * so the plugin stays a thin wiring layer.
 */
export function createTokenRefresher({
  getToken,
  isLocalActorMode = () => false,
  refresh,
  setToken,
  onError = () => {},
}) {
  let inFlight = null

  return async function refreshIfNeeded({ force = false, now = Date.now() } = {}) {
    // Concurrent triggers (tab focus + interval firing together) must not mint
    // two tokens; the loser would overwrite the winner's cookie.
    if (inFlight) return inFlight

    if (isLocalActorMode()) return { refreshed: false, reason: 'local-actor' }

    const token = getToken()
    if (!token) return { refreshed: false, reason: 'unauthenticated' }

    if (!force && !shouldRefreshToken(token, now)) {
      return { refreshed: false, reason: 'fresh' }
    }

    inFlight = (async () => {
      try {
        const data = await refresh()

        if (!data?.token) return { refreshed: false, reason: 'no-token' }

        setToken(data.token, data.expires_in)
        return { refreshed: true, reason: 'renewed' }
      } catch (error) {
        // A failed renewal is not fatal: the current token keeps working until
        // its own expiry, and the next tick tries again.
        onError(error)
        return { refreshed: false, reason: 'error' }
      } finally {
        inFlight = null
      }
    })()

    return inFlight
  }
}
