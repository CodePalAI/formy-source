import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { performAuthApiLogout } from '../../composables/auth-providers/authApiLogout.js'

/**
 * Phase 5a — AuthApi (JWT/Auth0) logout pure-side-effect contract.
 *
 * Mirrors `localActorLogout.test.ts`. The `performAuthApiLogout()` helper
 * is the dependency-injected core of `useAuthApiProvider().logout()`.
 *
 * Steps under contract:
 *   1. Best-effort POST `/logout` to invalidate the server session.
 *      Network/4xx errors must NOT block local cleanup.
 *   2. Clear the react-query cache.
 *   3. Run shared `handleManualLogout()` (token + user clear + redirect).
 *
 * Symmetry with the LocalActor helper is the safety property: both
 * providers expose a `logout` that returns a `{ success, steps }` shape so
 * `useCurrentActor()` callers get a uniform contract.
 */
describe('performAuthApiLogout (Phase 5a)', () => {
  let consoleErrorSpy

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleErrorSpy.mockRestore()
  })

  const makeDeps = () => {
    const authApi = { logout: vi.fn().mockResolvedValue({}) }
    const queryClient = { clear: vi.fn() }
    const handleManualLogout = vi.fn().mockResolvedValue(undefined)
    return { authApi, queryClient, handleManualLogout }
  }

  it('runs all logout steps when every dep is provided', async () => {
    const deps = makeDeps()

    const result = await performAuthApiLogout(deps)

    expect(deps.authApi.logout).toHaveBeenCalledOnce()
    expect(deps.queryClient.clear).toHaveBeenCalledOnce()
    expect(deps.handleManualLogout).toHaveBeenCalledOnce()

    expect(result).toEqual({
      success: true,
      steps: {
        serverLogoutCalled: true,
        serverLogoutSucceeded: true,
        cacheCleared: true,
        manualLogoutRan: true,
      },
    })
  })

  it('still clears cache and runs handleManualLogout when server logout fails', async () => {
    const deps = makeDeps()
    deps.authApi.logout = vi.fn().mockRejectedValue(new Error('500'))

    const result = await performAuthApiLogout(deps)

    expect(deps.authApi.logout).toHaveBeenCalledOnce()
    expect(deps.queryClient.clear).toHaveBeenCalledOnce()
    expect(deps.handleManualLogout).toHaveBeenCalledOnce()
    expect(result.success).toBe(true)
    expect(result.steps.serverLogoutCalled).toBe(true)
    expect(result.steps.serverLogoutSucceeded).toBe(false)
    expect(result.steps.cacheCleared).toBe(true)
    expect(result.steps.manualLogoutRan).toBe(true)
    expect(consoleErrorSpy).toHaveBeenCalledOnce()
  })

  it('tolerates missing queryClient (vue-query provider absent)', async () => {
    const deps = makeDeps()
    const result = await performAuthApiLogout({ ...deps, queryClient: null })

    expect(deps.authApi.logout).toHaveBeenCalledOnce()
    expect(result.steps.cacheCleared).toBe(false)
    expect(result.steps.manualLogoutRan).toBe(true)
  })

  it('swallows handleManualLogout rejections without failing the whole logout', async () => {
    const deps = makeDeps()
    deps.handleManualLogout = vi.fn().mockRejectedValue(new Error('route not found'))

    const result = await performAuthApiLogout(deps)

    expect(deps.authApi.logout).toHaveBeenCalledOnce()
    expect(deps.queryClient.clear).toHaveBeenCalledOnce()
    expect(result.success).toBe(true)
    expect(result.steps.manualLogoutRan).toBe(false)
    expect(consoleErrorSpy).toHaveBeenCalledOnce()
  })

  it('returns a consistent shape even when called with no deps (SSR fallback)', async () => {
    const result = await performAuthApiLogout()

    expect(result).toEqual({
      success: true,
      steps: {
        serverLogoutCalled: false,
        serverLogoutSucceeded: false,
        cacheCleared: false,
        manualLogoutRan: false,
      },
    })
  })
})
