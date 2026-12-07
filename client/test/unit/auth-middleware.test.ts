import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * `middleware/auth.js` is the only writer of `intended_url` for ordinary app
 * pages, and the cookie it writes has no expiry. What it chooses to remember is
 * therefore what a sign-in lands on, possibly long afterwards — which is how a
 * lapsed session on the sidebar-only template shelf turned the next sign-in into
 * a trip back to `/templates/my-templates` instead of the dashboard.
 */
type RouteLike = { fullPath: string; name?: string; query?: Record<string, unknown> }

const cachedUser = vi.hoisted(() => ({ value: null as unknown }))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({
    getQueryData: (key: unknown[]) => (key[0] === 'user' ? cachedUser.value : undefined),
  }),
}))

function token(claims: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.signature`
}

async function loadMiddleware(actor: {
  isAuthenticated: boolean
  isLocalActorMode?: boolean
  user?: unknown
  adminToken?: string | null
  token?: string | null
  routes?: string[]
}) {
  vi.resetModules()

  const cookie = { value: 'stale-leftover' as string | null }
  const navigateTo = vi.fn((target: unknown) => target)
  cachedUser.value = actor.user ?? null

  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useCookie', vi.fn(() => cookie))
  vi.stubGlobal('useCurrentActor', () => ({
    isAuthenticated: { value: actor.isAuthenticated },
    isLocalActorMode: { value: actor.isLocalActorMode ?? false },
  }))
  vi.stubGlobal('useAuthStore', () => ({
    admin_token: actor.adminToken ?? null,
    token: actor.token ?? null,
  }))
  const routes = actor.routes ?? ['onboarding-phone']
  vi.stubGlobal('useRouter', () => ({ hasRoute: (name: string) => routes.includes(name) }))
  vi.stubGlobal(
    'defineNuxtRouteMiddleware',
    (handler: (to: RouteLike) => unknown) => handler,
  )

  const module = await import('../../middleware/auth.js')

  return {
    middleware: module.default as (to: RouteLike) => unknown,
    cookie,
    navigateTo,
  }
}

describe('auth route middleware', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lets a signed-in visitor through without touching the cookie', async () => {
    const { middleware, cookie, navigateTo } = await loadMiddleware({ isAuthenticated: true })

    expect(middleware({ fullPath: '/templates/my-templates' })).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
    expect(cookie.value).toBe('stale-leftover')
  })

  it('remembers a real destination before sending a guest to sign in', async () => {
    const { middleware, cookie, navigateTo } = await loadMiddleware({ isAuthenticated: false })

    middleware({ fullPath: '/forms/abc/show/submissions?page=2' })

    expect(cookie.value).toBe('/forms/abc/show/submissions?page=2')
    expect(navigateTo).toHaveBeenCalledWith({ name: 'login' })
  })

  it.each([
    '/templates/my-templates',
    '/templates/my-templates?view=list',
  ])('refuses to make the personal template shelf a post-login landing: %s', async (fullPath) => {
    const { middleware, cookie, navigateTo } = await loadMiddleware({ isAuthenticated: false })

    middleware({ fullPath })

    // Cleared, not merely skipped: leaving the previous value in place would
    // hand this sign-in a destination from a session that has already ended.
    expect(cookie.value).toBeNull()
    expect(navigateTo).toHaveBeenCalledWith({ name: 'login' })
  })

  it('carries an allowlisted signup CTA ref to sign-in so a signup from there is attributed', async () => {
    const { middleware, cookie, navigateTo } = await loadMiddleware({ isAuthenticated: false })

    middleware({
      fullPath: '/forms/create?template=price-quote-form-template&ref=home_start_price_quote_form_template',
      query: { template: 'price-quote-form-template', ref: 'home_start_price_quote_form_template' },
    })

    expect(cookie.value).toBe('/forms/create?template=price-quote-form-template&ref=home_start_price_quote_form_template')
    expect(navigateTo).toHaveBeenCalledWith({ name: 'login', query: { ref: 'home_start_price_quote_form_template' } })
  })

  it.each([['private-person'], [['home_hero', 'pricing_hero']], ['']])(
    'does not forward a ref outside the allowlist: %s', async (ref) => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: false })

      middleware({ fullPath: '/forms/create', query: { ref } })

      expect(navigateTo).toHaveBeenCalledWith({ name: 'login' })
    },
  )

  describe('the phone step', () => {
    const held = { id: 7, needs_phone: true }

    it('holds an account that still owes its mobile number, keeping where it was going', async () => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, user: held })

      middleware({ fullPath: '/forms/create?template=rental-agreement-form-template', name: 'forms-create' })

      expect(navigateTo).toHaveBeenCalledWith(
        { name: 'onboarding-phone', query: { next: '/forms/create?template=rental-agreement-form-template' } },
        { replace: true },
      )
    })

    it('does not carry a destination that is not worth returning to', async () => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, user: held })

      middleware({ fullPath: '/templates/my-templates', name: 'templates-my-templates' })

      expect(navigateTo).toHaveBeenCalledWith({ name: 'onboarding-phone', query: {} }, { replace: true })
    })

    it('never redirects the phone step to itself', async () => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, user: held })

      expect(middleware({ fullPath: '/onboarding/phone', name: 'onboarding-phone' })).toBeUndefined()
      expect(navigateTo).not.toHaveBeenCalled()
    })

    it.each([
      ['an account with a number', { id: 7, needs_phone: false }],
      ['an account the server does not hold', { id: 7 }],
      ['no user read yet', null],
    ])('lets %s through', async (_case, user) => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, user })

      expect(middleware({ fullPath: '/home', name: 'home' })).toBeUndefined()
      expect(navigateTo).not.toHaveBeenCalled()
    })

    it.each([
      ['a stored admin token', { adminToken: 'admin-session' }],
      ['admin impersonation claims', { token: token({ sub: 7, admin_impersonating: true, impersonator_id: 1 }) }],
      ['moderator impersonation claims', { token: token({ sub: 7, impersonating: true, impersonator_id: 2 }) }],
    ])('never holds staff looking at the account through %s', async (_case, session) => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, user: held, ...session })

      expect(middleware({ fullPath: '/home', name: 'home' })).toBeUndefined()
      expect(navigateTo).not.toHaveBeenCalled()
    })

    it('never holds local actor mode', async () => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, isLocalActorMode: true, user: held })

      expect(middleware({ fullPath: '/home', name: 'home' })).toBeUndefined()
      expect(navigateTo).not.toHaveBeenCalled()
    })

    it('lets the account through on a build without the phone step page', async () => {
      const { middleware, navigateTo } = await loadMiddleware({ isAuthenticated: true, user: held, routes: [] })

      expect(middleware({ fullPath: '/home', name: 'home' })).toBeUndefined()
      expect(navigateTo).not.toHaveBeenCalled()
    })
  })

  it('leaves local actor mode alone', async () => {
    const { middleware, cookie, navigateTo } = await loadMiddleware({
      isAuthenticated: false,
      isLocalActorMode: true,
    })

    expect(middleware({ fullPath: '/home' })).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
    expect(cookie.value).toBe('stale-leftover')
  })
})
