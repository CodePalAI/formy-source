// @vitest-environment nuxt
/**
 * Post-auth navigation has to actually land.
 *
 * A user signed in on production, stayed on /login, and got "already
 * authenticated" when she tried again — the API's guest guard rejecting the
 * second attempt because the token minted by the *successful* first one was on
 * the request. The token was stored, the redirect was not: `router.replace()`
 * had failed and nothing downstream noticed.
 *
 * A client-side route change can fail in ways that all look identical to the
 * user (nothing happens): it rejects (the route chunk 404s after a deploy, a
 * guard throws), or it resolves with a failure because the navigation was a
 * no-op. Each is recoverable by loading the destination as a document, so each
 * one has to be. The failures here come from a real router rather than being
 * hand-built, because `isNavigationFailure()` keys off a module-private symbol
 * a fake cannot carry.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createRouter, createMemoryHistory } from 'vue-router'

const blank = { template: '<div />' }

// Hoisted because `mockNuxtImport` factories run before module-level bindings.
const { routerRef, intendedUrlCookie, reloadNuxtAppMock } = vi.hoisted(() => ({
  routerRef: { current: null as any },
  intendedUrlCookie: { value: null as string | null },
  reloadNuxtAppMock: vi.fn(),
}))

mockNuxtImport('useRouter', () => () => routerRef.current)
mockNuxtImport('useCookie', () => () => intendedUrlCookie)
mockNuxtImport('reloadNuxtApp', () => reloadNuxtAppMock)

vi.mock('~/composables/useWindowMessage', () => ({
  WindowMessageTypes: { AFTER_LOGIN: 'after-login' },
  useWindowMessage: () => ({ send: vi.fn(() => Promise.resolve(true)) }),
}))

const buildRouter = (homeComponent: any = blank) => createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/login', name: 'login', component: blank },
    { path: '/home', name: 'home', component: homeComponent },
    { path: '/elsewhere', name: 'elsewhere', component: blank },
    { path: '/welcome', name: 'welcome', component: blank },
    { path: '/forms/create', name: 'forms-create', component: blank },
  ],
})

const navigateAfterAuth = async (args = {}) => {
  const { usePostAuthNavigation } = await import('~/composables/usePostAuthNavigation')
  return usePostAuthNavigation().navigateAfterAuth(args)
}

describe('navigateAfterAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    intendedUrlCookie.value = null
  })

  it('keeps selected template and comparison reference on document-navigation recovery', async () => {
    const router = buildRouter()
    router.beforeEach(to => to.name === 'forms-create' ? false : true)
    routerRef.current = router
    await router.replace('/login')

    await navigateAfterAuth({ isNewUser: true, template: 'price-quote-form-template', templateRef: 'compare_jotform' })

    expect(reloadNuxtAppMock).toHaveBeenCalledWith({
      path: '/forms/create?template=price-quote-form-template&ref=compare_jotform',
    })
    expect(intendedUrlCookie.value).toBeNull()
  })

  it('does nothing extra when the route change lands', async () => {
    const router = buildRouter()
    routerRef.current = router
    await router.replace('/login')

    await navigateAfterAuth()

    expect(router.currentRoute.value.path).toBe('/home')
    expect(reloadNuxtAppMock).not.toHaveBeenCalled()
  })

  it('loads the destination as a document when the route change rejects', async () => {
    // What a 404 on the /home chunk looks like from here.
    const router = buildRouter(() => Promise.reject(new Error('Failed to fetch dynamically imported module')))
    routerRef.current = router
    await router.replace('/login')

    await navigateAfterAuth()

    // The entry marker has to survive the document navigation: it is the only
    // record that nobody asked for the dashboard in particular, and losing it
    // strands an account with no forms on a dashboard that has nothing to show.
    expect(reloadNuxtAppMock).toHaveBeenCalledWith({ path: '/home?entry=default' })
  })

  it('recovers from a no-op navigation instead of leaving the user in place', async () => {
    // Already on the destination: vue-router reports "duplicated" and stays put,
    // which is indistinguishable from the redirect never having been asked for.
    const router = buildRouter()
    routerRef.current = router
    await router.replace('/home?entry=default')

    await navigateAfterAuth()

    expect(reloadNuxtAppMock).toHaveBeenCalledWith({ path: '/home?entry=default' })
  })

  it('leaves a superseded navigation alone', async () => {
    // "cancelled" means something newer is already taking the user somewhere;
    // reloading would throw that away.
    const real = buildRouter()
    await real.replace('/login')
    routerRef.current = {
      resolve: real.resolve.bind(real),
      replace: (to: any) => {
        const pending = real.replace(to)
        real.push('/elsewhere')
        return pending
      },
    }

    await navigateAfterAuth()

    expect(reloadNuxtAppMock).not.toHaveBeenCalled()
  })

  it('never rejects, and still places a signed-in user when nothing resolves', async () => {
    routerRef.current = {
      replace: () => { throw new Error('No match for {"name":"home"}') },
      resolve: () => { throw new Error('No match') },
    }

    await expect(navigateAfterAuth()).resolves.not.toThrow()

    expect(reloadNuxtAppMock).toHaveBeenCalledWith({ path: '/home' })
  })
})
