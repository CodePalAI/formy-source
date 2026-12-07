// @vitest-environment nuxt
/**
 * The JWT logout path (UserDropdown → `useAuth().logout()` →
 * `handleManualLogout()`) must clear *both* tokens.
 *
 * The LocalActor logout provider already does the right thing —
 * `composables/auth-providers/localActorLogout.js` calls `clearTokens()` and
 * documents it as mirroring `handleManualLogout`. The JWT path used to call the
 * token-only `clearToken()`, so an impersonating admin who logged out normally
 * kept `opnform_admin_token`, leaving `isImpersonating` true and the
 * "Stop impersonation" button live on the login screen — one click from
 * restoring the admin's own JWT with no credentials.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const authStore = {
  token: 'impersonated-jwt',
  admin_token: 'admin-jwt',
  isImpersonating: true,
  clearToken: vi.fn(),
  clearTokens: vi.fn(),
  updateUser: vi.fn(),
}
const router = { push: vi.fn().mockResolvedValue(undefined) }
const queryClientStub = { clear: vi.fn(), invalidateQueries: vi.fn() }
const intendedUrlCookie = { value: '/templates/my-templates' as string | null }

vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...(await importOriginal()),
  useQueryClient: () => queryClientStub,
}))

mockNuxtImport('useCookie', () => (name: string) =>
  name === 'intended_url' ? intendedUrlCookie : { value: null })

mockNuxtImport('useNuxtApp', () => {
  const nuxtApp = {
    $i18n: { t: (k: string) => k },
    payload: { state: {} },
    vueApp: { runWithContext: (fn: () => unknown) => fn() },
  }
  return () => nuxtApp
})
mockNuxtImport('useRouter', () => () => router)

describe('useAuthFlow handleManualLogout', () => {
  beforeEach(() => {
    vi.stubGlobal('useAuthStore', () => authStore)
    authStore.clearToken.mockClear()
    authStore.clearTokens.mockClear()
    authStore.updateUser.mockClear()
    router.push.mockClear()
    intendedUrlCookie.value = '/templates/my-templates'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('clears the admin token too, so logout really ends the privileged session', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')

    await useAuthFlow().handleManualLogout()

    // clearToken() only drops `opnform_token`; the admin cookie survives it.
    expect(authStore.clearTokens).toHaveBeenCalledOnce()
    expect(authStore.clearToken).not.toHaveBeenCalled()
    expect(authStore.updateUser).toHaveBeenCalledWith(null)
    expect(router.push).toHaveBeenCalledWith({ name: 'login' })
  })

  /**
   * `intended_url` has no expiry, so a destination remembered for the session
   * being ended here would sit waiting for whoever signs in next — sending them
   * to the previous user's deep link instead of the dashboard.
   */
  it('forgets the remembered destination so the next sign-in starts clean', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')

    await useAuthFlow().handleManualLogout()

    expect(intendedUrlCookie.value).toBeNull()
  })
})

/**
 * Auto-exiting impersonation (the impersonated token 401s) must also drop the
 * impersonated user's cached queries. The manual exit in
 * `components/tools/StopImpersonation.vue` pairs `stopImpersonating()` with
 * `queryClient.invalidateQueries()`; the auto path used to omit it, so
 * `middleware/01.check-auth.global.js` re-read the still-fresh `['user']` cache
 * and re-applied the impersonated identity to the admin.
 */
describe('useAuthFlow handleTokenExpiry', () => {
  beforeEach(() => {
    queryClientStub.clear.mockClear()
    router.push.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('clears the query cache when impersonation is auto-exited', async () => {
    const impersonatingStore = {
      isImpersonating: true,
      stopImpersonating: vi.fn(),
      clearToken: vi.fn(),
      clearTokens: vi.fn(),
      updateUser: vi.fn(),
    }
    vi.stubGlobal('useAuthStore', () => impersonatingStore)
    vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
    vi.stubGlobal('useAppStore', () => ({}))

    const { useAuthFlow } = await import('~/composables/useAuthFlow')
    await useAuthFlow().handleTokenExpiry()

    expect(impersonatingStore.stopImpersonating).toHaveBeenCalledOnce()
    expect(queryClientStub.clear).toHaveBeenCalledOnce()
    expect(router.push).toHaveBeenCalledWith({ name: 'home' })
  })
})
