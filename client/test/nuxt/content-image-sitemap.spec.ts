// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref, type Component, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead } from '@unhead/vue/server'
import { CAPTURE_VARIANTS } from '~/data/seo/capture-variants.generated.js'
import { PAGE_HEROES } from '~/data/seo/page-heroes.generated.js'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES } from '~/data/seo/page-images.generated.js'
import { resolvePublicAssetUrl } from '~/lib/public-asset-url.js'
import { contentImageFamilies } from '~/lib/seo/content-image-sitemap.js'

// Holds the image sitemap's content images (lib/seo/content-image-sitemap.js)
// to the pages: each page, rendered on the server, shows exactly the content
// images its family lists, in that order. A content image is an <img> with an
// alt text that is neither the author's portrait nor one of the page's own
// figures (PAGE_FIGURE_IMAGES, listed already). It runs for every page the
// families list, with the heroes current and stale, and with every capture's
// copies stale, which changes only the <source> elements.

const state = vi.hoisted(() => ({
  path: '/',
  params: {} as Record<string, string>,
  stale: [] as string[],
  copiesStale: [] as string[],
  cdn: 'https://assets.formy.test/br',
}))

mockNuxtImport('useRoute', () => () => ({
  path: state.path,
  fullPath: state.path,
  params: state.params,
  query: {},
  hash: '',
  meta: {},
  name: undefined,
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: state.cdn, baseURL: '/', buildAssetsDir: '/_nuxt/' },
  public: {
    appName: 'Formy',
    appUrl: 'https://formy.co.il',
    pageImagesStale: state.stale,
    captureCopiesStale: state.copiesStale,
    seo: { defaultLocale: 'he_IL' },
  },
}))
mockNuxtImport('usePublicAssetUrl', () => () => (path: string) => resolvePublicAssetUrl(path, state.cdn))
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated: computed(() => false), isLocalActorMode: computed(() => false) }))
mockNuxtImport('useFeatureFlag', () => (_name: string, fallback = false) => fallback)
mockNuxtImport('useFeatureFlagRef', () => (_name: string, fallback: unknown) => computed(() => fallback))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (_name: string, fallback = false) => fallback,
  useFeatureFlagRef: (_name: string, fallback: unknown) => computed(() => fallback),
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})
mockNuxtImport('useSeoMeta', () => () => {})
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useMarketingCtaAuth', () => () => computed(() => false))
mockNuxtImport('useJourneyAnalytics', () => () => ({ record: () => {} }))
mockNuxtImport('useJourneyCta', () => () => {})
vi.mock('~/composables/useProductAnalytics', () => ({ captureProductEvent: () => {} }))
vi.mock('~/composables/useSubdomainRedirect', () => ({ useSubdomainRedirect: () => ({ shouldRedirect: () => false }) }))

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string>, hash?: string }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' }, custom: Boolean },
  setup: (props, { slots }) => () => {
    const target = props.to
    const href = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return props.custom ? slots.default?.({ href, navigate: () => {} }) : h('a', { href }, slots.default?.())
  },
})
const stubs = { NuxtLink: LinkStub, UIcon: true, Icon: true }

const pages = import.meta.glob<{ default: Component }>([
  '../../pages/features/*.vue',
  '../../pages/help/[[]slug].vue',
  '../../pages/guides/[[]slug].vue',
  '../../pages/developers/[[]slug].vue',
  '../../pages/changelog/[[]month].vue',
  '../../pages/blog/[[]slug].vue',
  '../../pages/solutions/[[]slug].vue',
  '../../pages/templates/israeli-government-forms.vue',
  '../../pages/integrations/index.vue',
  '../../pages/tools/signature-maker.vue',
  '../../pages/tools/signature-verification.vue',
  '../../pages/tools/price-quote-generator.vue',
  '../../pages/tools/work-hours-calculator.vue',
])

/** The page file that renders a path, and the route params it reads. */
function route(path: string): { file: string, params: Record<string, string> } {
  const [, section, slug] = path.split('/')
  const dynamic: Record<string, string> = { help: 'slug', guides: 'slug', developers: 'slug', changelog: 'month', blog: 'slug', solutions: 'slug' }
  if (dynamic[section]) return { file: `../../pages/${section}/[${dynamic[section]}].vue`, params: { [dynamic[section]]: slug } }
  if (path === '/integrations') return { file: '../../pages/integrations/index.vue', params: {} }
  return { file: `../../pages${path}.vue`, params: {} }
}

const imageTag = /<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
const attribute = (source: string, name: string) => {
  const match = source.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i'))
  return match ? match[1].replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&') : null
}

/** The files of the content images a page shows, before the asset CDN. */
async function shownContentImages(path: string) {
  const { file, params } = route(path)
  const load = pages[file]
  expect(load, `${path}: ${file}`).toBeTruthy()
  state.path = path
  state.params = params
  const page = (await load!()).default
  const html = await renderToString(page, { global: { stubs, plugins: [createHead()] } })
  const own = new Set([
    ...(PAGE_FIGURE_IMAGES[path as keyof typeof PAGE_FIGURE_IMAGES] || []),
    ...((PAGE_BODY_FIGURE_IMAGES[path as keyof typeof PAGE_BODY_FIGURE_IMAGES] || []) as Array<[string, string]>).map(([, src]) => src),
  ])
  const files: string[] = []
  for (const [, source] of html.matchAll(imageTag)) {
    const src = attribute(source, 'src')
    const alt = attribute(source, 'alt')?.trim()
    if (!src || !alt) continue
    expect(src.startsWith('/img/'), `${path}: ${src} should load from the asset CDN`).toBe(false)
    const local = src.startsWith(`${state.cdn}/`) ? src.slice(state.cdn.length) : src
    if (local.startsWith('/img/authors/') || own.has(local) || files.includes(local)) continue
    files.push(local)
  }
  return files
}

afterEach(() => {
  state.stale = []
  state.copiesStale = []
})

const families = contentImageFamilies([])
const cases = Object.entries(families).flatMap(([family, list]) => Object.keys(list).map(path => [family, path] as const))

describe('the image sitemap\'s content images', () => {
  it('covers every family\'s pages', () => {
    // 78 on 26 Nov 2026, after the pages that left the index took their images with them (8ff7908b0).
    expect(cases.length).toBeGreaterThan(75)
  })

  it.each(cases)('%s %s shows exactly the images its family lists', async (family, path) => {
    expect(await shownContentImages(path)).toEqual(families[family as keyof typeof families][path])
  }, 30000)

  it.each(Object.keys(PAGE_HEROES))('%s shows its hero, and while it is stale the capture its family lists', async (path) => {
    for (const stale of [[], [path]]) {
      state.stale = stale
      const listed = Object.values(contentImageFamilies(stale)).flatMap(list => (list as Record<string, string[]>)[path] || [])
      expect(await shownContentImages(path), `stale: ${stale.join()}`).toEqual(listed)
    }
  }, 30000)

  it('shows the same images when every capture\'s copies are stale', async () => {
    state.copiesStale = Object.keys(CAPTURE_VARIANTS)
    for (const path of ['/features/barcode-scanner-field', '/help/add-calculated-field', '/tools/signature-maker', '/integrations']) {
      const family = cases.find(([, item]) => item === path)![0]
      expect(await shownContentImages(path), path).toEqual(families[family as keyof typeof families][path])
    }
  }, 60000)
})
