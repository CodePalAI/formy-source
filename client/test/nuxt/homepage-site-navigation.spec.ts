import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead } from '@unhead/vue/server'
import HomePage from '../../pages/index.vue'
import { SITE_NAV_GROUPS, SITE_NAV_LINKS } from '../../data/site-navigation.js'

// The home page's own header carries the site menu (plan item #11): the group
// buttons from `lg`, and below it one "תפריט" button that opens every group,
// so a phone reaches every link a desktop does. The harness is the one
// landing-trust-copy.spec.ts renders the page with.

mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useLandingMotion', () => ({
  useLandingMotion: () => ({ register: vi.fn(), isEnabled: () => false }),
}))
vi.mock('~/composables/useRenderDiagnostics', () => ({
  useRenderDiagnostics: vi.fn(),
}))
vi.mock('~/composables/useHomePerfDebugFlag', () => ({
  useHomePerfDebugFlag: () => ({ value: false }),
}))
vi.mock('~/composables/useHomePerfDiagnostics', () => ({
  useHomePerfDiagnostics: () => ({ logMark: vi.fn() }),
}))
vi.mock('~/composables/useReveal', () => ({
  useReveal: vi.fn(),
}))

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
  setup: (props, { slots, attrs }) => () => h('a', {
    ...attrs,
    href: typeof props.to === 'string' ? props.to : props.to.path || `/${props.to.name}`,
  }, slots.default?.()),
})

// Every section below the header is doubled, by its lazy name and its own.
const stubs = {
  NuxtLink: LinkStub,
  UIcon: true,
  LandingHero: true,
  LazyLandingCapabilityChips: true,
  LazyLandingFormStarter: true,
  LazyLandingTemplateShelf: true,
  LazyLandingBuildScene: true,
  LazyLandingTopicHubs: true,
  LazyLandingProofPricing: true,
  LazyLandingFaq: true,
  LazyLandingContact: true,
  LazySiteFooter: true,
  LandingCapabilityChips: true,
  LandingFormStarter: true,
  LandingTemplateShelf: true,
  LandingBuildScene: true,
  LandingTopicHubs: true,
  LandingProofPricing: true,
  LandingFaq: true,
  LandingContact: true,
  SiteFooter: true,
  PricingTiers: true,
  PricingOrgBand: true,
}

async function header() {
  const html = await renderToString(HomePage, { global: { stubs, plugins: [createHead()] } })
  return new DOMParser().parseFromString(html, 'text/html').querySelector('header')!
}

const hrefs = (root: ParentNode) => [...root.querySelectorAll('a')].map((anchor) => anchor.getAttribute('href'))

describe('the home page header menu', () => {
  it('is the skip link\'s navigation landmark at every width', async () => {
    const nav = (await header()).querySelector('nav#primary-navigation')!
    expect(nav.getAttribute('aria-label')).toBe('ניווט ראשי')
    // Visible at every width (the old menu was `hidden md:flex`, so a phone
    // had no menu and no "skip to navigation" target).
    expect(nav.getAttribute('class')).not.toMatch(/(^|\s)hidden(\s|$)/)
    expect(nav.getAttribute('class')).toContain('order-first')
    expect(nav.getAttribute('class')).toContain('lg:order-none')
  })

  it('opens the groups from buttons on a desktop, then pricing and contact', async () => {
    const nav = (await header()).querySelector('nav#primary-navigation')!
    const desktop = nav.querySelector('#lp-nav-product-button')!.closest('ul')!
    expect(desktop.getAttribute('class')).toContain('hidden')
    expect(desktop.getAttribute('class')).toContain('lg:flex')
    expect(desktop.getAttribute('class')).toContain('lp-nav-menu')
    for (const group of SITE_NAV_GROUPS) {
      const button = nav.querySelector(`#lp-nav-${group.id}-button`)!
      expect(button.getAttribute('class')).toContain('lp-nav-link')
      expect(button.getAttribute('aria-expanded')).toBe('false')
    }
    expect(hrefs(desktop)).toEqual([...SITE_NAV_LINKS.map((link) => link.to), '#pricing', '#contact'])
  })

  it('opens every group from one button on a phone, with sign-in and the page\'s own sections', async () => {
    const nav = (await header()).querySelector('nav#primary-navigation')!
    const toggle = nav.querySelector('[data-site-nav-sheet-toggle]')!
    expect(toggle.closest('.lg\\:hidden')).not.toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.querySelector('.sr-only')?.textContent).toBe('תפריט')
    const sheet = nav.querySelector(`#${toggle.getAttribute('aria-controls')}`)!
    expect(sheet.getAttribute('style')).toContain('display:none')
    expect(hrefs(sheet)).toEqual([...SITE_NAV_LINKS.map((link) => link.to), '#pricing', '#contact', '/login'])
  })

  it('keeps the call to action at the end of the bar on every width', async () => {
    const bar = (await header()).querySelector(':scope > div')!
    const [logo, nav, actions] = [...bar.children]
    expect(logo.tagName).toBe('A')
    expect(nav.tagName).toBe('NAV')
    expect(actions.getAttribute('class')).toContain('ms-auto')
    expect(actions.getAttribute('class')).toContain('lg:ms-0')
    expect(hrefs(actions)).toContain('/register')
  })
})
