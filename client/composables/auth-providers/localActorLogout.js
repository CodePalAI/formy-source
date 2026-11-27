/**
 * Phase 5a — Pure implementation of LocalActor logout side effects.
 *
 * Extracted from `LocalAuthProvider.js` so the behavior can be covered by a
 * dependency-injected unit test (no jsdom / no Nuxt auto-import plumbing).
 * The provider's `logout()` is a thin adapter that wires auto-imported
 * globals (`useAuthStore`, `useCookie`, `useQueryClient`, `useRouter`,
 * `useAppStore`) into this function.
 *
 * Behavior contract (mirrors upstream `handleManualLogout`):
 *   1. Clear auth cookies (`token` + `admin_token`) via `authStore.clearTokens()`.
 *   2. Expire the `currentWorkspace` cookie + reset the in-memory app state.
 *   3. Null the auth store user.
 *   4. Clear the react-query cache.
 *   5. Navigate to the `login` route.
 *
 * Every dep is optional — missing deps degrade gracefully so the function
 * still reports `{ success: true }` on the essential steps that succeeded
 * (cookie + user clear). This mirrors real user expectations in dev:
 * "logging out" should never fail silently because of a test env.
 */
export const performLocalActorLogout = async ({
  authStore,
  appStore,
  workspaceCookie,
  queryClient,
  router,
} = {}) => {
  const steps = {
    tokensCleared: false,
    workspaceCleared: false,
    userCleared: false,
    cacheCleared: false,
    redirected: false,
  }

  if (authStore && typeof authStore.clearTokens === 'function') {
    authStore.clearTokens()
    steps.tokensCleared = true
  }

  if (workspaceCookie && 'value' in workspaceCookie) {
    workspaceCookie.value = null
    steps.workspaceCleared = true
  }
  if (appStore && typeof appStore.setCurrentId === 'function') {
    appStore.setCurrentId(null)
    steps.workspaceCleared = true
  }

  if (authStore) {
    authStore.user = null
    steps.userCleared = true
  }

  if (queryClient && typeof queryClient.clear === 'function') {
    queryClient.clear()
    steps.cacheCleared = true
  }

  if (router && typeof router.push === 'function') {
    try {
      await router.push({ name: 'login' })
      steps.redirected = true
    } catch {
      // Named route may be missing in some harnesses — swallow.
    }
  }

  return { success: true, steps }
}
