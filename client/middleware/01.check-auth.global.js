import { useQueryClient } from '@tanstack/vue-query'
import { initServiceClients } from '~/composables/useAuthFlow'
import { isCashCowEmbeddedPage } from '~/lib/cashcow/routes.js'
import { authorizationSent, bootstrapEndsSession } from '~/lib/auth/browser-changed.js'

const AUTH_COOKIE_NAME = 'opnform_token'
const LEGACY_AUTH_COOKIE_NAME = 'token'
const ADMIN_AUTH_COOKIE_NAME = 'opnform_admin_token'
const LEGACY_ADMIN_AUTH_COOKIE_NAME = 'admin_token'

export default defineNuxtRouteMiddleware(async (to, _from) => {
  // CashCow frames this page from another site, where Formy's cookies never
  // arrive; it authenticates with its own store session instead.
  if (isCashCowEmbeddedPage(to.path)) return

  const authStore = useAuthStore()
  const { initStoreFromCookies, isAuthenticated, isLocalActorMode, token } = useCurrentActor()
  const queryClient = useQueryClient()
  // Hydrate the canonical + legacy cookie bindings so the SSR/CSR
  // boundary observes them; the provider-level `initStoreFromCookies()`
  // below reads them via the same helpers when populating the auth store.
  useCookie(AUTH_COOKIE_NAME)
  useCookie(LEGACY_AUTH_COOKIE_NAME)
  useCookie(ADMIN_AUTH_COOKIE_NAME)
  useCookie(LEGACY_ADMIN_AUTH_COOKIE_NAME)

  // Initialize tokens from cookies first (actor-aware: delegates to the
  // active provider's store hydration so local-actor mode does not touch
  // upstream's auth store directly).
  initStoreFromCookies()

  // If user is not authenticated for the active provider, nothing to do
  if (!isAuthenticated.value) {
    return
  }

  // Check for already cached user data (from SSR or previous fetch)
  let userData = queryClient.getQueryData(['user'])

  // Fetch user & workspaces only if not cached yet
  if (!userData) {
    const tokenAtStart = token.value ?? null
    try {
      const userQuery = useAuth().user()
      const workspacesQuery = useWorkspaces().list()
      await Promise.all([userQuery.suspense(), workspacesQuery.suspense()])

      userData = queryClient.getQueryData(['user'])
    } catch (error) {
      // A server-side bootstrap request can 401 even when the browser still has a
      // valid token (for example if SSR auth validation differs from the browser
      // request context). Do not destroy auth state during SSR; let the client
      // retry before treating it as a real logout. A changed browser view is no
      // logout either (the session kept, this tab asked to sign in again by the
      // request's own 401), nor a 401 for a request that left without the token
      // or for a token since replaced (lib/auth/browser-changed.js).
      if (error?.status === 401) {
        const endsSession = bootstrapEndsSession({
          body: error?.data,
          sent: authorizationSent(error?.options?.headers),
          tokenAtStart,
          current: token.value ?? null,
        })
        if (!isLocalActorMode.value && import.meta.client && endsSession) {
          authStore.clearToken()
          authStore.updateUser(null)
          queryClient.clear()
        }
      }
      return
    }
  }

  // Initialize service clients on client side (no-op on server)
  if (userData) {
    authStore.updateUser(userData)
    initServiceClients(userData)
  }
})
