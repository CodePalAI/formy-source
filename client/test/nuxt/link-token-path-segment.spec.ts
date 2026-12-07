// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import AnnualReportPage from '../../pages/annual-report/[token].vue'
import ProOfferPage from '../../pages/pro-offer/[token].vue'

const state = vi.hoisted(() => ({ route: null as unknown }))
const api = vi.hoisted(() => {
  const pending = () => new Promise(() => {})
  return { get: vi.fn(pending), post: vi.fn(pending), put: vi.fn(pending), patch: vi.fn(pending), delete: vi.fn(pending) }
})
const opnFetch = vi.hoisted(() => vi.fn(() => new Promise(() => {})))
vi.mock('~/api/base', () => ({ apiService: api }))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('opnFetch', () => opnFetch)
mockNuxtImport('useConfetti', () => () => ({ play: vi.fn() }))
mockNuxtImport('useBillingUpdating', () => () => ({ notify: () => false }))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'he' } }),
}))

// The app's routes, matched by vue-router itself, which hands a page its token
// decoded: "/pro-offer/..%2Fx" gives the token "../x".
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/annual-report/:token', component: AnnualReportPage },
    { path: '/pro-offer/:token', component: ProOfferPage },
  ],
})
const MINTED = 'aB3'.repeat(16)
const MALFORMED = [
  '..%2F..%2Fmoderator%2Fimpersonate%2F1',
  `..%2F${'a'.repeat(45)}`,
  `${'a'.repeat(47)}%3F`,
  `${'a'.repeat(47)}%23`,
  `${'a'.repeat(47)}-`,
  'a'.repeat(47),
  'a'.repeat(49),
  'short',
]
const wrappers: ReturnType<typeof mount>[] = []
function open(path: string, page: object) {
  state.route = router.resolve(path)
  const wrapper = mount(page, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { Loader: true, LandingIcon: true, SiteFooter: true, UButton: true, UInput: true, UFormField: true, UCheckbox: true, VueSignaturePad: true, DocumentTemplatePreview: true },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
const requested = () => [...Object.values(api), opnFetch].flatMap(method => method.mock.calls.map(([url]) => String(url)))

beforeEach(() => [...Object.values(api), opnFetch].forEach(method => method.mockClear()))
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

/**
 * A link like these, opened by someone signed in, would otherwise send their
 * session to whatever API route the decoded token names.
 */
describe('an annual report signing link whose token is not one the API mints', () => {
  it.each(MALFORMED)('asks the API nothing and says the link is invalid: %s', async token => {
    const wrapper = open(`/annual-report/${token}`, AnnualReportPage)
    await flushPromises()
    expect(requested()).toEqual([])
    expect(wrapper.get('[data-testid="annual-report-notice"]').text()).toContain('הקישור אינו תקין')
  })

  it('still asks about a token of the minted shape, as it came', async () => {
    open(`/annual-report/${MINTED}`, AnnualReportPage)
    await flushPromises()
    expect(requested()).toEqual([`/annual-report-signing/${MINTED}`])
  })
})

describe('a plan offer link whose token is not one the API mints', () => {
  it.each(MALFORMED)('asks the API nothing and says the offer is unavailable: %s', async token => {
    const wrapper = open(`/pro-offer/${token}`, ProOfferPage)
    await flushPromises()
    expect(requested()).toEqual([])
    expect(wrapper.find('[data-testid="plan-offer-unavailable"]').exists()).toBe(true)
  })

  it('still asks about a token of the minted shape, as it came', async () => {
    open(`/pro-offer/${MINTED}`, ProOfferPage)
    await flushPromises()
    expect(requested()).toEqual([`/pro-offers/${MINTED}`])
  })
})
