import { afterEach, describe, expect, it, vi } from 'vitest'

type RouteLike = {
  name?: string
  path: string
  params?: Record<string, string | undefined>
}

async function loadMiddleware(mvpMode: unknown) {
  vi.resetModules()

  const navigateTo = vi.fn((to: unknown) => to)
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: { mvpMode },
  }))
  vi.stubGlobal('defineNuxtRouteMiddleware', (handler: (to: RouteLike) => unknown) => handler)

  const mod = await import('../../middleware/02.mvp-only.global.js')
  return {
    middleware: mod.default as (to: RouteLike) => unknown,
    navigateTo,
  }
}

describe('MVP-only middleware (Phase 7)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('stays no-op for integrations route in legacy mvp=true config', async () => {
    const { middleware, navigateTo } = await loadMiddleware('true')

    const result = middleware({
      name: 'forms-slug-show-integrations',
      path: '/forms/demo/show/integrations',
      params: { slug: 'demo' },
    })

    expect(navigateTo).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })

  it('stays no-op for oauth callbacks in legacy mvp=true config', async () => {
    const { middleware, navigateTo } = await loadMiddleware('true')

    const result = middleware({
      name: 'oauth-provider-callback',
      path: '/oauth/google/callback',
      params: { provider: 'google' },
    })

    expect(navigateTo).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })

  it('stays no-op when config value is missing', async () => {
    const { middleware, navigateTo } = await loadMiddleware(undefined)

    const result = middleware({
      name: 'templates',
      path: '/templates',
    })

    expect(navigateTo).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })

  it('stays no-op for sso callbacks in legacy mvp=true config', async () => {
    const { middleware, navigateTo } = await loadMiddleware('true')

    const result = middleware({
      name: 'sso-provider-callback',
      path: '/sso/oidc/callback',
      params: { provider: 'oidc' },
    })

    expect(navigateTo).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })

  it('stays no-op when legacy mvp flag is false', async () => {
    const { middleware, navigateTo } = await loadMiddleware('false')

    const result = middleware({
      name: 'oauth-provider-callback',
      path: '/oauth/google/callback',
      params: { provider: 'google' },
    })

    expect(navigateTo).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })
})
