import { authApi } from '~/api/auth'
import {
  createTokenRefresher,
  REFRESH_CHECK_INTERVAL_MS,
} from '~/lib/auth/token-refresh.js'

/**
 * Keeps the session alive for as long as Formy is actually being used.
 *
 * The API issues a JWT with a fixed lifetime and no server-side session, so
 * without renewal every user is signed out on a fixed schedule after login no
 * matter how active they are. Renewing past the token's half-life turns that
 * fixed lifetime into an inactivity window instead.
 *
 * Three triggers, all funnelling through one single-flight refresher:
 *   - app start (covers the common "open the tab each morning" pattern),
 *   - a periodic tick (covers tabs left open for days),
 *   - returning to the tab (covers laptops waking from sleep, where timers
 *     may have been throttled or skipped entirely).
 */
export default defineNuxtPlugin((nuxtApp) => {
  const authStore = useAuthStore()
  const { isLocalActorMode, token } = useCurrentActor()

  const refreshIfNeeded = createTokenRefresher({
    getToken: () => token.value,
    isLocalActorMode: () => isLocalActorMode.value,
    refresh: () => authApi.refresh(),
    setToken: (newToken, expiresIn) => authStore.setToken(newToken, expiresIn),
    onError: (error) => {
      if (import.meta.dev) {
        console.warn('Auth token refresh failed.', error)
      }
    },
  })

  const tick = () => { refreshIfNeeded() }

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') tick()
  }

  const interval = setInterval(tick, REFRESH_CHECK_INTERVAL_MS)
  document.addEventListener('visibilitychange', onVisibilityChange)

  nuxtApp.hook('app:mounted', tick)

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    })
  }
})
