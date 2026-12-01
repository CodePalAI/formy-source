// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive, ref, Suspense, toValue } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport, registerEndpoint } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import TemplatePage from '../../pages/templates/[slug].vue'
import { validateTemplatePageOverride, visibleText } from '~/lib/templates/template-page-validation.js'
import blocks from '../fixtures/template-page-blocks.json'

/**
 * The page blocks a template's page file can replace (client/data/templates/README.md,
 * "Page blocks"): the quick facts, the section index, the step-by-step guide
 * and the glossary that pages/templates/[slug].vue hard-codes for some templates.
 *
 * The five templates below are special-cased there, each with a different set
 * of those blocks. Their records (test/fixtures/template-page-blocks.json) and
 * everything else the page reads by slug (its git date, gov-form source, share
 * card and field fallback) are frozen, so these snapshots change only when
 * the page itself does.
 *
 * The snapshots were recorded from the page before page files could replace
 * blocks (course-evaluation-survey-template's in 2026-11, when it took the
 * place of a retired template with the same blocks). Without those fields,
 * each page must keep rendering exactly this.
 * A deliberate [slug].vue change to one of these templates is re-recorded with
 * `npx vitest run --project nuxt test/nuxt/template-page-blocks.spec.ts -u`,
 * and the snapshot diff reviewed: it is exactly what that template's page changes.
 */

type Fixture = typeof blocks
type Slug = keyof Fixture

const ORIGIN = 'https://formy.example'
const SLUGS = Object.keys(blocks) as Slug[]
// The date the page's own files last changed, as the git history would give it.
const FROZEN_LASTMOD = '2026-09-01T09:00:00+03:00'

const fixtures = vi.hoisted(() => ({ pages: {} as Record<string, unknown> }))

vi.mock('~/lib/templates/template-page-registry.js', async () => {
  const { validateTemplatePageOverride, readTemplatePageOverride } = await import('~/lib/templates/template-page-validation.js')
  const read = (slug: string) => {
    const pageData = fixtures.pages[slug]
    if (!pageData) return null
    const { errors } = validateTemplatePageOverride(pageData, { slug })
    if (errors.length) throw new Error(`fixture page for ${slug} is invalid: ${errors.join('; ')}`)
    const override = readTemplatePageOverride(pageData, { slug })
    return override ? { video: null, override, cover: null } : null
  }
  return {
    hasTemplatePageExtras: (slug: string) => Boolean(fixtures.pages[slug]),
    loadTemplatePageExtras: async (slug: string) => read(slug),
  }
})
vi.mock('~/data/seo/lastmod.generated.json', async () => {
  const { default: records } = await import('../fixtures/template-page-blocks.json')
  return {
    default: {
      entries: Object.fromEntries(Object.keys(records).map(slug => [`/templates/${slug}`, '2026-09-01T09:00:00+03:00'])),
    },
  }
})
vi.mock('~/data/seo/gov-form-sources', async (importOriginal) => {
  const { default: records } = await import('../fixtures/template-page-blocks.json')
  const frozen = records as Record<string, { frozen: { govFormSource: unknown } }>
  return {
    ...await importOriginal<object>(),
    getGovFormSource: (slug: string) => frozen[slug]?.frozen.govFormSource ?? null,
  }
})
vi.mock('~/data/seo/og-cards', async (importOriginal) => {
  const { default: records } = await import('../fixtures/template-page-blocks.json')
  const frozen = records as Record<string, { frozen: { ogCard: unknown } }>
  return {
    ...await importOriginal<object>(),
    ogCardForTemplateSlug: (slug: string) => frozen[slug]?.frozen.ogCard ?? null,
  }
})
vi.mock('~/lib/templates/template-field-fallbacks.js', async () => {
  const { default: records } = await import('../fixtures/template-page-blocks.json')
  const frozen = records as Record<string, { frozen: { fieldFallback: unknown } }>
  return { getTemplateFieldFallback: (slug: string) => frozen[slug]?.frozen.fieldFallback ?? null }
})
vi.mock('~/lib/templates/template-card-index.js', async (importOriginal) => ({
  ...await importOriginal<object>(),
  loadTemplateCardIndex: () => Promise.resolve({ he: {}, ownHe: {}, local: [] }),
}))

function makeTemplate(slug: Slug) {
  const { frozen: _frozen, ...record } = blocks[slug] as Fixture[Slug] & { frozen: unknown }
  return {
    creator_id: null,
    related_templates: [] as string[],
    industries: [] as string[],
    types: [] as string[],
    fill_cta_url: null as string | null,
    ...record,
    structure: {
      title: record.name, language: 'he', layout_rtl: true,
      properties: [{ id: 'name', name: 'שם מלא', type: 'text' }],
    },
  }
}

const template = ref(makeTemplate(SLUGS[0]))
const routeState = reactive({ path: '/', fullPath: '/', name: 'templates-slug', params: {} as Record<string, string>, query: {} as Record<string, string>, hash: '', meta: {} })

mockNuxtImport('useRoute', () => () => routeState)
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

// `record` adds to the template's record, as an owned template's provenance.
async function ssr(slug: Slug, record: Record<string, unknown> = {}) {
  clearNuxtState()
  template.value = { ...makeTemplate(slug), ...record }
  const path = `/templates/${slug}`
  Object.assign(routeState, { path, fullPath: path, params: { slug }, query: {} })
  captured.heads.length = 0
  captured.seo.length = 0
  const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(TemplatePage) }) })
  return renderToString(root, {
    global: {
      plugins: [await routerFor(path)],
      mocks: { $t: (key: string) => key },
      components,
    },
  })
}

// Developer comments are compiled out of production builds; Vue's own
// hydration markers stay in the comparison.
function withoutAuthorComments(html: string) {
  return html.replace(/<!--(?!\[-->|\]-->|-->|v-if-->)[\s\S]*?-->/g, '')
}

// The head the page asks for: every JSON-LD node, link and SEO meta value, evaluated.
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

async function render(slug: Slug, record: Record<string, unknown> = {}) {
  const html = withoutAuthorComments(await ssr(slug, record))
  return { html, head: `${JSON.stringify(renderedHead(), null, 2)}\n` }
}

beforeEach(() => {
  for (const slug of Object.keys(fixtures.pages)) delete fixtures.pages[slug]
})

describe.each(SLUGS)('the special-cased template %s, without a page file', (slug) => {
  it('renders byte-for-byte the page recorded before page files could replace blocks', async () => {
    const { html, head } = await render(slug)
    // The frozen git date reaches the page, so nothing here depends on the history.
    expect(head).toContain(FROZEN_LASTMOD.slice(0, 10))
    await expect(html).toMatchFileSnapshot(`./__snapshots__/template-page-blocks/${slug}.html`)
    await expect(head).toMatchFileSnapshot(`./__snapshots__/template-page-blocks/${slug}.head.json`)
    // An @id has one fragment at most (RFC 3986), so an updated snapshot cannot
    // bring back a glossary term's `#x-glossary#term`.
    const ids = [...head.matchAll(/"@id": "([^"]+)"/g)].map(match => match[1])
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.filter(id => id.indexOf('#') !== id.lastIndexOf('#'))).toEqual([])
  })

  it('renders exactly the same with a page file that only names the template', async () => {
    const before = await render(slug)
    fixtures.pages[slug] = { schema: 1, slug }
    const after = await render(slug)
    expect(after.html).toBe(before.html)
    expect(after.head).toBe(before.head)
  })
})

// ---------------------------------------------------- page files with blocks

type JsonLd = Record<string, unknown> & { '@type': string | string[], '@id'?: string }
type Head = { seo: unknown[], scripts: Array<{ key?: string, json: JsonLd }>, links: unknown[] }

// Each block as the page renders it.
const BLOCK_HTML = {
  facts: /<dl class="mt-4 grid gap-4 sm:grid-cols-2">[\s\S]*?<\/dl>/,
  jumpLinks: /<div class="mt-3 flex flex-wrap gap-2">[\s\S]*?<\/div>/,
  howto: /<section id="howto"[\s\S]*?<\/section>/,
}
type Block = keyof typeof BLOCK_HTML

const blockOf = (html: string, name: Block) => html.match(BLOCK_HTML[name])?.[0] ?? null

// The page with the named blocks put back as `from` has them: what is left
// must be the page as it was.
function withBlocksFrom(html: string, from: string, ...names: Block[]) {
  return names.reduce((page, name) => {
    const block = blockOf(from, name)
    expect(block, name).not.toBeNull()
    return page.replace(BLOCK_HTML[name], () => block as string)
  }, html)
}

const headOf = (text: string) => JSON.parse(text) as Head
const nodeOf = (head: Head, type: string) => head.scripts.find(script => script.json['@type'] === type)?.json as JsonLd
// Every JSON-LD node, with the named fields of the named types left out.
const scriptsWithout = (head: Head, changed: Record<string, string[]>) => head.scripts.map(({ key, json }) => ({
  key,
  json: Object.fromEntries(Object.entries(json).filter(([field]) => !(changed[String(json['@type'])] || []).includes(field))),
}))
// Everything in the head but the named fields.
function expectHeadChangedOnly(after: string, before: string, changed: Record<string, string[]>) {
  const [now, was] = [headOf(after), headOf(before)]
  expect(scriptsWithout(now, changed)).toEqual(scriptsWithout(was, changed))
  expect(now.seo).toEqual(was.seo)
  expect(now.links).toEqual(was.links)
}

const canonicalOf = (head: string) => String(nodeOf(headOf(head), 'WebPage')['@id']).replace(/#webpage$/, '')
const idsOf = (slug: Slug) => [...String(blocks[slug].description).matchAll(/\sid="([^"]+)"/g)].map(match => match[1])
// A word the template's description shows, for a glossary term.
const shownWord = (slug: Slug) => visibleText(blocks[slug].description).split(' ').find(word => /^[\u05D0-\u05EA]{5,}$/.test(word)) as string

// The page file, checked as the file test checks it: section ids and glossary
// terms against the template's description, and as an owned template's file
// with `{ owned: true }`.
function pageFile(slug: Slug, fields: Record<string, unknown>, options: { owned?: boolean } = {}) {
  const record = blocks[slug] as { description: string, questions?: unknown }
  const page = { schema: 1, slug, ...fields }
  const { errors } = validateTemplatePageOverride(page, { slug, description: record.description, questions: record.questions, ...options })
  expect(errors).toEqual([])
  fixtures.pages[slug] = page
}

const sectionsOf = (slug: Slug, count = 3) => idsOf(slug).slice(0, count).map((id, index) => ({
  id,
  name: `קטע מהקובץ ${index + 1}`,
  description: `תיאור הקטע ${index + 1}, מהקובץ.`,
}))
const factsFromFile = [
  { label: 'עובדה מהקובץ', value: 'ערך מהקובץ.' },
  { label: 'עובדה שנייה', value: 'ערך שני מהקובץ.' },
]
const howToFrom = (slug: Slug) => ({
  name: 'איך ממלאים - מהקובץ',
  description: 'שלושה צעדים מהקובץ.',
  steps: [
    { name: 'צעד ראשון', text: 'טקסט ראשון מהקובץ.' },
    { name: 'צעד שני', text: 'טקסט שני מהקובץ.', section: idsOf(slug)[0] },
    { name: 'צעד שלישי', text: 'טקסט שלישי מהקובץ.' },
  ],
})

describe('a page file with page blocks', () => {
  it('replaces the quick facts, and nothing else', async () => {
    const slug = 'committee-election-protocol-form-template'
    const before = await render(slug)
    pageFile(slug, { quick_facts: factsFromFile })
    const after = await render(slug)

    const facts = blockOf(after.html, 'facts') as string
    expect(facts.match(/<dt /g)).toHaveLength(2)
    for (const { label, value } of factsFromFile) {
      expect(facts).toContain(label)
      expect(facts).toContain(value)
    }
    expect(withBlocksFrom(after.html, before.html, 'facts')).toBe(before.html)
    expect(after.head).toBe(before.head)
  })

  it('replaces the section links, the WebPage sections and the ItemList, and nothing else', async () => {
    const slug = 'committee-election-protocol-form-template'
    const before = await render(slug)
    const sections = sectionsOf(slug)
    pageFile(slug, { page_sections: sections })
    const after = await render(slug)
    const canonical = canonicalOf(before.head)

    const links = [...(blockOf(after.html, 'jumpLinks') as string).matchAll(/<a href="#([^"]+)"[^>]*>([^<]*)<\/a>/g)]
    expect(links.map(([, id, label]) => ({ id, label: label.trim() }))).toEqual(sections.map(({ id, name }) => ({ id, label: name })))
    expect(withBlocksFrom(after.html, before.html, 'jumpLinks')).toBe(before.html)

    const head = headOf(after.head)
    expect(nodeOf(head, 'WebPage').hasPart).toEqual(sections.map(section => ({
      '@type': 'WebPageElement',
      '@id': `${canonical}#${section.id}`,
      name: section.name,
      description: section.description,
      url: `${canonical}#${section.id}`,
    })))
    expect(nodeOf(head, 'ItemList')).toMatchObject({
      '@id': `${canonical}#sections`,
      numberOfItems: sections.length,
      itemListElement: sections.map((section, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: section.name,
        url: `${canonical}#${section.id}`,
        description: section.description,
      })),
    })
    expectHeadChangedOnly(after.head, before.head, { WebPage: ['hasPart'], ItemList: ['numberOfItems', 'itemListElement'] })
  })

  it('gives form 101 its jump buttons from the file, and its WebPage stays without sections', async () => {
    const slug = 'form-101'
    const before = await render(slug)
    const sections = sectionsOf(slug, 4)
    pageFile(slug, { page_sections: sections })
    const after = await render(slug)

    const buttons = [...(blockOf(after.html, 'jumpLinks') as string).matchAll(/<button[^>]*>([^<]*)<\/button>/g)]
    expect(buttons.map(([, label]) => label.trim())).toEqual(sections.map(section => section.name))
    expect(withBlocksFrom(after.html, before.html, 'jumpLinks')).toBe(before.html)
    expect(nodeOf(headOf(after.head), 'ItemList').numberOfItems).toBe(sections.length)
    expectHeadChangedOnly(after.head, before.head, { ItemList: ['numberOfItems', 'itemListElement'] })
  })

  it('replaces the steps and their HowTo, and keeps what the template knows about the task', async () => {
    const slug = 'committee-election-protocol-form-template'
    const before = await render(slug)
    const howto = howToFrom(slug)
    pageFile(slug, { howto })
    const after = await render(slug)
    const canonical = canonicalOf(before.head)

    const base = nodeOf(headOf(before.head), 'HowTo')
    expect(base.totalTime).toBeTruthy()
    expect(nodeOf(headOf(after.head), 'HowTo')).toEqual({
      ...base,
      name: howto.name,
      description: howto.description,
      step: howto.steps.map((step, index) => ({
        '@type': 'HowToStep',
        name: step.name,
        text: step.text,
        url: `${canonical}#${step.section ?? `howto-step-${index + 1}`}`,
      })),
    })

    const steps = blockOf(after.html, 'howto') as string
    expect(steps).toContain(howto.name)
    expect(steps).toContain(howto.description)
    expect(steps.match(/<li id="howto-step-\d+"/g)).toHaveLength(howto.steps.length)
    for (const step of howto.steps) expect(steps).toContain(step.text)
    // The supply list and the time it takes are the template's.
    const kept = (html: string) => (blockOf(html, 'howto') as string).match(/<p class="mt-[23] text-sm[^"]*">[\s\S]*?<\/p>/g)
    expect(kept(after.html)).toEqual(kept(before.html))
    expect(kept(before.html)?.length).toBeGreaterThan(0)
    expect(withBlocksFrom(after.html, before.html, 'howto')).toBe(before.html)
    expectHeadChangedOnly(after.head, before.head, { HowTo: ['name', 'description', 'step'] })
  })

  it('keeps the template\'s name and description for steps that come without them', async () => {
    const slug = 'joint-account-opening-form-template'
    const before = await render(slug)
    const { steps } = howToFrom(slug)
    pageFile(slug, { howto: { steps } })
    const after = await render(slug)

    const [was, now] = [nodeOf(headOf(before.head), 'HowTo'), nodeOf(headOf(after.head), 'HowTo')]
    expect([now.name, now.description]).toEqual([was.name, was.description])
    expect((now.step as unknown[]).length).toBe(steps.length)
    expect(withBlocksFrom(after.html, before.html, 'howto')).toBe(before.html)
    expectHeadChangedOnly(after.head, before.head, { HowTo: ['step'] })
  })

  it('replaces the terms of the DefinedTermSet, and nothing else', async () => {
    const slug = 'form-119'
    const before = await render(slug)
    const glossary = [
      { term: 'נקודות זיכוי', definition: 'הגדרה מהקובץ.' },
      { term: shownWord(slug), definition: 'הגדרה שנייה מהקובץ.' },
    ]
    pageFile(slug, { glossary })
    const after = await render(slug)

    expect(after.html).toBe(before.html)
    const set = nodeOf(headOf(before.head), 'DefinedTermSet')
    expect(nodeOf(headOf(after.head), 'DefinedTermSet')).toEqual({
      ...set,
      hasDefinedTerm: glossary.map((entry, index) => ({
        '@type': 'DefinedTerm',
        '@id': `${set['@id']}-term-${index + 1}`,
        name: entry.term,
        description: entry.definition,
        inDefinedTermSet: set['@id'],
      })),
    })
    expectHeadChangedOnly(after.head, before.head, { DefinedTermSet: ['hasDefinedTerm'] })
  })

  it('takes all four blocks from one file', async () => {
    const slug = 'form-119'
    const before = await render(slug)
    pageFile(slug, {
      quick_facts: factsFromFile,
      page_sections: sectionsOf(slug),
      howto: howToFrom(slug),
      glossary: [{ term: 'נקודות זיכוי', definition: 'הגדרה מהקובץ.' }],
    })
    const after = await render(slug)

    for (const name of ['facts', 'jumpLinks', 'howto'] as Block[]) expect(blockOf(after.html, name), name).not.toBe(blockOf(before.html, name))
    expect(withBlocksFrom(after.html, before.html, 'facts', 'jumpLinks', 'howto')).toBe(before.html)
    expectHeadChangedOnly(after.head, before.head, {
      WebPage: ['hasPart'],
      ItemList: ['numberOfItems', 'itemListElement'],
      HowTo: ['name', 'description', 'step'],
      DefinedTermSet: ['hasDefinedTerm'],
    })
  })

  it.each([
    ['course-evaluation-survey-template', (slug: Slug) => ({
      howto: howToFrom(slug),
      glossary: [{ term: shownWord(slug), definition: 'הגדרה מהקובץ.' }],
    })],
    ['joint-account-opening-form-template', (slug: Slug) => ({
      quick_facts: factsFromFile,
      page_sections: sectionsOf(slug, 2),
      glossary: [{ term: shownWord(slug), definition: 'הגדרה מהקובץ.' }],
    })],
  ] as Array<[Slug, (slug: Slug) => Record<string, unknown>]>)('adds no block that %s does not have', async (slug, fields) => {
    const before = await render(slug)
    pageFile(slug, fields(slug))
    const after = await render(slug)
    expect(after.html).toBe(before.html)
    expect(after.head).toBe(before.head)
  })
})

// ------------------------------------------------- an owned template's blocks

// The record readers build from an owned template's content file.
const OWNED = { provenance: { origin: 'formy', replaced: 'upstream_proxy', revamped_at: '2026-08-01' } }
// The structured data nodes an owned template's page blocks make.
const blockNodesOf = (text: string) => {
  const canonical = canonicalOf(text)
  return headOf(text).scripts
    .filter(({ json }) => ['HowTo', 'DefinedTermSet'].includes(String(json['@type'])) || json['@id'] === `${canonical}#sections`)
    .map(({ key, json }) => [key, json['@type'], String(json['@id']).replace(canonical, '')])
}
const ALL_BLOCKS = Object.keys(BLOCK_HTML) as Block[]

describe('an owned template\'s page file', () => {
  // An owned template has none of [slug].vue's blocks (README, "Owned
  // templates"), so its page file's fields are its blocks. This template has
  // all of them while it is not owned.
  const slug = 'committee-election-protocol-form-template'

  it('leaves the page without blocks while it has none', async () => {
    const legacy = await render(slug)
    for (const name of ALL_BLOCKS) expect(blockOf(legacy.html, name), name).not.toBeNull()

    const owned = await render(slug, OWNED)
    for (const name of ALL_BLOCKS) expect(blockOf(owned.html, name), name).toBeNull()
    expect(blockNodesOf(owned.head)).toEqual([])
    expect(nodeOf(headOf(owned.head), 'WebPage')).not.toHaveProperty('hasPart')

    fixtures.pages[slug] = { schema: 1, slug }
    const named = await render(slug, OWNED)
    expect(named.html).toBe(owned.html)
    expect(named.head).toBe(owned.head)
  })

  it('makes all four blocks from the file, titled from the template\'s name', async () => {
    const howto = howToFrom(slug)
    pageFile(slug, {
      quick_facts: factsFromFile,
      page_sections: sectionsOf(slug),
      howto,
      glossary: [{ term: shownWord(slug), definition: 'הגדרה מהקובץ.' }],
    }, { owned: true })
    const { html, head: text } = await render(slug, OWNED)
    const { name } = blocks[slug]

    const facts = blockOf(html, 'facts') as string
    expect(facts.match(/<dt /g)).toHaveLength(2)
    for (const { label, value } of factsFromFile) {
      expect(facts).toContain(label)
      expect(facts).toContain(value)
    }
    expect(html).toContain('aria-labelledby="template-quick-facts-title"')
    expect(html).toContain(`${name} בקצרה`)
    expect(html).toContain(`${name} - ניווט מהיר`)
    const links = blockOf(html, 'jumpLinks') as string
    expect([...links.matchAll(/href="#([^"]+)"/g)].map(match => match[1])).toEqual(sectionsOf(slug).map(section => section.id))
    const steps = blockOf(html, 'howto') as string
    expect(steps).toContain(howto.name)
    expect(steps).toContain(howto.description)
    expect(steps.match(/<li /g)).toHaveLength(3)

    // One node each, and one HowTo on the page.
    expect(blockNodesOf(text)).toEqual([
      ['template-howto-jsonld', 'HowTo', '#howto'],
      ['template-sections-jsonld', 'ItemList', '#sections'],
      ['template-glossary-jsonld', 'DefinedTermSet', '#glossary'],
    ])
    const head = headOf(text)
    const canonical = canonicalOf(text)
    expect(nodeOf(head, 'HowTo')).toEqual({
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      '@id': `${canonical}#howto`,
      name: howto.name,
      description: howto.description,
      inLanguage: 'he-IL',
      mainEntityOfPage: { '@id': `${canonical}#webpage` },
      step: howto.steps.map((step, index) => ({
        '@type': 'HowToStep',
        name: step.name,
        text: step.text,
        url: `${canonical}#${step.section ?? `howto-step-${index + 1}`}`,
      })),
    })
    const sectionUrls = sectionsOf(slug).map(section => `${canonical}#${section.id}`)
    const list = head.scripts.find(script => script.json['@id'] === `${canonical}#sections`)?.json as JsonLd
    expect((list.itemListElement as Array<{ url: string }>).map(item => item.url)).toEqual(sectionUrls)
    expect((nodeOf(head, 'WebPage').hasPart as Array<{ url: string }>).map(part => part.url)).toEqual(sectionUrls)
    expect(nodeOf(head, 'DefinedTermSet').hasDefinedTerm).toEqual([{
      '@type': 'DefinedTerm',
      '@id': `${canonical}#glossary-term-1`,
      name: shownWord(slug),
      description: 'הגדרה מהקובץ.',
      inDefinedTermSet: `${canonical}#glossary`,
    }])
  })

  it('makes only the blocks the file has', async () => {
    pageFile(slug, { quick_facts: factsFromFile }, { owned: true })
    const factsOnly = await render(slug, OWNED)
    expect(blockOf(factsOnly.html, 'facts')).not.toBeNull()
    expect(blockOf(factsOnly.html, 'jumpLinks')).toBeNull()
    expect(blockOf(factsOnly.html, 'howto')).toBeNull()
    expect(blockNodesOf(factsOnly.head)).toEqual([])
    expect(nodeOf(headOf(factsOnly.head), 'WebPage')).not.toHaveProperty('hasPart')

    pageFile(slug, { page_sections: sectionsOf(slug) }, { owned: true })
    const sectionsOnly = await render(slug, OWNED)
    expect(blockOf(sectionsOnly.html, 'facts')).toBeNull()
    expect(sectionsOnly.html).not.toContain('template-quick-facts-title')
    expect(blockOf(sectionsOnly.html, 'jumpLinks')).not.toBeNull()
    expect(blockOf(sectionsOnly.html, 'howto')).toBeNull()
    expect(blockNodesOf(sectionsOnly.head)).toEqual([['template-sections-jsonld', 'ItemList', '#sections']])
    expect(nodeOf(headOf(sectionsOnly.head), 'WebPage')).toHaveProperty('hasPart')
  })
})
