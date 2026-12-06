// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, Suspense, toValue, type Component } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import TemplatePage from '../../pages/templates/[slug].vue'

// A slug no worker will ever ship a data file for, so the snapshot below keeps
// describing "a template page without a video or a page override".
const slug = 'synthetic-template-without-extras'
const template = ref(makeTemplate())

function makeTemplate(extra: Record<string, unknown> = {}) {
  return {
    slug, name: 'Synthetic template', short_description: 'Synthetic short description',
    description: '<h2 id="about">About</h2><p>Synthetic body.</p>', creator_id: null,
    questions: [{ question: 'Synthetic question?', answer: 'Synthetic answer.' }],
    related_templates: [], industries: [], types: [],
    fill_cta_url: null as string | null,
    structure: {
      title: 'Synthetic form', language: 'he', layout_rtl: true,
      properties: [{ id: 'name', name: 'Name', type: 'text' }],
    } as object | null,
    ...extra,
  }
}

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useCurrentActor', () => () => ({ isLocalActorMode: { value: false } }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isPending: ref(false), isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
  list: () => ({ data: ref([]) }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appName: 'Formy', appUrl: 'https://formy.example' },
}))
const captured = vi.hoisted(() => ({ heads: [] as unknown[], seo: [] as unknown[] }))
mockNuxtImport('useOpnSeoMeta', () => (input: unknown) => { captured.seo.push(input) })
mockNuxtImport('useHead', () => (input: unknown) => { captured.heads.push(input) })

vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({ free: ref({ signedLimit: 8 }) }),
}))
vi.mock('~/composables/data/useTemplateRequestState', () => ({
  useTemplateRequestState: () => ({ unavailable: ref(false) }),
}))
vi.mock('~/lib/forms/public-page.js', () => ({
  useDarkMode: () => ref(false), handleDarkMode: vi.fn(),
}))
vi.mock('~/components/app/Breadcrumb.vue', () => ({
  default: { template: '<div><slot name="left" /><slot name="right" /></div>' },
}))
vi.mock('~/components/global/TrackClick.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  default: { template: '<div data-form-preview />' },
}))
vi.mock('~/components/open/forms/components/templates/FormTemplateModal.vue', () => ({
  default: { template: '<div data-template-modal />' },
}))
vi.mock('~/components/pages/templates/TemplateTags.vue', () => ({
  default: { template: '<span />' },
}))
vi.mock('~/components/landing/LandingContact.vue', () => ({
  default: { template: '<div data-contact />' },
}))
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

async function routerFor(path: string) {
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
  await router.push(path)
  return router
}

async function ssr(component: Component = TemplatePage) {
  captured.heads.length = 0
  captured.seo.length = 0
  const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(component) }) })
  return renderToString(root, {
    global: {
      plugins: [await routerFor(`/templates/${template.value.slug}`)],
      mocks: { $t: (key: string) => key },
      components,
    },
  })
}

// Developer comments in the template (`<!-- … -->`) are compiled out of
// production builds, so they are not part of the HTML a visitor or crawler
// receives. Vue's own hydration markers (`<!--[-->`, `<!--]-->`, `<!---->`,
// `<!--v-if-->`) are, and stay in the comparison.
function withoutAuthorComments(html: string) {
  return html.replace(/<!--(?!\[-->|\]-->|-->|v-if-->)[\s\S]*?-->/g, '')
}

// The head the page asks for: every JSON-LD node, link and SEO meta value,
// evaluated.
function renderedHead() {
  const heads = captured.heads.map(input => toValue(input) as {
    script?: Array<{ key?: string, innerHTML?: string }>
    link?: Array<Record<string, unknown>>
  } | undefined)
  const scripts = heads.flatMap(head => (head?.script || [])
    .map(script => ({ key: script.key, json: JSON.parse(String(script.innerHTML)) })))
  const links = heads.flatMap(head => head?.link || [])
  const seo = captured.seo.map(input => Object.fromEntries(Object.entries(toValue(input) as Record<string, unknown>)
    .map(([key, value]) => [key, typeof value === 'function' ? value() : value])))
  return { seo, scripts, links }
}

// Recorded from the page before the per-template video and override layer
// existed. A page with neither data file must keep rendering exactly this.
// If you change the page markup on purpose, re-record with
// `npx vitest run --project nuxt test/nuxt/template-page-extras.spec.ts -u`
// and review the snapshot diff: it is exactly what every such page changes.
// Its header has no picture: a catalog photo (image_url) is never shown, and
// with no picture of its form, the preview's server box stays blank
// (docs/seo/images/README.md, "The template header").
describe('a template page without a video or page override', () => {
  const snapshot = 'template-page-without-extras'
  beforeEach(() => {
    template.value = makeTemplate()
  })

  it('renders byte-for-byte the HTML it rendered before the extras layer', async () => {
    const html = await ssr()
    expect(await ssr()).toBe(html)
    await expect(withoutAuthorComments(html)).toMatchFileSnapshot(`./__snapshots__/${snapshot}.html`)
  })

  it('renders and asks for exactly the same with a catalog photo, which it never shows', async () => {
    const html = await ssr()
    const head = renderedHead()
    template.value = makeTemplate({ image_url: '/img/templates/synthetic-cover.jpg' })

    expect(await ssr()).toBe(html)
    expect(renderedHead()).toEqual(head)
  })

  it('asks for exactly the head it asked for before the extras layer', async () => {
    await ssr()
    await expect(`${JSON.stringify(renderedHead(), null, 2)}\n`)
      .toMatchFileSnapshot(`./__snapshots__/${snapshot}.head.json`)
  })
})
