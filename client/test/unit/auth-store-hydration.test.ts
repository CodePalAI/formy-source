import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

/**
 * A cookie read fills the session in; it never ends it.
 *
 * On 2026-10-19 a signed-in owner reloading a form page in an iOS in-app
 * browser was sent to /login: the server rendered the page signed in, then the
 * browser, hydrating, read an empty auth cookie, and `initStore` took that as
 * "signed out". Signing out is explicit, and stays exactly as it was.
 */
vi.mock('~/api/auth', () => ({
  authApi: { logout: vi.fn().mockResolvedValue(undefined) },
}))

import { useAuthStore } from '~/stores/auth'

describe('auth store: a cookie read never signs out', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('keeps the session the server validated when the cookie reads back empty, false or missing', () => {
    for (const read of ['', false, null, undefined, 0]) {
      const auth = useAuthStore()
      auth.$reset()
      auth.token = 'server-validated-jwt'
      auth.admin_token = 'admin-jwt'

      auth.initStore(read, read)

      expect(auth.token, String(read)).toBe('server-validated-jwt')
      expect(auth.admin_token, String(read)).toBe('admin-jwt')
    }
  })

  it('still takes a token the cookie holds, at first load and after a new sign-in', () => {
    const auth = useAuthStore()

    auth.initStore('first-jwt', undefined)
    expect(auth.token).toBe('first-jwt')

    auth.initStore('renewed-jwt', 'admin-jwt')
    expect(auth.token).toBe('renewed-jwt')
    expect(auth.admin_token).toBe('admin-jwt')
  })

  it('signs out on an explicit clear, and an empty read afterwards does not bring the session back', () => {
    const auth = useAuthStore()
    auth.initStore('jwt', undefined)

    auth.clearToken()
    expect(auth.token).toBeNull()

    auth.initStore('', '')
    auth.initStore(undefined, undefined)
    expect(auth.token).toBeNull()
    expect(auth.admin_token).toBeNull()
  })

  it('signs out on logout and clearTokens, impersonation included', () => {
    const auth = useAuthStore()
    auth.initStore('jwt', 'admin-jwt')
    auth.setUser({ id: 7 })

    auth.logout()
    auth.initStore('', null)

    expect(auth.token).toBeNull()
    expect(auth.admin_token).toBeNull()
    expect(auth.user).toBeNull()
    expect(auth.isImpersonating).toBe(false)

    auth.initStore('jwt', 'admin-jwt')
    auth.clearTokens()
    expect(auth.token).toBeNull()
    expect(auth.admin_token).toBeNull()
  })
})
