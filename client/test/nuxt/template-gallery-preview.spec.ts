// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import { FormMode } from '../../lib/forms/FormModeStrategy'

type TemplateDetail = {
  slug?: string
  structure: null | {
    title?: string
    presentation_style?: string
    properties: Array<{ id: string; type: string; name: string }>
  }
}
const data = ref<TemplateDetail | null>(null)
const pending = ref(false)
const failed = ref(false)
const refetch = vi.fn()
const detail = vi.fn((_slug: () => string, _options: object) => ({
  data, isPending: pending, isError: failed, isFetching: ref(false), refetch,
}))

vi.mock('~/composables/query/useTemplates', () => ({
  useTemplates: () => ({ detail }),
}))

import Preview from '~/components/pages/templates/TemplateGalleryPreview.vue'

enableAutoUnmount(afterEach)

function mountPreview(extraProps: Record<string, unknown> = {}) {
  const i18n = createI18n({ legacy: false, locale: 'he', messages: { he } })
  vi.stubGlobal('useI18n', () => i18n.global)
  vi.stubGlobal('useTemplates', () => ({ detail }))
  return mount(Preview, {
    props: { open: true, template: { slug: 'price-quote-form-template', name: 'הצעת מחיר' }, ...extraProps },
    global: {
      plugins: [i18n],
      stubs: {
        UModal: {
          name: 'UModal',
          props: ['open', 'title', 'description', 'ui'],
          emits: ['after:leave'],
          template: '<div role="dialog"><h2>{{ title }}</h2><p>{{ description }}</p><slot name="body" /><slot name="footer" /></div>',
        },
        UButton: { name: 'UButton', props: ['label', 'to'], template: '<button>{{ label }}</button>' },
        USkeleton: { template: '<div />' },
        NuxtErrorBoundary: { template: '<div><slot /></div>' },
        OpenCompleteForm: {
          name: 'OpenCompleteForm',
          props: ['form', 'mode', 'darkMode', 'scrollPage'],
          template: '<div data-testid="demo-renderer" />',
        },
      },
    },
  })
}

beforeEach(() => {
  data.value = {
    slug: 'price-quote-form-template',
    structure: {
      title: 'הצעת מחיר', presentation_style: 'classic',
      properties: [{ id: 'name', type: 'text', name: 'שם מלא' }],
    },
  }
  pending.value = false
  failed.value = false
  detail.mockClear()
  refetch.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('in-place template preview', () => {
  it('fetches selected detail only and explicitly labels the safe demo', async () => {
    const wrapper = mountPreview()
    await flushPromises()
    expect(detail).toHaveBeenCalledOnce()
    expect(detail.mock.calls[0][0]()).toBe('price-quote-form-template')
    expect(wrapper.text()).toContain(he.templates_page.gallery.demo_notice)
    const renderer = wrapper.findComponent({ name: 'OpenCompleteForm' })
    expect(renderer.props()).toMatchObject({ mode: FormMode.DEMO, scrollPage: false })
    expect(wrapper.get('[data-testid="gallery-preview-use"]').exists()).toBe(true)
  })

  it('starts from the caller\'s target when one is given, the editor otherwise', async () => {
    const useTarget = (wrapper: ReturnType<typeof mountPreview>) => wrapper.findAllComponents({ name: 'UButton' })
      .find(button => button.attributes('data-testid') === 'gallery-preview-use')!.props('to')

    const plain = mountPreview()
    await flushPromises()
    expect(useTarget(plain)).toEqual({ name: 'forms-create', query: { template: 'price-quote-form-template' } })

    const home = { name: 'register', query: { ref: 'home_templates_price_quote_form_template', template: 'price-quote-form-template' } }
    const fromHome = mountPreview({ useTo: home })
    await flushPromises()
    expect(useTarget(fromHome)).toEqual(home)
  })

  it('passes a deep copy so demo edits cannot change the cached template', async () => {
    const wrapper = mountPreview()
    await flushPromises()
    const form = wrapper.findComponent({ name: 'OpenCompleteForm' }).props('form')
    expect(form).not.toBe(data.value?.structure)
    form.properties[0].name = 'Changed in demo'
    expect(data.value?.structure?.properties[0].name).toBe('שם מלא')
  })

  it('notifies the gallery after the focus-trapping modal has left', () => {
    const wrapper = mountPreview()
    wrapper.findComponent({ name: 'UModal' }).vm.$emit('after:leave')
    expect(wrapper.emitted('closed')).toEqual([[]])
  })

  it('separates a failed request from an unavailable structure and offers retry', async () => {
    data.value = null
    failed.value = true
    const wrapper = mountPreview()
    expect(wrapper.find('[data-testid="gallery-preview-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="gallery-preview-unavailable"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="gallery-preview-use"]').exists()).toBe(false)
    await wrapper.get('[data-testid="gallery-preview-error"] button').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()
  })

  it.each([null, { properties: [] }])('never offers to create from an unavailable or empty structure: %j', (structure) => {
    data.value = { structure }
    const wrapper = mountPreview()
    expect(wrapper.find('[data-testid="gallery-preview-unavailable"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="gallery-preview-use"]').exists()).toBe(false)
  })
})
