// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref, nextTick } from 'vue'

/**
 * `/templates/my-templates` — the signed-in template shelf contract.
 *
 * The page reads the caller's own templates via `useTemplates().list({ params:
 * { onlymy: true } })` and is a management surface rather than a second copy of
 * the public gallery. These tests pin the behaviours that regressed before:
 * the query is scoped to `onlymy`, a failed request never renders as "you have
 * no templates", and public discovery is loaded independently below the shelf.
 */

const mockTemplates = ref<Array<Record<string, unknown>>>([])
const mockIsLoading = ref(false)
const mockIsError = ref(false)
const mockIsFetching = ref(false)
const mockIsFetched = ref(true)
const mockPageScroll = ref(0)
const refetch = vi.fn()
const removeMutate = vi.fn().mockResolvedValue(undefined)
const alertSuccess = vi.fn()
const alertError = vi.fn()

const listCalls: Array<Record<string, unknown> | undefined> = []

const { seoMeta } = vi.hoisted(() => ({ seoMeta: vi.fn() }))
const observer = vi.hoisted(() => ({
  callback: null as null | ((entries: Array<{ isIntersecting: boolean }>) => void),
  supported: true,
  stop: vi.fn(),
  resume: vi.fn(),
}))
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useIntersectionObserver: (_target: unknown, callback: typeof observer.callback) => {
    observer.callback = callback
    return { isSupported: ref(observer.supported), stop: observer.stop, resume: observer.resume }
  },
  usePreferredReducedMotion: () => ref('reduce'),
  useWindowScroll: () => ({ x: ref(0), y: mockPageScroll }),
}))
vi.mock('~/components/pages/templates/MyTemplatesGallery.vue', () => ({
  default: { name: 'EmbeddedGallery', emits: ['compose'], template: '<div data-testid="embedded-gallery-stub" />' },
}))

enableAutoUnmount(afterEach)

function templatesReturn() {
  return {
    list: (options?: Record<string, unknown>) => {
      listCalls.push(options)
      return {
        data: mockTemplates,
        isLoading: mockIsLoading,
        isError: mockIsError,
        isFetching: mockIsFetching,
        isFetched: mockIsFetched,
        refetch,
      }
    },
    remove: () => ({ mutateAsync: removeMutate, isPending: ref(false) }),
  }
}

vi.mock('~/composables/query/useTemplates.js', () => ({ useTemplates: templatesReturn }))
vi.mock('~/composables/query/useTemplates', () => ({ useTemplates: templatesReturn }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: alertSuccess, error: alertError }),
}))
vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ isRtl: ref(true) }),
}))
vi.mock('~/composables/useOpnSeoMeta.js', () => ({ useOpnSeoMeta: seoMeta }))
vi.mock('~/composables/useOpnSeoMeta', () => ({ useOpnSeoMeta: seoMeta }))

const globals = globalThis as unknown as Record<string, unknown>
globals.useTemplates = templatesReturn
globals.useAlert = () => ({ success: alertSuccess, error: alertError })
globals.useBreadcrumbs = () => ({ dashboardCrumb: () => ({ label: 'dashboard', to: '/home' }) })
globals.useOpnSeoMeta = seoMeta
globals.definePageMeta = () => {}

// @ts-expect-error — SFC import without TS types
import MyTemplatesPage from '../../pages/templates/my-templates.vue'

function template(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    slug: 'contact-form',
    name: 'טופס יצירת קשר',
    short_description: 'פנייה מהירה',
    publicly_listed: false,
    updated_at: '2024-05-01T10:00:00Z',
    created_at: '2024-04-01T10:00:00Z',
    structure: { properties: [{ type: 'text' }, { type: 'nf-text' }] },
    ...overrides,
  }
}

function mountPage() {
  return mount(MyTemplatesPage, {
    attachTo: document.body,
    global: {
      stubs: {
        AppBreadcrumbs: { props: ['items'], template: '<nav class="breadcrumbs-stub" :data-count="items.length" />' },
        UButton: {
          props: ['to', 'label', 'loading', 'disabled', 'icon'],
          template: `<button class="u-button-stub" :data-testid="$attrs['data-testid']" @click="$emit('click')">{{ label }}<slot /></button>`,
        },
        UIcon: { template: '<i class="u-icon-stub" />' },
        USkeleton: { template: '<div class="u-skeleton-stub" />' },
        ClientOnly: { template: '<div><slot /></div>' },
        UInput: {
          props: ['modelValue', 'size', 'icon', 'ui'],
          emits: ['update:modelValue'],
          template: `<input class="u-input-stub" :data-testid="$attrs['data-testid']" :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`,
        },
        USelect: {
          props: ['modelValue', 'items'],
          emits: ['update:modelValue'],
          template: `<select class="u-select-stub" :data-testid="$attrs['data-testid']" />`,
        },
        UModal: {
          props: ['open', 'title'],
          template: `<div class="u-modal-stub" :data-open="open" :data-title="title" :data-testid="$attrs['data-testid']"><slot name="content" /></div>`,
        },
        MyTemplateCard: {
          props: ['template', 'view'],
          template: `<article class="my-template-card-stub" :data-slug="template.slug" :data-view="view" />`,
        },
        MyTemplatesAiCta: {
          props: ['seed', 'title'],
          template: `<section class="my-templates-ai-cta-stub" data-testid="my-templates-ai-cta" :data-seed="seed" />`,
        },
        FormTemplateModal: { props: ['show', 'form', 'template'], template: '<div class="form-template-modal-stub" />' },
      },
      mocks: {
        $t: (key: string) => key,
      },
    },
  })
}

beforeEach(() => {
  observer.callback = null
  observer.supported = true
  observer.stop.mockClear()
  observer.resume.mockClear()
  listCalls.length = 0
  mockTemplates.value = []
  mockIsLoading.value = false
  mockIsError.value = false
  mockIsFetching.value = false
  mockIsFetched.value = true
  mockPageScroll.value = 0
  refetch.mockReset()
  seoMeta.mockClear()
  removeMutate.mockReset().mockResolvedValue(undefined)
  alertSuccess.mockReset()
  alertError.mockReset()
})

describe('/templates/my-templates', () => {
  it('scopes the query to the caller own templates', () => {
    mountPage()

    expect(listCalls).toHaveLength(1)
    expect(listCalls[0]).toEqual({ params: { onlymy: true } })
  })

  it('renders dashboard breadcrumbs', () => {
    const wrapper = mountPage()

    expect(wrapper.find('.breadcrumbs-stub').exists()).toBe(true)
  })

  it('defers the gallery until it approaches the viewport', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-testid="embedded-gallery-stub"]').exists()).toBe(false)
    observer.callback?.([{ isIntersecting: false }])
    await flushPromises()
    expect(wrapper.find('[data-testid="embedded-gallery-stub"]').exists()).toBe(false)
    observer.callback?.([{ isIntersecting: true }])
    await flushPromises()
    expect(wrapper.find('[data-testid="embedded-gallery-stub"]').exists()).toBe(true)
    expect(observer.stop).toHaveBeenCalledOnce()
    expect(listCalls).toEqual([{ params: { onlymy: true } }])
  })

  it('loads the gallery when IntersectionObserver is unavailable', async () => {
    observer.supported = false
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-testid="embedded-gallery-stub"]').exists()).toBe(true)
  })

  it('waits for the personal shelf layout before observing the gallery', async () => {
    mockIsFetched.value = false
    mountPage()
    await nextTick()
    expect(observer.resume).not.toHaveBeenCalled()
    mockIsFetched.value = true
    await nextTick()
    expect(observer.resume).toHaveBeenCalledOnce()
  })

  it('lets scrolling start discovery while the personal query is pending', async () => {
    mockIsFetched.value = false
    const wrapper = mountPage()
    mockPageScroll.value = 300
    await nextTick()
    expect(observer.resume).toHaveBeenCalledOnce()
    observer.callback?.([{ isIntersecting: true }])
    await flushPromises()
    expect(wrapper.find('[data-testid="embedded-gallery-stub"]').exists()).toBe(true)
  })

  it('uses the gallery button to load and focus the in-page section without navigation', async () => {
    mockIsFetched.value = false
    mockIsLoading.value = true
    const wrapper = mountPage()
    const heading = wrapper.get('#template-gallery-heading').element as HTMLElement
    heading.scrollIntoView = vi.fn()
    await wrapper.get('[data-testid="my-templates-gallery"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="embedded-gallery-stub"]').exists()).toBe(true)
    expect(heading.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })
    expect(document.activeElement).toBe(heading)
    expect(wrapper.getComponent('[data-testid="my-templates-gallery"]').props('to')).toBeUndefined()
  })

  it('keeps the gallery below the saved shelf and assisted creation', () => {
    const wrapper = mountPage()
    const ai = wrapper.get('[data-testid="my-templates-ai-cta"]').element
    const gallery = wrapper.get('#template-gallery').element
    expect(ai.compareDocumentPosition(gallery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('marks the page noindex', () => {
    mountPage()

    expect(seoMeta).toHaveBeenCalled()
    expect(seoMeta.mock.calls[0][0]).toMatchObject({ noindex: true })
  })

  it('shows the error state, not the empty state, when the query fails', async () => {
    mockIsError.value = true
    const wrapper = mountPage()
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="my-templates-empty"]').exists()).toBe(false)
  })

  it('retries the query from the error state', async () => {
    mockIsError.value = true
    const wrapper = mountPage()
    await nextTick()

    await wrapper.find('[data-testid="my-templates-retry"]').trigger('click')
    expect(refetch).toHaveBeenCalled()
  })

  it('keeps saved templates visible when a background refresh fails', () => {
    mockTemplates.value = [template()]
    mockIsError.value = true
    const wrapper = mountPage()
    expect(wrapper.find('[data-testid="my-templates-stale"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="my-templates-list"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="my-templates-error"]').exists()).toBe(false)
  })

  it('shows skeletons while the first load is in flight', async () => {
    mockIsLoading.value = true
    const wrapper = mountPage()
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-loading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="my-templates-empty"]').exists()).toBe(false)
  })

  it('explains how to create a template when the shelf is empty', async () => {
    const wrapper = mountPage()
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="my-templates-list"]').exists()).toBe(false)
  })

  it('renders one card per template', async () => {
    mockTemplates.value = [template(), template({ id: 2, slug: 'survey', name: 'סקר' })]
    const wrapper = mountPage()
    await nextTick()

    expect(wrapper.findAll('.my-template-card-stub')).toHaveLength(2)
  })

  it('supplies an accessible title for the custom-content deletion dialog', async () => {
    const owned = template()
    mockTemplates.value = [owned]
    const wrapper = mountPage()
    await nextTick()
    wrapper.getComponent('.my-template-card-stub').vm.$emit('delete', owned)
    await nextTick()

    const dialog = wrapper.get('[data-testid="my-templates-delete-modal"]')
    expect(dialog.attributes('data-open')).toBe('true')
    expect(dialog.attributes('data-title')).toBe('templates_page.my_templates.delete_title')
  })

  it('filters templates by the search box', async () => {
    mockTemplates.value = [template(), template({ id: 2, slug: 'survey', name: 'סקר שביעות רצון' })]
    const wrapper = mountPage()
    await nextTick()

    await wrapper.find('[data-testid="my-templates-search"]').setValue('סקר')
    await nextTick()

    const cards = wrapper.findAll('.my-template-card-stub')
    expect(cards).toHaveLength(1)
    expect(cards[0].attributes('data-slug')).toBe('survey')
  })

  it('offers a reset when the filters match nothing', async () => {
    mockTemplates.value = [template()]
    const wrapper = mountPage()
    await nextTick()

    await wrapper.find('[data-testid="my-templates-search"]').setValue('לא קיים')
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-no-results"]').exists()).toBe(true)

    await wrapper.find('[data-testid="my-templates-reset"]').trigger('click')
    await nextTick()

    expect(wrapper.findAll('.my-template-card-stub')).toHaveLength(1)
  })

  it('always offers the AI call to action', async () => {
    const wrapper = mountPage()
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-ai-cta"]').exists()).toBe(true)
  })

  it('seeds the AI call to action with a search that found nothing', async () => {
    mockTemplates.value = [template()]
    const wrapper = mountPage()
    await nextTick()

    await wrapper.find('[data-testid="my-templates-search"]').setValue('טופס החזרת ציוד')
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-ai-cta"]').attributes('data-seed'))
      .toBe('טופס החזרת ציוד')
  })

  it('does not seed the AI call to action while results are showing', async () => {
    mockTemplates.value = [template()]
    const wrapper = mountPage()
    await nextTick()

    await wrapper.find('[data-testid="my-templates-search"]').setValue('קשר')
    await nextTick()

    expect(wrapper.find('[data-testid="my-templates-ai-cta"]').attributes('data-seed')).toBe('')
  })
})
