// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { Suspense, createSSRApp, defineComponent, h, ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import TemplateHubEmptyState from '../../components/pages/templates/TemplateHubEmptyState.vue'
import TemplateTags from '../../components/pages/templates/TemplateTags.vue'
import TemplatesList from '../../components/pages/templates/TemplatesList.vue'

// TemplatesList's setup is async (a page rendered with ?search= waits for the
// search text), so it mounts inside <Suspense>, as it does under NuxtPage.
// Outside one it never renders, and each parent update re-queues forever.
const SuspendedTemplatesList = defineComponent({
  inheritAttrs: false,
  emits: ['resolve'],
  setup(_, { attrs, emit, slots }) {
    return () => h(Suspense, { onResolve: () => emit('resolve') }, {
      default: () => h(TemplatesList, attrs, slots),
    })
  },
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function makeRouter() {
  const component = { template: '<div />' }
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates', name: 'templates', component },
      { path: '/templates/types/:slug', name: 'templates-types-slug', component },
      { path: '/templates/industries/:slug', name: 'templates-industries-slug', component },
      { path: '/templates/:slug', name: 'templates-slug', component },
    ],
  })
}

async function renderTags(displayAll: boolean) {
  const router = makeRouter()
  await router.push('/templates/form-101')
  const app = createSSRApp({
    render: () => h(TemplateTags, {
      template: { types: ['contact_forms'], industries: ['services_forms'] },
      displayAll,
    }),
  })
  app.use(router)
  app.component('UIcon', { template: '<span />' })
  return renderToString(app)
}

describe('template catalog links and search', () => {
  it('renders detail-page taxonomy tags as real crawlable links', async () => {
    const html = await renderTags(true)
    expect(html).toContain('href="/templates/types/contact_forms"')
    expect(html).toContain('href="/templates/industries/services_forms"')
    expect(html).not.toContain('<NuxtLink')
  })

  it('does not nest tag links inside a clickable template card', async () => {
    expect(await renderTags(false)).not.toMatch(/<a[\s>]/)
  })

  // Slugs no content file describes, so what a search matches is the slug,
  // whatever a real template's own copy says about other forms.
  const FIRST = 'search-example-101'
  const SECOND = 'search-example-501'

  async function mountSearch(
    search: string,
    templates: object[] = [{ slug: FIRST }, { slug: SECOND }],
    { props = {}, slots = {} }: { props?: Record<string, unknown>, slots?: Record<string, string> } = {},
  ) {
    const router = makeRouter()
    await router.push({ name: 'templates', query: { search } })
    let resolved = () => {}
    const ready = new Promise<void>((resolve) => { resolved = resolve })
    const wrapper = mount(SuspendedTemplatesList, {
      props: {
        templates,
        showTypes: false,
        showIndustries: false,
        filterTypes: false,
        filterIndustries: false,
        ...props,
        onResolve: () => resolved(),
      },
      slots,
      global: {
        plugins: [router],
        stubs: {
          USkeleton: true,
          UButton: {
            props: ['label', 'trailingIcon'],
            emits: ['click'],
            template: '<button type="button" :trailing-icon="trailingIcon" @click="$emit(\'click\')">{{ label }}</button>',
          },
          VForm: { template: '<div><slot /></div>' },
          SingleTemplate: {
            props: ['template'],
            template: '<a :href="`/templates/${template.slug}`">{{ template.name }}</a>',
          },
          TextInput: {
            props: ['modelValue'],
            emits: ['update:modelValue'],
            template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
          },
          SelectInput: {
            props: ['options', 'name'],
            template: '<ul :data-select="name"><li v-for="option in options" :key="option.value" :data-value="option.value">{{ option.name }}</li></ul>',
          },
        },
      },
    })
    await ready
    return { wrapper, router }
  }

  it.each([
    { language: 'he', forward: 'left' },
    { language: 'en', forward: 'right' },
  ])('points both view-all arrows away from their labels in $language', async ({ language, forward }) => {
    vi.stubGlobal('useI18n', () => ({ locale: ref(language), t: (key: string) => key }))
    const { wrapper, router } = await mountSearch('')
    await router.push({ name: 'templates-types-slug', params: { slug: 'contact_forms' } })
    await wrapper.setProps({ showTypes: true, showIndustries: true })
    const buttons = wrapper.findAll('[trailing-icon]')

    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button.attributes('trailing-icon')).toBe(`i-heroicons-arrow-${forward}`)
    }
    wrapper.unmount()
  })

  it('honors the search URL advertised by the site’s SearchAction', async () => {
    const { wrapper } = await mountSearch('101')
    expect(wrapper.findAll('a').map(link => link.attributes('href'))).toEqual([`/templates/${FIRST}`])
    wrapper.unmount()
  })

  it('opens the grid with the templates in the index, and lists the others after them in their order', async () => {
    // Two templates whose pages left the index (NOINDEXED_TEMPLATES).
    const left = ['account-statement-request-form-template', 'business-partnership-proposal-template']
    const { wrapper } = await mountSearch('', [{ slug: left[0] }, { slug: FIRST }, { slug: left[1] }, { slug: SECOND }])
    expect(wrapper.findAll('a').map(link => link.attributes('href')))
      .toEqual([FIRST, SECOND, ...left].map(slug => `/templates/${slug}`))
    wrapper.unmount()
  })

  // Fuse read the whole query as one fuzzy pattern: מכון כושר missed the gym
  // template and כושר matched הכשרה.
  const GYM = { slug: 'search-example-gym', name: 'תבנית להצהרת בריאות למתאמן בחדר כושר' }
  const TRAINING = { slug: 'search-example-training', name: 'טופס הרשמה להכשרה מקצועית' }
  const hrefs = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('a').map(link => link.attributes('href'))

  it.each(['מכון כושר', 'הצהרת בריאות לחדר כושר', "ג'ים"])('finds a template by the words of %s', async (search) => {
    const { wrapper } = await mountSearch(search, [TRAINING, GYM])
    expect(hrefs(wrapper)).toEqual([`/templates/${GYM.slug}`])
    expect(wrapper.find('[data-testid="templates-closest-results"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('says so when it shows the nearest templates rather than exact matches', async () => {
    const { wrapper } = await mountSearch('הצהרת בריאות לטיסה', [TRAINING, GYM])
    expect(hrefs(wrapper)).toEqual([`/templates/${GYM.slug}`])
    expect(wrapper.get('[data-testid="templates-closest-results"]').text()).toContain('templates_page.closest_results')
    wrapper.unmount()
  })

  it('shows no results instead of the whole catalog for a failed search', async () => {
    const { wrapper } = await mountSearch('zzzzqqqqxxxx')
    expect(wrapper.findAll('a')).toHaveLength(0)
    expect(wrapper.text()).toContain('templates_page.empty_results')
    wrapper.unmount()
  })

  // A choice in a filter that no template carries led to an empty grid, which
  // the 2026-11 merges and retires made common.
  it('offers only the types and industries a listed template carries', async () => {
    const { wrapper } = await mountSearch('', [
      { slug: FIRST, types: ['contact_forms'], industries: ['services_forms'] },
      { slug: SECOND, types: ['registration_forms', 'contact_forms'], industries: [] },
    ], { props: { filterTypes: true, filterIndustries: true } })
    const values = (name: string) => wrapper.get(`[data-select="${name}"]`).findAll('li')
      .map(option => option.attributes('data-value'))

    expect(values('type')[0]).toBe('all')
    expect(values('type').slice(1).sort()).toEqual(['contact_forms', 'registration_forms'])
    expect(values('industry')).toEqual(['all', 'services_forms'])
    wrapper.unmount()
  })

  // The catalog is long: a phone shows it a page at a time, with the kinds of
  // form as chips. Every card stays in the page, so each template is a link.
  const many = (count: number, types: (index: number) => string[] = () => []) =>
    Array.from({ length: count }, (_, index) => ({ slug: `search-example-${100 + index}`, types: types(index) }))

  it('shows a phone 24 cards and adds 24 more on request, keeping every card in the page', async () => {
    const { wrapper } = await mountSearch('', many(30))
    const cards = () => wrapper.findAll('a')
    expect(cards()).toHaveLength(30)
    expect(cards().filter(card => card.classes('max-sm:hidden'))).toHaveLength(6)
    expect(cards()[23].classes()).not.toContain('max-sm:hidden')

    const more = wrapper.get('[data-testid="templates-show-more"]')
    expect(more.text()).toContain('templates_page.showing_count')
    await more.get('button').trigger('click')
    expect(cards().filter(card => card.classes('max-sm:hidden'))).toHaveLength(0)
    expect(wrapper.find('[data-testid="templates-show-more"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('lists the kinds of form as phone chips, most used first, and filters by the one tapped', async () => {
    const { wrapper } = await mountSearch('', many(5, index => (index < 3 ? ['registration_forms'] : ['contact_forms'])), {
      props: { filterTypes: true },
    })
    const chips = wrapper.get('[data-testid="templates-type-chips"]').findAll('button')
    expect(chips.map(chip => chip.attributes('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(chips[0].text()).toBe('templates_page.all_chip')
    // The type menu gives way to the chips on a phone.
    expect(wrapper.get('[data-select="type"]').element.parentElement?.classList.contains('max-sm:hidden')).toBe(true)

    const registration = chips[1]
    await registration.trigger('click')
    expect(registration.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('a')).toHaveLength(3)
    wrapper.unmount()
  })

  const EMPTY_STATE = '<p data-testid="hub-empty-slot">empty hub</p>'

  it('shows the page\'s empty state instead of the search for a list with no template', async () => {
    const { wrapper } = await mountSearch('', [], { slots: { empty: EMPTY_STATE } })
    expect(wrapper.find('[data-testid="hub-empty-slot"]').exists()).toBe(true)
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('templates_page.empty_results')
    wrapper.unmount()
  })

  it('keeps the search and its no-results line when only the search finds nothing', async () => {
    const { wrapper } = await mountSearch('zzzzqqqqxxxx', undefined, { slots: { empty: EMPTY_STATE } })
    expect(wrapper.find('[data-testid="hub-empty-slot"]').exists()).toBe(false)
    expect(wrapper.find('input').exists()).toBe(true)
    expect(wrapper.text()).toContain('templates_page.empty_results')
    wrapper.unmount()
  })

  it('keeps a changed search in the shareable URL', async () => {
    const { wrapper, router } = await mountSearch('101')
    await wrapper.get('input').setValue('501')
    await new Promise(resolve => setTimeout(resolve, 550))
    expect(router.currentRoute.value.query.search).toBe('501')
    expect(wrapper.findAll('a').map(link => link.attributes('href'))).toEqual([`/templates/${SECOND}`])
    wrapper.unmount()
  })
})

// A hub no template carries showed its hero's copy about templates, then "no
// templates found" and nothing else.
describe('the empty hub state', () => {
  async function renderEmptyState(categoryKind: 'type' | 'industry') {
    const router = makeRouter()
    await router.push({ name: 'templates-types-slug', params: { slug: 'workshop_forms' } })
    const app = createSSRApp({ render: () => h(TemplateHubEmptyState, { categoryKind }) })
    app.use(router)
    return renderToString(app)
  }

  it.each([
    { categoryKind: 'type', heading: 'אין כרגע תבניות מהסוג הזה' },
    { categoryKind: 'industry', heading: 'אין כרגע תבניות בתחום הזה' },
  ] as const)('says the $categoryKind hub is empty and links the whole gallery', async ({ categoryKind, heading }) => {
    const html = await renderEmptyState(categoryKind)
    expect(html).toMatch(new RegExp(`<h2[^>]*>\\s*${heading}\\s*</h2>`))
    expect([...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map(match => match[1])).toEqual([
      '/templates',
      '/forms/create/guest',
    ])
    expect(html).not.toContain('<NuxtLink')
  })

  it.each([
    { page: 'types', categoryKind: 'type' },
    { page: 'industries', categoryKind: 'industry' },
  ])('is the empty state the $page hub gives its list', ({ page, categoryKind }) => {
    const source = readFileSync(resolve(__dirname, `../../pages/templates/${page}/[slug].vue`), 'utf8')
    const list = source.match(/<templates-list[\s\S]*?<\/templates-list>/)?.[0] ?? ''
    expect(list).toContain(`<TemplateHubEmptyState category-kind="${categoryKind}" />`)
    // Only a hub whose loaded catalog lists nothing passes it: a catalog that
    // failed to load has its own state (FormUnavailable).
    expect(list).toMatch(/<template\s+v-if="hubIsEmpty"\s+#empty\s*>/)
    // An empty hub drops the copy about templates it does not have, in the
    // hero and in the CollectionPage JSON-LD.
    expect(source.match(/v-if="!hubIsEmpty && /g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    expect(source).toMatch(/route\.query\.search \|\| hubIsEmpty\.value\) return ''/)
  })
})
