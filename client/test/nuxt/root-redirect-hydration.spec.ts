import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h, nextTick, onMounted, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { createHooks } from 'hookable'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { requestIdleCallback } from '#app/compat/idle-callback'
import rootRedirect from '../../middleware/root-redirect.js'
import LandingHero from '../../components/landing/LandingHero.vue'

// Root hands the "where does this account belong?" question forward rather
// than answering it: at this point nothing here knows whether the account has
// any forms yet.
const DEFAULT_ENTRY = { name: 'home', query: { entry: 'default' } }

const actor = reactive({ authenticated: false, local: false })
const boundaries = vi.hoisted(() => ({
  subdomain: vi.fn().mockResolvedValue(undefined),
  navigate: vi.fn((target: { name: string }) => target),
  showError: vi.fn(),
}))
const newNuxt = (hydrating = true, serverRendered = true) => ({
  isHydrating: hydrating,
  payload: { serverRendered },
  hooks: createHooks(),
  runWithContext: <T,>(callback: () => T) => callback(),
})
let nuxt = newNuxt()
let router: Router

mockNuxtImport('useSubdomainRedirect', () => () => ({ performRedirect: boundaries.subdomain }))
mockNuxtImport('useNuxtApp', () => () => nuxt)
mockNuxtImport('useRouter', () => () => router)
mockNuxtImport('navigateTo', () => boundaries.navigate)
mockNuxtImport('showError', () => boundaries.showError)
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useLandingMotion', () => () => ({ isEnabled: () => false, register: () => {} }))
mockNuxtImport('useRenderDiagnostics', () => () => {})
mockNuxtImport('useHomePerfDebugFlag', () => () => computed(() => false))
mockComponent('NuxtLink', async () => (await import('vue-router')).RouterLink)

const cleanups: Array<() => void> = []
const root = defineComponent({
  setup: () => () => h('main', { 'data-root-page': '' }, [
    h(LandingHero, {
      primaryCta: { to: { name: 'register' }, label: 'Create' },
      ctaWithRef: (ref: string) => ({ name: 'register', query: { ref } }),
      channels: [],
      clusters: [],
    }),
  ]),
})
const home = defineComponent({ setup: () => () => h('main', { 'data-home-page': '' }, 'Dashboard') })
const links = (host: ParentNode) => [...host.querySelectorAll('a.lh-mock-submit-primary, a.lh-mock-submit-secondary')]
  .map(anchor => anchor.getAttribute('href'))

function setupRouter() {
  const currentApp = nuxt
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'index', component: root },
      { path: '/home', name: 'home', component: home },
      { path: '/compare', name: 'compare', component: home },
      { path: '/register', name: 'register', component: home },
      { path: '/templates', name: 'templates', component: home },
      { path: '/forms/create', name: 'forms-create', component: home },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: home },
      { path: '/:pathMatch(.*)*', component: home },
    ],
  })
  // Nuxt emits this before awaiting its route middleware, not after it.
  router.beforeEach(() => currentApp.hooks.callHook('page:loading:start'))
  return router
}

async function cachedRoot() {
  const serverRouter = setupRouter()
  await serverRouter.push('/')
  return renderToString(createSSRApp(RouterView).use(serverRouter))
}

async function resolveHydration() {
  nuxt.isHydrating = false
  await nuxt.hooks.callHook('app:suspense:resolve')
  await new Promise<void>(resolve => requestIdleCallback(() => resolve()))
  await nextTick()
}

async function callMiddleware(path = '/') {
  return rootRedirect(router.resolve(path), router.currentRoute.value)
}

beforeEach(() => {
  vi.clearAllMocks()
  boundaries.subdomain.mockResolvedValue(undefined)
  Object.assign(actor, { authenticated: false, local: false })
  nuxt = newNuxt()
  setupRouter()
})
afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  vi.restoreAllMocks()
})

describe('root redirect with real router, hero SSR and Vue hydration', () => {
  it.each(['owner', 'local'] as const)('hydrates cached anonymous HTML before the intended %s dashboard redirect', async (mode) => {
    const cached = await cachedRoot()
    const expectedLinks = links(new DOMParser().parseFromString(cached, 'text/html'))
    expect(expectedLinks).toHaveLength(2)
    actor.authenticated = mode === 'owner'
    actor.local = mode === 'local'
    // Local mode has an authenticated SSR of its own; the owner case is the
    // actual cached-anonymous scenario. Both must defer route replacement.
    const html = mode === 'local' ? await cachedRoot() : cached
    const clientRouter = setupRouter()
    clientRouter.beforeEach((to, from) => rootRedirect(to, from))
    await clientRouter.push('/')
    const initialPath = clientRouter.currentRoute.value.path

    const warnings: string[] = []
    const errors = vi.spyOn(console, 'error')
    let completed: Promise<void> | undefined
    const app = createSSRApp(defineComponent({
      setup() {
        onMounted(() => { completed = resolveHydration() })
        return () => h(RouterView)
      },
    })).use(clientRouter)
    app.config.warnHandler = warning => warnings.push(warning)
    const host = document.createElement('div')
    host.innerHTML = html
    const cachedPage = host.firstElementChild
    document.body.appendChild(host)
    cleanups.push(() => { app.unmount(); host.remove() })
    app.mount(host)
    expect(warnings).toEqual([])
    expect(initialPath).toBe('/')
    expect(host.querySelector('[data-root-page]')).toBe(cachedPage)
    expect(links(host)).toEqual(mode === 'local'
      ? ['/forms/create?from=hero', '/forms/create'] : expectedLinks)
    await completed
    expect(clientRouter.currentRoute.value.path).toBe('/home')
    expect(host.querySelector('[data-home-page]')).not.toBeNull()
    expect(warnings).toEqual([])
    expect(errors).not.toHaveBeenCalled()
  })

  it('returns before readiness, without registering repeated hooks or repeated redirects', async () => {
    actor.authenticated = true
    await router.push('/')
    const register = vi.spyOn(nuxt.hooks, 'hookOnce')
    const replace = vi.spyOn(router, 'replace')
    expect(await callMiddleware()).toBeUndefined()
    expect(await callMiddleware()).toBeUndefined()
    expect(boundaries.navigate).not.toHaveBeenCalled()
    expect(register.mock.calls.filter(([name]) => name === 'app:suspense:resolve')).toHaveLength(1)
    await resolveHydration()
    await resolveHydration()
    expect(replace).toHaveBeenCalledExactlyOnceWith(DEFAULT_ENTRY)
  })

  it('does not hijack a navigation started before readiness even if the current route is still root', async () => {
    actor.authenticated = true
    await router.push('/')
    await callMiddleware()
    const replace = vi.spyOn(router, 'replace')
    let release = () => {}
    let reached = () => {}
    const entered = new Promise<void>(resolve => { reached = resolve })
    const destinationReady = new Promise<void>(resolve => { release = resolve })
    router.beforeResolve(() => { reached(); return destinationReady })
    const leaving = router.push('/compare')
    await entered
    expect(router.currentRoute.value.path).toBe('/')
    await resolveHydration()
    expect(replace).not.toHaveBeenCalled()
    release()
    await leaving
    expect(router.currentRoute.value.path).toBe('/compare')
  })

  it('does not resurrect a cancelled callback after navigation away and back to root', async () => {
    actor.authenticated = true
    await router.push('/')
    const register = vi.spyOn(nuxt.hooks, 'hookOnce')
    await callMiddleware()
    await router.push('/compare')
    await router.push('/')
    await callMiddleware()
    const replace = vi.spyOn(router, 'replace')
    await resolveHydration()
    expect(replace).not.toHaveBeenCalled()
    expect(register.mock.calls.filter(([name]) => name === 'app:suspense:resolve')).toHaveLength(1)
  })

  it('does not hijack navigation waiting inside an earlier Nuxt middleware guard', async () => {
    actor.authenticated = true
    await router.push('/')
    let release = () => {}
    let reached = () => {}
    const entered = new Promise<void>(resolve => { reached = resolve })
    const destinationReady = new Promise<void>(resolve => { release = resolve })
    router.beforeEach(async (to) => {
      await nuxt.hooks.callHook('page:loading:start')
      if (to.path === '/compare') {
        reached()
        await destinationReady
      }
    })
    await callMiddleware()
    const replace = vi.spyOn(router, 'replace')
    const leaving = router.push('/compare')
    await entered
    await resolveHydration()
    release()
    await leaving
    expect(replace).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/compare')
  })

  it('does not overwrite navigation started in the same turn as hydration completion', async () => {
    actor.authenticated = true
    await router.push('/')
    await callMiddleware()
    const replace = vi.spyOn(router, 'replace')
    const leaving = router.push('/compare')
    await resolveHydration()
    await leaving
    expect(replace).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/compare')
  })

  it.each(['logout', 'local-exit'] as const)('rechecks live actor state after %s before readiness', async (mode) => {
    actor.authenticated = mode === 'logout'
    actor.local = mode === 'local-exit'
    await router.push('/')
    await callMiddleware()
    Object.assign(actor, { authenticated: false, local: false })
    await resolveHydration()
    expect(router.currentRoute.value.path).toBe('/')
    expect(boundaries.navigate).not.toHaveBeenCalled()
  })

  it('preserves a guest root and does not install a later login redirect watcher', async () => {
    await router.push('/')
    const register = vi.spyOn(nuxt.hooks, 'hookOnce')
    await callMiddleware()
    expect(register).not.toHaveBeenCalled()
    actor.authenticated = true
    await resolveHydration()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it.each([
    { hydrating: false, serverRendered: true, local: false },
    { hydrating: true, serverRendered: false, local: false },
    { hydrating: false, serverRendered: true, local: true },
    { hydrating: true, serverRendered: false, local: true },
  ])('immediately redirects without SSR hydration: $hydrating/$serverRendered/local=$local', async (mode) => {
    actor.authenticated = !mode.local
    actor.local = mode.local
    nuxt = newNuxt(mode.hydrating, mode.serverRendered)
    await router.push('/compare')
    const register = vi.spyOn(nuxt.hooks, 'hookOnce')
    expect(await callMiddleware()).toEqual(DEFAULT_ENTRY)
    expect(boundaries.navigate).toHaveBeenCalledExactlyOnceWith(DEFAULT_ENTRY)
    expect(register).not.toHaveBeenCalled()
  })

  it('preserves the subdomain redirect before inspecting actor or hydration', async () => {
    const failure = new Error('subdomain redirect failed')
    boundaries.subdomain.mockRejectedValueOnce(failure)
    actor.authenticated = true
    const register = vi.spyOn(nuxt.hooks, 'hookOnce')
    await expect(callMiddleware()).rejects.toBe(failure)
    expect(boundaries.subdomain).toHaveBeenCalledExactlyOnceWith({ skipIfIframe: false })
    expect(register).not.toHaveBeenCalled()
    expect(boundaries.navigate).not.toHaveBeenCalled()
  })

  it('does not add root navigation on another marketing route', async () => {
    actor.authenticated = true
    await router.push('/compare')
    await callMiddleware('/compare')
    await resolveHydration()
    expect(router.currentRoute.value.path).toBe('/compare')
    expect(boundaries.subdomain).toHaveBeenCalledExactlyOnceWith({ skipIfIframe: false })
    expect(boundaries.navigate).not.toHaveBeenCalled()
  })

  it('does not replace a failed initial render when Nuxt releases hydration through app:error', async () => {
    actor.authenticated = true
    await router.push('/')
    await callMiddleware()
    await nuxt.hooks.callHook('app:error', new Error('initial render unavailable'))
    const replace = vi.spyOn(router, 'replace')
    await resolveHydration()
    expect(replace).not.toHaveBeenCalled()
  })

  it('surfaces a deferred router rejection through Nuxt error handling without rejecting the readiness hook', async () => {
    actor.authenticated = true
    await router.push('/')
    await callMiddleware()
    const failure = new Error('dashboard chunk unavailable')
    vi.spyOn(router, 'replace').mockRejectedValueOnce(failure)
    await expect(resolveHydration()).resolves.toBeUndefined()
    expect(boundaries.showError).toHaveBeenCalledExactlyOnceWith(failure)
  })

  it('does not share pending work between Nuxt instances', async () => {
    actor.authenticated = true
    await router.push('/')
    await callMiddleware()
    const first = nuxt
    const firstRouter = router
    nuxt = newNuxt()
    setupRouter()
    await router.push('/')
    await callMiddleware()
    await resolveHydration()
    expect(router.currentRoute.value.path).toBe('/home')
    expect(firstRouter.currentRoute.value.path).toBe('/')
    first.isHydrating = false
    await first.hooks.callHook('app:suspense:resolve')
    await new Promise<void>(resolve => requestIdleCallback(() => resolve()))
    expect(firstRouter.currentRoute.value.path).toBe('/home')
  })
})
