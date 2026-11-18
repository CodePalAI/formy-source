// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form.js'
import Form from '~/composables/lib/vForm/Form.js'

const requestUpgrade = vi.fn()
const planAllowed = ref(true)
const formIntegrations = ref<unknown[]>([])

vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ openHelpdeskArticle: vi.fn() }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1, plan_tier: 'basic' }) }),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({
    isAllowed: planAllowed,
    minimumPlanFamily: ref('basic'),
    minimumPlanLabel: ref('Basic'),
    requestUpgrade,
  }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    list: () => ({ data: formIntegrations }),
    integrations: ref(new Map([
      ['google_sheets', { name: 'Google Sheets' }],
      ['webhook', { name: 'התראת Webhook' }],
      ['email', { name: 'התראת אימייל' }],
    ])),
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
  t: (key: string, params?: Record<string, unknown>) =>
    (params ? `${key}:${JSON.stringify(params)}` : key),
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import FormPrivacySettings from '../../components/open/forms/components/form-components/FormPrivacySettings.vue'

const mountSettings = (values: Record<string, unknown> = {}) => {
  const store = useWorkingFormStore()
  const form = reactive(new Form({ id: 7, privacy_preset: 'standard', ...values }))
  store.set(form)

  const wrapper = mount(FormPrivacySettings, {
    global: {
      mocks: {
        $t: (key: string, params?: Record<string, unknown>) =>
          (params ? `${key}:${JSON.stringify(params)}` : key),
      },
      stubs: {
        UIcon: { template: '<i />' },
        UButton: {
          name: 'UButton',
          props: ['label'],
          template: '<button type="button" @click="$emit(\'click\')" />',
        },
        UAlert: {
          name: 'UAlert',
          props: ['title', 'description'],
          template: '<div class="alert">{{ title }} {{ description }}</div>',
        },
        UModal: {
          name: 'UModal',
          props: ['open'],
          template: '<div v-if="open"><slot name="body" /><slot name="footer" /></div>',
        },
        TextInput: {
          name: 'TextInput',
          props: ['form', 'name', 'label', 'help'],
          template: '<div><input :name="name"></div>',
        },
      },
    },
  })

  return { wrapper, form }
}

describe('FormPrivacySettings', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    requestUpgrade.mockClear()
    planAllowed.value = true
    formIntegrations.value = []
  })

  it('treats a form with no stored preset as standard collection', () => {
    const { wrapper } = mountSettings({ privacy_preset: null })

    expect(wrapper.get('[data-testid="privacy-preset-standard"]').attributes('aria-pressed'))
      .toBe('true')
    expect(wrapper.get('[data-testid="privacy-preset-protected"]').attributes('aria-pressed'))
      .toBe('false')
  })

  it('does not write the preset until the owner confirms the conversion', async () => {
    const { wrapper, form } = mountSettings()

    await wrapper.get('[data-testid="privacy-preset-protected"]').trigger('click')

    expect(wrapper.find('[data-testid="privacy-confirm-dialog"]').exists()).toBe(true)
    expect(form.privacy_preset).toBe('standard')

    await wrapper.get('[data-testid="privacy-confirm-activate"]').trigger('click')

    expect(form.privacy_preset).toBe('protected')
  })

  it('leaves the preset alone when the owner dismisses the conversion dialog', async () => {
    const { wrapper, form } = mountSettings()

    await wrapper.get('[data-testid="privacy-preset-protected"]').trigger('click')
    await wrapper.get('[data-testid="privacy-confirm-cancel"]').trigger('click')

    expect(form.privacy_preset).toBe('standard')
    expect(wrapper.find('[data-testid="privacy-confirm-dialog"]').exists()).toBe(false)
  })

  it('asks for an upgrade instead of opening the dialog when the plan lacks the feature', async () => {
    planAllowed.value = false
    const { wrapper, form } = mountSettings()

    await wrapper.get('[data-testid="privacy-preset-protected"]').trigger('click')

    expect(requestUpgrade).toHaveBeenCalledTimes(1)
    expect(form.privacy_preset).toBe('standard')
    expect(wrapper.find('[data-testid="privacy-confirm-activate"]').exists()).toBe(false)
  })

  it('turns protection off in one click, with no confirmation to sit through', async () => {
    const { wrapper, form } = mountSettings({ privacy_preset: 'protected' })

    await wrapper.get('[data-testid="privacy-preset-standard"]').trigger('click')

    expect(form.privacy_preset).toBe('standard')
  })

  /*
   * The preset masks four notification handlers and nothing else. Naming a
   * forwarding integration that keeps receiving answers is the difference
   * between a privacy control and a claim the product cannot keep.
   */
  it('names the connected integrations that keep receiving answers', async () => {
    formIntegrations.value = [
      { integration_id: 'google_sheets', status: 'active' },
      { integration_id: 'email', status: 'active' },
      { integration_id: 'webhook', status: 'inactive' },
    ]
    const { wrapper } = mountSettings({ privacy_preset: 'protected' })
    await nextTick()

    const warning = wrapper.get('[data-testid="privacy-forwarding-warning"]').text()
    expect(warning).toContain('Google Sheets')
    expect(warning).not.toContain('אימייל')
    expect(warning).not.toContain('Webhook')
  })

  it('stays silent about forwarding when only masked notification handlers are connected', async () => {
    formIntegrations.value = [{ integration_id: 'email', status: 'active' }]
    const { wrapper } = mountSettings({ privacy_preset: 'protected' })
    await nextTick()

    expect(wrapper.find('[data-testid="privacy-forwarding-warning"]').exists()).toBe(false)
  })

  it('flags an incomplete retention disposition that the server would reject', () => {
    const { wrapper } = mountSettings({ privacy_preset: 'protected' })

    expect(wrapper.find('[data-testid="privacy-retention-warning"]').exists()).toBe(true)
    // The copy points at the tab by its real label, not a name it never had.
    expect(wrapper.get('[data-testid="privacy-retention-warning"]').text())
      .toContain('retention_required:{"tab":"editor.settings_modal.submission"}')
  })

  it('accepts a written disposition in place of a deletion window', () => {
    const { wrapper } = mountSettings({
      privacy_preset: 'protected',
      privacy_retention_justification: 'נדרש להמשך טיפול',
      privacy_retention_owner: 'מנהלת המרפאה',
    })

    expect(wrapper.find('[data-testid="privacy-retention-warning"]').exists()).toBe(false)
  })

  it('accepts a deletion window in place of a written disposition', () => {
    const { wrapper } = mountSettings({
      privacy_preset: 'protected',
      submission_retention_value: 30,
      submission_retention_unit: 'days',
    })

    expect(wrapper.find('[data-testid="privacy-retention-warning"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'TextInput' }).exists()).toBe(false)
    expect(wrapper.text())
      .toContain('retention_window_set:{"tab":"editor.settings_modal.submission"}')
  })

  it('shows the cryptographic presets as unavailable rather than hiding them', () => {
    const { wrapper } = mountSettings()

    for (const key of ['sealed', 'end_to_end']) {
      const card = wrapper.get(`[data-testid="privacy-preset-${key}"]`)
      expect(card.attributes('aria-pressed')).toBeUndefined()
      expect(card.classes()).toContain('cursor-not-allowed')
    }
  })

  it('keeps the limits visible without a disclosure to open', () => {
    const { wrapper } = mountSettings({ privacy_preset: 'protected' })
    const text = wrapper.text()

    expect(text).toContain('editor.form_settings.privacy.limits_title')
    expect(text).toContain('editor.form_settings.privacy.limit_staff_access')
    expect(text).toContain('editor.form_settings.privacy.limit_signature_evidence')
  })

  it('previews the analytics change only for a form that actually has a tracker', async () => {
    const withTracker = mountSettings({
      analytics: { provider: 'google_analytics', tracking_id: 'G-1' },
    })
    await withTracker.wrapper.get('[data-testid="privacy-preset-protected"]').trigger('click')
    expect(withTracker.wrapper.text()).toContain('editor.form_settings.privacy.change_analytics')

    setActivePinia(createPinia())
    const withoutTracker = mountSettings()
    await withoutTracker.wrapper.get('[data-testid="privacy-preset-protected"]').trigger('click')
    expect(withoutTracker.wrapper.text())
      .not.toContain('editor.form_settings.privacy.change_analytics')
  })
})
