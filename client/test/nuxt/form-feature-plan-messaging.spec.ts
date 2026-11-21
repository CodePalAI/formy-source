// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import integrations from '../../data/forms/integrations.json'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, any>>({})
const locale = ref<'en' | 'he'>('en')
const openUpgrade = vi.fn()
const wrappers: ReturnType<typeof shallowMount>[] = []

function translate(key: string, named?: Record<string, unknown>) {
  return translateWith(locale.value, key, named)
}

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => 1) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback = false) => key === 'billing.enabled' || fallback,
  useFeatureFlagRef: (_key: string, fallback = false) => ref(fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({
    openWorkspaceSettings: vi.fn(),
    openSubscriptionModal: vi.fn(),
  }),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    list: () => ({ data: ref([]), isPending: ref(false) }),
  }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ email: 'owner@example.test' }) }) }),
}))

import FieldOptions from '../../components/open/forms/fields/components/FieldOptions.vue'
import FormCustomSeo from '../../components/open/forms/components/form-components/FormCustomSeo.vue'
import FormCustomCode from '../../components/open/forms/components/form-components/FormCustomCode.vue'
import FormSubmissionSettings from '../../components/open/forms/components/form-components/FormSubmissionSettings.vue'
import GoogleDriveIntegration from '../../components/open/integrations/GoogleDriveIntegration.vue'
import EmailIntegration from '../../components/open/integrations/EmailIntegration.vue'
import IntegrationListOption from '../../components/open/integrations/components/IntegrationListOption.vue'
import ProTag from '../../components/app/ProTag.vue'
import PlanFeatureGate from '../../components/app/PlanFeatureGate.vue'

const slots = {
  template: '<div><slot /><slot name="badge" /><slot name="label" /><slot name="help" /></div>',
}
function toggleStub(name: string) {
  return {
    name,
    props: ['name', 'form'],
    emits: ['update:modelValue'],
    template: '<div><slot name="label" /></div>',
  }
}
const stubs = {
  TrackClick: slots,
  UTooltip: { name: 'UTooltip', props: ['text', 'disabled'], template: '<div><slot /></div>' },
  VForm: slots,
  IntegrationWrapper: slots,
  Collapse: { template: '<div><slot name="title" /><slot /></div>' },
  SettingsTabHeader: slots,
  SettingsSection: slots,
  FieldSettingsGroup: slots,
  FieldSettingToggle: toggleStub('FieldSettingToggle'),
  ToggleSwitchInput: toggleStub('ToggleSwitchInput'),
  ProTag: true,
  PlanFeatureGate: false,
  MentionInput: true,
}

function mountComponent(component: any, props = {}) {
  const wrapper = shallowMount(component, {
    props,
    global: { stubs, mocks: { $t: translate } },
  })
  wrappers.push(wrapper)
  return wrapper
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  workspace.value = {
    id: 1,
    plan_tier: tier,
    features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
    custom_domains: [],
    max_file_size: 5,
  }
}

function form() {
  return {
    id: 7,
    workspace_id: 1,
    title: 'Contact form',
    slug: 'contact-form',
    properties: [],
    presentation_style: 'classic',
    editable_submissions: false,
    features: workspace.value.features,
  }
}

function badge(wrapper: ReturnType<typeof shallowMount>, feature: string) {
  return wrapper.findAllComponents(ProTag).find(tag => tag.props('feature') === feature)!
}

beforeEach(() => {
  setActivePinia(createPinia())
  useTier('free')
  locale.value = 'en'
  openUpgrade.mockReset()
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t: translate, locale }))
  useWorkingFormStore().set(form())
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe.each(['en', 'he'] as const)('form minimum-plan messaging in %s', (language) => {
  beforeEach(() => { locale.value = language })

  it.each([
    ['slack', 'basic', 'pro_integration'],
    ['discord', 'basic', 'pro_integration'],
    ['telegram', 'basic', 'pro_integration'],
    ['morning', 'basic', 'morning_integration'],
    ['google_drive', 'lite', 'file_upload'],
  ])('keeps %s tooltip, badge copy and checkout on %s', async (id, tier, scenario) => {
    const integration = { ...integrations[id], id }
    const wrapper = mountComponent(IntegrationListOption, { integration })
    const plan = translate(`plan_limits.plan_labels.${tier}`)

    expect(wrapper.getComponent({ name: 'UTooltip' }).props('text'))
      .toBe(translate('integrations.list_option.tooltip_subscription', { plan }))
    expect(badge(wrapper, integration.required_feature).props('upgradeModalDescription'))
      .toBe(translate('integrations.list_option.upgrade_modal_description', { name: integration.name, plan }))
    expect(wrapper.getComponent({ name: 'UTooltip' }).props('text')).toContain(plan)
    expect(wrapper.getComponent({ name: 'UTooltip' }).props('text')).not.toContain('{plan}')

    await wrapper.get('button, [role="button"]').trigger('click')

    expect(wrapper.emitted('select')).toBeUndefined()
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: scenario, target_plan: tier }),
      expect.objectContaining({
        modal_description: translate('integrations.list_option.upgrade_modal_description', {
          name: integration.name,
          plan,
        }),
      }),
    )
  })

  it('names Lite on the secret-input badge and blocked-toggle dialog', async () => {
    const field = { id: 'secret', name: 'Secret', type: 'text', secret_input: false }
    const wrapper = mountComponent(FieldOptions, { field, form: form() })
    const title = translate('editor.field_options.secret_input_upgrade', {
      plan: translate('plan_limits.plan_labels.lite'),
    })
    expect(badge(wrapper, 'secret_input').props('upgradeModalTitle')).toBe(title)

    const toggle = wrapper.findAllComponents({ name: 'FieldSettingToggle' })
      .find(input => input.props('name') === 'secret_input')!
    toggle.vm.$emit('update:modelValue', true)
    await wrapper.vm.$nextTick()

    expect(field.secret_input).toBe(false)
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'secret_input', target_plan: 'lite' }),
      expect.objectContaining({ modal_title: title }),
    )
  })

  it.each([
    ['SEO', FormCustomSeo, 'seo_meta', 'lite', 'editor.form_settings.seo.upgrade_desc'],
    // Custom domains are off here, as in the hosted service, so the prompt says scripts will not run.
    ['custom code', FormCustomCode, 'custom_code', 'pro', 'editor.form_settings.custom_code.custom_code_upgrade_desc_scripts_off'],
  ])('keeps the %s settings lock and upgrade description on the feature minimum', async (_label, component, feature, tier, key) => {
    const wrapper = mountComponent(component)
    const description = translate(key, { plan: translate(`plan_limits.plan_labels.${tier}`) })
    const gate = wrapper.findAllComponents(PlanFeatureGate).find(gate => gate.props('feature') === feature)!

    expect(gate.props('upgradeModalDescription')).toBe(description)
    expect(badge(wrapper, feature).props('upgradeModalDescription')).toBe(description)
    await gate.get('button[aria-label]').trigger('click')

    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: feature, target_plan: tier }),
      expect.objectContaining({ modal_description: description }),
    )
  })

  it('names Basic for editable submissions without changing the toggle gate', async () => {
    const wrapper = mountComponent(FormSubmissionSettings)
    const description = translate('editor.form_settings.submission.editable_upgrade_desc', {
      plan: translate('plan_limits.plan_labels.basic'),
    })
    expect(badge(wrapper, 'editable_submissions').props('upgradeModalDescription')).toBe(description)

    const toggle = wrapper.findAllComponents({ name: 'ToggleSwitchInput' })
      .find(input => input.props('name') === 'editable_submissions')!
    toggle.props('form').editable_submissions = true
    await wrapper.vm.$nextTick()

    expect(useWorkingFormStore().content.editable_submissions).toBe(false)
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'editable_submissions', target_plan: 'basic' }),
      expect.objectContaining({ modal_description: description }),
    )
  })
})

describe('preserved integration and field entitlements', () => {
  it.each(['slack', 'discord', 'telegram', 'morning', 'google_drive'])('lets Basic select %s without an upgrade', async (id) => {
    useTier('basic')
    const wrapper = mountComponent(IntegrationListOption, { integration: { ...integrations[id], id } })
    await wrapper.get('button, [role="button"]').trigger('click')

    expect(wrapper.emitted('select')).toEqual([[id]])
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each(['email', 'webhook', 'google_sheets', 'zapier', 'make'])('does not gate free %s', async (id) => {
    const wrapper = mountComponent(IntegrationListOption, { integration: { ...integrations[id], id } })
    await wrapper.get('button, [role="button"]').trigger('click')

    expect(wrapper.emitted('select')).toEqual([[id]])
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps secret input available to Lite', () => {
    useTier('lite')
    const field = { id: 'secret', name: 'Secret', type: 'text', secret_input: false }
    const wrapper = mountComponent(FieldOptions, { field, form: form() })
    wrapper.findAllComponents({ name: 'FieldSettingToggle' })
      .find(input => input.props('name') === 'secret_input')!.vm.$emit('update:modelValue', true)

    expect(field.secret_input).toBe(true)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps Drive folder routing visible and sends its gate to Basic pricing', async () => {
    useTier('lite')
    const wrapper = mountComponent(GoogleDriveIntegration, {
      form: form(),
      integration: integrations.google_drive,
      integrationData: { oauth_id: 3, data: {} },
    })
    const gate = wrapper.findAllComponents(PlanFeatureGate)
      .find(gate => gate.props('feature') === 'drive_folder_routing')!
    expect(gate.get('[inert]').findComponent({ name: 'MentionInput' }).exists()).toBe(true)
    await gate.get('button[aria-label]').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'drive_folder_routing', target_plan: 'basic' }),
      expect.any(Object),
    )
  })

  it('keeps advanced email recipients visible and sends their gate to Lite pricing', async () => {
    const wrapper = mountComponent(EmailIntegration, {
      form: form(),
      integration: integrations.email,
      integrationData: { data: {} },
    })
    const gate = wrapper.findAllComponents(PlanFeatureGate)
      .find(gate => gate.props('feature') === 'email_advanced_recipients')!
    expect(gate.get('[inert]').findAllComponents({ name: 'MentionInput' })
      .some(input => input.props('name') === 'data.send_to')).toBe(true)
    await gate.get('button[aria-label]').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'email_recipients', target_plan: 'lite' }),
      expect.any(Object),
    )
  })
})
