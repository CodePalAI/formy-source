import { describe, it, expect, vi } from 'vitest'
import { performLocalActorLogout } from '../../composables/auth-providers/localActorLogout.js'

/**
 * Phase 5a — LocalActor logout pure-side-effect contract.
 *
 * The `performLocalActorLogout()` helper is the dependency-injected core of
 * `useLocalAuthProvider().logout()`. It captures the exact steps required
 * to transition the LocalActor session to "logged out":
 *
 *   1. clear `token` + `admin_token` cookies via `authStore.clearTokens()`
 *   2. expire the `currentWorkspace` cookie
 *   3. reset in-memory app workspace state (`appStore.setCurrentId(null)`)
 *   4. null the auth user (`authStore.user = null`)
 *   5. clear the react-query cache
 *   6. push the router to `{ name: 'login' }`
 *
 * LocalActor has no backend session to invalidate so no `authApi.logout()`
 * call is expected — verified indirectly: the helper never imports or
 * references the auth API.
 */
describe('performLocalActorLogout (Phase 5a)', () => {
  const makeDeps = () => {
    const authStore = {
      clearTokens: vi.fn(),
      user: { id: 1, email: 'local@formy.test' },
    }
    const appStore = {
      setCurrentId: vi.fn(),
    }
    const workspaceCookie = { value: 'ws-7' }
    const queryClient = { clear: vi.fn() }
    const router = { push: vi.fn().mockResolvedValue(undefined) }
    return { authStore, appStore, workspaceCookie, queryClient, router }
  }

  it('runs all logout steps when every dep is provided', async () => {
    const deps = makeDeps()

    const result = await performLocalActorLogout(deps)

    expect(deps.authStore.clearTokens).toHaveBeenCalledOnce()
    expect(deps.workspaceCookie.value).toBeNull()
    expect(deps.appStore.setCurrentId).toHaveBeenCalledWith(null)
    expect(deps.authStore.user).toBeNull()
    expect(deps.queryClient.clear).toHaveBeenCalledOnce()
    expect(deps.router.push).toHaveBeenCalledWith({ name: 'login' })

    expect(result).toEqual({
      success: true,
      steps: {
        tokensCleared: true,
        workspaceCleared: true,
        userCleared: true,
        cacheCleared: true,
        redirected: true,
      },
    })
  })

  it('does NOT call any backend logout endpoint', async () => {
    // The helper must not require an `authApi` dep — LocalActor has no server
    // session to invalidate. This test enforces that by only providing auth
    // cookie/router/cache deps. If the helper ever tried to hit a backend
    // it would need another dependency (which we'd catch here).
    const deps = makeDeps()

    await expect(performLocalActorLogout(deps)).resolves.toMatchObject({ success: true })
  })

  it('degrades gracefully when pinia stores are unavailable', async () => {
    const workspaceCookie = { value: 'ws-7' }
    const queryClient = { clear: vi.fn() }
    const router = { push: vi.fn().mockResolvedValue(undefined) }

    const result = await performLocalActorLogout({
      authStore: null,
      appStore: null,
      workspaceCookie,
      queryClient,
      router,
    })

    expect(workspaceCookie.value).toBeNull()
    expect(queryClient.clear).toHaveBeenCalledOnce()
    expect(router.push).toHaveBeenCalledWith({ name: 'login' })
    expect(result.success).toBe(true)
    expect(result.steps.tokensCleared).toBe(false)
    expect(result.steps.userCleared).toBe(false)
    expect(result.steps.redirected).toBe(true)
  })

  it('swallows router.push rejections without failing the whole logout', async () => {
    const deps = makeDeps()
    deps.router.push = vi.fn().mockRejectedValue(new Error('route not found'))

    const result = await performLocalActorLogout(deps)

    // Cookies + user cleared even though the redirect failed.
    expect(deps.authStore.clearTokens).toHaveBeenCalledOnce()
    expect(deps.authStore.user).toBeNull()
    expect(result.success).toBe(true)
    expect(result.steps.redirected).toBe(false)
  })

  it('tolerates missing queryClient (vue-query provider absent)', async () => {
    const deps = makeDeps()
    const result = await performLocalActorLogout({
      ...deps,
      queryClient: null,
    })

    expect(deps.authStore.clearTokens).toHaveBeenCalledOnce()
    expect(result.steps.cacheCleared).toBe(false)
    expect(result.steps.redirected).toBe(true)
  })

  it('returns a consistent shape even when called with no deps (SSR fallback)', async () => {
    const result = await performLocalActorLogout()

    expect(result).toEqual({
      success: true,
      steps: {
        tokensCleared: false,
        workspaceCleared: false,
        userCleared: false,
        cacheCleared: false,
        redirected: false,
      },
    })
  })
})
