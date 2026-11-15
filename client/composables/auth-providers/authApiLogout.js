/**
 * Phase 5a — Pure implementation of Auth-API (JWT/Auth0) provider logout.
 *
 * Extracted so the behavior can be covered by a dependency-injected unit
 * test (no jsdom / no Nuxt auto-import plumbing). The provider's `logout()`
 * is a thin adapter that wires auto-imported globals into this function.
 *
 * Behavior contract (mirrors `useAuth().logout()` mutation onSuccess/onError):
 *   1. Best-effort POST `/logout` to invalidate the server session. Network
 *      or 4xx errors are swallowed — local state must still be cleared so
 *      the user is never trapped in a half-logged-in UI.
 *   2. Clear the react-query cache (mirrors mutation behavior).
 *   3. Run shared `handleManualLogout()` to clear tokens, null user, and
 *      redirect to `{ name: 'login' }`.
 *
 * Every dep is optional — missing deps degrade gracefully. The function
 * always reports `{ success: true }` once the local-state steps that were
 * possible have run, matching the LocalActor helper's contract.
 */
export const performAuthApiLogout = async ({
  authApi,
  queryClient,
  handleManualLogout,
} = {}) => {
  const steps = {
    serverLogoutCalled: false,
    serverLogoutSucceeded: false,
    cacheCleared: false,
    manualLogoutRan: false,
  }

  if (authApi && typeof authApi.logout === 'function') {
    steps.serverLogoutCalled = true
    try {
      await authApi.logout()
      steps.serverLogoutSucceeded = true
    } catch (err) {
      // Mirrors mutation onError: log but never block local cleanup.
      console.error(err)
    }
  }

  if (queryClient && typeof queryClient.clear === 'function') {
    queryClient.clear()
    steps.cacheCleared = true
  }

  if (typeof handleManualLogout === 'function') {
    try {
      await handleManualLogout()
      steps.manualLogoutRan = true
    } catch (err) {
      console.error(err)
    }
  }

  return { success: true, steps }
}
