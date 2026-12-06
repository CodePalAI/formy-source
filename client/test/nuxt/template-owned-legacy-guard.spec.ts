// @vitest-environment nuxt
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, isRef, reactive, ref, Suspense, toValue } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport, registerEndpoint } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import TemplatePage from '../../pages/templates/[slug].vue'
import { GOV_FORM_SOURCES } from '../../data/seo/gov-form-sources.js'
import { GOV_FORM_OG_CARD_BY_SLUG } from '../../data/seo/og-cards.js'
import { OWNED_OFFICIAL_FORM_GUIDES } from '../../data/seo/template-guide-bylines.js'
import fieldFallbacks from '../../data/templates/field-fallbacks.json'
import { isNoindexedTemplateSlug } from '../../lib/seo/indexability-contract.js'

/**
 * A Formy-owned template renders from its own files alone
 * (lib/templates/legacy-template-package.js). [slug].vue and its footer still
 * hold per-template packages selected by slug: quick facts and jump links,
 * HowTo and ItemList structured data, keywords, footer copy, and
 * the official-source, share-card and field-fallback registries. None of them
 * may render for an owned template, whatever its slug.
 *
 * The check is generic: an owned template under any slug those packages
 * could key on renders exactly what it renders under a slug nothing keys on,
 * once the slug itself is swapped back. A package that is not gated shows up
 * as a difference, so the next one added to the page is covered too.
 *
 * One slug-keyed list is not a package: NOINDEXED_TEMPLATES in
 * lib/seo/indexability-contract.js takes a page out of the index whoever owns
 * the template, so a slug on it differs in its robots directive and nothing
 * else.
 *
 * Another applies to owned templates only, by design: an owned guide to an
 * official form (OWNED_OFFICIAL_FORM_GUIDES in data/seo/template-guide-bylines.js)
 * takes the government form pages' hero, breadcrumb and byline. The sweep runs
 * with that list switched off, so such a slug must then render like any other;
 * test/unit/template-route-seo.test.ts checks what the list adds.
 *
 * The third is Tomer Gal's approvals (data/seo/tomer-approvals.js): an
 * approved page adds his approval line to its note, keyed by its path. The
 * sweep runs with no approvals too.
 */

const NDA_SLUG = 'non-disclosure-agreement-nda-request-template'
// A slug none of the page's packages or registries is keyed by.
const NEUTRAL_SLUG = 'synthetic-owned-template'

// The page reads its own files through the registry; there are none here, so
// what differs between two slugs can only come from the page's own code.
vi.mock('~/lib/templates/template-page-registry.js', () => ({
  hasTemplatePageExtras: () => false,
  loadTemplatePageExtras: async () => null,
}))

const CLIENT = resolve(__dirname, '../..')
const source = (path: string) => readFileSync(resolve(CLIENT, path), 'utf8')
const PAGE_SOURCE = source('pages/templates/[slug].vue')
const FOOTER_SOURCE = source('components/pages/templates/TemplatePageFooter.vue')

// The packages' section lists and HowTo steps render only
// for anchors the description has (lib/seo/template-schema.js), so the
// description has a heading for every section anchor the page declares: a
// package that leaks shows in the structured data as well as the markup.
const SECTION_ANCHORS = [...new Set([...PAGE_SOURCE.matchAll(/\bid: '#([\w-]+)'/g)].map(match => match[1]))]
const DESCRIPTION = ['<h2 id="about">About</h2><p>Synthetic body.</p>',
  ...SECTION_ANCHORS.map(id => `<h2 id="${id}">Section</h2><p>Synthetic section.</p>`)].join('')

const template = ref(makeTemplate(NEUTRAL_SLUG))

function makeTemplate(slug: string, extra: Record<string, unknown> = {}) {
  return {
    slug, name: 'Synthetic template', short_description: 'Synthetic short description',
    description: DESCRIPTION, creator_id: 99,
    questions: [{ question: 'Synthetic question?', answer: 'Synthetic answer.' }],
    related_templates: [] as string[], industries: [], types: [],
    fill_cta_url: null as string | null,
    structure: {
      title: 'Synthetic form', language: 'he', layout_rtl: true,
      properties: [{ id: 'name', name: 'Name', type: 'text' }],
    } as object | null,
    ...extra,
  }
}

// An owned template with a downloadable PDF, so the government-form paths
// (download-first layout, edition notes, official source) would show if a
// slug reached them. The date is past every date the generated sitemap map
// holds, so dateModified does not depend on that gitignored file.
const OWNED = {
  provenance: { origin: 'formy' },
  updated_at: '2099-01-01T00:00:00.000Z',
  download_url: 'https://assets.formy.example/synthetic-owned.pdf',
}

const ownedGuideList = vi.hoisted(() => ({ on: true }))
vi.mock('~/data/seo/template-guide-bylines', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/data/seo/template-guide-bylines')>()
  return { ...actual, isOwnedOfficialFormGuide: (slug: string) => ownedGuideList.on && actual.isOwnedOfficialFormGuide(slug) }
})

// Tomer Gal's approvals (data/seo/tomer-approvals.js) are keyed by path on
// purpose: an approved page says so in its note, owned or not. The sweep runs
// without them, so an approved slug must then render like any other;
// test/nuxt/content-provenance-note.spec.ts checks the line they add.
vi.mock('~/data/seo/tomer-approvals.js', () => ({ TOMER_APPROVALS: {}, tomerApprovalFor: () => null }))

const route = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }))
const routeState = reactive({ path: '/', fullPath: '/', name: 'templates-slug', params: {} as Record<string, string>, query: {} as Record<string, string>, hash: '', meta: {} })
route.value = routeState

mockNuxtImport('useRoute', () => () => route.value)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useCurrentActor', () => () => ({ isLocalActorMode: { value: false } }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isPending: ref(false), isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appName: 'Formy', appUrl: 'https://formy.example', templateMedia: { baseUrl: 'https://assets.formy.example/media/templates/' } },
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
vi.mock('~/lib/templates/template-card-index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/lib/templates/template-card-index.js')>()
  return { ...actual, loadTemplateCardIndex: () => Promise.resolve({ he: {}, ownHe: {}, local: [] }) }
})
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

registerEndpoint('/_templates/cards', () => ({ cards: [], complete: true }))

async function routerFor(path: string) {
  const blank = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates', name: 'templates', component: blank },
      { path: '/templates/:slug', name: 'templates-slug', component: blank },
      { path: '/templates/types/:slug', name: 'templates-types-slug', component: blank },
      { path: '/templates/industries/:slug', name: 'templates-industries-slug', component: blank },
      { path: '/forms/create', name: 'forms-create', component: blank },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: blank },
      { path: '/register', name: 'register', component: blank },
      { path: '/:pathMatch(.*)*', component: blank },
    ],
  })
  await router.push(path)
  return router
}

// Everything the server sends for the page: its markup, and every head entry
// and SEO tag it registers (structured data, links, meta), as text.
async function render(slug: string, extra: Record<string, unknown> = {}) {
  clearNuxtState()
  template.value = makeTemplate(slug, extra)
  const path = `/templates/${slug}`
  Object.assign(routeState, { path, fullPath: path, params: { slug }, query: {} })
  captured.heads.length = 0
  captured.seo.length = 0
  const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(TemplatePage) }) })
  const html = await renderToString(root, {
    global: { plugins: [await routerFor(path)], mocks: { $t: (key: string) => key }, components },
  })
  const resolve = (_key: string, value: unknown) => {
    if (isRef(value)) return value.value
    if (typeof value === 'function') return value.length === 0 ? value() : '[function]'
    return value
  }
  const head = JSON.stringify(captured.heads.map(input => toValue(input)), resolve, 1)
  const seo = JSON.stringify(captured.seo.map(input => toValue(input)), resolve, 1)
  return { html, head, seo }
}

type Rendered = Awaited<ReturnType<typeof render>>

const jsonLdNodes = ({ head }: Rendered) => (JSON.parse(head) as Array<{ script?: Array<{ innerHTML?: string }> }>)
  .flatMap(entry => entry?.script || [])
  .map(script => JSON.parse(String(script.innerHTML)))
  .flatMap(json => json['@graph'] || [json]) as Array<Record<string, any>>

// What the page renders under NEUTRAL_SLUG, read as if under `slug`. Nothing
// but the page's echo of its own slug (its URL, a state key) has the neutral
// slug in it, so writing `slug` there is exact; `slug` itself can also appear
// in what every page renders, such as the footer's link to form 101.
function underSlug(rendered: Rendered, slug: string): Rendered {
  const swap = (text: string) => text.split(NEUTRAL_SLUG).join(slug)
  return { html: swap(rendered.html), head: swap(rendered.head), seo: swap(rendered.seo) }
}

// A link to the page being viewed is marked current. The footer links to form
// 101 from every page, so on that template's own page the link is current; the
// mark follows the route, not the template, and the comparison leaves it out.
const withoutCurrentMarks = (rendered: Rendered): Rendered => ({
  ...rendered,
  html: rendered.html
    .replace(/ aria-current="page"/g, '')
    .replace(/router-link-(?:exact-)?active ?/g, '')
    .replace(/ class=""/g, ''),
})

// What the neutral page renders, as a slug on the audit's noindex list renders
// it: the same, but "noindex, follow" where the neutral page has no robots.
function withRobotsOf(rendered: Rendered, slug: string): Rendered {
  if (!isNoindexedTemplateSlug(slug)) return rendered
  expect(rendered.seo.split('"robots": null')).toHaveLength(2)
  return { ...rendered, seo: rendered.seo.replace('"robots": null', '"robots": "noindex, follow"') }
}

// Every slug a package could be keyed by: each template with a content file,
// each slug-like literal in the page and its footer, and each key of the
// slug-keyed registries the page reads.
const SLUG_LITERAL = /['"`]([a-z0-9]+(?:-[a-z0-9]+)+)['"`]/g
const TEMPLATE_SLUG = /^(?:form-\d+[a-z0-9-]*|[a-z0-9-]+-template)$/
const contentSlugs = readdirSync(resolve(CLIENT, 'data/templates/content'))
  .filter(file => file.endsWith('.json'))
  .map(file => file.slice(0, -'.json'.length))
const literalSlugs = [PAGE_SOURCE, FOOTER_SOURCE]
  .flatMap(text => [...text.matchAll(SLUG_LITERAL)].map(match => match[1]))
  .filter(slug => TEMPLATE_SLUG.test(slug))
const registrySlugs = [GOV_FORM_SOURCES, GOV_FORM_OG_CARD_BY_SLUG, fieldFallbacks].flatMap(registry => Object.keys(registry))
const SLUGS = [...new Set([...contentSlugs, ...literalSlugs, ...registrySlugs])]
  .filter(slug => slug !== NEUTRAL_SLUG)
  .sort()

beforeEach(() => {
  clearNuxtState()
})

describe('a Formy-owned template and the page\'s per-template packages', () => {
  it('renders the NDA package for the NDA template that is not owned', async () => {
    const rendered = await render(NDA_SLUG, { updated_at: OWNED.updated_at })
    const ids = jsonLdNodes(rendered).map(node => String(node['@id'] || ''))

    expect(rendered.html).toContain('nda-quick-facts-title')
    expect(rendered.html).toContain('הסכם סודיות (NDA) בקצרה')
    expect(ids.some(id => id.endsWith('#how-to-nda'))).toBe(true)
    expect(ids.some(id => id.endsWith('#sections'))).toBe(true)
    // No package emits `speakable` any more (DoD E4: a US-English news beta).
    expect(JSON.stringify(jsonLdNodes(rendered))).not.toMatch(/speakable/i)
    expect(SECTION_ANCHORS).toContain('nda-what-is')
    expect(jsonLdNodes(rendered).some(node => JSON.stringify(node['@type']) === JSON.stringify(['CreativeWork', 'DigitalDocument']))).toBe(true)
    expect(rendered.seo).toContain('הסכם סודיות NDA')
  })

  it('renders none of it for the NDA template once it is owned', async () => {
    const rendered = await render(NDA_SLUG, OWNED)
    const ids = jsonLdNodes(rendered).map(node => String(node['@id'] || ''))

    expect(rendered.html).not.toContain('nda-quick-facts-title')
    expect(rendered.html).not.toContain('הסכם סודיות (NDA) בקצרה')
    expect(ids.filter(id => /#(?:how-to|sections$)/.test(id))).toEqual([])
    expect(jsonLdNodes(rendered).some(node => Array.isArray(node['@type']) && node['@type'].includes('DigitalDocument'))).toBe(false)
    expect(rendered.seo).not.toContain('הסכם סודיות NDA')
    expect(withoutCurrentMarks(rendered)).toEqual(withoutCurrentMarks(underSlug(await render(NEUTRAL_SLUG, OWNED), NDA_SLUG)))
  })

  it('covers every slug the packages and registries key on', () => {
    expect(SLUGS).toContain(NDA_SLUG)
    expect(SLUGS).toContain('form-101')
    expect(SLUGS.length).toBeGreaterThanOrEqual(contentSlugs.length)
    expect(literalSlugs.length).toBeGreaterThan(0)
    expect(registrySlugs.length).toBeGreaterThan(0)
  })

  it('gives an owned guide to an official form the byline and the hub only through its list', async () => {
    const [slug] = OWNED_OFFICIAL_FORM_GUIDES.map(guide => guide.slug)
    const listed = await render(slug, OWNED)
    expect(listed.html).toContain('data-testid="template-guide-byline"')
    expect(listed.seo).toContain('/templates/israeli-government-forms')
    ownedGuideList.on = false
    try {
      const unlisted = await render(slug, OWNED)
      expect(unlisted.html).not.toContain('data-testid="template-guide-byline"')
      expect(unlisted.seo).not.toContain('/templates/israeli-government-forms')
    } finally {
      ownedGuideList.on = true
    }
  })

  describe('renders an owned template under any of those slugs as under a slug nothing keys on', () => {
    let neutral: Rendered

    beforeAll(async () => {
      ownedGuideList.on = false
      neutral = await render(NEUTRAL_SLUG, OWNED)
    })

    afterAll(() => {
      ownedGuideList.on = true
    })

    it.each(SLUGS)('%s', async (slug) => {
      const owned = withoutCurrentMarks(await render(slug, OWNED))
      const expected = withoutCurrentMarks(withRobotsOf(underSlug(neutral, slug), slug))

      expect(owned.html).toBe(expected.html)
      expect(owned.head).toBe(expected.head)
      expect(owned.seo).toBe(expected.seo)
    })
  })
})
