import { afterEach, describe, expect, it, vi } from 'vitest'

type RouteLike = {
  name?: string
  query?: Record<string, unknown>
}

async function loadMiddleware(flags: Record<string, unknown>) {
  vi.resetModules()

  const navigateTo = vi.fn((target: unknown) => target)
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useFeatureFlag', (name: string, fallback = null) => flags[name] ?? fallback)
  vi.stubGlobal(
    'defineNuxtRouteMiddleware',
    (handler: (to: RouteLike, from: RouteLike) => unknown) => handler,
  )

  const module = await import('../../middleware/self-hosted.js')

  return {
    middleware: module.default as (to: RouteLike, from: RouteLike) => unknown,
    navigateTo,
  }
}

describe('self-hosted route middleware', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('allows an invited visitor to reach registration on a closed instance', async () => {
    const { middleware, navigateTo } = await loadMiddleware({
      self_hosted: true,
      allow_public_registration: false,
    })

    const result = middleware(
      {
        name: 'register',
        query: { email: 'invitee@example.com', invite_token: 'valid-looking-token' },
      },
      { name: 'index', query: {} },
    )

    expect(result).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('reads the invite from the destination route, not the page being left', async () => {
    const { middleware, navigateTo } = await loadMiddleware({
      self_hosted: true,
      allow_public_registration: false,
    })

    middleware(
      { name: 'register', query: {} },
      {
        name: 'index',
        query: { email: 'stale@example.com', invite_token: 'stale-token' },
      },
    )

    expect(navigateTo).toHaveBeenCalledWith({ name: 'index' })
  })

  it('allows ordinary registration when the operator opted into it', async () => {
    const { middleware, navigateTo } = await loadMiddleware({
      self_hosted: true,
      allow_public_registration: true,
    })

    const result = middleware({ name: 'register', query: {} }, { name: 'index', query: {} })

    expect(result).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('redirects an uninvited visitor away from closed registration', async () => {
    const { middleware, navigateTo } = await loadMiddleware({
      self_hosted: true,
      allow_public_registration: false,
    })

    middleware({ name: 'register', query: {} }, { name: 'index', query: {} })

    expect(navigateTo).toHaveBeenCalledWith({ name: 'index' })
  })
})
