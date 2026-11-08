// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, Suspense, toValue } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import TemplatePage from '../../pages/templates/[slug].vue'

/**
 * The cover photo is the LCP element on template pages. As a plain <img> deep
 * in <body> it was discovered only after the ~140 module preloads in <head>,
 * which then queued ahead of it on the same connection, so on a phone it
 * downloaded only after them. The page now preloads it from <head>. A preload
 * only helps when the <img> requests the identical URL (otherwise the photo
 * downloads twice), and it must not ship on a state that renders no cover.
 */

const slug = 'synthetic-hero-preload-template'
const cdnURL = 'https://assets.example.test/br'
const template = ref<Record<string, unknown> | null>(null)
const unavailable = ref(false)
const headInputs: unknown[] = []

function makeTemplate(overrides: Record<string, unknown> = {}) {
  return {
    slug, name: 'Synthetic cover', short_description: 'Synthetic', description: '<p>Synthetic.</p>',
    creator_id: 99, questions: [], related_templates: [], industries: [], types: [], fill_cta_url: null,
    structure: { title: 'Synthetic', language: 'he', layout_rtl: true, properties: [] },
    ...overrides,
  }
}

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useCurrentActor', () => () => ({ isLocalActorMode: ref(false) }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isPending: ref(false), isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
  list: () => ({ data: ref([]) }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL },
  public: { appName: 'Formy', appUrl: 'http://localhost' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => (input: unknown) => { headInputs.push(input) })

vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({ free: ref({ signedLimit: 8 }) }),
}))
vi.mock('~/composables/data/useTemplateRequestState', () => ({
  useTemplateRequestState: () => ({ unavailable }),
}))
vi.mock('~/lib/forms/public-page.js', () => ({
  useDarkMode: () => ref(false), handleDarkMode: vi.fn(),
}))
vi.mock('~/components/app/Breadcrumb.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/global/TrackClick.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/open/forms/components/templates/FormTemplateModal.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('~/components/pages/templates/TemplateTags.vue', () => ({ default: { template: '<span />' } }))
vi.mock('~/components/landing/LandingContact.vue', () => ({ default: { template: '<div />' } }))
mockComponent('NuxtLink', async () => (await import('vue-router')).RouterLink)
mockComponent('SiteFooter', { template: '<div />' })
mockComponent('LandingIcon', { template: '<span />' })

const components = {
  UButton: defineComponent({
    props: ['to', 'href', 'label'],
    setup: (props, { slots }) => () => props.to
      ? h(RouterLink, { to: props.to }, () => [props.label, slots.default?.()])
      : h(props.href ? 'a' : 'button', { href: props.href }, [props.label, slots.default?.()]),
  }),
  UIcon: defineComponent({ render: () => h('span') }),
}

async function render() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates/:slug', name: 'template', component: { render: () => null } },
      { path: '/forms/create', name: 'forms-create', component: { render: () => null } },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: { render: () => null } },
      { path: '/register', name: 'register', component: { render: () => null } },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(`/templates/${slug}`)
  headInputs.length = 0
  const html = await renderToString(
    defineComponent({ render: () => h(Suspense, null, { default: () => h(TemplatePage) }) }),
    { global: { plugins: [router], mocks: { $t: (key: string) => key }, components } },
  )
  const links = headInputs.flatMap((input) => {
    const resolved = toValue(input as object) as { link?: Array<Record<string, unknown>> } | undefined
    return resolved?.link ?? []
  })
  const heroImg = html.match(/<img\b[^>]*fetchpriority="high"[^>]*>/)?.[0] ?? null
  return {
    html,
    heroSrc: heroImg?.match(/\bsrc="([^"]*)"/)?.[1]?.replaceAll('&amp;', '&') ?? null,
    heroPreloads: links.filter((link) => link.key === 'template-hero-image'),
  }
}

beforeEach(() => {
  template.value = makeTemplate()
  unavailable.value = false
})

describe('template cover preload (LCP)', () => {
  it.each([
    ['a catalog photo through the asset CDN', '/img/templates/photo-hero.jpg', `${cdnURL}/img/templates/photo-hero.jpg`],
    ['an external photo unchanged', 'https://images.example.test/photo?w=600&q=80', 'https://images.example.test/photo?w=600&q=80'],
  ])('preloads %s at exactly the URL the hero <img> requests', async (_label, imageUrl, expected) => {
    template.value = makeTemplate({ image_url: imageUrl })

    const { heroSrc, heroPreloads } = await render()

    expect(heroSrc).toBe(expected)
    expect(heroPreloads).toEqual([
      { key: 'template-hero-image', rel: 'preload', as: 'image', href: expected, fetchpriority: 'high' },
    ])
  })

  it('preloads nothing when the template has no cover photo', async () => {
    const { html, heroSrc, heroPreloads } = await render()

    expect(heroSrc).toBeNull()
    expect(html).toContain('bg-ink-50')
    expect(heroPreloads).toEqual([])
  })

  it('preloads nothing when the catalog is unavailable and no hero renders', async () => {
    template.value = makeTemplate({ image_url: '/img/templates/photo-hero.jpg' })
    unavailable.value = true

    const { html, heroSrc, heroPreloads } = await render()

    expect(html).toContain('data-testid="template-detail-error"')
    expect(heroSrc).toBeNull()
    expect(heroPreloads).toEqual([])
  })
})
