// @vitest-environment nuxt
/**
 * The refresh plugin is the wiring that keeps a signed-in user signed in.
 *
 * `lib/auth/token-refresh.js` decides *whether* to renew; this plugin decides
 * *when* to ask. If any of its triggers stop firing, or it stops feeding the
 * renewed token back into the auth store, sessions silently go back to dying on
 * a fixed clock — a regression that is invisible until a week after deploy.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed } from 'vue'

const refresh = vi.fn()

vi.mock('~/api/auth', () => ({
  authApi: { refresh: (...args) => refresh(...args) },
}))

const SEVEN_DAYS = 7 * 24 * 60 * 60

const encode = (obj) =>
  Buffer.from(JSON.stringify(obj))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/** A token already past its half-life, so every trigger should act on it. */
const staleToken = (() => {
  const now = Math.floor(Date.now() / 1000)
  return `header.${encode({ iat: now - SEVEN_DAYS * 0.75, exp: now + SEVEN_DAYS * 0.25 })}.sig`
})()

const listeners = []
let setToken = vi.fn()
let token = null
let localActorMode = false

mockNuxtImport('useCurrentActor', () => () => ({
  token: computed(() => token),
  isLocalActorMode: computed(() => localActorMode),
  isAuthenticated: computed(() => !!token),
}))

const loadPlugin = async () => {
  const mod = await import('~/plugins/auth-token-refresh.client.js')
  return mod.default
}

describe('auth token refresh plugin', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    refresh.mockReset()
    refresh.mockResolvedValue({ token: 'renewed-jwt', expires_in: SEVEN_DAYS })
    setToken = vi.fn()
    globalThis.useAuthStore = () => ({ setToken })
    token = staleToken
    localActorMode = false

  })

  afterEach(() => {
    // The plugin runs once per page load in production, so it never unbinds.
    // Tests run it repeatedly against one shared document, so undo it here.
    listeners.splice(0).forEach(([type, handler]) => document.removeEventListener(type, handler))
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const run = async () => {
    const plugin = await loadPlugin()
    const hooks = {}
    const addEventListener = vi.spyOn(document, 'addEventListener')

    plugin({ hook: (name, cb) => { hooks[name] = cb } })

    listeners.push(...addEventListener.mock.calls)
    addEventListener.mockRestore()

    return hooks
  }

  it('renews on app mount and stores the new token', async () => {
    const hooks = await run()

    await hooks['app:mounted']()
    await vi.waitFor(() => expect(setToken).toHaveBeenCalledWith('renewed-jwt', SEVEN_DAYS))
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('renews from the periodic tick in a long-lived tab', async () => {
    await run()

    await vi.advanceTimersByTimeAsync(15 * 60 * 1000)

    expect(refresh).toHaveBeenCalledOnce()
  })

  it('renews when the tab becomes visible again', async () => {
    await run()

    // A laptop waking from sleep may have skipped timers entirely.
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)

    expect(refresh).toHaveBeenCalledOnce()
  })

  it('does nothing while the tab stays hidden', async () => {
    await run()

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)

    expect(refresh).not.toHaveBeenCalled()
  })

  it('never calls the API when signed out', async () => {
    token = null
    const hooks = await run()

    await hooks['app:mounted']()
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000)

    expect(refresh).not.toHaveBeenCalled()
  })

  it('never calls the API in local actor mode', async () => {
    localActorMode = true
    const hooks = await run()

    await hooks['app:mounted']()

    expect(refresh).not.toHaveBeenCalled()
  })

  it('keeps the session when a renewal fails', async () => {
    refresh.mockRejectedValue(new Error('offline'))
    const hooks = await run()

    await hooks['app:mounted']()
    await vi.advanceTimersByTimeAsync(0)

    expect(setToken).not.toHaveBeenCalled()
  })
})
