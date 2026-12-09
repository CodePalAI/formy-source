// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import SigningPage from '../../pages/signing/[token].vue'

const state = vi.hoisted(() => ({ route: null as unknown }))
const api = vi.hoisted(() => {
  const pending = () => new Promise(() => {})
  return { get: vi.fn(pending), post: vi.fn(pending), put: vi.fn(pending), patch: vi.fn(pending), delete: vi.fn(pending) }
})
vi.mock('~/api/base', () => ({ apiService: api }))
vi.mock('~/composables/useJourneyPageContext', () => ({ useJourneyPageContext: () => {} }))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('onBeforeRouteLeave', () => () => {})
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' }, setLocale: vi.fn() }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'he' }, setLocale: vi.fn() }),
}))

// The app's route, matched by vue-router itself, which hands the page its
// token decoded: "/signing/x%2F..%2Fy" gives the token "x/../y".
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/signing/:token', component: SigningPage }] })
const wrappers: ReturnType<typeof mount>[] = []
function open(path: string) {
  state.route = router.resolve(path)
  const wrapper = mount(SigningPage, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { Loader: true, VueSignaturePad: true, SigningDocumentFields: true, DocumentTemplatePreview: true, SigningNotice: { props: ['state'], template: '<div data-notice>{{ state }}</div>' }, UIcon: true, UButton: true },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
const requested = () => Object.values(api).flatMap(method => method.mock.calls.map(([url]) => String(url)))

beforeEach(() => Object.values(api).forEach(method => method.mockClear()))
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

/**
 * A link like this, opened by someone signed in, would otherwise send their
 * session to whatever API route the decoded token names.
 */
describe('a signing link whose token is not one the API mints', () => {
  it.each([
    '/signing/x%2F..%2F..%2Fmoderator%2Fimpersonate%2F1',
    '/signing/x%2F..%2F..%2Fopen%2Fworkspaces',
    '/signing/a.b%3Fx%3D1',
    '/signing/a.b%23x',
    '/signing/a.b.c',
    '/signing/no-separator',
    `/signing/${'a'.repeat(1100)}.b`,
  ])('asks the API nothing and says the link is invalid: %s', async path => {
    const wrapper = open(path)
    await flushPromises()
    expect(requested()).toEqual([])
    expect(wrapper.get('[data-notice]').text()).toBe('invalid')
  })

  it('still asks about a token of the minted shape, as it came', async () => {
    open('/signing/eyJwaWQiOjF9.c2lnbmF0dXJl_-')
    await flushPromises()
    expect(requested()).toEqual(['/signing/eyJwaWQiOjF9.c2lnbmF0dXJl_-'])
  })
})
