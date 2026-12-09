// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent } from 'vue'
import { flushPromises, mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { RouterLink, createMemoryHistory, createRouter } from 'vue-router'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'

// The comparison table is server-rendered in full, whatever the viewport, and
// every action in it is the same action the cards have, with its own ref.

const { actor, openModal, track } = vi.hoisted(() => ({
  actor: { authenticated: false },
  openModal: vi.fn(),
  track: vi.fn(),
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useCheckoutEvidence', () => () => ({ track }))
vi.mock('~/composables/useAppModals', () => ({ useAppModals: () => ({ openSubscriptionModal: openModal }) }))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt test project.
import PricingCompare from '../../components/pricing/PricingCompare.vue'

const props = {
  yearly: true,
  ctaWithRef: (ref: string) => ({ name: 'register', query: { ref } }),
  orgQuoteRef: 'pricing_compare_enterprise',
}

const hebrew = createI18n({ legacy: false, locale: 'he', messages: { he } })

const Blank = defineComponent({ template: '<div />' })
const router = () => createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/pricing', name: 'pricing', component: Blank },
    { path: '/register', name: 'register', component: Blank },
    { path: '/', name: 'index', component: Blank },
    { path: '/features/digital-signature', name: 'sig', component: Blank },
  ],
})

describe('the comparison table', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    actor.authenticated = false
  })

  it('puts every row of every group in the server HTML, folded rows included', async () => {
    const html = await renderToString(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const table = doc.querySelector('table')!
    expect(table.querySelector('caption')).not.toBeNull()
    expect(table.querySelectorAll('thead th[scope="col"]').length).toBe(6)
    expect(table.querySelectorAll('tbody th[scope="rowgroup"]').length).toBe(7)
    // Rows identical on every plan are tucked away, never left out.
    expect(table.querySelectorAll('tr[data-same="true"]').length).toBeGreaterThan(0)
    expect(table.querySelectorAll('tr[data-same="true"].is-tucked').length).toBe(table.querySelectorAll('tr[data-same="true"]').length)
    expect(table.querySelectorAll('tbody th[scope="row"]').length).toBeGreaterThan(25)
    // Check marks and dashes carry words for assistive technology.
    expect(table.querySelector('.cmp-yes + .sr-only')?.textContent).toBe('pricing.compare.values.yes')
    expect(doc.querySelectorAll('.cmp-notes__item').length).toBeGreaterThan(4)
    expect(doc.querySelector('a[href="/features/digital-signature#signature-evidence"]')).not.toBeNull()
  })

  it('keeps a Hebrew prefix beside its own Latin word in a row label', async () => {
    vi.stubGlobal('useI18n', () => hebrew.global)
    const html = await renderToString(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    vi.unstubAllGlobals()
    const page = new DOMParser().parseFromString(html, 'text/html')
    const label = [...page.querySelectorAll('th.cmp-row__label')].find(node => node.textContent!.includes('Slack'))!
    expect(label.textContent).toContain('חיבורים ל-Slack, Discord ו-Telegram')
    // Each prefixed run is its own isolate, so "ל-" is drawn beside Slack and
    // not beside the last word of the Latin list ("Slack, Discord").
    expect([...label.querySelectorAll('bdi')].map(node => node.textContent)).toEqual(['ל-Slack,', 'ו-Telegram'])
  })

  it('gives each plan header the card\'s action with a comparison ref', async () => {
    const wrapper = mount(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    const hrefs = wrapper.findAll('thead .cmp-plan__cta').map(link => link.attributes('href'))
    expect(hrefs).toEqual([
      '/register?ref=pricing_compare_free',
      '/register?ref=pricing_compare_lite&plan=lite&yearly=true',
      '/register?ref=pricing_compare_basic&plan=basic&yearly=true',
      '/register?ref=pricing_compare_pro&plan=pro&yearly=true',
      '#org-quote',
    ])
    expect(wrapper.get('thead a[href="#org-quote"]').attributes('data-ref')).toBe('pricing_compare_enterprise')
    wrapper.unmount()
  })

  it('opens checkout for a signed-in owner from the table too', async () => {
    actor.authenticated = true
    const wrapper = mount(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    await wrapper.findAll('thead .cmp-plan__cta')[2].trigger('click')
    await flushPromises()
    expect(openModal).toHaveBeenCalledWith(expect.objectContaining({ plan: 'basic', yearly: true }))
    wrapper.unmount()
  })

  it('shows the identical rows on request and lets a phone pick the two plans it compares', async () => {
    const wrapper = mount(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    const toggle = wrapper.get('[data-testid="pricing-compare-same"]')
    expect(toggle.attributes('aria-pressed')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('tr.is-tucked')).toHaveLength(0)

    const selects = () => wrapper.findAll('[data-testid^="pricing-compare-pick-"]').map(select => (select.element as HTMLSelectElement).value)
    // The recommended plan and the one below it until the visitor picks.
    expect(selects()).toEqual(['lite', 'basic'])
    await wrapper.get('[data-testid="pricing-compare-pick-1"]').setValue('pro')
    expect(selects()).toEqual(['basic', 'pro'])
    wrapper.unmount()
  })

  it('names each group once, as its header, and lets a phone fold the group from that title', async () => {
    const html = await renderToString(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    const heads = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('tbody th[scope="rowgroup"]')]
    expect(heads).toHaveLength(7)
    // Not a second copy of the title for the other breakpoint.
    expect(heads.every(head => head.childElementCount === 1 && head.querySelector('.cmp-group__title'))).toBe(true)

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const wrapper = mount(PricingCompare, { props, global: { plugins: [router()], stubs: { NuxtLink: RouterLink } } })
    await flushPromises()
    const toggles = () => wrapper.findAll('tbody th[scope="rowgroup"] > button.cmp-group__toggle')
    expect(toggles()).toHaveLength(7)
    expect(wrapper.findAll('.cmp-group__title')).toHaveLength(0)
    expect(toggles().map(toggle => toggle.attributes('aria-expanded'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false', 'false'])
    await toggles()[1].trigger('click')
    expect(toggles()[1].attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
    vi.unstubAllGlobals()
  })
})
