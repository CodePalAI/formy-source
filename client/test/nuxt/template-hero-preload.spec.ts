// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, Suspense, toValue } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useNuxtApp } from '#imports'
import TemplatePage from '../../pages/templates/[slug].vue'

/**
 * A template page's LCP image is its header's cover where it has one, and on a
 * phone, where the header has no picture, the form's own picture in the
 * preview's server box (docs/seo/images/README.md, "The template header"). As
 * a plain <img> deep in <body> it is discovered only after the ~140 module
 * preloads in <head>, which then queue ahead of it on the same connection, so
 * the page preloads it from <head>. A preload only helps when the picture
 * requests the identical file (otherwise it downloads twice), and it must not
 * ship on a state that renders no such picture. The catalog's stock photo is
 * never shown or preloaded.
 *
 * The stand-in is for the server's HTML and its hydration. These tests render
 * in the browser's build, so they flag the render as a hydration, as the
 * server's HTML is; a visit from another page of the site is a plain render.
 */

const slug = 'synthetic-hero-preload-template'
const cdnURL = 'https://assets.example.test/br'
const template = ref<Record<string, unknown> | null>(null)
const unavailable = ref(false)
const figure = ref<Record<string, unknown> | null>(null)
const headInputs: unknown[] = []

// The phone figure as a template's page image record carries it.
const phoneFigure = {
  id: 'phone',
  alt: 'טופס סינתטי, עם השדות שם מלא וטלפון',
  caption: 'כך נראה הטופס בטלפון.',
  width: 780,
  height: 1688,
  sourceType: 'screenCapture',
  files: [
    { src: '/img/figures/templates/synthetic-phone-390.aaaaaaaaaaaa.avif', type: 'image/avif', width: 390, height: 844 },
    { src: '/img/figures/templates/synthetic-phone-390.bbbbbbbbbbbb.webp', type: 'image/webp', width: 390, height: 844 },
    { src: '/img/figures/templates/synthetic-phone-780.cccccccccccc.avif', type: 'image/avif', width: 780, height: 1688 },
    { src: '/img/figures/templates/synthetic-phone-780.dddddddddddd.webp', type: 'image/webp', width: 780, height: 1688 },
  ],
}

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

vi.mock('~/composables/useTemplatePageImages', () => ({
  useTemplatePageImages: () => Promise.resolve({
    figure, showCard: ref(false), bodyFigures: ref([]),
  }),
}))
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

async function render({ hydrating = true } = {}) {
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
  const nuxtApp = useNuxtApp()
  nuxtApp.isHydrating = hydrating
  const html = await renderToString(
    defineComponent({ render: () => h(Suspense, null, { default: () => h(TemplatePage) }) }),
    { global: { plugins: [router], mocks: { $t: (key: string) => key }, components } },
  ).finally(() => { nuxtApp.isHydrating = false })
  const links = headInputs.flatMap((input) => {
    const resolved = toValue(input as object) as { link?: Array<Record<string, unknown>> } | undefined
    return resolved?.link ?? []
  })
  const priorityImgs = html.match(/<img\b[^>]*fetchpriority="high"[^>]*>/g) ?? []
  const standIn = html.match(/<div\b[^>]*data-testid="template-preview-stand-in"[^>]*>[\s\S]*?<\/picture>/)?.[0] ?? null
  return {
    html,
    priorityImgs,
    standIn,
    imagePreloads: links.filter((link) => link.rel === 'preload' && link.as === 'image'),
  }
}

const attr = (tag: string | null | undefined, name: string) => (
  tag?.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]?.replaceAll('&amp;', '&') ?? null
)

beforeEach(() => {
  template.value = makeTemplate()
  unavailable.value = false
  figure.value = null
})

describe('template header image and its preload (LCP)', () => {
  it('shows and preloads no catalog photo, with no picture of the form to show either', async () => {
    template.value = makeTemplate({ image_url: '/img/templates/photo-hero.jpg', cover_image_url: '/img/templates/photo-cover.jpg' })

    const { html, priorityImgs, standIn, imagePreloads } = await render()

    expect(html).not.toContain('/img/templates/')
    expect(html).not.toContain('bg-ink-50')
    expect(priorityImgs).toEqual([])
    expect(standIn).toBeNull()
    expect(imagePreloads).toEqual([])
  })

  it('shows a phone the form\'s own picture in the preview, and preloads exactly the file it picks', async () => {
    template.value = makeTemplate({ image_url: '/img/templates/photo-hero.jpg' })
    figure.value = phoneFigure

    const { html, priorityImgs, standIn, imagePreloads } = await render()
    const avif = standIn?.match(/<source\b[^>]*type="image\/avif"[^>]*>/)?.[0]

    expect(html).not.toContain('/img/templates/')
    // The stand-in's <img> is the one image that asks for a high priority, and
    // it is silent: the figure further down describes the same form.
    expect(priorityImgs).toHaveLength(1)
    expect(standIn).toContain(priorityImgs[0])
    expect(priorityImgs[0]).toMatch(/\salt(?:="")?\s/)
    expect(attr(priorityImgs[0], 'loading')).toBe('eager')
    expect(attr(priorityImgs[0], 'src')).toBe(`${cdnURL}/img/figures/templates/synthetic-phone-780.dddddddddddd.webp`)
    expect(attr(priorityImgs[0], 'width')).toBe('780')
    expect(attr(priorityImgs[0], 'height')).toBe('1688')
    expect(attr(priorityImgs[0], 'sizes')).toBe('100vw')
    // On a wide screen the picture takes an empty source and fetches nothing.
    expect(standIn).toMatch(/<picture><source media="\(min-width: 40rem\)" srcset="data:image\/gif;base64,[^"]+">(?:<!--\[-->)?<source type="image\/avif"/)
    expect(imagePreloads).toEqual([{
      key: 'template-preview-stand-in',
      rel: 'preload',
      as: 'image',
      href: `${cdnURL}/img/figures/templates/synthetic-phone-780.cccccccccccc.avif`,
      imagesrcset: attr(avif, 'srcset'),
      imagesizes: attr(avif, 'sizes'),
      type: 'image/avif',
      media: 'not all and (min-width: 40rem)',
      fetchpriority: 'high',
    }])
    expect(attr(avif, 'srcset')).toBe([
      `${cdnURL}/img/figures/templates/synthetic-phone-390.aaaaaaaaaaaa.avif 390w`,
      `${cdnURL}/img/figures/templates/synthetic-phone-780.cccccccccccc.avif 780w`,
    ].join(', '))
    expect(attr(avif, 'sizes')).toBe('100vw')
    // The server box it replaces still holds the preview's place from sm up.
    expect(html).toMatch(/class="w-full grow min-h-0 bg-white hidden sm:block"/)
    expect(html).toContain('aria-busy="true"')
  })

  it.each([
    ['a dark form', { dark_mode: 'dark' }],
    ['a form that follows the device\'s theme', { dark_mode: 'auto' }],
    ['a form shown one question at a time', { presentation_style: 'focused' }],
  ])('keeps the server box blank for %s, which its picture does not look like', async (_label, structure) => {
    template.value = makeTemplate({ structure: { title: 'Synthetic', language: 'he', layout_rtl: true, properties: [], ...structure } })
    figure.value = phoneFigure

    const { priorityImgs, standIn, imagePreloads } = await render()

    expect(standIn).toBeNull()
    expect(priorityImgs).toEqual([])
    expect(imagePreloads).toEqual([])
  })

  it('shows and preloads no stand-in on a visit from another page, which renders the live form at once', async () => {
    figure.value = phoneFigure

    const { html, priorityImgs, standIn, imagePreloads } = await render({ hydrating: false })

    expect(standIn).toBeNull()
    expect(priorityImgs).toEqual([])
    expect(imagePreloads).toEqual([])
    expect(html).not.toContain('template-preview-loading')
    expect(html).toMatch(/class="w-full grow min-h-0 bg-white"/)
  })

  it('preloads nothing when the catalog is unavailable and no page renders', async () => {
    template.value = makeTemplate({ image_url: '/img/templates/photo-hero.jpg' })
    figure.value = phoneFigure
    unavailable.value = true

    const { html, priorityImgs, imagePreloads } = await render()

    expect(html).toContain('data-testid="template-detail-error"')
    expect(priorityImgs).toEqual([])
    expect(imagePreloads).toEqual([])
  })
})
