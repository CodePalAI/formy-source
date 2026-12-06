// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, defineComponent, nextTick, reactive, ref } from 'vue'
import registry from '../../data/forms/integrations.json'
import { translateWith, type Locale } from '../support/i18n'
import SmsIntegration from '../../components/open/integrations/SmsIntegration.vue'
import IntegrationListOption from '../../components/open/integrations/components/IntegrationListOption.vue'
import IntegrationModal from '../../components/open/integrations/components/IntegrationModal.vue'
import IntegrationsPage from '../../pages/forms/[slug]/show/integrations/index.vue'

enableAutoUnmount(afterEach)
const locale = ref<Locale>('he')
const workspace = ref({ id: 1, plan_tier: 'free', is_pro: false, features: { phone_delivery: false } })
const upgrade = vi.fn()
const saveMutation = { mutateAsync: vi.fn(), isPending: ref(false) }
const smsConfigured = ref(true)
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'integrations_configured.sms' ? smsConfigured.value : true,
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => upgrade(...args),
  isPlanLimitError: () => false,
  handlePlanLimitError: vi.fn(),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn() }),
}))
vi.mock('~/composables/useOpnSeoMeta', () => ({
  useOpnSeoMeta: vi.fn(),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    list: () => ({ data: ref([]), isLoading: ref(false), isSuccess: ref(true), isFetching: ref(false) }),
    availableIntegrations: computed(() => new Map(Object.entries(registry).map(([id, entry]) => [
      id, { ...entry, id, is_configured: id === 'sms' ? smsConfigured.value : id !== 'google_sheets' },
    ]))),
    integrationsBySection: ref([]),
    createIntegration: () => saveMutation,
    updateIntegration: () => saveMutation,
  }),
}))
vi.mock('~/composables/components/useComponentRegistry', () => ({
  useComponentRegistry: () => ({
    getIntegrationComponent: () => SmsIntegration,
    getIntegrationRecordComponent: () => null,
  }),
}))

const fields = [
  { id: 'name', name: 'Name', type: 'text' },
  { id: 'phone', name: 'Phone', type: 'phone_number' },
  { id: 'consent', name: 'I agree to receive a transactional SMS about this form submission.', type: 'checkbox', prefill: false },
  { id: 'other', name: 'Other checkbox', type: 'checkbox' },
  { id: 'hidden', name: 'I agree to SMS', type: 'checkbox', hidden: true },
  { id: 'checked', name: 'I agree to SMS', type: 'checkbox', prefill: true },
  { id: 'refusal', name: "I don't agree to receive SMS", type: 'checkbox', prefill: false },
  { id: 'pdf-only', name: 'I agree to receive a transactional SMS about this form submission.', type: 'checkbox', prefill: false, pdf_display_mode: 'pdf_only' },
]
const form = { id: 7, slug: 'sms-form', properties: fields }
const integration = { ...registry.sms, id: 'sms', is_configured: true }
const PassThrough = { template: '<div><slot /></div>' }

function fieldStub(kind: 'select' | 'checkbox' | 'textarea') {
  return defineComponent({
    props: ['form', 'name', 'label', 'help', 'options'],
    setup(props) {
      const value = computed({
        get: () => props.name.split('.').reduce((node: object, key: string) => Reflect.get(node, key), props.form),
        set: val => {
          const keys = props.name.split('.')
          const last = keys.pop()
          const data = keys.reduce((node: object, key: string) => Reflect.get(node, key), props.form)
          Reflect.set(data, last, val)
        },
      })
      return { value }
    },
    template: `<label><span>{{ label }}</span>${kind === 'select'
      ? '<select :name="name" v-model="value"><option value="">Choose</option><option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option></select>'
      : kind === 'checkbox'
        ? '<input type="checkbox" :name="name" v-model="value" />'
        : '<textarea :name="name" v-model="value" />'}<small>{{ help }}</small></label>`,
  })
}

const stubs = {
  IntegrationWrapper: PassThrough,
  MentionInput: fieldStub('textarea'),
  // The registered name (components/forms/core/TextAreaInput.vue). A stub
  // under any other spelling hides an unresolvable tag: from 2026-09-09 the
  // recipients field shipped as <TextareaInput> and never rendered.
  TextAreaInput: fieldStub('textarea'),
  CheckboxInput: fieldStub('checkbox'),
  SelectInput: fieldStub('select'),
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: '<aside role="alert"><h4>{{ title }}</h4><p>{{ description }}</p><button v-for="action in actions" :key="action.label" @click="action.onClick">{{ action.label }}</button></aside>',
  },
  UModal: { template: '<div><slot name="title" /><slot name="actions" /><slot name="body" /><slot name="footer" /></div>' },
  UButton: { props: ['disabled', 'label'], template: '<button :disabled="disabled"><slot>{{ label }}</slot></button>' },
  UTooltip: PassThrough,
  TrackClick: PassThrough,
  OverlayScrollbarsComponent: PassThrough,
  VForm: { template: '<form><slot /></form>' },
  VTransition: PassThrough,
  Icon: true,
  UIcon: true,
  USkeleton: true,
}

const modalHosts: HTMLElement[] = []

beforeEach(() => {
  locale.value = 'he'
  workspace.value = { id: 1, plan_tier: 'free', is_pro: false, features: { phone_delivery: false } }
  upgrade.mockReset()
  saveMutation.mutateAsync.mockReset()
  smsConfigured.value = true
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})
afterEach(() => {
  modalHosts.splice(0).forEach(host => host.remove())
  vi.unstubAllGlobals()
})

describe('SMS paid gate', () => {
  it.each([false, true])('keeps the Free tile locked with the exact badge even with phone_delivery=%s', async (feature) => {
    workspace.value.features.phone_delivery = feature
    const wrapper = mount(IntegrationListOption, { props: { integration }, global: { stubs } })
    expect(wrapper.text()).toContain('התראת SMS')
    expect(wrapper.text()).toContain(t('plan_limits.plan_labels.lite'))
    const tile = wrapper.get('[role="button"]')
    expect(tile.attributes('aria-disabled')).toBe('false')
    expect(tile.attributes('tabindex')).toBe('0')
    await tile.trigger('keydown', { key: 'Enter' })
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'phone_delivery', target_plan: 'lite' }), expect.anything())
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it.each([false, true])('renders all four common tiles in order with SMS configured=%s', (configured) => {
    smsConfigured.value = configured
    const wrapper = mount(IntegrationsPage, {
      props: { form },
      global: { stubs: { ...stubs, FormAutomationReference: true, IntegrationCatalogModal: true } },
    })
    const tiles = wrapper.findAllComponents(IntegrationListOption)
    expect(tiles.map(tile => tile.props('integration').id)).toEqual(['email', 'google_sheets', 'webhook', 'sms'])
    expect(tiles[3].text()).toContain(t('plan_limits.plan_labels.lite'))
    expect(wrapper.find('[class*="sm:grid-cols-4"]').exists()).toBe(true)
  })

  it('lets Lite select the real SMS integration', async () => {
    workspace.value = { id: 1, plan_tier: 'lite', is_pro: true, features: { phone_delivery: true } }
    const wrapper = mount(IntegrationListOption, { props: { integration }, global: { stubs } })
    expect(wrapper.get('[role="button"]').attributes('aria-disabled')).toBe('false')
    await wrapper.get('[role="button"]').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['sms']])
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('shows the Free upgrade action even before the provider is configured', async () => {
    const wrapper = mount(IntegrationListOption, {
      props: { integration: { ...integration, is_configured: false } }, global: { stubs },
    })
    await wrapper.get('[role="button"]').trigger('keydown', { key: ' ' })
    expect(upgrade).toHaveBeenCalled()
    expect(wrapper.text()).toContain(t('plan_limits.plan_labels.lite'))
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('opens paid setup from the fourth tile with an explicit paused-transport notice', async () => {
    workspace.value = { id: 1, plan_tier: 'lite', is_pro: true, features: { phone_delivery: true } }
    smsConfigured.value = false
    const wrapper = mount(IntegrationsPage, {
      props: { form },
      global: { stubs: { ...stubs, FormAutomationReference: true, IntegrationCatalogModal: true } },
    })
    const tile = wrapper.findAllComponents(IntegrationListOption)[3].get('[role="button"]')
    expect(tile.attributes('aria-disabled')).toBe('false')
    expect(tile.attributes('aria-label')).toContain(t('integrations.sms.unavailable_title'))
    await tile.trigger('keydown', { key: 'Enter' })
    expect(wrapper.findComponent(SmsIntegration).exists()).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toContain(t('integrations.sms.unavailable_description'))
    expect(upgrade).not.toHaveBeenCalled()

    await wrapper.get('textarea[name="data.recipients"]').setValue('0522345678')
    smsConfigured.value = true
    await nextTick()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get<HTMLTextAreaElement>('textarea[name="data.recipients"]').element.value).toBe('0522345678')
    smsConfigured.value = false
    await nextTick()
    expect(wrapper.get('[role="alert"]').text()).toContain(t('integrations.sms.unavailable_description'))
    expect(saveMutation.mutateAsync).not.toHaveBeenCalled()
  })

  it('preserves the setup block for other unconfigured integrations', async () => {
    workspace.value = { id: 1, plan_tier: 'pro', is_pro: true, features: { phone_delivery: true } }
    const wrapper = mount(IntegrationListOption, {
      props: { integration: { ...registry.webhook, id: 'webhook', is_configured: false } }, global: { stubs },
    })
    expect(wrapper.get('[role="button"]').attributes('aria-disabled')).toBe('true')
    await wrapper.get('[role="button"]').trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('keeps a locked editor preview and routes the enabled Save action to pricing on Free', async () => {
    const wrapper = mount(IntegrationModal, {
      props: { show: true, form, integrationKey: 'sms', integration },
      global: { stubs },
    })
    expect(wrapper.findComponent(SmsIntegration).exists()).toBe(true)
    expect(wrapper.get('[inert]').findComponent(SmsIntegration).exists()).toBe(true)
    const save = wrapper.findAll('button').find(button => button.text().startsWith(t('common.save')))
    expect(save?.attributes('disabled')).toBeUndefined()
    await save!.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'phone_delivery', target_plan: 'lite' }), expect.anything())
    expect(saveMutation.mutateAsync).not.toHaveBeenCalled()
  })

  it.each([
    { mode: 'fixed', configured: true },
    { mode: 'respondent', configured: true },
    { mode: 'fixed', configured: false },
    { mode: 'respondent', configured: false },
  ])('lets Lite save $mode settings with transport configured=$configured', async ({ mode, configured }) => {
    workspace.value = { id: 1, plan_tier: 'lite', is_pro: true, features: { phone_delivery: true } }
    saveMutation.mutateAsync.mockResolvedValue({ message: 'Saved' })
    const host = document.createElement('div')
    document.body.append(host)
    modalHosts.push(host)
    const wrapper = mount(IntegrationModal, {
      attachTo: host,
      props: { show: true, form, integrationKey: 'sms', integration: { ...integration, is_configured: configured } },
      global: { stubs },
    })
    expect(wrapper.findComponent(SmsIntegration).exists()).toBe(true)
    if (!configured) {
      expect(wrapper.get('[role="alert"]').text()).toContain(t('integrations.sms.unavailable_description'))
    }
    if (mode === 'fixed') {
      await wrapper.get('textarea[name="data.recipients"]').setValue('0522345678\n0542345678')
      await wrapper.get('input[name="data.fixed_consent_confirmed"]').setValue(true)
    } else {
      await wrapper.get('select[name="data.recipient_mode"]').setValue('respondent')
      await wrapper.get('select[name="data.phone_field_id"]').setValue('phone')
      await wrapper.get('select[name="data.consent_field_id"]').setValue('consent')
    }
    await wrapper.get('textarea[name="data.message"]').setValue('Formy: A response was received.')
    const save = wrapper.findAll('button').find(button => button.text() === t('common.save'))
    expect(save?.attributes('disabled')).toBeUndefined()
    await save!.trigger('click')
    await flushPromises()
    expect(saveMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      integration_id: 'sms',
      status: 'active',
      data: expect.objectContaining({
        recipient_mode: mode,
        message: 'Formy: A response was received.',
        ...(mode === 'fixed'
          ? { recipients: '0522345678\n0542345678', fixed_consent_confirmed: true }
          : { phone_field_id: 'phone', consent_field_id: 'consent' }),
      }),
    }))
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})

describe('SMS editor', () => {
  function mountEditor(data: Record<string, unknown> = {}) {
    const integrationData = reactive({ integration_id: 'sms', status: 'active', data, logic: null })
    return {
      integrationData,
      wrapper: mount(SmsIntegration, { props: { form, integration, integrationData }, global: { stubs } }),
    }
  }

  it.each(['he', 'en'] satisfies Locale[])('renders a standard localized editor in %s with an unchecked attestation', (language) => {
    locale.value = language
    const { wrapper, integrationData } = mountEditor()
    expect(wrapper.text()).toContain(t('integrations.sms.recipient_mode'))
    expect(wrapper.text()).toContain('0533531067')
    expect(wrapper.get<HTMLInputElement>('input[name="data.fixed_consent_confirmed"]').element.checked).toBe(false)
    expect(integrationData.data.message).toBe(t('integrations.sms.default_message'))
    expect(wrapper.find('[name="data.from"]').exists()).toBe(false)
  })

  it('accepts multiple fixed numbers and resets attestation when the list changes', async () => {
    const { wrapper, integrationData } = mountEditor()
    await wrapper.get('textarea[name="data.recipients"]').setValue('0522345678, +972522345678\n0542345678')
    expect(wrapper.text()).toContain(t('integrations.sms.credit_count', { count: 2 }))
    await wrapper.get('input[name="data.fixed_consent_confirmed"]').setValue(true)
    expect(integrationData.data.fixed_consent_confirmed).toBe(true)
    await wrapper.get('textarea[name="data.recipients"]').setValue('0522345678')
    expect(integrationData.data.fixed_consent_confirmed).toBe(false)
  })

  it('does not inherit consent when opening existing or copied fixed configuration', () => {
    const { integrationData } = mountEditor({ recipients: ['+972522345678'], fixed_consent_confirmed: true })
    expect(integrationData.data.recipients).toBe('+972522345678')
    expect(integrationData.data.fixed_consent_confirmed).toBe(false)
  })

  it('offers only actual phone and eligible consent fields in respondent mode', async () => {
    const { wrapper, integrationData } = mountEditor()
    await wrapper.get('select[name="data.recipient_mode"]').setValue('respondent')
    await nextTick()
    expect(wrapper.find('textarea[name="data.recipients"]').exists()).toBe(false)
    const phones = wrapper.get('select[name="data.phone_field_id"]')
    const consent = wrapper.get('select[name="data.consent_field_id"]')
    expect(phones.findAll('option').map(option => option.attributes('value'))).toEqual(['', 'phone'])
    expect(consent.findAll('option').map(option => option.attributes('value'))).toEqual(['', 'consent'])
    await phones.setValue('phone')
    await consent.setValue('consent')
    expect(integrationData.data.phone_field_id).toBe('phone')
    expect(integrationData.data.consent_field_id).toBe('consent')
  })
})
