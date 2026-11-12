// @vitest-environment nuxt
/**
 * A changed browser view (the API's 401 `invalid_origin_user_agent`) is no
 * sign-out: the token stays, so the other tabs go on and this one does too
 * once back in its view. Only this tab is asked to sign in again. A session
 * that ended still clears its token, as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const authStore = reactive({
  token: 'jwt-signed-in-on-the-phone-view',
  admin_token: null as string | null,
  isImpersonating: false,
  clearToken: vi.fn(),
  clearTokens: vi.fn(),
  updateUser: vi.fn(),
})
const appStore = reactive({ isUnauthorizedError: false, quickLoginModal: false })
const reason = { value: 'expired' }
const refusal = { refuse: vi.fn(), lift: vi.fn() }

mockNuxtImport('useUnauthorizedReason', () => () => reason)
mockNuxtImport('useRefusedToken', () => () => refusal)
mockNuxtImport('useNuxtApp', () => {
  const nuxtApp = {
    $i18n: { t: (k: string) => k },
    payload: { state: {} },
    vueApp: { runWithContext: (fn: () => unknown) => fn() },
  }
  return () => nuxtApp
})
mockNuxtImport('useRouter', () => () => ({ push: vi.fn() }))

describe('useAuthFlow when a request is refused', () => {
  beforeEach(() => {
    vi.stubGlobal('useAuthStore', () => authStore)
    vi.stubGlobal('useAppStore', () => appStore)
    authStore.clearToken.mockClear()
    authStore.clearTokens.mockClear()
    authStore.updateUser.mockClear()
    appStore.isUnauthorizedError = false
    appStore.quickLoginModal = false
    reason.value = 'expired'
    refusal.refuse.mockClear()
    refusal.lift.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the session for a changed browser view, and asks this tab to sign in again', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')

    await useAuthFlow().handleBrowserChanged('jwt-signed-in-on-the-phone-view')

    expect(refusal.refuse).toHaveBeenCalledWith('jwt-signed-in-on-the-phone-view')
    expect(authStore.clearToken).not.toHaveBeenCalled()
    expect(authStore.clearTokens).not.toHaveBeenCalled()
    expect(authStore.updateUser).not.toHaveBeenCalled()
    expect(authStore.token).toBe('jwt-signed-in-on-the-phone-view')
    expect(appStore.isUnauthorizedError).toBe(true)
    expect(appStore.quickLoginModal).toBe(true)
    expect(reason.value).toBe('browser_changed')
  })

  it('refuses nothing new for a request that left without the token, and still shows the notice', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')

    await useAuthFlow().handleBrowserChanged()

    expect(refusal.refuse).not.toHaveBeenCalled()
    expect(appStore.quickLoginModal).toBe(true)
  })

  it('still ends a session that expired, and says it expired', async () => {
    const { useAuthFlow } = await import('~/composables/useAuthFlow')
    reason.value = 'browser_changed'

    await useAuthFlow().handleTokenExpiry()

    expect(authStore.clearToken).toHaveBeenCalledOnce()
    expect(refusal.lift).toHaveBeenCalledOnce()
    expect(appStore.isUnauthorizedError).toBe(true)
    expect(appStore.quickLoginModal).toBe(true)
    expect(reason.value).toBe('expired')
  })
})
