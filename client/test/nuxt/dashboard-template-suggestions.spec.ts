// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref, toValue, type MaybeRefOrGetter } from 'vue'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The dashboard's answer to a search of the workspace's own forms that found
 * nothing: matching public templates, each starting with
 * `ref=dashboard_search`, and distinct loading, failure and empty states.
 */

const rows = ref<Record<string, unknown>[]>([])
const pending = ref(false)
const failed = ref(false)
const fetching = ref(false)
const refetch = vi.fn()
const list = vi.fn((_options: Record<string, unknown>) => ({
  data: rows, isPending: pending, isError: failed, isFetching: fetching, refetch,
}))
const listEnabled = () => toValue(list.mock.lastCall![0].enabled as MaybeRefOrGetter<boolean>)

vi.mock('~/composables/query/useTemplates', () => ({
  useTemplates: () => ({ list }),
}))
vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ forwardIcon: ref('i-heroicons-arrow-left') }),
}))

import Suggestions from '~/components/pages/home/DashboardTemplateSuggestions.vue'

enableAutoUnmount(afterEach)

const GYM = {
  slug: 'gym-health-declaration-form-template',
  name: 'תבנית להצהרת בריאות למתאמן בחדר כושר',
  short_description: 'הצהרת בריאות דיגיטלית למתאמנים בחדר כושר ובסטודיו, עם חתימה דיגיטלית.',
  types: ['consent_forms', 'medical_forms'],
  industries: ['sports_forms'],
}

function template(slug: string, name: string, overrides = {}) {
  return {
    slug,
    name,
    short_description: '',
    types: ['registration_forms'],
    industries: [],
    ...overrides,
  }
}

const CATALOG = [
  template('health-declaration-form-template', 'טופס הצהרת בריאות', { types: ['medical_forms'] }),
  template('firearms-health-declaration-template', 'הצהרת בריאות לרישיון נשק', { types: ['medical_forms'] }),
  template('pool-health-declaration-template', 'הצהרת בריאות לבריכה', { types: ['medical_forms'] }),
  template('dance-health-declaration-template', 'הצהרת בריאות לחוג ריקוד', { types: ['medical_forms'] }),
  GYM,
  template('holiday-greeting-template', 'ברכה לחגים'),
  template('alumni-registration-template', 'הרשמה למפגש בוגרים'),
  template('contact-form-template', 'טופס יצירת קשר', { types: ['contact_forms'] }),
]

const LinkStub = {
  props: ['to'],
  template: '<a :data-to="JSON.stringify(to)" v-bind="$attrs"><slot /></a>',
}

function mountSuggestions(props: { query: string, aiAvailable?: boolean }) {
  const i18n = createI18n({ legacy: false, locale: 'he', messages: { he, en } })
  vi.stubGlobal('useI18n', () => i18n.global)
  return mount(Suggestions, {
    attachTo: document.body,
    props,
    global: {
      plugins: [i18n],
      stubs: {
        UButton: {
          inheritAttrs: false,
          props: ['label', 'loading', 'to'],
          emits: ['click'],
          template: `<a v-if="to" :data-to="JSON.stringify(to)" :data-testid="$attrs['data-testid']">{{ label }}</a>
            <button v-else :data-testid="$attrs['data-testid']" :disabled="loading" @click="$emit('click')">{{ label }}</button>`,
        },
        UIcon: { template: '<i />' },
        NuxtLink: LinkStub,
        NuxtErrorBoundary: { template: '<div><slot /></div>' },
        TemplateGalleryPreview: {
          name: 'TemplateGalleryPreview',
          props: ['open', 'template', 'useTo'],
          emits: ['update:open', 'closed'],
          template: '<div v-if="open" data-testid="preview-stub" :data-slug="template.slug" :data-use-to="JSON.stringify(useTo)" />',
        },
      },
    },
  })
}

const cardSlugs = (wrapper: ReturnType<typeof mountSuggestions>) => wrapper
  .findAll('[data-testid^="gallery-template-"]')
  .map(card => card.attributes('data-testid')!.replace('gallery-template-', ''))

beforeEach(() => {
  rows.value = [...CATALOG]
  pending.value = false
  failed.value = false
  fetching.value = false
  list.mockClear()
  refetch.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('dashboard template suggestions', () => {
  it('requests the public card catalog the template gallery already caches', () => {
    mountSuggestions({ query: 'הצהרת בריאות' })
    expect(list).toHaveBeenCalledExactlyOnceWith({
      params: { summary: true, public_only: true },
      localize: 'card',
      staleTime: 300000,
      retry: 1,
      enabled: expect.anything(),
    })
    expect(listEnabled()).toBe(true)
  })

  it('puts the gym template first for a natural gym query and starts it from the dashboard', () => {
    const wrapper = mountSuggestions({ query: 'הצהרת בריאות למכון כושר' })

    expect(wrapper.get('h2').text()).toBe('יש לנו תבניות מוכנות שמתאימות ל״הצהרת בריאות למכון כושר״')
    expect(cardSlugs(wrapper)[0]).toBe(GYM.slug)
    const use = wrapper.get(`[data-testid="gallery-template-${GYM.slug}"] [data-testid="gallery-card-use"]`)
    expect(JSON.parse(use.attributes('data-to')!)).toEqual({
      name: 'forms-create',
      query: { template: GYM.slug, ref: 'dashboard_search' },
    })
    expect(use.text()).toBe('שימוש בתבנית')
    expect(JSON.parse(wrapper.get('[data-testid="dashboard-template-suggestions-all"]').attributes('data-to')!)).toEqual({
      name: 'templates',
      query: { search: 'הצהרת בריאות למכון כושר' },
      hash: '#all-templates',
    })
  })

  it('shows at most three templates and links to the rest in the gallery', () => {
    const wrapper = mountSuggestions({ query: '  הצהרת בריאות ' })

    expect(cardSlugs(wrapper)).toHaveLength(3)
    expect(wrapper.get('[data-testid="dashboard-template-suggestions-all"]').text())
      .toBe('לכל התבניות שמתאימות ל״הצהרת בריאות״')
  })

  it('does not mistake words inside other words for a gym', () => {
    const wrapper = mountSuggestions({ query: 'גים' })

    expect(cardSlugs(wrapper)).toEqual([GYM.slug])
  })

  it('says when the templates only come close to the search', () => {
    const wrapper = mountSuggestions({ query: 'הצהרת בריאות לטיסה' })

    expect(wrapper.get('h2').text()).toBe('אין תבנית שמתאימה בדיוק ל״הצהרת בריאות לטיסה״, אבל אלה קרובות')
    expect(cardSlugs(wrapper).length).toBeGreaterThan(0)
  })

  it('opens the preview with the same dashboard start target', async () => {
    const wrapper = mountSuggestions({ query: 'חדר כושר' })
    await wrapper.get(`[data-testid="gallery-template-${GYM.slug}"] button`).trigger('click')
    await flushPromises()

    const preview = wrapper.get('[data-testid="preview-stub"]')
    expect(preview.attributes('data-slug')).toBe(GYM.slug)
    expect(JSON.parse(preview.attributes('data-use-to')!)).toEqual({
      name: 'forms-create',
      query: { template: GYM.slug, ref: 'dashboard_search' },
    })
  })

  it('shows loading as a busy status, not as an empty or failed search', () => {
    pending.value = true
    rows.value = []
    const wrapper = mountSuggestions({ query: 'הצהרת בריאות' })

    const section = wrapper.get('[data-testid="dashboard-template-suggestions"]')
    expect(section.attributes('aria-busy')).toBe('true')
    expect(wrapper.get('[data-testid="dashboard-template-suggestions-loading"]').attributes('role')).toBe('status')
    expect(wrapper.get('h2').text()).toBe('מחפשים תבניות מוכנות ל״הצהרת בריאות״')
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-empty"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-error"]').exists()).toBe(false)
  })

  it('reports a failed catalog request with a retry instead of claiming there is no template', async () => {
    failed.value = true
    rows.value = []
    const wrapper = mountSuggestions({ query: 'הצהרת בריאות' })

    const error = wrapper.get('[data-testid="dashboard-template-suggestions-error"]')
    expect(error.attributes('role')).toBe('alert')
    expect(wrapper.get('h2').text()).toBe('לא הצלחנו לבדוק אם יש תבנית מוכנה ל״הצהרת בריאות״')
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-empty"]').exists()).toBe(false)
    await wrapper.get('[data-testid="dashboard-template-suggestions-retry"]').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()
    expect(error.text()).toContain('חיפוש בגלריית התבניות')
  })

  it('keeps showing loaded templates when only a refresh fails', () => {
    failed.value = true
    const wrapper = mountSuggestions({ query: 'חדר כושר' })

    expect(wrapper.find('[data-testid="dashboard-template-suggestions-error"]').exists()).toBe(false)
    expect(cardSlugs(wrapper)[0]).toBe(GYM.slug)
  })

  it('offers the whole gallery and the AI builder when no template matches', async () => {
    const wrapper = mountSuggestions({ query: 'זזזז קקקק', aiAvailable: true })

    expect(wrapper.get('h2').text()).toBe('אין לנו עדיין תבנית מוכנה ל״זזזז קקקק״')
    const empty = wrapper.get('[data-testid="dashboard-template-suggestions-empty"]')
    expect(JSON.parse(empty.get('[data-testid="dashboard-template-suggestions-browse"]').attributes('data-to')!))
      .toEqual({ name: 'templates', hash: '#all-templates' })
    await empty.get('[data-testid="dashboard-template-suggestions-ai"]').trigger('click')
    expect(wrapper.emitted('start-ai')).toHaveLength(1)
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-blank"]').exists()).toBe(false)
  })

  it('offers a blank form instead of AI when AI is off', () => {
    const wrapper = mountSuggestions({ query: 'זזזז קקקק' })

    expect(wrapper.find('[data-testid="dashboard-template-suggestions-ai"]').exists()).toBe(false)
    expect(JSON.parse(wrapper.get('[data-testid="dashboard-template-suggestions-blank"]').attributes('data-to')!))
      .toEqual({ name: 'forms-create' })
  })

  // Such a query has no word to search for: the search lists every template
  // for it, and three of them must not be presented as matching "?".
  it.each(['?', '-', '…', '🏋️', '<b>'])('claims no template matches %j, which has no letter or digit', (query) => {
    const wrapper = mountSuggestions({ query, aiAvailable: true })

    expect(listEnabled()).toBe(false)
    expect(cardSlugs(wrapper)).toEqual([])
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-list"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-all"]').exists()).toBe(false)
    expect(wrapper.get('h2').text()).toBe(`אין לנו עדיין תבנית מוכנה ל״${query}״`)
    const empty = wrapper.get('[data-testid="dashboard-template-suggestions-empty"]')
    expect(empty.find('[data-testid="dashboard-template-suggestions-browse"]').exists()).toBe(true)
    expect(empty.find('[data-testid="dashboard-template-suggestions-ai"]').exists()).toBe(true)
  })

  it('loads no catalog until the query has a word, and then searches it', async () => {
    // A disabled query that has never loaded stays pending.
    pending.value = true
    rows.value = []
    const wrapper = mountSuggestions({ query: '?' })

    expect(listEnabled()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-loading"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="dashboard-template-suggestions"]').attributes('aria-busy')).toBeUndefined()
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-empty"]').exists()).toBe(true)

    await wrapper.setProps({ query: '? כושר' })
    expect(listEnabled()).toBe(true)
    expect(wrapper.find('[data-testid="dashboard-template-suggestions-loading"]').exists()).toBe(true)

    pending.value = false
    rows.value = [...CATALOG]
    await flushPromises()
    expect(cardSlugs(wrapper)).toEqual([GYM.slug])
  })
})
