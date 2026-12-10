// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed, ref, unref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { getSolutionPage } from '~/data/seo/solution-pages.js'
import { PAGE_HEROES } from '~/data/seo/page-heroes.generated.js'

// The heroes of the solutions pages and the government forms hub
// (docs/seo/images/README.md, "Heroes"): the page shows its own, eagerly and
// first, with its alt text and caption, and its JSON-LD names the very file
// the image element loads. While the build finds a hero older than its
// templates (pageImagesStale), the page shows its capture instead and names
// that one.

const state = vi.hoisted(() => ({
  slug: 'agency-forms',
  stale: [] as string[],
  heads: [] as Array<Record<string, unknown>>,
  // Production loads the pages' images from the asset CDN, not the site origin.
  cdn: 'https://assets.formy.test/br',
}))

mockNuxtImport('useRoute', () => () => ({ params: { slug: state.slug }, query: {} }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.co.il', pageImagesStale: state.stale },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => (value: Record<string, unknown>) => { state.heads.push(value) })
mockNuxtImport('usePublicAssetUrl', () => () => (path: string) => `${state.cdn}${path}`)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated: ref(false), isLocalActorMode: ref(false) }))
mockNuxtImport('useMarketingCtaAuth', () => () => computed(() => false))

import SolutionPage from '~/pages/solutions/[slug].vue'
import GovernmentFormsHub from '~/pages/templates/israeli-government-forms.vue'

const global = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    LandingContact: true,
    SiteFooter: true,
    LandingIcon: true,
  },
}
const wrappers: VueWrapper[] = []
const HERO_SIZES = '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), (min-width: 616px) 576px, calc(100vw - 2.5rem)'

/** The JSON-LD node a page gave useHead under `key`. */
function jsonLd(key: string) {
  const scripts = state.heads.flatMap(head => (head.script as Array<Record<string, unknown>>) || [])
  const script = scripts.find(entry => entry.key === key)
  expect(script, key).toBeTruthy()
  return JSON.parse(String(unref(script!.innerHTML as string)))
}

type Hero = { alt: string, caption: string, width: number, height: number, files: Array<{ src: string, type: string, width: number }> }

/** The page's hero figure, checked against the hero the build carries. */
function expectHero(wrapper: VueWrapper, hero: Hero) {
  const figure = wrapper.get('figure[data-page-figure="hero"]')
  // Under the title, on a tablet, the hero stops at 576 px: the 1200 px file
  // covers that on a dense screen without being stretched.
  expect(figure.classes()).toEqual(expect.arrayContaining(['w-full', 'max-w-xl', 'lg:max-w-none']))
  const img = figure.get('img')
  const webp = hero.files.filter(file => file.type === 'image/webp').sort((a, b) => a.width - b.width)
  const avif = hero.files.filter(file => file.type === 'image/avif').sort((a, b) => a.width - b.width)
  const src = `${state.cdn}${webp[webp.length - 1].src}`
  expect(img.attributes('src')).toBe(src)
  expect(img.attributes('alt')).toBe(hero.alt)
  expect(img.attributes('width')).toBe(String(hero.width))
  expect(img.attributes('height')).toBe(String(hero.height))
  expect(img.attributes('loading')).toBe('eager')
  expect(img.attributes('fetchpriority')).toBe('high')
  expect(img.attributes('sizes')).toBe(HERO_SIZES)
  const srcset = (files: Hero['files']) => files.map(file => `${state.cdn}${file.src} ${file.width}w`).join(', ')
  // WebP at both widths in the image element, AVIF before it where the hero has it.
  expect(img.attributes('srcset')).toBe(srcset(webp))
  expect(webp.map(file => file.width)).toEqual([800, 1200])
  const sources = figure.findAll('source')
  expect(sources.map(source => source.attributes('type'))).toEqual(avif.length ? ['image/avif'] : [])
  for (const source of sources) {
    expect(source.attributes('srcset')).toBe(srcset(avif))
    expect(source.attributes('sizes')).toBe(HERO_SIZES)
  }
  expect(figure.get('figcaption').text()).toBe(hero.caption)
  // One image above the fold asks to load first.
  expect(wrapper.findAll('img[fetchpriority="high"]')).toHaveLength(1)
  return src
}

beforeEach(() => {
  state.stale = []
  state.heads.length = 0
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('solution page hero', () => {
  const withHero = Object.keys(PAGE_HEROES).filter(path => path.startsWith('/solutions/')).map(path => path.slice('/solutions/'.length))

  it('has a hero for each of the eleven pages that show two or three indexed templates', () => {
    expect(withHero.sort()).toEqual([
      'agency-forms',
      'customer-feedback-survey',
      'customer-service-forms',
      'digital-forms',
      'event-registration',
      'field-service-forms',
      'forms-for-accountants',
      'forms-for-nonprofits',
      'forms-for-schools',
      'online-survey-builder',
      'real-estate-forms',
    ])
  })

  it.each(withHero)('%s shows its hero first and names that file as its primary image', (slug) => {
    state.slug = slug
    const wrapper = mount(SolutionPage, { global })
    wrappers.push(wrapper)
    const hero = PAGE_HEROES[`/solutions/${slug}`] as Hero
    const src = expectHero(wrapper, hero)
    const capture = `${state.cdn}${getSolutionPage(slug)!.heroImage}`
    expect(wrapper.findAll('img').some(img => img.attributes('src') === capture)).toBe(false)

    const image = jsonLd('solution-webpage-jsonld').primaryImageOfPage
    expect(image).toMatchObject({
      '@type': 'ImageObject',
      '@id': `https://formy.co.il/solutions/${slug}#hero`,
      url: src,
      contentUrl: src,
      width: hero.width,
      height: hero.height,
      caption: hero.caption,
      digitalSourceType: 'https://schema.org/CompositeDigitalSource',
    })
  })

  it('shows its capture, and names it, while its hero is older than its templates', () => {
    state.slug = 'agency-forms'
    state.stale = ['/solutions/agency-forms']
    const wrapper = mount(SolutionPage, { global })
    wrappers.push(wrapper)
    const page = getSolutionPage('agency-forms')!
    expect(wrapper.find('figure[data-page-figure="hero"]').exists()).toBe(false)
    expect(wrapper.findAll('img[fetchpriority="high"]')).toHaveLength(1)
    const img = wrapper.get('img[fetchpriority="high"]')
    expect(img.attributes('src')).toBe(`${state.cdn}${page.heroImage}`)
    expect(img.attributes('alt')).toBe(page.heroAlt)
    expect(jsonLd('solution-webpage-jsonld').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `${state.cdn}${page.heroImage}`,
      width: page.heroImageWidth,
      height: page.heroImageHeight,
      caption: page.heroAlt,
    })
  })

  // lead-generation-forms offers one indexed template, and a hero shows two or three.
  it.each(['fitness-forms', 'lead-generation-forms'])('%s keeps its capture where the page has no hero of its own', (slug) => {
    state.slug = slug
    const wrapper = mount(SolutionPage, { global })
    wrappers.push(wrapper)
    const page = getSolutionPage(slug)!
    expect(PAGE_HEROES[`/solutions/${slug}` as keyof typeof PAGE_HEROES]).toBeUndefined()
    expect(wrapper.find('figure[data-page-figure="hero"]').exists()).toBe(false)
    expect(wrapper.findAll('img[fetchpriority="high"]')).toHaveLength(1)
    expect(wrapper.get('img[fetchpriority="high"]').attributes('src')).toBe(`${state.cdn}${page.heroImage}`)
  })
})

describe('government forms hub hero', () => {
  const path = '/templates/israeli-government-forms'

  it('shows Formy\'s templates of three of its forms, and names that file in its page and article markup', () => {
    const wrapper = mount(GovernmentFormsHub, { global })
    wrappers.push(wrapper)
    const hero = PAGE_HEROES[path] as Hero
    expect(hero.caption).toContain('לטופס 116, לטופס 250 ולטופס 119')
    const src = expectHero(wrapper, hero)
    const page = jsonLd('gov-webpage-jsonld').primaryImageOfPage
    expect(page).toMatchObject({ '@id': `https://formy.co.il${path}#hero`, url: src, width: 1200, height: 900, caption: hero.caption })
    expect(jsonLd('gov-article-jsonld').image).toEqual(page)
  })

  it('shows the editor capture, and names it, while its hero is older than its templates', () => {
    state.stale = [path]
    const wrapper = mount(GovernmentFormsHub, { global })
    wrappers.push(wrapper)
    expect(wrapper.find('figure[data-page-figure="hero"]').exists()).toBe(false)
    expect(wrapper.findAll('img[fetchpriority="high"]')).toHaveLength(1)
    const img = wrapper.get('img[fetchpriority="high"]')
    expect(img.attributes('src')).toBe(`${state.cdn}/img/product/form-editor-he.jpg`)
    const page = jsonLd('gov-webpage-jsonld').primaryImageOfPage
    expect(page).toEqual({
      '@type': 'ImageObject',
      url: `${state.cdn}/img/product/form-editor-he.jpg`,
      width: 1554,
      height: 978,
    })
    expect(jsonLd('gov-article-jsonld').image).toEqual(page)
  })
})
