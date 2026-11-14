import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef, watch } from 'vue'
import { newTabId, pageActivityPayload, pagePattern } from '../../lib/activity/page-pattern.js'
import { currentPage, ONLINE_WINDOW_MS } from '../../lib/backoffice/presence.js'

/**
 * The page heartbeat behind the admin console's "current page".
 *
 * Every signed-in tab reports, whatever its cookie choice; signed-out visitors,
 * impersonated sessions, embeds and automation never do, and only the route
 * pattern ever leaves the browser.
 */

const sent = vi.hoisted(() => ({ calls: [] as unknown[], fail: false }))
vi.mock('~/api/auth', () => ({
  authApi: {
    user: {
      pageActivity: (payload: unknown) => {
        sent.calls.push(payload)
        return sent.fail ? Promise.reject(new Error('offline')) : Promise.resolve(null)
      },
    },
  },
}))

const record = (path: string) => ({ path })
const route = (path: string, name: string, pattern: string) => ({ path, name, fullPath: path, matched: [record(pattern)] })
const jwt = (claims: Record<string, unknown>) => `header.${btoa(JSON.stringify(claims))}.signature`
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

describe('pagePattern', () => {
  it.each([
    ['/forms/:slug()/edit', '/forms/[slug]/edit'],
    ['/forms/:slug()/show/submissions', '/forms/[slug]/show/submissions'],
    ['/:all(.*)*', '/[...all]'],
    ['/signing/:token()', '/signing/[token]'],
    ['/workspaces/:id?', '/workspaces/[id]'],
    ['/home', '/home'],
    ['/', '/'],
    ['/settings/', '/settings'],
  ])('turns %s into %s', (raw, expected) => {
    expect(pagePattern({ matched: [{ path: '/' }, { path: raw }] })).toBe(expected)
  })

  it('never reads the address bar', () => {
    expect(pagePattern({ path: '/forms/my-secret-form/edit', matched: [] } as never)).toBeNull()
    expect(pagePattern(null)).toBeNull()
  })

  it('drops anything outside the pattern character set', () => {
    expect(pagePattern({ matched: [{ path: '/search?q=x' }] })).toBeNull()
    expect(pagePattern({ matched: [{ path: '/פרטיות' }] })).toBeNull()
    expect(pagePattern({ matched: [{ path: `/${'a'.repeat(300)}` }] })).toBeNull()
  })

  it('builds the payload with a safe route name and the tab id', () => {
    expect(pageActivityPayload(route('/forms/abc/edit', 'forms-slug-edit', '/forms/:slug()/edit'), 'tab-1234567890'))
      .toEqual({ path: '/forms/[slug]/edit', route: 'forms-slug-edit', tab: 'tab-1234567890' })
    expect(pageActivityPayload({ name: 'odd name', matched: [record('/home')] }, 'tab-1234567890')?.route).toBeNull()
    expect(newTabId()).toMatch(/^[A-Za-z0-9-]{8,64}$/)
  })
})

describe('currentPage', () => {
  const now = Date.parse('2026-11-01T10:00:00Z')

  it('shows a page reported inside the online window', () => {
    const page = { path: '/home', route: 'home', started_at: null, last_seen_at: new Date(now - 60_000).toISOString() }
    expect(currentPage({ current_page: page }, now)).toBe(page)
  })

  it('hides a page once the window lapses, and anything malformed', () => {
    expect(currentPage({ current_page: { path: '/home', last_seen_at: new Date(now - ONLINE_WINDOW_MS).toISOString() } }, now)).toBeNull()
    expect(currentPage({ current_page: { path: '', last_seen_at: new Date(now).toISOString() } }, now)).toBeNull()
    expect(currentPage({ current_page: null }, now)).toBeNull()
    expect(currentPage(null, now)).toBeNull()
  })
})

let dispose = () => {}

async function mount(options: { signedIn?: boolean; impersonating?: boolean; claims?: Record<string, unknown>; iframe?: boolean; webdriver?: boolean; local?: boolean } = {}) {
  vi.resetModules()
  vi.useFakeTimers()
  sent.calls = []
  const hooks = new Map<string, () => void>()
  const cleanup: Array<() => void> = []
  const after: Array<(to: ReturnType<typeof route>, from: ReturnType<typeof route>) => void> = []
  const currentRoute = shallowRef(route('/home', 'home', '/home'))
  const signedIn = options.signedIn !== false
  const user = ref(signedIn ? { id: 1 } : null)
  const token = ref(signedIn ? jwt({ sub: '1', ...(options.claims || {}) }) : null)
  const auth = { isImpersonating: Boolean(options.impersonating) }
  const browser = Object.assign(new EventTarget(), { setInterval, clearInterval, setTimeout, clearTimeout })
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('window', browser)
  vi.stubGlobal('document', document)
  vi.stubGlobal('navigator', { webdriver: Boolean(options.webdriver) })
  vi.stubGlobal('defineNuxtPlugin', (plugin: unknown) => plugin)
  vi.stubGlobal('useIsIframe', () => Boolean(options.iframe))
  vi.stubGlobal('useRouter', () => ({
    currentRoute,
    afterEach: (fn: typeof after[number]) => { after.push(fn); return () => {} },
  }))
  vi.stubGlobal('useCurrentActor', () => ({
    user, token, isAuthenticated: ref(signedIn), isLocalActorMode: ref(Boolean(options.local)),
  }))
  vi.stubGlobal('useAuthStore', () => auth)
  // The cookie banner's state is deliberately not an input: no stub, so a
  // plugin that started reading it would throw here.
  vi.stubGlobal('useCookieConsent', () => { throw new Error('the heartbeat must not depend on cookie consent') })
  vi.stubGlobal('watch', watch)

  const plugin = (await import('../../plugins/page-activity.client.js')).default
  plugin({
    hook: (name: string, callback: () => void) => hooks.set(name, callback),
    vueApp: { onUnmount: (fn: () => void) => cleanup.push(fn) },
  })
  hooks.get('app:mounted')?.()
  await vi.advanceTimersByTimeAsync(1_000)
  await settle()
  dispose = () => cleanup.forEach(fn => fn())

  return {
    document, user, token, currentRoute,
    async navigate(path: string, name: string, pattern: string) {
      const from = currentRoute.value
      currentRoute.value = route(path, name, pattern)
      after.forEach(fn => fn(currentRoute.value, from))
      await vi.advanceTimersByTimeAsync(1_000)
      await settle()
    },
  }
}

afterEach(async () => {
  dispose()
  dispose = () => {}
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
  sent.fail = false
})

describe('page heartbeat plugin', () => {
  it('reports the page a signed-in tab lands on, whatever the cookie choice', async () => {
    await mount()
    expect(sent.calls).toHaveLength(1)
    expect(sent.calls[0]).toMatchObject({ path: '/home', route: 'home' })
  })

  it('reports each navigation as a pattern, never the address', async () => {
    const app = await mount()
    await app.navigate('/forms/my-secret-form/edit', 'forms-slug-edit', '/forms/:slug()/edit')

    expect(sent.calls.at(-1)).toMatchObject({ path: '/forms/[slug]/edit', route: 'forms-slug-edit' })
    expect(JSON.stringify(sent.calls)).not.toContain('my-secret-form')
  })

  it('beats once a minute while visible and goes quiet when hidden', async () => {
    const app = await mount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent.calls).toHaveLength(2)

    app.document.visibilityState = 'hidden'
    await vi.advanceTimersByTimeAsync(180_000)
    expect(sent.calls).toHaveLength(2)

    app.document.visibilityState = 'visible'
    app.document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(sent.calls).toHaveLength(3)
  })

  it('keeps one tab id for the life of the tab', async () => {
    const app = await mount()
    await app.navigate('/settings', 'settings', '/settings')
    const tabs = new Set(sent.calls.map(call => (call as { tab: string }).tab))
    expect(tabs.size).toBe(1)
  })

  it('stays silent about failures', async () => {
    sent.fail = true
    await expect(mount()).resolves.toBeTruthy()
  })

  it.each([
    ['a signed-out visitor', { signedIn: false }],
    ['staff impersonating (admin token held)', { impersonating: true }],
    ['an impersonation token', { claims: { admin_impersonating: true, impersonator_id: 9 } }],
    ['a moderator impersonation token', { claims: { impersonating: true, impersonator_id: 9 } }],
    ['an embedded form', { iframe: true }],
    ['automation', { webdriver: true }],
    ['the local-actor mode', { local: true }],
  ])('never reports for %s', async (_, options) => {
    const app = await mount(options)
    await vi.advanceTimersByTimeAsync(120_000)
    await app.navigate("/pricing", "pricing", "/pricing")
    expect(sent.calls).toHaveLength(0)
  })

  it('lets a pending beat lapse quietly once the page is gone', async () => {
    const app = await mount()
    app.user.value = { id: 2 }
    await nextTick()

    vi.stubGlobal('document', undefined)
    app.document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sent.calls).toHaveLength(1)

    vi.stubGlobal('document', app.document)
  })

  it('stops as soon as the person signs out', async () => {
    const app = await mount()
    app.user.value = null
    app.token.value = null
    await nextTick()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sent.calls).toHaveLength(1)
  })
})
