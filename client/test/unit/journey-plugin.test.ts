import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef, watch } from 'vue'
import { QueryClient } from '@tanstack/vue-query'
import { authoringQueryKey } from '../../lib/audit/routes.js'

const injected = vi.hoisted(() => ({ queryClient: null as QueryClient | null }))
vi.mock('@tanstack/vue-query', async (original) => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => injected.queryClient,
}))

const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
const route = (path = '/', name = 'index') => ({
  path, name, fullPath: path,
  params: name.startsWith('forms-slug') ? { slug: path.split('/')[2] } : {},
})
let dispose = () => {}

async function mount(options: { failing?: boolean; guest?: boolean; path?: string; cookie?: string } = {}) {
  vi.resetModules()
  vi.useFakeTimers()
  const hooks = new Map<string, () => void>()
  const cleanup: Array<() => void> = []
  const before: Array<() => void> = []
  const after: Array<(to: ReturnType<typeof route>, from: ReturnType<typeof route>) => void> = []
  const currentRoute = shallowRef(route(options.path || '/'))
  const user = ref(options.guest === false ? { id: 1 } : null)
  const jwt = (id: number) => `header.${btoa(JSON.stringify({ sub: String(id) }))}.signature`
  const token = ref(options.guest === false ? jwt(1) : null)
  const proof = ref(null)
  const browser = Object.assign(new EventTarget(), {
    setInterval, clearInterval, location: new URL('https://example.test'),
  })
  const listeners = vi.spyOn(browser, 'addEventListener')
  let cookie = options.cookie || ''
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible', focused: true,
    hasFocus() { return this.focused },
  })
  Object.defineProperty(document, 'cookie', {
    get: () => cookie,
    set: (value: string) => { cookie = value.includes('Max-Age=0;') ? '' : value.split(';')[0] },
  })
  let contextSequence = 0
  const fetch = vi.fn().mockImplementation((url: string) => Promise.resolve({
    ok: !options.failing, status: options.failing ? 503 : 200,
    json: () => Promise.resolve(url.endsWith('/contexts') ? {
      token: `test-context-${++contextSequence}`, expires_at: new Date(Date.now() + 86400000).toISOString(),
      policy: { enabled: true, replay_enabled: false, public_enabled: true },
    } : { ok: true, policy: { enabled: true, replay_enabled: false, public_enabled: true } }),
  }))
  const queryClient = new QueryClient()
  injected.queryClient = queryClient
  vi.stubGlobal('window', browser)
  vi.stubGlobal('document', document)
  vi.stubGlobal('location', browser.location)
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('defineNuxtPlugin', (plugin: unknown) => plugin)
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test', journey: { enabled: true, replay: false } } }))
  vi.stubGlobal('useRouter', () => ({
    currentRoute,
    beforeEach: (fn: typeof before[number]) => { before.push(fn); return () => {} },
    afterEach: (fn: typeof after[number]) => { after.push(fn); return () => {} },
  }))
  vi.stubGlobal('useCurrentActor', () => ({ user, token, isLocalActorMode: ref(false) }))
  vi.stubGlobal('useAuthStore', () => ({ isImpersonating: false }))
  vi.stubGlobal('useState', () => proof)
  vi.stubGlobal('useIsIframe', () => false)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('nextTick', nextTick)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const plugin = (await import('../../plugins/journey.client.js')).default
  plugin({
    hook: (name: string, callback: () => void) => hooks.set(name, callback),
    vueApp: { onUnmount: (fn: () => void) => cleanup.push(fn) },
  })
  hooks.get('app:mounted')?.()
  await settle()
  dispose = () => { cleanup.forEach(fn => fn()); queryClient.clear() }

  return {
    browser, document, fetch, user, token, jwt, proof, currentRoute, listeners, queryClient,
    events: () => fetch.mock.calls.flatMap(([, request]) => JSON.parse(request.body).events || []),
    bodies: () => fetch.mock.calls.map(([, request]) => JSON.parse(request.body)),
    async navigate(path: string, name = 'page') {
      before.forEach(fn => fn())
      const from = currentRoute.value
      currentRoute.value = route(path, name)
      after.forEach(fn => fn(currentRoute.value, from))
      hooks.get('page:finish')?.()
      await nextTick()
      await settle()
    },
  }
}

afterEach(async () => {
  dispose()
  dispose = () => {}
  await settle()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('nonblocking journey collector', () => {
  it('records a single entry per visit and excludes background time', async () => {
    const app = await mount()
    expect(app.events()).toHaveLength(1)
    expect(app.bodies()[0]).not.toHaveProperty('referrer_host')
    await vi.advanceTimersByTimeAsync(15000)
    app.document.focused = false
    app.browser.dispatchEvent(new Event('blur'))
    await settle()
    await vi.advanceTimersByTimeAsync(120000)
    app.document.focused = true
    app.browser.dispatchEvent(new Event('focus'))
    await settle()
    await vi.advanceTimersByTimeAsync(5000)
    await app.navigate('/pricing', 'pricing')
    const visits = app.events().filter(event => event.type === 'visit')
    expect(new Set(visits.map(event => event.id)).size).toBe(2)
    expect(visits.find(event => event.path === '/' && event.ended)?.active_ms).toBe(20000)
    await app.navigate('/pricing', 'pricing')
    expect(new Set(app.events().map(event => event.id)).size).toBe(2)
    for (const [, request] of app.fetch.mock.calls) {
      expect(request.credentials).toBe('omit')
      expect(request.referrerPolicy).toBe('no-referrer')
    }
  })

  it('associates a guest context only after the actual authenticated user resolves', async () => {
    const app = await mount()
    app.token.value = app.jwt(1)
    await settle()
    expect(app.bodies().filter(body => body.associate)).toHaveLength(0)
    app.user.value = { id: 1 }
    await settle()
    expect(app.bodies().filter(body => body.associate)).toHaveLength(1)
    const claims = app.fetch.mock.calls.filter(([, request]) => JSON.parse(request.body).associate)
    expect(claims[0][1].headers.Authorization).toBe(`Bearer ${app.jwt(1)}`)
    expect(JSON.stringify(app.events())).not.toContain(app.jwt(1))
  })

  it('keeps failed telemetry out of navigation and avoids retry storms', async () => {
    const app = await mount({ failing: true })
    expect(app.fetch).toHaveBeenCalledOnce()
    await app.navigate('/pricing', 'pricing')
    await vi.advanceTimersByTimeAsync(60000)
    expect(app.currentRoute.value.path).toBe('/pricing')
    expect(app.fetch).toHaveBeenCalledOnce()
    expect(console.warn).toHaveBeenCalledOnce()
  })

  it('mounts and reports on a browser without AbortSignal.timeout', async () => {
    // Safari 15.4-15.x passes the plugin's crypto.randomUUID gate but has no
    // AbortSignal.timeout. The call threw inside `app:mounted`, where Nuxt turns
    // any throw into its full-page error screen, so the whole site failed there.
    vi.stubGlobal('AbortSignal', function LegacyAbortSignal() {})
    const app = await mount()
    expect(app.events()).toHaveLength(1)
    const signal = app.fetch.mock.calls[0][1].signal as AbortSignal
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(8000)
    expect(signal.aborted).toBe(true)
  })

  it('does not initialize a context on sensitive or unauthorized pages', async () => {
    const app = await mount({ path: '/signing/PRIVATE' })
    expect(app.fetch).not.toHaveBeenCalled()
    await app.navigate('/forms/private', 'forms-slug')
    expect(app.fetch).not.toHaveBeenCalled()
    await app.navigate('/admin/users', 'admin-users')
    expect(app.fetch).not.toHaveBeenCalled()
  })

  it('closes the previous account with its own bearer and rotates after account switches', async () => {
    const app = await mount({ guest: false })
    const original = app.bodies().find(body => body.events?.length)?.context_token
    app.token.value = app.jwt(2)
    await settle()
    app.user.value = { id: 2 }
    await settle()
    const writes = app.fetch.mock.calls.filter(([, request]) => JSON.parse(request.body).events?.length)
    const oldClose = writes.find(([, request]) => JSON.parse(request.body).events.some(event => event.ended))
    expect(oldClose?.[1].headers.Authorization).toBe(`Bearer ${app.jwt(1)}`)
    const latest = writes.at(-1)
    expect(latest?.[1].headers.Authorization).toBe(`Bearer ${app.jwt(2)}`)
    expect(JSON.parse(latest![1].body).context_token).not.toBe(original)
    expect(app.bodies().filter(body => body.associate)).toHaveLength(0)
  })

  it('does not keep sending identical idle samples', async () => {
    const app = await mount()
    expect(app.listeners.mock.calls.some(([name]) => name === 'scroll')).toBe(false)
    await vi.advanceTimersByTimeAsync(75000)
    const requests = app.fetch.mock.calls.length
    await vi.advanceTimersByTimeAsync(120000)
    expect(app.fetch).toHaveBeenCalledTimes(requests)
    const visits = app.events().filter(event => event.type === 'visit')
    expect(Math.max(...visits.map(event => event.active_ms))).toBe(60000)
  })

  it('refreshes cached rollout policy without rotating the browser identity', async () => {
    const app = await mount({ cookie: `formy_journey=${encodeURIComponent(JSON.stringify({
      token: 'existing-context', actor: 'guest', expires: Date.now() + 86400000,
      policy: { enabled: true, public_enabled: false, replay_enabled: false },
    }))}` })
    expect(app.fetch.mock.calls.some(([url]) => url.endsWith('/contexts'))).toBe(false)
    expect(app.bodies()[0]).toEqual({ context_token: 'existing-context', events: [] })
    app.proof.value = { path: '/forms/example', proof: 'public-proof' }
    await app.navigate('/forms/example', 'forms-slug')
    expect(app.events().some(event => event.path === '/forms/[form]')).toBe(true)
    expect(app.bodies().filter(body => body.events?.length).every(body => body.context_token === 'existing-context')).toBe(true)
  })

  it('bounds fractional active time by the exact serialized observation window', async () => {
    const app = await mount()
    await vi.advanceTimersByTimeAsync(15000)
    vi.spyOn(performance, 'now').mockReturnValue(15000.8)
    app.browser.dispatchEvent(new Event('blur'))
    await settle()
    for (const event of app.events().filter(event => event.type === 'visit')) {
      expect(event.active_ms).toBeLessThanOrEqual(Date.parse(event.observed_at) - Date.parse(event.started_at))
    }
  })

  it('rotates an expired context without blocking or repeatedly sending rejected data', async () => {
    const app = await mount()
    const oldContext = app.bodies().find(body => body.events?.length)?.context_token
    vi.setSystemTime(Date.now() + 86401000)
    await vi.advanceTimersByTimeAsync(15000)
    const latest = app.bodies().filter(body => body.events?.length).at(-1)
    expect(latest?.context_token).not.toBe(oldContext)
    expect(app.currentRoute.value.path).toBe('/')
  })

  it('splits click bursts into the server-approved 50-event batches', async () => {
    const app = await mount()
    const listener = app.listeners.mock.calls.find(([name]) => name === 'click')![1]
    if (typeof listener !== 'function') throw new Error('Expected the registered click listener')
    const target = { tagName: 'BUTTON', closest: (selector: string) => selector.startsWith('button') ? target : null }
    for (let index = 0; index < 61; index++) Reflect.apply(listener, app.browser, [{ isTrusted: true, type: 'click', target }])
    await vi.advanceTimersByTimeAsync(15000)
    expect(app.events().filter(event => event.type === 'click')).toHaveLength(61)
    for (const body of app.bodies()) expect(body.events?.length || 0).toBeLessThanOrEqual(50)
  })

  it('persists a fresh visit window before clicks that resume after a long idle gap', async () => {
    const app = await mount()
    await vi.advanceTimersByTimeAsync(5 * 60000)
    const listener = app.listeners.mock.calls.find(([name]) => name === 'click')![1]
    if (typeof listener !== 'function') throw new Error('Expected the registered click listener')
    const target = { tagName: 'BUTTON', closest: (selector: string) => selector.startsWith('button') ? target : null }
    Reflect.apply(listener, app.browser, [{ isTrusted: true, type: 'click', target }])
    await vi.advanceTimersByTimeAsync(15000)
    const events = app.bodies().filter(body => body.events?.length).at(-1).events
    expect(events.map(event => event.type)).toEqual(['visit', 'click'])
    expect(Date.parse(events[0].observed_at)).toBeGreaterThanOrEqual(Date.parse(events[1].at))
  })

  it('keeps recent interaction in the current session before the next cookie heartbeat', async () => {
    const app = await mount()
    await vi.advanceTimersByTimeAsync(1000)
    await app.navigate('/pricing', 'pricing')
    await vi.advanceTimersByTimeAsync(1799500)
    const listener = app.listeners.mock.calls.find(([name]) => name === 'keydown')![1]
    if (typeof listener !== 'function') throw new Error('Expected the registered activity listener')
    Reflect.apply(listener, app.browser, [{ isTrusted: true, type: 'keydown' }])
    await vi.advanceTimersByTimeAsync(1000)
    await app.navigate('/about', 'about')
    const visits = app.events().filter(event => event.type === 'visit')
    expect(new Set(visits.map(event => event.id)).size).toBe(3)
    expect(new Set(visits.map(event => event.session_id)).size).toBe(1)
  })

  it('keeps one editor visit through background refreshes, renews proof and stops after privacy revocation', async () => {
    const app = await mount({ guest: false })
    const queryKey = authoringQueryKey('example')
    app.queryClient.setQueryData(queryKey, { slug: 'example', journey_context: 'proof-1' })
    await app.navigate('/forms/example/edit', 'forms-slug-edit')
    let finishRefresh: (data: object) => void = () => {}
    const refresh = app.queryClient.fetchQuery({
      queryKey, queryFn: () => new Promise<object>(resolve => { finishRefresh = resolve }),
    })
    await settle()
    expect(app.events().filter(event => event.path === '/forms/[form]/edit' && event.ended)).toHaveLength(0)
    finishRefresh({ slug: 'example', journey_context: 'proof-2' })
    await refresh
    await settle()
    await vi.advanceTimersByTimeAsync(15000)
    const updates = app.events().filter(event => event.path === '/forms/[form]/edit')
    expect(new Set(updates.map(event => event.id)).size).toBe(1)
    expect(updates.at(-1).form_context).toBe('proof-2')
    app.queryClient.setQueryData(queryKey, { slug: 'example', journey_context: null })
    await settle()
    expect(app.events().filter(event => event.path === '/forms/[form]/edit' && event.ended)).toHaveLength(1)
  })

  it('treats returning to the foreground as activity for the session boundary', async () => {
    const app = await mount()
    app.document.focused = false
    app.browser.dispatchEvent(new Event('blur'))
    await vi.advanceTimersByTimeAsync(29 * 60000)
    app.document.focused = true
    app.browser.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(61000)
    const listener = app.listeners.mock.calls.find(([name]) => name === 'keydown')![1]
    if (typeof listener !== 'function') throw new Error('Expected the registered activity listener')
    Reflect.apply(listener, app.browser, [{ isTrusted: true, type: 'keydown' }])
    await settle()
    await vi.advanceTimersByTimeAsync(15000)
    expect(new Set(app.events().filter(event => event.type === 'visit').map(event => event.id)).size).toBe(1)
  })
})
