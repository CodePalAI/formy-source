import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { QueryClient } from '@tanstack/vue-query'
import { authoringQueryKey } from '../../lib/audit/routes.js'

const injected = vi.hoisted(() => ({ queryClient: null as QueryClient | null }))
vi.mock('@tanstack/vue-query', async (original) => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => injected.queryClient,
}))

function route(path = '/forms/create', name = 'forms-create', query: Record<string, string> = {}) {
  return { path, name, query, fullPath: path + (Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''), params: { slug: path.split('/')[2] } }
}

async function tracker(initial = route(), options: { guest?: boolean, pendingActor?: boolean, iframe?: boolean, admin?: boolean, moderator?: boolean, templateEditor?: boolean, blocked?: boolean, impersonating?: boolean } = {}) {
  vi.resetModules()
  const hooks = new Map<string, Array<() => void>>()
  const unmount: Array<() => void> = []
  const afterNavigation: Array<(to: ReturnType<typeof route>, from: ReturnType<typeof route>, failure?: Error) => void> = []
  const user = ref(options.guest || options.pendingActor ? null : { id: 1, admin: options.admin, moderator: options.moderator, template_editor: options.templateEditor, is_blocked: options.blocked })
  const token = ref(options.guest ? null : 'synthetic-bearer')
  const authenticated = ref(!options.guest)
  const auth = reactive({ isImpersonating: Boolean(options.impersonating) })
  const currentRoute = shallowRef(initial)
  const browser = Object.assign(new EventTarget(), {
    location: new URL(initial.fullPath, 'https://example.test'),
    innerWidth: 1280, innerHeight: 800,
  })
  const document = Object.assign(new EventTarget(), {
    cookie: '', title: 'PRIVATE TITLE', referrer: 'https://example.test/forms/PRIVATE-REFERRER',
    visibilityState: 'visible',
  })
  const fetch = vi.fn().mockResolvedValue({ ok: true })
  const sendBeacon = vi.fn().mockReturnValue(true)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  injected.queryClient = queryClient
  vi.stubGlobal('window', browser)
  vi.stubGlobal('document', document)
  vi.stubGlobal('location', browser.location)
  vi.stubGlobal('navigator', { sendBeacon })
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('defineNuxtPlugin', (plugin: unknown) => plugin)
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test', audit: { tracking: true } } }))
  vi.stubGlobal('useRouter', () => ({ currentRoute, afterEach: (callback: typeof afterNavigation[number]) => afterNavigation.push(callback) }))
  vi.stubGlobal('useIsIframe', () => Boolean(options.iframe))
  vi.stubGlobal('useCurrentActor', () => ({ user, token, isAuthenticated: authenticated }))
  vi.stubGlobal('useAuthStore', () => auth)
  const { createCheckoutEvidence } = await import('../../lib/billing/checkout-evidence')
  const productEvents = vi.fn()
  const journeyEvents = vi.fn()
  vi.stubGlobal('useAmplitude', () => ({ logEvent: journeyEvents }))
  vi.stubGlobal('useCheckoutEvidence', () => createCheckoutEvidence({
    logEvent: productEvents,
    allowed: () => !options.admin && !options.moderator && !options.templateEditor && !options.blocked && !options.impersonating,
  }))
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('nextTick', nextTick)
  const plugin = (await import('../../plugins/audit-tracker.client.js')).default
  plugin({
    hook: (name: string, callback: () => void) => hooks.set(name, [...hooks.get(name) || [], callback]),
    vueApp: { onUnmount: (callback: () => void) => unmount.push(callback) },
  })

  function hook(name: string) {
    hooks.get(name)?.forEach(callback => callback())
  }
  async function navigate(to: ReturnType<typeof route>, finish = true, failure?: Error) {
    const from = currentRoute.value
    if (!failure) {
      currentRoute.value = to
      browser.location = new URL(to.fullPath, 'https://example.test')
    }
    afterNavigation.forEach(callback => callback(to, from, failure))
    await nextTick()
    if (finish) hook('page:finish')
    await nextTick()
  }
  function seed(slug = 'PRIVATE-SLUG', id = 42, scope = 'private') {
    queryClient.setQueryData(['forms', scope, 'slug', slug], { id, slug, title: 'PRIVATE TITLE', properties: ['PRIVATE ANSWER'] })
  }
  function payloads() {
    return fetch.mock.calls.map(([, request]) => JSON.parse(request.body))
  }
  return {
    hook, navigate, seed, payloads, fetch, sendBeacon, browser, document, productEvents, journeyEvents,
    queryClient, user, token, authenticated, auth, currentRoute,
    dispose: () => { unmount.forEach(callback => callback()); queryClient.clear() },
  }
}

let active: Awaited<ReturnType<typeof tracker>> | undefined
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(1000) })
afterEach(() => { active?.dispose(); active = undefined; vi.unstubAllGlobals(); vi.useRealTimers() })

describe('authoring tracker lifecycle and transport', () => {
  it.each([true, false])('redacts signing entry and exit without a same-origin Referer leak (guest=%s)', async (guest) => {
    active = await tracker(route('/signing/inert-payload.inert-mac', 'signing-token', { token: 'inert-query-secret' }), { guest })
    active.browser.location.hash = 'inert-fragment'
    active.document.title = 'Signing'
    active.document.referrer = 'https://example.test/signing/inert-referrer.inert-mac?signature=inert-reference-secret'
    const { configureAuditTracking } = await import('../../lib/audit/track.js')
    configureAuditTracking({ baseUrl: active.browser.location.origin })

    active.hook('app:mounted')
    active.hook('page:finish')
    vi.setSystemTime(2600)
    active.browser.dispatchEvent(new Event('pagehide'))

    const beacons = await Promise.all(active.sendBeacon.mock.calls.map(([, blob]) => blob.text().then(JSON.parse)))
    const payloads = [...active.payloads(), ...beacons]
    expect(payloads).toHaveLength(2)
    for (const payload of payloads) {
      expect(payload.path).toBe('/signing/[redacted]')
      expect(new URL(payload.url).pathname).toBe('/signing/[redacted]')
    }
    for (const secret of ['inert-payload.inert-mac', 'inert-query-secret', 'inert-fragment', 'inert-referrer.inert-mac', 'inert-reference-secret']) {
      expect(JSON.stringify(payloads)).not.toContain(secret)
    }
    expect(payloads[0].properties).toEqual({ route: 'signing-token' })
    expect(payloads[1]).toMatchObject({ duration_ms: 1600, properties: { phase: 'exit' } })
    expect(active.sendBeacon).not.toHaveBeenCalled()
    expect(active.fetch).toHaveBeenCalledTimes(2)
    for (const [url, request] of active.fetch.mock.calls) {
      expect(url).toBe('https://example.test/audit/events')
      expect(request).toMatchObject({ keepalive: true, referrerPolicy: 'no-referrer' })
    }
  })

  it.each([false, true])('redacts direct emitter paths and URL fallbacks (explicit=%s)', async (explicit) => {
    active = await tracker(route('/signing/inert-fallback.inert-mac', 'signing-token'), { guest: true })
    const { trackAuditEvent } = await import('../../lib/audit/track.js')
    trackAuditEvent('navigation.page_view', explicit ? {
      url: 'https://example.test/signing/inert-explicit.inert-mac',
      path: '/signing/inert-explicit.inert-mac',
    } : {}, { beacon: true })

    const beacons = await Promise.all(active.sendBeacon.mock.calls.map(([, blob]) => blob.text().then(JSON.parse)))
    expect([...active.payloads(), ...beacons]).toEqual([
      expect.objectContaining({
        url: 'https://example.test/signing/[redacted]',
        path: '/signing/[redacted]',
      }),
    ])
    expect(active.sendBeacon).not.toHaveBeenCalled()
    expect(active.fetch.mock.calls[0][1]).toMatchObject({ keepalive: true, referrerPolicy: 'no-referrer' })
  })

  it('retains guest beacon delivery for ordinary public navigation', async () => {
    active = await tracker(route('/compare', 'compare'), { guest: true })
    active.hook('app:mounted')
    expect(active.sendBeacon).toHaveBeenCalledOnce()
    expect(active.fetch).not.toHaveBeenCalled()
    expect(JSON.parse(await active.sendBeacon.mock.calls[0][1].text())).toMatchObject({
      event: 'navigation.page_view',
      url: 'https://example.test/compare',
      path: '/compare',
    })
  })

  it.each([
    ['/pricing', 'pricing', 'pricing.viewed'],
    ['/subscriptions/success', 'subscriptions-success', 'checkout.return_viewed'],
    ['/subscriptions/error', 'subscriptions-error', 'checkout.return_viewed'],
  ])('keeps %s distinct from starts, opened checkouts and payment evidence', async (path, name, event) => {
    active = await tracker(route(path, name, { token: 'PRIVATE TOKEN' }))
    active.hook('app:mounted')
    active.hook('page:finish')
    expect(active.payloads()).toHaveLength(1)
    expect(active.payloads()[0]).toMatchObject({
      event, path, url: path,
      properties: { checkout_contract: 'checkout-evidence-v1' },
    })
    expect(JSON.stringify(active.payloads())).not.toContain('PRIVATE')
    expect(active.productEvents).toHaveBeenCalledOnce()
  })

  it('emits one entry for mount/router/page-ready and no same-path search content', async () => {
    active = await tracker()
    active.hook('app:mounted')
    active.hook('page:finish')
    await active.navigate(route())
    await active.navigate(route('/forms/create', 'forms-create', { q: 'PRIVATE ANSWER', token: 'PRIVATE TOKEN' }))
    expect(active.payloads()).toHaveLength(1)
    expect(active.payloads()[0]).toEqual({
      event: 'navigation.page_view', url: '/forms/create', path: '/forms/create',
      visitor_id: expect.any(String),
      properties: { route: 'forms-create', phase: 'enter', audit_contract: 'authoring-v1' },
    })
    expect(active.fetch.mock.calls[0][1]).toMatchObject({
      keepalive: true, referrerPolicy: 'no-referrer', credentials: 'omit',
      headers: { Authorization: 'Bearer synthetic-bearer' },
    })
  })

  it('waits for a successful matching private load, then ignores cache refreshes and autosaves', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    active.hook('app:mounted')
    expect(active.payloads()).toEqual([])
    active.seed('PRIVATE-SLUG', 42, 'public')
    expect(active.payloads()).toEqual([])
    active.queryClient.setQueryData(authoringQueryKey('PRIVATE-SLUG'), { id: 42, slug: 'wrong-form' })
    expect(active.payloads()).toEqual([])
    active.seed()
    active.seed()
    expect(active.payloads()).toHaveLength(1)
    expect(active.payloads()[0]).toMatchObject({ url: '/forms/[form]/edit', target_id: '42' })
    expect(JSON.stringify(active.payloads())).not.toContain('PRIVATE')
  })

  it('does not count stale data while refetching or after a failed load', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    active.seed()
    let reject: (reason: Error) => void = () => {}
    const pending = active.queryClient.fetchQuery({
      queryKey: authoringQueryKey('PRIVATE-SLUG'),
      queryFn: () => new Promise((_resolve, fail) => { reject = fail }),
    }).catch(() => undefined)
    active.hook('app:mounted')
    expect(active.payloads()).toEqual([])
    reject(new Error('access denied'))
    await pending
    expect(active.payloads()).toEqual([])
  })

  it('does not count a private response that arrives after navigation away', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    active.hook('app:mounted')
    await active.navigate(route('/forms/respondent', 'forms-slug'))
    active.seed()
    expect(active.payloads()).toEqual([])
    expect(active.sendBeacon).not.toHaveBeenCalled()
  })

  it('waits for page readiness and counts different forms without retaining their slugs', async () => {
    active = await tracker()
    active.hook('app:mounted')
    active.seed('first', 41)
    active.seed('second', 42)
    await active.navigate(route('/forms/first/edit', 'forms-slug-edit'), false)
    expect(active.payloads()).toHaveLength(1)
    active.hook('page:loading:end')
    await active.navigate(route('/forms/second/edit', 'forms-slug-edit'))
    expect(active.payloads().map(payload => payload.url)).toEqual(['/forms/create', '/forms/[form]/edit', '/forms/[form]/edit'])
    expect(active.payloads().map(payload => payload.target_id)).toEqual([undefined, '41', '42'])
  })

  it('does not duplicate entries when the same actor or bearer token is refreshed', async () => {
    active = await tracker()
    active.hook('app:mounted')
    active.user.value = { id: 1, admin: false, moderator: false, template_editor: false, is_blocked: false }
    active.token.value = 'refreshed-synthetic-bearer'
    await nextTick()
    active.hook('page:loading:end')
    expect(active.payloads()).toHaveLength(1)
    vi.setSystemTime(3000)
    active.browser.dispatchEvent(new Event('pagehide'))
    expect(active.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer refreshed-synthetic-bearer')
  })

  it('accepts the first actor resolution when the same bearer already loaded the private form', async () => {
    active = await tracker(route('/forms/first/edit', 'forms-slug-edit'), { pendingActor: true })
    active.seed('first', 41)
    active.hook('app:mounted')
    expect(active.payloads()).toHaveLength(0)
    active.user.value = { id: 1, admin: false, moderator: false, template_editor: false, is_blocked: false }
    await nextTick()
    expect(active.payloads()).toHaveLength(1)
    expect(active.payloads()[0].target_id).toBe('41')
  })

  it('discards a queued callback when a newer route has already replaced it', async () => {
    active = await tracker(route('/home', 'home'))
    active.hook('app:mounted')
    const navigation = active.navigate(route('/pricing', 'pricing'), false)
    active.currentRoute.value = route('/forms/PRIVATE-SLUG', 'forms-slug')
    active.browser.location = new URL('/forms/PRIVATE-SLUG', 'https://example.test')
    await navigation
    expect(active.payloads()).toHaveLength(1)
  })

  it('requires fresh private data after an account switch, even for another cached route', async () => {
    active = await tracker(route('/forms/first/edit', 'forms-slug-edit'))
    active.seed('first', 41)
    active.seed('second', 42)
    active.hook('app:mounted')
    active.user.value = { id: 2, admin: undefined, moderator: undefined, template_editor: undefined, is_blocked: undefined }
    await nextTick()
    await active.navigate(route('/forms/second/edit', 'forms-slug-edit'))
    expect(active.payloads()).toHaveLength(1)
    active.seed('second', 42)
    expect(active.payloads()).toHaveLength(2)
    expect(active.payloads()[1].target_id).toBe('42')
  })

  it('keeps authenticated exit identity and phase without a beacon or duplicate entry', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/show/share', 'forms-slug-show-share'))
    active.seed()
    active.hook('app:mounted')
    vi.setSystemTime(2600)
    active.document.visibilityState = 'hidden'
    active.document.dispatchEvent(new Event('visibilitychange'))
    active.browser.dispatchEvent(new Event('pagehide'))
    expect(active.payloads().map(payload => payload.properties.phase)).toEqual(['enter', 'exit'])
    expect(active.payloads()[1].duration_ms).toBe(1600)
    expect(active.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer synthetic-bearer')
    expect(active.sendBeacon).not.toHaveBeenCalled()
    expect(JSON.stringify(active.payloads())).not.toContain('PRIVATE')
  })

  it('allows only content-free guest creation and does not anonymously send authenticated routes', async () => {
    active = await tracker(route('/forms/create/guest', 'forms-create-guest'), { guest: true })
    active.hook('app:mounted')
    expect(active.payloads()).toHaveLength(1)
    expect(active.payloads()[0].target_id).toBeUndefined()
    expect(active.fetch.mock.calls[0][1].headers.Authorization).toBeUndefined()
    expect(active.sendBeacon).not.toHaveBeenCalled()
    await active.navigate(route('/forms/create', 'forms-create'))
    active.seed()
    await active.navigate(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    expect(active.payloads()).toHaveLength(1)
  })

  it.each([{ admin: true }, { moderator: true }, { admin: false, moderator: false, templateEditor: true }, { blocked: true }, { impersonating: true }])('suppresses staff and impersonation %o', async (options) => {
    active = await tracker(route(), options)
    active.hook('app:mounted')
    await active.navigate(route('/forms/create/guest', 'forms-create-guest'))
    active.seed()
    await active.navigate(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    vi.setSystemTime(3000)
    active.browser.dispatchEvent(new Event('pagehide'))
    expect(active.payloads()).toEqual([])
    expect(active.sendBeacon).not.toHaveBeenCalled()
  })

  it('invalidates pending private tracking on template-editor privilege changes and suppresses exits', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'), { admin: false, moderator: false, templateEditor: false })
    active.hook('app:mounted')
    let resolve: (value: { id: number, slug: string }) => void = () => {}
    const pending = active.queryClient.fetchQuery({
      queryKey: authoringQueryKey('PRIVATE-SLUG'),
      queryFn: () => new Promise<{ id: number, slug: string }>(done => { resolve = done }),
    })
    active.user.value!.template_editor = true
    await nextTick()
    resolve({ id: 42, slug: 'PRIVATE-SLUG' })
    await pending
    active.hook('page:loading:end')
    expect(active.payloads()).toEqual([])

    active.user.value!.template_editor = false
    await nextTick()
    active.hook('page:finish')
    expect(active.payloads()).toEqual([])
    active.seed()
    expect(active.payloads()).toHaveLength(1)

    active.user.value!.template_editor = true
    await nextTick()
    vi.setSystemTime(3000)
    active.browser.dispatchEvent(new Event('pagehide'))
    expect(active.payloads()).toHaveLength(1)
    expect(active.sendBeacon).not.toHaveBeenCalled()
  })

  it('disables the emitter in an iframe before creating an audit visitor cookie', async () => {
    active = await tracker(route(), { iframe: true })
    active.hook('app:mounted')
    const { trackAuditEvent } = await import('../../lib/audit/track.js')
    trackAuditEvent('navigation.page_view')
    expect(active.payloads()).toEqual([])
    expect(active.sendBeacon).not.toHaveBeenCalled()
    expect(active.document.cookie).toBe('')
  })

  it('drops pending authoring navigation and exit after logout', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    active.hook('app:mounted')
    active.user.value = null
    active.token.value = null
    active.authenticated.value = false
    await nextTick()
    active.seed()
    vi.setSystemTime(3000)
    active.browser.dispatchEvent(new Event('pagehide'))
    expect(active.payloads()).toEqual([])
  })

  it('suppresses a previous private referrer while preserving normal navigation', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG', 'forms-slug'))
    active.hook('app:mounted')
    vi.setSystemTime(5000)
    await active.navigate(route('/pricing', 'pricing'))
    expect(active.payloads()).toHaveLength(1)
    expect(active.payloads()[0]).toMatchObject({ event: 'pricing.viewed', url: '/pricing' })
    expect(active.payloads()[0].referrer).toBeUndefined()
    expect(active.payloads()[0].duration_ms).toBeUndefined()
  })

  it('does not count cancelled navigation or fail the product on a network error', async () => {
    active = await tracker()
    active.fetch.mockRejectedValue(new Error('offline'))
    expect(() => active!.hook('app:mounted')).not.toThrow()
    await active.navigate(route('/forms/other/edit', 'forms-slug-edit'), false, new Error('cancelled'))
    await nextTick()
    expect(active.payloads()).toHaveLength(1)
  })

  it('rebuilds an authoring payload even when its caller supplies arbitrary private metadata', async () => {
    active = await tracker(route('/forms/PRIVATE-SLUG/edit', 'forms-slug-edit'))
    const { trackAuditEvent } = await import('../../lib/audit/track.js')
    trackAuditEvent('navigation.page_view', {
      url: '/forms/[form]/edit', path: '/forms/[form]/edit', targetId: 42,
      title: 'PRIVATE TITLE', search: 'PRIVATE ANSWER', referrer: '/forms/PRIVATE-REFERRER',
      properties: { route: 'forms-slug-edit', phase: 'enter', audit_contract: 'authoring-v1', answer: 'PRIVATE ANSWER' },
    })
    expect(active.payloads()).toHaveLength(1)
    expect(JSON.stringify(active.payloads())).not.toContain('PRIVATE')
    expect(active.payloads()[0].properties).toEqual({ route: 'forms-slug-edit', phase: 'enter', audit_contract: 'authoring-v1' })
  })
})

describe('public template listener wiring', () => {
  function selectTemplate() {
    const anchor = {
      hasAttribute: () => false,
      getAttribute: (name: string) => name === 'href' ? '/register?template=public-template' : null,
      closest: (selector: string): object | null => selector === 'a[href]' ? anchor : null,
    }
    const event = new Event('click')
    Object.defineProperties(event, { target: { value: anchor }, button: { value: 0 } })
    active!.document.dispatchEvent(event)
  }

  it.each([true, false])('installs one listener for guest=%s and removes it on unmount', async (guest) => {
    active = await tracker(route('/templates/private-preview', 'templates-slug'), { guest })
    active.hook('app:mounted')
    active.hook('app:mounted')
    selectTemplate()
    const selections = () => active!.payloads().filter(payload => payload.event === 'template.selected')
    expect(selections()).toHaveLength(1)
    expect(selections()[0].properties.source_family).toBe('template_detail_visibility_unknown')
    expect(JSON.stringify(selections())).not.toContain('PRIVATE')
    expect(active.journeyEvents).toHaveBeenCalledOnce()
    expect(active.journeyEvents).toHaveBeenCalledWith('template.selected', {
      template_contract: 'public-template-selection-v1',
      source_family: 'template_detail_visibility_unknown',
    })
    active.dispose()
    selectTemplate()
    expect(selections()).toHaveLength(1)
    expect(active.journeyEvents).toHaveBeenCalledOnce()
  })

  it.each([
    { admin: true }, { moderator: true }, { templateEditor: true }, { blocked: true },
    { impersonating: true }, { pendingActor: true }, { iframe: true },
  ])('does not install or emit eligible selection for %j', async (options) => {
    active = await tracker(route('/templates/private-preview', 'templates-slug'), options)
    active.hook('app:mounted')
    selectTemplate()
    expect(active.payloads().filter(payload => payload.event === 'template.selected')).toEqual([])
    expect(active.journeyEvents).not.toHaveBeenCalled()
  })

  it('rechecks an actor that became excluded after mounting', async () => {
    active = await tracker(route('/templates/private-preview', 'templates-slug'), { guest: true })
    active.hook('app:mounted')
    active.user.value = { id: 1, admin: true, moderator: false, template_editor: false, is_blocked: false }
    active.token.value = 'synthetic-token'
    selectTemplate()
    expect(active.payloads().filter(payload => payload.event === 'template.selected')).toEqual([])
    expect(active.journeyEvents).not.toHaveBeenCalled()
  })
})
