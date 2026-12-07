// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useState } from '#imports'
import { RouterLink, createMemoryHistory, createRouter } from 'vue-router'

// Production, 2026-09-20: a signed-in owner picked Lite on /pricing, was on
// /home a second later, and no checkout opened. <NuxtLink> renders the real
// RouterLink for an internal target, and RouterLink's own click handler runs
// before a listener passed as <NuxtLink @click>, so a preventDefault() in that
// listener is too late to stop it following the guest /register href (which
// the guest middleware then turns into /home).
//
// These tests mount the real vue-router RouterLink. Both the stub in
// checkout-evidence-journey.spec.ts and @nuxt/test-utils' own RouterLink
// replace navigation with a no-op, and that is what hid the defect.

const { actor, openModal, track, planMatrix } = vi.hoisted(() => ({
  actor: { authenticated: true },
  openModal: vi.fn(),
  track: vi.fn(),
  planMatrix: { value: {} as Record<string, unknown> },
}))

vi.mock('~/composables/usePlanMatrix', () => ({ usePlanMatrix: () => ({ matrix: planMatrix }) }))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useCheckoutEvidence', () => () => ({ track }))
vi.mock('~/composables/useAppModals', () => ({ useAppModals: () => ({ openSubscriptionModal: openModal }) }))
vi.mock('~/composables/usePricingTiers', () => ({
  usePricingTiers: () => computed(() => [
    { key: 'free', name: 'Free', isFree: true, ref: 'free', quotas: [], bullets: [], signedQuota: '5 signed', monthlyPrice: '₪0', yearlyPrice: '₪0' },
    { key: 'lite', name: 'Lite', upgradeIntent: 'lite', ref: 'lite', quotas: [], bullets: [], signedQuota: '25 signed', monthlyPrice: '₪35', yearlyPrice: '₪29' },
    { key: 'basic', name: 'Basic', upgradeIntent: 'basic', ref: 'basic', quotas: [], bullets: [], signedQuota: '150 signed', monthlyPrice: '₪89', yearlyPrice: '₪74', highlighted: true },
    { key: 'enterprise', name: 'Unlimited', isContactSales: true, ref: 'enterprise', quotas: [], bullets: [], monthlyPrice: 'custom' },
  ]),
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt test project.
import Tiers from '../../components/pricing/Tiers.vue'

const Blank = defineComponent({ template: '<div />' })

function mountTiers(yearly: boolean, extraProps: Record<string, unknown> = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/pricing', name: 'pricing', component: Blank },
      { path: '/register', name: 'register', component: Blank },
      { path: '/home', name: 'home', component: Blank },
    ],
  })
  const push = vi.spyOn(router, 'push')
  const wrapper = mount(Tiers, {
    props: { modelValue: yearly, showBillingToggle: false, ...extraProps },
    global: { plugins: [router], stubs: { NuxtLink: RouterLink } },
  })
  return { router, push, wrapper }
}

describe('pricing tier CTA navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    actor.authenticated = true
    planMatrix.value = {}
  })

  it('offers a guest the free trial on a plan that has one', () => {
    actor.authenticated = false
    planMatrix.value = { trial: { days: 14, plans: { lite: { monthly: true, yearly: false } } } }

    const monthly = mountTiers(false).wrapper
    expect(monthly.get('#tier-lite [data-testid="pricing-trial-note"]').text()).toMatch(/14|pricing\.cards\.trial/)
    // A checkout trial opens the whole plan, so its note names no exception.
    expect(monthly.get('#tier-lite [data-testid="pricing-trial-note"]').text()).not.toMatch(/trial_plan|withheld_items|חוץ מ/)
    // The trial is the line under the button; the button still names the plan.
    expect(monthly.get('#tier-lite a').text()).toBe('pricing.cards.cta.paid')
    expect(monthly.findAll('[data-testid="pricing-trial-note"]')).toHaveLength(1)
    monthly.unmount()

    const yearly = mountTiers(true).wrapper
    expect(yearly.find('[data-testid="pricing-trial-note"]').exists()).toBe(false)
    yearly.unmount()
  })

  it('names the in-app plan trial on the plan it opens, for a guest', () => {
    actor.authenticated = false
    planMatrix.value = { plan_trial: { tier: 'basic', days: 14, withheld: ['bulk_send'] } }

    const { wrapper } = mountTiers(true)
    expect(wrapper.findAll('[data-testid="pricing-trial-note"]')).toHaveLength(1)
    expect(wrapper.get('#tier-basic [data-testid="pricing-trial-note"]').text()).toMatch(/14|pricing\.cards\.trial/)
    // B8.2: the plan trial holds features back; the card's note says which,
    // as the pricing FAQ does.
    expect(wrapper.get('#tier-basic [data-testid="pricing-trial-note"]').text()).toMatch(/pricing\.cards\.trial_plan|חוץ משליחה מרוכזת/)
    // Every card keeps the trial line's place, empty, so their lines align.
    expect(wrapper.findAll('.tier-trial')).toHaveLength(3)
    wrapper.unmount()
  })

  it('leaves the trial to the plan modal for a signed-in visitor', () => {
    planMatrix.value = { trial: { days: 14, plans: { lite: { monthly: true, yearly: true } } } }

    const { wrapper } = mountTiers(false)
    expect(wrapper.find('[data-testid="pricing-trial-note"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('opens checkout for a signed-in owner without following the guest register link', async () => {
    const { router, push, wrapper } = mountTiers(false)
    await router.push('/pricing')
    push.mockClear()
    const link = wrapper.get('#tier-lite a')
    expect(link.attributes('href')).toBe('/register?ref=lite&plan=lite&yearly=false')

    await link.trigger('click')
    await flushPromises()

    expect(push).not.toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe('/pricing')
    expect(openModal).toHaveBeenCalledWith(expect.objectContaining({ plan: 'lite', yearly: false }))
    wrapper.unmount()
  })

  it('still takes a guest to registration with the chosen plan and interval', async () => {
    actor.authenticated = false
    const { router, wrapper } = mountTiers(true)
    await router.push('/pricing')

    await wrapper.get('#tier-lite a').trigger('click')
    await flushPromises()

    expect(openModal).not.toHaveBeenCalled()
    expect(router.currentRoute.value.name).toBe('register')
    expect(router.currentRoute.value.query).toMatchObject({ plan: 'lite', yearly: 'true' })
    wrapper.unmount()
  })

  it('leaves a modifier click (open in a new tab) to the browser', async () => {
    const { router, push, wrapper } = mountTiers(false)
    await router.push('/pricing')
    push.mockClear()

    await wrapper.get('#tier-lite a').trigger('click', { metaKey: true })
    await flushPromises()

    expect(push).not.toHaveBeenCalled()
    expect(openModal).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('links to the full comparison under the strip only where the page asks for it', () => {
    const without = mountTiers(false).wrapper
    expect(without.find('[data-testid="pricing-compare-link"]').exists()).toBe(false)
    without.unmount()

    const { wrapper } = mountTiers(false, { compareHref: '/pricing#compare' })
    const links = wrapper.findAll('[data-testid="pricing-compare-link"]')
    expect(links).toHaveLength(1)
    expect(links[0].attributes('href')).toBe('/pricing#compare')
    // The card's first link is still its action.
    expect(wrapper.get('#tier-lite a').attributes('href')).toContain('plan=lite')
    wrapper.unmount()
  })

  it('renders the contact-priced plan as one strip under the cards, only where a quote can be taken', () => {
    const { wrapper } = mountTiers(false, { orgQuoteRef: 'home_org_quote' })
    expect(wrapper.findAll('.tier-grid > li').map(item => item.attributes('id'))).toEqual(['tier-free', 'tier-lite', 'tier-basic'])
    expect(wrapper.get('#tier-enterprise').classes()).toContain('tier-strip')
    const jump = wrapper.get('[data-testid="pricing-org-quote"]')
    expect(jump.element.tagName).toBe('A')
    expect(jump.attributes('href')).toBe('#org-quote')
    wrapper.unmount()

    // A self-hosted install has no sales team behind it.
    const selfHosted = mountTiers(false).wrapper
    expect(selfHosted.find('#tier-enterprise').exists()).toBe(false)
    selfHosted.unmount()
  })

  it('keeps the help launcher off the cards, and what the page guards with them, while they fill its corner', async () => {
    let notify: (entries: Array<{ isIntersecting: boolean, target: Element }>) => void = () => {}
    const observed: Element[] = []
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof notify, options: { rootMargin?: string }) {
        notify = callback
        // Only the bottom band of the screen, where the launcher floats.
        expect(options.rootMargin).toBe('-80% 0px 0px 0px')
      }

      observe(el: Element) { observed.push(el) }
      disconnect() { disconnect() }
    })
    const panel = document.createElement('section')
    panel.className = 'guarded-panel'
    document.body.appendChild(panel)
    const suppressed = useState('support-launcher-suppressed', () => false)
    const { wrapper } = mountTiers(false, { launcherGuard: '.guarded-panel' })
    const cards = wrapper.element as Element
    expect(observed).toEqual([cards, panel])

    notify([{ isIntersecting: true, target: cards }])
    expect(suppressed.value).toBe(true)
    // The panel enters the band as the cards leave it: the launcher stays away.
    notify([{ isIntersecting: false, target: cards }, { isIntersecting: true, target: panel }])
    expect(suppressed.value).toBe(true)
    notify([{ isIntersecting: false, target: panel }])
    expect(suppressed.value).toBe(false)

    notify([{ isIntersecting: true, target: panel }])
    wrapper.unmount()
    expect(disconnect).toHaveBeenCalled()
    expect(suppressed.value).toBe(false)
    panel.remove()
    vi.unstubAllGlobals()
  })

  it('opens the in-place callback form from the strip where the page has one', async () => {
    const { wrapper } = mountTiers(false, { orgQuoteRef: 'pricing_org_quote', quoteControls: 'org-quote' })
    const button = wrapper.get('[data-testid="pricing-org-quote"]')
    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('aria-controls')).toBe('org-quote')
    expect(button.attributes('aria-expanded')).toBe('false')
    await button.trigger('click')
    expect(wrapper.emitted('quote')).toHaveLength(1)
    await wrapper.setProps({ quoteExpanded: true })
    expect(button.attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
  })
})
