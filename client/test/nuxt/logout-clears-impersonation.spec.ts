// @vitest-environment nuxt
/**
 * Logging out must end the *privileged* session too.
 *
 * An admin who impersonates a user holds two credentials: the impersonated JWT
 * in `opnform_token` and their own JWT parked in `opnform_admin_token`. The
 * store's `isImpersonating` getter is driven purely by `admin_token`, and
 * `<ToolsStopImpersonation />` renders on every non-public page — including
 * `login` — handing `admin_token` back as the live token when clicked.
 *
 * So a logout that clears only `clearToken()` leaves a one-click,
 * no-credentials path back into the admin account from the login screen. Both
 * logout paths must use `clearTokens()`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('~/api/auth', () => ({
  authApi: { logout: vi.fn().mockResolvedValue(undefined) },
}))


import { useAuthStore } from '~/stores/auth'

describe('logout ends impersonation', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('clears the admin token so a logged-out browser cannot resume the admin session', () => {
    const auth = useAuthStore()

    auth.setToken('admin-jwt', 3600)
    auth.startImpersonating()
    auth.setToken('impersonated-jwt', 3600)
    auth.setUser({ id: 7 })

    expect(auth.isImpersonating).toBe(true)

    auth.logout()

    expect(auth.token).toBeNull()
    expect(auth.admin_token).toBeNull()
    // The decisive assertion: with the admin token still present the
    // "Stop impersonation" button stays rendered after logout.
    expect(auth.isImpersonating).toBe(false)
  })

  it('does not let initStore rehydrate an admin token after logout', () => {
    const auth = useAuthStore()

    auth.setToken('admin-jwt', 3600)
    auth.startImpersonating()
    auth.logout()

    // Cookies are gone, so a client-side navigation re-reads `undefined`/null.
    auth.initStore(null, null)

    expect(auth.isImpersonating).toBe(false)
  })
})
