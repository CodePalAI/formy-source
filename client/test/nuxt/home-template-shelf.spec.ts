import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount, renderToString } from '@vue/test-utils'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import HomePage from '../../pages/index.vue'
import LandingTemplateShelf from '../../components/landing/LandingTemplateShelf.vue'
import { localCatalogRecords, localizeTemplateCatalog } from '../support/template-content.js'
import { prepareTemplateCatalog } from '../../composables/query/useTemplates.js'
import { HOME_STARTER_SLUGS } from '../../lib/landing/home-starters.js'
import { buildHomeTemplateShelf } from '../../lib/templates/home-template-shelf.js'
import { templateCountPhrase } from '../../lib/templates/template-count.js'

const { actor, shelfState } = vi.hoisted(() => ({
  actor: { authenticated: false },
  shelfState: { value: null as unknown },
}))

mockComponent('NuxtLink', async () => {
  const { defineComponent, h } = await import('vue')
  const { createMemoryHistory, createRouter } = await import('vue-router')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['register', 'login', 'templates', 'pricing', 'home', 'features'].map(name => ({ path: `/${name}`, name, component: {} }))
      .concat([
        { path: '/', name: 'index', component: {} },
        { path: '/forms/create', name: 'forms-create', component: {} },
        { path: '/forms/create/guest', name: 'forms-create-guest', component: {} },
        { path: '/:pathMatch(.*)*', name: 'all', component: {} },
      ]),
  })
  return defineComponent({
    props: { to: { type: [String, Object], required: true }, custom: Boolean },
    setup(props, { slots }) {
      return () => {
        const to = props.to as string | { name?: string }
        if (typeof to === 'object' && to.name && !router.hasRoute(to.name)) router.addRoute({ path: `/${to.name}`, name: to.name, component: {} })
        const href = router.resolve(to).href
        return props.custom ? slots.default?.({ href, navigate: () => {} }) : h('a', { href }, slots.default?.())
      }
    },
  })
})
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
mockNuxtImport('useAsyncData', () => () => ({
  data: ref(shelfState.value),
  status: ref(shelfState.value ? 'success' : 'idle'),
  execute: vi.fn(),
}))
vi.mock('~/composables/useLandingMotion', () => ({
  useLandingMotion: () => ({ register: vi.fn(), isEnabled: () => false }),
}))
vi.mock('~/composables/useRenderDiagnostics', () => ({ useRenderDiagnostics: vi.fn() }))
vi.mock('~/composables/useHomePerfDebugFlag', () => ({ useHomePerfDebugFlag: () => ({ value: false }) }))
vi.mock('~/composables/useHomePerfDiagnostics', () => ({ useHomePerfDiagnostics: () => ({ logMark: vi.fn() }) }))
vi.mock('~/composables/useReveal', () => ({ useReveal: vi.fn() }))

enableAutoUnmount(afterEach)

// The same request params, merge and localization the loader runs, over the
// API's records of the repository's templates instead of the network.
const catalog = localCatalogRecords()
const params = { summary: true, public_only: true }
const shelf = buildHomeTemplateShelf(
  localizeTemplateCatalog(prepareTemplateCatalog(catalog, params), 'he'),
  { exclude: HOME_STARTER_SLUGS },
)!
const snake = (slug: string) => slug.replace(/-/g, '_')

beforeEach(() => {
  actor.authenticated = false
  shelfState.value = null
})

function parse(html: string) {
  return new DOMParser().parseFromString(html, 'text/html')
}

describe('homepage live template shelf', () => {
  it('server-renders the real catalog count, chips and the default chip\'s cards with their own refs', async () => {
    const body = parse(await renderToString(LandingTemplateShelf, { props: { shelf, status: 'success' }, global: { stubs: { UIcon: true } } }))
    const all = shelf.shelves[0]

    expect(body.querySelector('#home-templates-heading')!.textContent).toContain(`${templateCountPhrase(shelf.total)} טפסים מוכנים, בעברית`)
    const chips = [...body.querySelectorAll('button[aria-pressed]')]
    expect(chips.map(chip => chip.getAttribute('data-testid'))).toEqual(shelf.shelves.map(group => `home-templates-chip-${group.key}`))
    expect(chips.map(chip => chip.getAttribute('aria-pressed'))).toEqual(shelf.shelves.map(group => String(group.key === 'all')))
    expect(chips[0].textContent).toContain(String(shelf.total))

    const cards = [...body.querySelectorAll('[data-testid="home-templates-cards"] > li')]
    expect(cards).toHaveLength(all.slugs.length)
    expect(cards.map(card => card.querySelector('h3')!.textContent!.trim())).toEqual(all.slugs.map(slug => shelf.items[slug].name))
    cards.forEach((card, index) => {
      const slug = all.slugs[index]
      const use = card.querySelector<HTMLAnchorElement>('[data-testid="gallery-card-use"]')!
      expect(use.getAttribute('href')).toBe(`/forms/create/guest?template=${slug}&ref=home_templates_${snake(slug)}`)
      expect(use.dataset.ref).toBe(`home_templates_${snake(slug)}`)
      expect(card.classList.contains('max-sm:hidden')).toBe(index >= 4)
    })
    for (const slug of HOME_STARTER_SLUGS) expect(body.body.innerHTML).not.toContain(`template=${slug}"`)

    const allLinks = [...body.querySelectorAll<HTMLAnchorElement>('a[data-ref="home_templates_all"]')]
    expect(allLinks).toHaveLength(2)
    for (const link of allLinks) {
      expect(link.getAttribute('href')).toBe('/templates')
      expect(link.textContent?.trim()).toBe('לכל הטפסים המוכנים')
    }
  })

  it('switches chips in place and announces the filtered count', async () => {
    const wrapper = mount(LandingTemplateShelf, { props: { shelf, status: 'success' }, global: { stubs: { UIcon: true } } })
    const target = shelf.shelves.find(group => group.key === 'contracts')!
    await wrapper.get('[data-testid="home-templates-chip-contracts"]').trigger('click')

    expect(wrapper.get('[data-testid="home-templates-chip-contracts"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-testid="home-templates-chip-all"]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.findAll('[data-testid="home-templates-cards"] h3').map(heading => heading.text()))
      .toEqual(target.slugs.map(slug => shelf.items[slug].name))
    expect(wrapper.get('[role="status"]').text()).toBe(`${target.label}: ${target.count} תבניות`)
  })

  it('points a signed-in visitor\'s cards straight at the editor once mounted', async () => {
    actor.authenticated = true
    const wrapper = mount(LandingTemplateShelf, { props: { shelf, status: 'success' }, global: { stubs: { UIcon: true } } })
    await nextTick()
    const slug = shelf.shelves[0].slugs[0]
    expect(wrapper.get('[data-testid="gallery-card-use"]').attributes('href'))
      .toBe(`/forms/create?template=${slug}&ref=home_templates_${snake(slug)}`)
  })

  it('falls back to a plain gallery link, and asks for the shelf only when it nears the viewport', async () => {
    let observed: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof observed) { observed = callback }
      observe() {}
      disconnect() {}
    })
    const wrapper = mount(LandingTemplateShelf, { props: { shelf: null, status: 'idle' }, global: { stubs: { UIcon: true } } })
    expect(wrapper.get('[data-testid="home-templates-fallback"]').text()).toContain('כל התבניות מחכות בגלריה')
    expect(wrapper.get('#home-templates-heading').text()).toBe('טפסים מוכנים, בעברית')
    expect(wrapper.find('[data-testid="home-templates-chip-all"]').exists()).toBe(false)
    expect(wrapper.emitted('load')).toBeUndefined()
    observed!([{ isIntersecting: true }])
    expect(wrapper.emitted('load')).toEqual([[]])
    vi.unstubAllGlobals()

    const pending = mount(LandingTemplateShelf, { props: { shelf: null, status: 'pending' }, global: { stubs: { UIcon: true } } })
    expect(pending.find('[data-testid="home-templates-fallback"]').exists()).toBe(false)
    expect(pending.get('[role="status"]').text()).toContain('טוען תבניות')
    expect(pending.emitted('load')).toBeUndefined()
  })

  it('emits an ItemList of exactly the cards the page renders, and passes the live count to the hero', async () => {
    shelfState.value = shelf
    const head = createHead()
    const html = await renderToString(HomePage, {
      global: {
        plugins: [head],
        stubs: {
          UIcon: true,
          LandingHero: defineComponent({
            props: ['templateCount'],
            setup: props => () => h('p', { 'data-testid': 'hero-count' }, String(props.templateCount)),
          }),
          LazyLandingTemplateShelf: LandingTemplateShelf,
          LazyLandingCapabilityChips: true,
          LazyLandingFormStarter: true,
          LazyLandingBuildScene: true,
          LazyLandingTopicHubs: true,
          LazyLandingProofPricing: true,
          LazyLandingFaq: true,
          LazyLandingContact: true,
          LazySiteFooter: true,
          LandingCapabilityChips: true,
          LandingFormStarter: true,
          LandingBuildScene: true,
          LandingTopicHubs: true,
          LandingProofPricing: true,
          LandingFaq: true,
          LandingContact: true,
          SiteFooter: true,
        },
      },
    })
    const body = parse(html)
    const { headTags } = await renderSSRHead(head)
    const schemas = [...parse(`<html><head>${headTags}</head></html>`).querySelectorAll('script[type="application/ld+json"]')]
      .map(script => JSON.parse(script.textContent || '{}'))
    const itemList = schemas.find(schema => schema['@type'] === 'ItemList')

    expect(body.querySelector('[data-testid="hero-count"]')!.textContent).toBe(String(shelf.total))
    const rendered = [...body.querySelectorAll('[data-testid="home-templates-cards"] h3')].map(heading => heading.textContent!.trim())
    expect(itemList.numberOfItems).toBe(rendered.length)
    expect(itemList.itemListElement.map((item: { name: string }) => item.name)).toEqual(rendered)
    expect(itemList.itemListElement.map((item: { url: string }) => item.url))
      .toEqual(shelf.shelves[0].slugs.map(slug => `https://formy.co.il/templates/${slug}`))
  })

  it('emits no ItemList when there is no shelf to show', async () => {
    const head = createHead()
    await renderToString(HomePage, {
      global: {
        plugins: [head],
        stubs: {
          LandingHero: true,
          LazyLandingTemplateShelf: true,
          LandingTemplateShelf: true,
          LazyLandingCapabilityChips: true,
          LazyLandingFormStarter: true,
          LazyLandingBuildScene: true,
          LazyLandingTopicHubs: true,
          LazyLandingProofPricing: true,
          LazyLandingFaq: true,
          LazyLandingContact: true,
          LazySiteFooter: true,
          LandingCapabilityChips: true,
          LandingFormStarter: true,
          LandingBuildScene: true,
          LandingTopicHubs: true,
          LandingProofPricing: true,
          LandingFaq: true,
          LandingContact: true,
          SiteFooter: true,
        },
      },
    })
    const { headTags } = await renderSSRHead(head)
    expect(headTags).not.toContain('"ItemList"')
    expect(headTags).toContain('"FAQPage"')
  })
})
