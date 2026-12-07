// @vitest-environment nuxt
/**
 * proceedWithAuthSuccess stores whatever token the answer carries. An answer
 * with no token (some other route's JSON) must store nothing: setToken with
 * undefined would sign the visitor out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl'
const VERIFIED = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyIn0.c2lnbmF0dXJl'
const authStore = { setToken: vi.fn(), updateUser: vi.fn(), isImpersonating: false }

vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...(await importOriginal()),
  useQueryClient: () => ({ clear: vi.fn(), invalidateQueries: vi.fn() }),
}))
mockNuxtImport('useNuxtApp', () => {
  const nuxtApp = {
    $i18n: { t: (k: string) => k },
    payload: { state: {} },
    vueApp: { runWithContext: (fn: () => unknown) => fn() },
  }
  return () => nuxtApp
})
mockNuxtImport('useRouter', () => () => ({ push: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn(), setUser: vi.fn() }))
mockNuxtImport('useCrisp', () => () => ({ setUser: vi.fn() }))
mockNuxtImport('useMarketingConversions', () => () => ({ track: vi.fn() }))

describe('useAuthFlow with an answer that carries no JWT', () => {
  beforeEach(() => {
    vi.stubGlobal('useAuthStore', () => authStore)
    authStore.setToken.mockClear()
    authStore.updateUser.mockClear()
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [{}],
    [{ user: { id: 1 } }],
    [{ token: '' }],
    [{ token: 42 }],
    [{ token: 'not-a-jwt' }],
    [{ token: 'a.b' }],
    [{ token: 'a.b.c.d' }],
    [{ token: 'a.b.' }],
    [{ token: 'a/b.c.d' }],
    [{ requires_2fa: true }],
  ])('stores nothing: %j', async (answer) => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')
    await expect(useAuthFlow().handleAuthSuccess(answer, 'oidc')).rejects.toThrow(TypeError)
    expect(authStore.setToken).not.toHaveBeenCalled()
    expect(authStore.updateUser).not.toHaveBeenCalled()
  })

  it('still signs in a token-only answer, as password and OAuth sign-ins send', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')
    await useAuthFlow().handleAuthSuccess({ token: JWT, expires_in: 60, new_user: false }, 'credentials')
    expect(authStore.setToken).toHaveBeenCalledWith(JWT, 60)
  })

  it('still opens the 2FA step for a pending sign-in, storing no token', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')
    const flow = useAuthFlow()
    await flow.handleAuthSuccess({ requires_2fa: true, pending_auth_token: 'pending', user: { id: 1 } }, 'oidc')
    expect(flow.showTwoFactorModal.value).toBe(true)
    expect(flow.pendingAuthToken.value).toBe('pending')
    expect(authStore.setToken).not.toHaveBeenCalled()
    await flow.handleTwoFactorVerified({ token: VERIFIED, expires_in: 60, user: { id: 1 } })
    expect(authStore.setToken).toHaveBeenCalledWith(VERIFIED, 60)
    flow.handleTwoFactorCancel()
  })
})
