import { authApi } from '~/api/auth'
import { performAuthApiLogout } from './authApiLogout.js'
import { useQueryClient } from '@tanstack/vue-query'

export const useAuthApiProvider = () => {
  const authStore = useAuthStore()

  const isLocalActorMode = computed(() => false)
  const isAuthenticated = computed(() => !!authStore.token)
  const token = computed(() => authStore.token)
  const user = computed(() => authStore.user)

  const initStoreFromCookies = () => {
    // Read the canonical cookie names first (`opnform_token` /
    // `opnform_admin_token`) — these are what `auth.js::setToken()` writes.
    // Fall back to the legacy names (`token` / `admin_token`) so users
    // carrying older cookies stay signed in for one cycle and then get
    // migrated on the next login. Without this fallback chain the store
    // hydrates as `null` on every refresh and the global auth middleware
    // short-circuits before fetching `/user`, producing the "logged out
    // on refresh" symptom.
    authStore.initStore(
      useCookie('opnform_token').value ?? useCookie('token').value,
      useCookie('opnform_admin_token').value ?? useCookie('admin_token').value,
    )
  }

  /**
   * Phase 5a seam: provider-level logout for the JWT/Auth0 stack.
   *
   * Mirrors the side effects of the canonical `useAuth().logout()` mutation
   * but exposes them through the provider contract so
   * `useCurrentActor().logout()` is uniformly callable across providers
   * (LocalActor + AuthApi). The mutation in `useAuth.js` remains the
   * public, observable mutation API for callers that want loading/error
   * state; this provider hook is the fire-and-forget side-effect channel
   * used from `UserDropdown`.
   *
   *   1. Best-effort POST `/logout` to invalidate the server session.
   *   2. Clear the react-query cache.
   *   3. Run shared `handleManualLogout()` (token + user clear + redirect).
   */
  const logout = async () => {
    if (!import.meta.client) {
      return { success: false, reason: 'ssr' }
    }

    let queryClient = null
    try { queryClient = useQueryClient() } catch { /* vue-query not provided */ }

    let handleManualLogout = null
    try { ({ handleManualLogout } = useAuthFlow()) } catch { /* no router/store in test */ }

    return performAuthApiLogout({
      authApi,
      queryClient,
      handleManualLogout,
    })
  }

  return {
    name: 'auth',
    isLocalActorMode,
    isAuthenticated,
    token,
    user,
    initStoreFromCookies,
    logout,
  }
}
