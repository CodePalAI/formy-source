import { afterEach, describe, expect, it, vi } from 'vitest'

type RouteLike = {
  name?: string
  path?: string
  query?: Record<string, unknown>
}

async function loadMiddleware(actor: { isAuthenticated: boolean; isLocalActorMode?: boolean }) {
  vi.resetModules()

  const navigateTo = vi.fn((target: unknown) => target)
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useCurrentActor', () => ({
    isAuthenticated: { value: actor.isAuthenticated },
    isLocalActorMode: { value: actor.isLocalActorMode ?? false },
  }))
  vi.stubGlobal(
    'defineNuxtRouteMiddleware',
    (handler: (to: RouteLike) => unknown) => handler,
  )

  const module = await import('../../middleware/guest-create.js')

  return {
    middleware: module.default as (to: RouteLike) => unknown,
    navigateTo,
  }
}

describe('guest-create route middleware', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lets a signed-out visitor stay on the guest builder', async () => {
    const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: false })

    const result = middleware({ name: 'forms-create-guest', path: '/forms/create/guest', query: {} })

    expect(result).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('sends a signed-in visitor to the real builder rather than the dashboard', async () => {
    const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true })

    middleware({ name: 'forms-create-guest', path: '/forms/create/guest', query: {} })

    // Landing on `home` is what made the public "start a blank form" CTAs look
    // broken: the click appeared to do nothing.
    expect(navigateTo).toHaveBeenCalledWith({ name: 'forms-create', query: {} })
  })

  it('carries the template selection across the redirect', async () => {
    const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true })

    middleware({
      name: 'forms-create-guest',
      path: '/forms/create/guest',
      query: { template: 'contact-us' },
    })

    expect(navigateTo).toHaveBeenCalledWith({
      name: 'forms-create',
      query: { template: 'contact-us' },
    })
  })

  it('treats local actor mode as signed in', async () => {
    const { middleware, navigateTo } = await loadMiddleware({
      isAuthenticated: false,
      isLocalActorMode: true,
    })

    middleware({ name: 'forms-create-guest', path: '/forms/create/guest', query: {} })

    expect(navigateTo).toHaveBeenCalledWith({ name: 'forms-create', query: {} })
  })
})
