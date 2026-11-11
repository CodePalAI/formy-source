// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import { FEATURED_TEMPLATE_SLUGS, GALLERY_PAGE_SIZE } from '../../lib/templates/gallery'

const rows = ref<Record<string, unknown>[]>([])
const pending = ref(false)
const failed = ref(false)
const fetching = ref(false)
const refetch = vi.fn()
const list = vi.fn(() => ({
  data: rows, isPending: pending, isError: failed, isFetching: fetching, refetch,
}))

vi.mock('~/composables/query/useTemplates', () => ({
  useTemplates: () => ({ list }),
}))
vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ forwardIcon: ref('i-heroicons-arrow-left') }),
}))

import Gallery from '~/components/pages/templates/MyTemplatesGallery.vue'

enableAutoUnmount(afterEach)

function template(index: number, overrides = {}) {
  return {
    id: index,
    slug: `business-form-${index}`,
    name: `תבנית לעסק ${index}`,
    short_description: `איסוף פרטים ${index}`,
    creator_id: 7,
    publicly_listed: true,
    types: ['registration_forms'],
    industries: ['manufacturing_forms'],
    ...overrides,
  }
}

function mountGallery() {
  const i18n = createI18n({ legacy: false, locale: 'he', messages: { he, en } })
  vi.stubGlobal('useI18n', () => i18n.global)
  vi.stubGlobal('useTemplates', () => ({ list }))
  return mount(Gallery, {
    attachTo: document.body,
    global: {
      plugins: [i18n],
      stubs: {
        UButton: {
          props: ['label', 'loading'],
          template: '<button :disabled="loading">{{ label }}<slot /></button>',
        },
        UInput: {
          props: ['modelValue', 'ui', 'size', 'icon'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
        USelectMenu: {
          props: ['modelValue', 'items'],
          emits: ['update:modelValue'],
          template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>',
        },
        UIcon: { template: '<i />' },
        USkeleton: { template: '<div />' },
        NuxtErrorBoundary: { template: '<div><slot /></div>' },
        TemplateGalleryPreview: {
          name: 'TemplateGalleryPreview',
          props: ['open', 'template'],
          emits: ['update:open', 'closed'],
          template: '<div v-if="open" data-testid="preview-stub" :data-slug="template.slug"><button @click="$emit(\'update:open\', false)">Close</button></div>',
        },
      },
    },
  })
}

beforeEach(() => {
  rows.value = Array.from({ length: 23 }, (_, index) => template(index))
  pending.value = false
  failed.value = false
  fetching.value = false
  list.mockClear()
  refetch.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the embedded public gallery', () => {
  it('requests the public summary projection, separately from personal templates', () => {
    mountGallery()
    expect(list).toHaveBeenCalledExactlyOnceWith({
      params: { summary: true, public_only: true },
      localize: 'card',
      staleTime: 300000,
      retry: 1,
    })
  })

  it('renders a bounded set of results with no duplicate featured cards', () => {
    rows.value.push(...FEATURED_TEMPLATE_SLUGS.map((slug, index) => template(index + 50, { slug })))
    const wrapper = mountGallery()
    expect(wrapper.get('[data-testid="gallery-featured"]').findAll('article')).toHaveLength(3)
    expect(wrapper.get('[data-testid="gallery-results"]').findAll('article')).toHaveLength(GALLERY_PAGE_SIZE)
    expect(wrapper.findAll('article')).toHaveLength(GALLERY_PAGE_SIZE + 3)
    expect(new Set(wrapper.findAll('article').map(card => card.attributes('data-testid'))).size).toBe(GALLERY_PAGE_SIZE + 3)
  })

  it('shows more results and moves keyboard focus to the first added template', async () => {
    const wrapper = mountGallery()
    await wrapper.get('[data-testid="gallery-load-more"]').trigger('click')
    const cards = wrapper.get('[data-testid="gallery-results"]').findAll('article')
    expect(cards).toHaveLength(GALLERY_PAGE_SIZE * 2)
    expect(document.activeElement).toBe(cards[GALLERY_PAGE_SIZE].get('button').element)
  })

  it('loads skeletons rather than presenting an empty catalog', () => {
    pending.value = true
    rows.value = []
    const wrapper = mountGallery()
    expect(wrapper.find('[data-testid="template-gallery-loading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="template-gallery-empty"]').exists()).toBe(false)
  })

  it('reports catalog failure explicitly and provides retry', async () => {
    rows.value = []
    failed.value = true
    const wrapper = mountGallery()
    expect(wrapper.find('[data-testid="template-gallery-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="template-gallery-empty"]').exists()).toBe(false)
    await wrapper.get('[data-testid="template-gallery-retry"]').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('retains already loaded templates when a refresh fails', () => {
    failed.value = true
    const wrapper = mountGallery()
    expect(wrapper.find('[data-testid="template-gallery-stale"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="gallery-results"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="template-gallery-error"]').exists()).toBe(false)
  })

  it('shows a true empty catalog with a next action', () => {
    rows.value = []
    const wrapper = mountGallery()
    expect(wrapper.get('[data-testid="template-gallery-empty"]').text()).toContain(he.templates_page.gallery.empty_title)
    expect(wrapper.find('[data-testid="template-gallery-search"]').exists()).toBe(false)
  })

  it('searches every template, including featured ones and items beyond the first page', async () => {
    vi.useFakeTimers()
    rows.value.push(template(99, { slug: FEATURED_TEMPLATE_SLUGS[0], name: 'שְׁאֵלוֹן לקוחות VIP' }))
    const wrapper = mountGallery()
    await wrapper.get('[data-testid="template-gallery-search"]').setValue('שאלון vip')
    await vi.advanceTimersByTimeAsync(220)
    expect(wrapper.find('[data-testid="gallery-featured"]').exists()).toBe(false)
    expect(wrapper.findAll('article')).toHaveLength(1)
    expect(wrapper.find('article').attributes('data-testid')).toBe(`gallery-template-${FEATURED_TEMPLATE_SLUGS[0]}`)
  })

  it('reads a Hebrew query word by word and labels the nearest templates as such', async () => {
    vi.useFakeTimers()
    rows.value.push(template(99, { slug: 'gym-health', name: 'תבנית להצהרת בריאות למתאמן בחדר כושר' }))
    const wrapper = mountGallery()
    const search = wrapper.get('[data-testid="template-gallery-search"]')
    const cards = () => wrapper.findAll('article').map(card => card.attributes('data-testid'))

    await search.setValue('הצהרת בריאות למכון כושר')
    await vi.advanceTimersByTimeAsync(220)
    expect(cards()).toEqual(['gallery-template-gym-health'])
    expect(wrapper.find('[data-testid="gallery-closest-results"]').exists()).toBe(false)

    await search.setValue('הצהרת בריאות לטיסה')
    await vi.advanceTimersByTimeAsync(220)
    expect(cards()).toEqual(['gallery-template-gym-health'])
    expect(wrapper.get('[data-testid="gallery-closest-results"]').text()).toContain('״הצהרת בריאות לטיסה״')
  })

  it('keeps the matching templates in view while the first word is still being typed', async () => {
    vi.useFakeTimers()
    rows.value.push(template(99, { slug: 'rental-contract', name: 'חוזה שכירות' }))
    const wrapper = mountGallery()
    const search = wrapper.get('[data-testid="template-gallery-search"]')

    for (const query of ['ח', 'חו', 'חוז', 'חוזה']) {
      await search.setValue(query)
      await vi.advanceTimersByTimeAsync(220)
      expect(wrapper.findAll('article').map(card => card.attributes('data-testid')), query)
        .toEqual(['gallery-template-rental-contract'])
      expect(wrapper.find('[data-testid="template-gallery-no-results"]').exists(), query).toBe(false)
    }
  })

  it('combines the quick type choice with the disclosed industry filter', async () => {
    rows.value.push(template(99, { types: ['order_forms'], industries: ['construction_forms'] }))
    const wrapper = mountGallery()
    expect(wrapper.find('[data-testid="template-gallery-industry"]').exists()).toBe(false)
    await wrapper.get('[data-testid="template-gallery-filters-toggle"]').trigger('click')
    await wrapper.get('[data-testid="template-gallery-industry"]').setValue('construction_forms')
    await wrapper.get('[data-testid="gallery-type-order_forms"]').trigger('click')
    expect(wrapper.findAll('article')).toHaveLength(1)
    expect(wrapper.find('article').attributes('data-testid')).toBe('gallery-template-business-form-99')
    await wrapper.get('[data-testid="template-gallery-reset"]').trigger('click')
    expect(wrapper.findAll('article')).toHaveLength(GALLERY_PAGE_SIZE)
  })

  it('announces zero results and offers to reuse the unsuccessful search', async () => {
    vi.useFakeTimers()
    const wrapper = mountGallery()
    await wrapper.get('[data-testid="template-gallery-search"]').setValue('טופס שלא קיים')
    await vi.advanceTimersByTimeAsync(220)
    expect(wrapper.find('[data-testid="template-gallery-no-results"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="gallery-search-announcement"]').text()).toContain('0')
    await wrapper.get('[data-testid="gallery-describe-instead"]').trigger('click')
    expect(wrapper.emitted('compose')).toEqual([['טופס שלא קיים']])
  })

  it('keeps search, pagination, and result identity when a preview closes', async () => {
    const wrapper = mountGallery()
    await wrapper.get('[data-testid="gallery-load-more"]').trigger('click')
    await wrapper.get('[data-testid="gallery-template-business-form-10"] button').trigger('click')
    await flushPromises()
    const preview = wrapper.findComponent({ name: 'TemplateGalleryPreview' })
    expect(preview.props()).toMatchObject({ open: true, template: { slug: 'business-form-10' } })
    preview.vm.$emit('update:open', false)
    await nextTick()
    preview.vm.$emit('closed')
    expect(wrapper.get('[data-testid="gallery-results"]').findAll('article')).toHaveLength(18)
    expect(document.activeElement).toBe(wrapper.get('[data-testid="gallery-template-business-form-10"] button').element)
  })

  it('returns focus to search if a refresh removes the previewed template', async () => {
    const wrapper = mountGallery()
    await wrapper.get('[data-testid="gallery-template-business-form-0"] button').trigger('click')
    await flushPromises()
    const preview = wrapper.findComponent({ name: 'TemplateGalleryPreview' })
    rows.value.shift()
    preview.vm.$emit('update:open', false)
    await nextTick()
    preview.vm.$emit('closed')
    expect(document.activeElement).toBe(wrapper.get('[data-testid="template-gallery-search"]').element)
  })
})
