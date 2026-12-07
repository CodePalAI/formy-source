// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form.js'
import Form from '~/composables/lib/vForm/Form.js'

vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ openHelpdeskArticle: vi.fn() }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1 }) }),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({
    isAllowed: ref(true),
    minimumPlanFamily: ref('basic'),
    minimumPlanLabel: ref('Basic'),
    requestUpgrade: vi.fn(),
  }),
}))

;(globalThis as unknown as Record<string, unknown>).useCrisp = () => ({
  openHelpdeskArticle: vi.fn(),
})
;(globalThis as unknown as Record<string, unknown>).useWorkingFormStore = useWorkingFormStore
;(globalThis as unknown as Record<string, unknown>).storeToRefs = storeToRefs
;(globalThis as unknown as Record<string, unknown>).computed = computed
;(globalThis as unknown as Record<string, unknown>).nextTick = nextTick
;(globalThis as unknown as Record<string, unknown>).watch = watch
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import FormAnalyticsSettings from '../../components/open/forms/components/form-components/FormAnalyticsSettings.vue'

const mountSettings = (analytics?: unknown, extra: Record<string, unknown> = {}) => {
  const store = useWorkingFormStore()
  const values: Record<string, unknown> = { ...extra }
  if (analytics !== undefined) values.analytics = analytics
  const form = reactive(new Form(values))
  store.set(form)

  const wrapper = mount(FormAnalyticsSettings, {
    global: {
      stubs: {
        VForm: { template: '<form><slot /></form>' },
        ProTag: { template: '<span />' },
        UButton: { template: '<button type="button" />' },
        FlatSelectInput: {
          name: 'FlatSelectInput',
          props: ['id', 'modelValue', 'options', 'form', 'name', 'label'],
          template: '<div />',
        },
        TextInput: {
          name: 'TextInput',
          props: [
            'id',
            'form',
            'name',
            'required',
            'maxCharLimit',
            'pattern',
            'label',
          ],
          template: '<div><input :id="id"><slot name="error" /></div>',
        },
      },
    },
  })

  return { wrapper, form }
}

describe('FormAnalyticsSettings', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['legacy array', []],
  ])('normalizes %s analytics before the first render', (_label, analytics) => {
    const { wrapper, form } = mountSettings(analytics)

    expect(wrapper.exists()).toBe(true)
    expect(form.analytics).toEqual({
      provider: null,
      tracking_id: null,
    })
  })

  it('binds the tracking input to the nested form error key with matching constraints', () => {
    const { wrapper } = mountSettings({
      provider: 'meta_pixel',
      tracking_id: null,
    })

    const input = wrapper.findComponent({ name: 'TextInput' })
    expect(input.props()).toMatchObject({
      id: 'analytics-tracking-id',
      name: 'analytics.tracking_id',
      required: true,
      maxCharLimit: 50,
      pattern: '^[0-9]+$',
    })
    expect(wrapper.findComponent({ name: 'FlatSelectInput' }).props()).toMatchObject({
      id: 'analytics-provider-options',
      name: 'analytics.provider',
    })
  })

  it('shows the missing-id error immediately and clears it after a valid id is entered', async () => {
    const { form } = mountSettings({
      provider: 'google_analytics',
      tracking_id: null,
    })

    expect(form.errors.get('analytics.tracking_id')).toBe(
      'editor.save_errors.analytics_tracking_required',
    )

    form.analytics.tracking_id = 'G-ABC123'
    await nextTick()

    expect(form.errors.has('analytics.tracking_id')).toBe(false)
  })

  it('clears an id only when the user changes provider', async () => {
    const { wrapper, form } = mountSettings({
      provider: 'google_analytics',
      tracking_id: 'G-ABC123',
    }, { custom_domain: 'forms.example.com' })

    wrapper.findComponent({ name: 'FlatSelectInput' }).props('form').analytics.provider = 'gtm'
    await nextTick()

    expect(form.analytics.tracking_id).toBeNull()
    expect(form.errors.has('analytics.tracking_id')).toBe(true)
  })

  it('preserves a complete analytics configuration received during hydration', async () => {
    const { form } = mountSettings({
      provider: 'google_analytics',
      tracking_id: 'G-ABC123',
    }, { custom_domain: 'forms.example.com' })

    form.analytics = {
      provider: 'gtm',
      tracking_id: 'GTM-ABC123',
    }
    await nextTick()

    expect(form.analytics.tracking_id).toBe('GTM-ABC123')
    expect(form.errors.has('analytics.tracking_id')).toBe(false)
  })

  it('says Google Tag Manager needs the form\'s own domain', async () => {
    const { form } = mountSettings({
      provider: 'gtm',
      tracking_id: 'GTM-ABC123',
    })
    await nextTick()

    expect(form.errors.get('analytics.provider')).toBe('editor.save_errors.analytics_gtm_custom_domain_only')
    expect(form.errors.has('analytics.tracking_id')).toBe(false)
  })

  it('asks for each provider\'s id in its own shape', async () => {
    const { wrapper, form } = mountSettings({
      provider: 'google_analytics',
      tracking_id: 'UA-12345-1',
    })
    await nextTick()

    expect(form.errors.get('analytics.tracking_id')).toBe('editor.save_errors.analytics_tracking_format.google_analytics')
    expect(wrapper.findComponent({ name: 'TextInput' }).props('pattern')).toBe('^(?:[Gg]|[Gg][Tt]|[Aa][Ww])-[A-Za-z0-9]+$')
  })
})
