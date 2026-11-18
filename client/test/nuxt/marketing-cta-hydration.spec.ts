import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h, nextTick, reactive, type Component } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import ApprovalPage from '../../pages/features/approval-workflow.vue'
import ComparePage from '../../pages/compare/index.vue'
import SolutionsPage from '../../pages/solutions/index.vue'
import HebrewRtlPage from '../../pages/features/hebrew-rtl-forms.vue'
import GoogleSheetsPage from '../../pages/features/google-sheets-integration.vue'
import MondayPage from '../../pages/features/monday-integration.vue'
import ZapierMakePage from '../../pages/features/zapier-make-integration.vue'
import BusinessNextStep from '../../components/tools/BusinessNextStep.vue'
import LandingHero from '../../components/landing/LandingHero.vue'
import Tiers from '../../components/pricing/Tiers.vue'
import PricingPage from '../../pages/pricing.vue'
import AuthEntryScaffold from '../../components/pages/auth/AuthEntryScaffold.vue'
import { toolFunnelSteps } from '../../data/seo/tool-funnel.js'

const actor = reactive({ authenticated: false, local: false })
const flags = reactive({ selfHosted: false, registration: false })
const routerState = reactive({ hasHome: true })
const checkout = vi.hoisted(() => ({ track: vi.fn() }))
const translations = createI18n({ legacy: false, locale: 'he', messages: { he } })

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (key: string, fallback = false) =>
  key === 'self_hosted' ? flags.selfHosted : key === 'allow_public_registration' ? flags.registration : fallback)
mockNuxtImport('useFeatureFlagRef', () => (_key: string, fallback: unknown) => computed(() => fallback))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})
mockNuxtImport('useRouter', () => () => ({ hasRoute: (name: string) => name === 'home' && routerState.hasHome }))
mockNuxtImport('useLandingMotion', () => () => ({ isEnabled: () => false, register: () => {} }))
mockNuxtImport('useRenderDiagnostics', () => () => {})
mockNuxtImport('useHomePerfDebugFlag', () => () => computed(() => false))
mockNuxtImport('useCheckoutEvidence', () => () => checkout)
mockComponent('MonthlyYearlySelector', { template: '<div data-billing-selector />' })
mockComponent('Icon', { template: '<span />' })
mockComponent('NuxtLink', async () => {
  const { defineComponent, h } = await import('vue')
  return defineComponent({
    props: { to: { type: [String, Object], required: true }, custom: Boolean },
    setup(props, { slots }) {
      return () => {
        const target = props.to
        const path = typeof target === 'string' ? target : target.path
          || (target.name === 'forms-create' ? '/forms/create' : `/${target.name}`)
        const query = typeof target === 'string' ? '' : new URLSearchParams(target.query || {}).toString()
        const href = path + (query ? `?${query}` : '')
        return props.custom
          ? slots.default?.({ href, navigate: () => {} })
          : h('a', { href }, slots.default?.())
      }
    },
  })
})

const pages: Array<{
  name: string, component: Component, selector: string, queries: Record<string, string>[], props?: Record<string, unknown>
}> = [
  {
    name: 'approval workflow', component: ApprovalPage,
    selector: 'a[href*="ref=features_approval_workflow"]',
    queries: [
      { template: 'hardware-or-software-purchase-request-form-template', ref: 'features_approval_workflow' },
      { template: 'hardware-or-software-purchase-request-form-template', ref: 'features_approval_workflow_final' },
    ],
  },
  { name: 'comparison hub', component: ComparePage, selector: 'a[href*="ref=compare_hub"]', queries: [{ ref: 'compare_hub' }] },
  { name: 'solutions hub', component: SolutionsPage, selector: 'a[href*="ref=solutions_hub"]', queries: [{ ref: 'solutions_hub' }] },
  {
    name: 'Google Sheets workflow', component: GoogleSheetsPage,
    selector: 'a[href*="?ref=features_google_sheets_"]',
    queries: [{ ref: 'features_google_sheets_hero' }, { ref: 'features_google_sheets_final' }],
  },
  {
    name: 'Monday workflow', component: MondayPage,
    selector: 'a[href*="?ref=features_monday_integration"]',
    queries: [{ ref: 'features_monday_integration' }, { ref: 'features_monday_integration_final' }],
  },
  {
    name: 'Zapier and Make workflow', component: ZapierMakePage,
    selector: 'a[href*="?ref=features_zapier_make_integration"]',
    queries: [{ ref: 'features_zapier_make_integration' }, { ref: 'features_zapier_make_integration_final' }],
  },
  {
    name: 'inline RTL feature', component: HebrewRtlPage,
    selector: 'a[data-testid="hebrew-rtl-start"], a[data-testid="hebrew-rtl-start-final"]',
    queries: [
      { template: 'client-inquiry-service-request-form-template' },
      { template: 'client-inquiry-service-request-form-template' },
    ],
  },
]
const cleanups: Array<() => void> = []
const iconStub = defineComponent({ render: () => h('span') })

function renderMarketingPage(component: Component, props: Record<string, unknown> = {}) {
  return renderToString(component, { props, global: { components: { UIcon: iconStub } } })
}

function hydrate(component: Component, html: string, props: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  const app = createSSRApp(component, props)
  app.component('UIcon', iconStub)
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.mount(host)
  cleanups.push(() => { app.unmount(); host.remove() })
  return { host, warnings }
}

function hrefs(host: ParentNode, selector: string) {
  return [...host.querySelectorAll<HTMLAnchorElement>(selector)].map(link => link.getAttribute('href'))
}

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false })
  Object.assign(flags, { selfHosted: false, registration: false })
  routerState.hasHome = true
  checkout.track.mockClear()
})
afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
})

describe.each(pages)('$name actual cached CTA hydration', ({ component, selector, queries, props = {} }) => {
  const expected = (path: string) => queries.map(query => `${path}?${new URLSearchParams(query).toString()}`)

  it.each([
    { selfHosted: false, registration: false, fallback: '/register' },
    { selfHosted: true, registration: false, fallback: '/login' },
    { selfHosted: true, registration: true, fallback: '/register' },
  ])('matches anonymous SSR before owner personalization for $fallback ($selfHosted/$registration)', async (mode) => {
    Object.assign(flags, mode)
    const cachedHtml = await renderMarketingPage(component, props)
    expect(hrefs(new DOMParser().parseFromString(cachedHtml, 'text/html'), selector)).toEqual(expected(mode.fallback))
    actor.authenticated = true
    expect(await renderMarketingPage(component, props)).toBe(cachedHtml)
    const { host, warnings } = hydrate(component, cachedHtml, props)
    expect(hrefs(host, selector)).toEqual(expected(mode.fallback))
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/forms/create'))
    expect(warnings).toEqual([])
  })

  it('updates late login and logout without changing page-specific query intent', async () => {
    const { host, warnings } = hydrate(component, await renderMarketingPage(component, props), props)
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/register'))
    actor.authenticated = true
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/forms/create'))
    actor.authenticated = false
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/register'))
    expect(warnings).toEqual([])
  })

  it('preserves stable local-actor SSR and registration flag changes', async () => {
    actor.local = true
    flags.selfHosted = true
    const html = await renderMarketingPage(component, props)
    expect(hrefs(new DOMParser().parseFromString(html, 'text/html'), selector)).toEqual(expected('/forms/create'))
    const { host, warnings } = hydrate(component, html, props)
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/forms/create'))
    actor.local = false
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/login'))
    flags.registration = true
    await nextTick()
    expect(hrefs(host, selector)).toEqual(expected('/register'))
    expect(warnings).toEqual([])
  })
})

describe('actual shared consumers and pricing propagation', () => {
  // The phone gets one line of what the product does; the desk's stage shows
  // it from lg up. Neither carries generic reassurance.
  it.each(['login', 'register'])('keeps only concrete product proof on the %s screen', async (mode) => {
    vi.stubGlobal('useI18n', () => translations.global)
    const html = await renderMarketingPage(AuthEntryScaffold, { mode, title: 'Account' })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const proof = [...body.querySelectorAll('#auth-main [data-auth-proof]')]

    expect(proof).toHaveLength(1)
    expect(proof[0].textContent).toContain('PDF')
    expect(proof[0].textContent).not.toMatch(/עברית|\brtl\b|Hebrew|free|חינם|כרטיס אשראי/i)
    expect(body.querySelector('.auth-desk [aria-hidden="true"], .auth-desk[aria-hidden="true"]')).not.toBeNull()
    expect(body.body.textContent).not.toMatch(/Free to start|חינם להתחלה|No credit card|כרטיס אשראי/i)
  })

  it.each([false, true])('omits generic Free-plan notes without adding a billing note (yearly=%s)', async (yearly) => {
    vi.stubGlobal('useI18n', () => translations.global)
    const html = await renderToString(Tiers, { props: { modelValue: yearly, showBillingToggle: false } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const free = body.querySelector('#tier-free')!

    // Free says it is free for good and nothing else: no trial line, no
    // generic reassurance.
    expect(free.querySelector('[data-testid="pricing-billing-line"]')!.textContent!.trim()).toBe(translations.global.t('pricing.cards.billed.free'))
    expect(free.querySelector('[data-testid="pricing-trial-note"]')).toBeNull()
    expect(free.textContent).not.toMatch(/כרטיס אשראי|No credit card|\brtl\b|hebrew_rtl/i)
    expect(body.querySelectorAll('#tier-lite [data-testid="pricing-billing-line"]')).toHaveLength(1)
  })

  const heroProps = {
    primaryCta: { to: { name: 'register' }, label: 'Create' },
    ctaWithRef: (ref: string) => ({ name: 'register', query: { ref } }),
    channels: [],
    clusters: [],
  }
  const heroSelector = 'a.lh-mock-submit-primary, a.lh-mock-submit-secondary'
  const guestHeroLinks = [
    '/register?redirect=%2Fforms%2Fcreate%3Ffrom%3Dhero&ref=home_hero_demo_create',
    '/register?redirect=%2Fforms%2Fcreate&ref=home_hero_demo_blank',
  ]
  const ownerHeroLinks = ['/forms/create?from=hero', '/forms/create']

  it('personalizes both actual hero links after matching cached SSR, preserving encoded demo intent on logout', async () => {
    const html = await renderToString(LandingHero, { props: heroProps })
    actor.authenticated = true
    const { host, warnings } = hydrate(LandingHero, html, heroProps)
    expect(hrefs(host, heroSelector)).toEqual(guestHeroLinks)
    await nextTick()
    await nextTick()
    expect(hrefs(host, heroSelector)).toEqual(ownerHeroLinks)
    actor.authenticated = false
    await nextTick()
    expect(hrefs(host, heroSelector)).toEqual(guestHeroLinks)
    expect(warnings).toEqual([])
  })

  it('retains stable local-actor hero links on both server and client', async () => {
    actor.local = true
    const html = await renderToString(LandingHero, { props: heroProps })
    expect(hrefs(new DOMParser().parseFromString(html, 'text/html'), heroSelector)).toEqual(ownerHeroLinks)
    const { host, warnings } = hydrate(LandingHero, html, heroProps)
    await nextTick()
    expect(hrefs(host, heroSelector)).toEqual(ownerHeroLinks)
    expect(warnings).toEqual([])
  })

  it('keeps all three no-signup tool variants as static business links', async () => {
    const variants = Object.entries(toolFunnelSteps).filter(([, step]) => !step.signup)
    expect(variants).toHaveLength(3)
    for (const [slug, step] of variants) {
      actor.authenticated = false
      const props = { slug }
      const html = await renderToString(BusinessNextStep, { props })
      actor.authenticated = true
      const { host, warnings } = hydrate(BusinessNextStep, html, props)
      await nextTick()
      expect(hrefs(host, 'a')).toEqual([step.cta.to])
      expect(warnings).toEqual([])
    }
  })

  it('leaves Tiers action-time authentication independent of its stable parent links', async () => {
    const props = { showBillingToggle: false }
    const html = await renderToString(Tiers, { props })
    // The four plan actions; with no quote ref there is no contact strip.
    const actions = 'a:not([href^="#"])'
    const initial = hrefs(new DOMParser().parseFromString(html, 'text/html'), actions)
    expect(initial).toHaveLength(4)
    actor.authenticated = true
    const { host, warnings } = hydrate(Tiers, html, props)
    await nextTick()
    expect(hrefs(host, actions)).toEqual(initial)
    expect(warnings).toEqual([])
    expect(checkout.track).not.toHaveBeenCalled()
  })

  it.each([
    { hasHome: true, selfHosted: false, fallback: '/register', owner: '/home' },
    { hasHome: false, selfHosted: false, fallback: '/register', owner: '/forms/create' },
    { hasHome: true, selfHosted: true, fallback: '/login', owner: '/home' },
  ])('updates actual pricing page and child Tiers together for $fallback -> $owner', async (mode) => {
    routerState.hasHome = mode.hasHome
    flags.selfHosted = mode.selfHosted
    const html = await renderToString(PricingPage)
    // The plan actions follow the page's destination; the discount links
    // follow their own claim flow, checked below.
    const selector = `a[href^="${mode.fallback}?"]:not([data-testid^="pricing-nonprofit"])`
    const initial = hrefs(new DOMParser().parseFromString(html, 'text/html'), selector)
    expect(initial.length).toBeGreaterThanOrEqual(4)
    expect(initial.some(href => href?.includes('plan=basic') && href.includes('yearly='))).toBe(true)
    actor.authenticated = true
    const { host, warnings } = hydrate(PricingPage, html)
    expect(hrefs(host, selector)).toEqual(initial)
    await nextTick()
    expect(hrefs(host, `a[href^="${mode.owner}?"]:not([data-testid^="pricing-nonprofit"])`)).toEqual(initial.map(href => href!.replace(mode.fallback, mode.owner)))
    // An owner asks for the discount in the app instead of signing up again.
    if (!mode.selfHosted) expect(hrefs(host, '[data-testid="pricing-nonprofit-link"]')).toEqual(['/discount-request'])
    expect(warnings).toEqual([])
    expect(checkout.track).not.toHaveBeenCalled()
  })
})

describe('actual presentation helper lifecycle', () => {
  function probe(setupValues: boolean[]) {
    return defineComponent({
      setup() {
        const personalized = useMarketingCtaAuth({
          isAuthenticated: computed(() => actor.authenticated),
          isLocalActorMode: computed(() => actor.local),
        })
        setupValues.push(personalized.value)
        return () => h('a', { href: personalized.value ? '/forms/create' : '/register' }, 'Create')
      },
    })
  }

  it('starts every owner instance anonymous, including after another instance mounted', async () => {
    actor.authenticated = true
    const setupValues: boolean[] = []
    const component = probe(setupValues)
    const cached = await renderToString(component)
    const first = hydrate(component, cached)
    await nextTick()
    expect(first.host.querySelector('a')?.getAttribute('href')).toBe('/forms/create')
    expect(await renderToString(component)).toBe(cached)
    const second = hydrate(component, cached)
    expect(second.host.querySelector('a')?.getAttribute('href')).toBe('/register')
    await nextTick()
    expect(second.host.querySelector('a')?.getAttribute('href')).toBe('/forms/create')
    expect(setupValues).toEqual([false, false, false, false])
    expect([...first.warnings, ...second.warnings]).toEqual([])
  })

  it('does not mutate raw actor refs while choosing a deterministic server destination', async () => {
    actor.authenticated = true
    expect(await renderToString(probe([]))).toContain('href="/register"')
    expect(actor).toEqual({ authenticated: true, local: false })
    actor.local = true
    expect(await renderToString(probe([]))).toContain('href="/forms/create"')
    expect(actor).toEqual({ authenticated: true, local: true })
  })
})
