import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import PublicFormPage from '../../pages/forms/[slug]/index.vue'
import FormShowPage from '../../pages/forms/[slug]/show.vue'

const state = vi.hoisted(() => ({ route: null as unknown }))
const api = vi.hoisted(() => {
  const pending = () => new Promise(() => {})
  return {
    get: vi.fn(pending),
    post: vi.fn(pending),
    put: vi.fn(pending),
    patch: vi.fn(pending),
    delete: vi.fn(pending),
  }
})
vi.mock('~/api/base', () => ({ apiService: api }))
// The public page pulls in Stripe's composable, which imports useI18n from
// #imports; the nuxt test environment cannot resolve that. No payment here.
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))
// A missing form renders <LazyNotFoundForm />, and a shallow mount loads an
// async component to stub it (@vue/test-utils, createStub), without waiting
// for it. The real component imports /img/icons/404.png, which resolves
// through useRuntimeConfig and needs `window`: a load that finished after this
// file's environment was torn down failed CI twice (REL-0212, REL-0212e). Its
// content is not this file's subject (not-found-form-ssr.spec.ts renders it),
// so it loads at once as an empty component.
vi.mock('~/components/pages/NotFoundForm.vue', () => ({
  default: { name: 'NotFoundForm', render: () => null },
}))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated: ref(true) }))
mockNuxtImport('useCurrentWorkspace', () => () => ({ current: ref({ id: 1 }) }))
// Pinia's stores and a few app composables are not registered under Vitest
// (nuxt.config.ts drops every module); the pages only need them to exist.
vi.stubGlobal('useAppStore', () => ({}))
vi.stubGlobal('useWorkingFormStore', () => ({ set: () => {}, reset: () => {} }))
vi.stubGlobal('useDarkMode', () => ref(false))
vi.stubGlobal('useIsIframe', () => ref(false))
vi.stubGlobal('useAppDirection', () => ({ isRtl: ref(true), direction: ref('rtl'), language: ref('he') }))
vi.stubGlobal('useBreadcrumbs', () => ({ dashboardCrumb: () => ({}), formCrumb: () => ({}) }))
vi.stubGlobal('useSubmissionsTour', () => ({ startTour: () => {} }))
vi.stubGlobal('useOpnSeoMeta', () => {})

// The app's own two routes, matched by vue-router itself, which hands a page
// its params decoded: "/forms/x%2Fview" gives the slug "x/view".
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/forms/:slug', name: 'forms-slug', component: PublicFormPage },
    { path: '/forms/:slug/show', name: 'forms-slug-show', component: FormShowPage },
  ],
})
const open = (path: string) => {
  state.route = router.resolve(path)
}
const requested = () => Object.values(api).flatMap(method => method.mock.calls.map(([url]) => String(url)))

beforeEach(() => Object.values(api).forEach(method => method.mockClear()))

/**
 * Encoded again, the decoded slug "x/view" is "x%2Fview", which the API
 * decodes before it routes: the request would reach another API route, with
 * the visitor's session, instead of a form.
 */
describe('a form address whose slug holds a "/"', () => {
  it('is a missing form on the public page, and asks the API nothing', async () => {
    open('/forms/x%2Fview')
    expect(state.route).toMatchObject({ name: 'forms-slug', params: { slug: 'x/view' } })
    const errors: unknown[] = []
    // A page's setup error goes to the app's error handler (Nuxt's error page).
    // Since @nuxt/test-utils 3.23, mountSuspended also rejects with that same
    // error object, so it can arrive here twice; the mount is never awaited.
    mountSuspended(PublicFormPage, {
      shallow: true,
      global: { config: { errorHandler: (error: unknown) => { errors.push(error) } } },
    }).catch(error => errors.push(error))
    await vi.waitFor(() => expect(errors.length).toBeGreaterThanOrEqual(1))
    await flushPromises()
    // One error, and it is the 404.
    expect(new Set(errors).size).toBe(1)
    for (const error of errors) expect(error).toMatchObject({ statusCode: 404 })
    await flushPromises()
    expect(requested()).toEqual([])
  })

  it('sends nothing built from that slug from a signed-in form page', async () => {
    open('/forms/x%2Fmobile-editor-email/show')
    expect(state.route).toMatchObject({ name: 'forms-slug-show', params: { slug: 'x/mobile-editor-email' } })
    await mountSuspended(FormShowPage, { shallow: true })
    await flushPromises()
    expect(requested().filter(url => /mobile-editor-email|\/forms\/x/.test(url))).toEqual([])
  })

  it('still loads an ordinary slug on that page', async () => {
    open('/forms/contact-a1b2c3/show')
    await mountSuspended(FormShowPage, { shallow: true })
    await flushPromises()
    expect(requested()).toContain('/open/forms/contact-a1b2c3')
  })
})
