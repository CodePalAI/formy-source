const isTruthy = (value, defaultValue = false) => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true') return true
    if (normalized === 'false') return false
  }

  return defaultValue
}

import { performLocalActorLogout } from './localActorLogout.js'
import { useQueryClient } from '@tanstack/vue-query'

export const useLocalAuthProvider = () => {
  const authStore = useAuthStore()
  const config = useRuntimeConfig()

  const isLocalActorMode = computed(() => {
    return isTruthy(config.public.localActorMode, false)
  })

  const isAuthenticated = computed(() => {
    if (isLocalActorMode.value) {
      return true
    }

    return !!authStore.token
  })

  const token = computed(() => authStore.token)
  const user = computed(() => authStore.user)

  const initStoreFromCookies = () => {
    authStore.initStore(
      useCookie('token').value,
      useCookie('admin_token').value,
    )
  }

  /**
   * Phase 5a seam: manual logout for the LocalActor stack.
   *
   * LocalActor has no server-side session — the seeded user is recreated on
   * boot and resolved per-request by the `resolve.actor` middleware. A real
   * `authApi.logout()` call would 404/noop and surfaces errors in the UI.
   * Instead we mirror the effects of upstream `handleManualLogout()`:
   *   1. Clear both auth cookies (`token`, `admin_token`).
   *   2. Clear the `currentWorkspace` cookie + reset the in-memory app state.
   *   3. Null the auth user so `isAuthenticated` falls back to cookie reads.
   *   4. Clear all react-query caches (workspaces, forms, trash, feature flags).
   *   5. Redirect to `/login` so the LocalActor can re-authenticate in one click.
   *
   * When the Auth0/JWT provider swaps in, its own `logout()` will call the
   * backend session endpoint; this LocalActor implementation stays inert.
   */
  const logout = async () => {
    if (!import.meta.client) {
      return { success: false, reason: 'ssr' }
    }

    // Collect Nuxt-auto-imported globals and hand them to the pure helper.
    let appStore = null
    try { appStore = useAppStore() } catch { /* Pinia uninstalled */ }

    let queryClient = null
    try { queryClient = useQueryClient() } catch { /* vue-query not provided */ }

    let router = null
    try { router = useRouter() } catch { /* no router in ssr/test */ }

    return performLocalActorLogout({
      authStore,
      appStore,
      workspaceCookie: useCookie('currentWorkspace', { maxAge: 0 }),
      queryClient,
      router,
    })
  }

  return {
    name: 'local',
    isLocalActorMode,
    isAuthenticated,
    token,
    user,
    initStoreFromCookies,
    logout,
  }
}
