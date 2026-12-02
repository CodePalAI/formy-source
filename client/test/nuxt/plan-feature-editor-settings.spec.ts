// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, ref, watch } from 'vue'
import type { Component } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import get from 'lodash/get'
import set from 'lodash/set'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, unknown>>({})
const flags = ref<Record<string, boolean>>({})
const locale = ref<'en' | 'he'>('en')
const openUpgrade = vi.fn()
const openWorkspaceSettings = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback = false) => flags.value[key] ?? fallback,
  useFeatureFlagRef: (key: string, fallback = false) => computed(() => flags.value[key] ?? fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn(), openWorkspaceSettings }),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}))
vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({ saveBrand: vi.fn() }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({ list: () => ({ data: ref([]), isPending: ref(false) }) }),
}))
vi.mock('~/composables/useConfetti', () => ({
  useConfetti: () => ({ play: vi.fn() }),
}))
vi.mock('~/components/forms/heavy/CodeInput.client.vue', () => ({
  default: { name: 'CodeInput', template: '<input />' },
}))
vi.mock('~/components/forms/heavy/RichTextAreaInput.client.vue', () => ({
  default: { name: 'RichTextAreaInput', template: '<textarea />' },
}))
vi.mock('~/components/forms/heavy/ImageInput.vue', () => ({
  default: { name: 'ImageInput', template: '<input />' },
}))

import FormCustomCode from '../../components/open/forms/components/form-components/FormCustomCode.vue'
import FormCustomSeo from '../../components/open/forms/components/form-components/FormCustomSeo.vue'
import FormAnalyticsSettings from '../../components/open/forms/components/form-components/FormAnalyticsSettings.vue'
import FormCustomization from '../../components/open/forms/components/form-components/FormCustomization.vue'
import FormSubmissionSettings from '../../components/open/forms/components/form-components/FormSubmissionSettings.vue'
import PlanFeatureGate from '../../components/app/PlanFeatureGate.vue'
import ProTag from '../../components/app/ProTag.vue'

// Match useFormInput's write-before-emit contract: a post-update rollback
// would fail the synchronous write assertions below.
const ValueInput = defineComponent({
  props: ['name', 'form', 'modelValue', 'label', 'disabled', 'placeholder'],
  emits: ['update:modelValue', 'blur'],
  setup(props, { emit, slots }) {
    return () => h('div', [
      h('label', props.label),
      h('input', {
        name: props.name,
        value: props.form ? get(props.form, props.name) : props.modelValue,
        disabled: props.disabled,
        placeholder: props.placeholder,
        onInput(event: Event) {
          if (!(event.target instanceof HTMLInputElement)) return
          if (props.form) set(props.form, props.name, event.target.value)
          else emit('update:modelValue', event.target.value)
        },
        onBlur: () => emit('blur'),
      }),
      slots.label?.(),
      slots.help?.(),
      slots.error?.(),
    ])
  },
})
const Select = defineComponent({
  props: ['name', 'form', 'modelValue', 'label', 'options', 'disabled', 'multiple'],
  emits: ['update:modelValue'],
  setup(props, { emit, slots }) {
    return () => h('div', [
      slots.label?.() || h('label', props.label),
      h('select', {
        name: props.name,
        value: props.form ? get(props.form, props.name) : props.modelValue,
        disabled: props.disabled,
        multiple: props.multiple,
        onChange(event: Event) {
          if (!(event.target instanceof HTMLSelectElement)) return
          const value = props.multiple
            ? Array.from(event.target.selectedOptions).map(option => option.value)
            : event.target.value || null
          if (props.form) set(props.form, props.name, value)
          else emit('update:modelValue', value)
        },
      }, [
        h('option', { value: '' }, 'None'),
        ...(props.options || []).map((option: { value: string, name: string }) =>
          h('option', { value: option.value }, option.name)),
      ]),
    ])
  },
})
const slots = {
  props: ['title', 'label', 'description'],
  template: '<section><h2>{{ title }}</h2><slot name="badge" /><slot name="label">{{ label }}</slot><slot /><slot name="actions" /><slot name="help" /><slot name="error" /></section>',
}
const stubs = {
  VForm: { template: '<form @submit.prevent><slot /></form>' },
  InputWrapper: slots,
  SettingsSection: slots,
  SettingsTabHeader: slots,
  SettingsReveal: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
  TrackClick: { template: '<span><slot /></span>' },
  UTooltip: { template: '<span><slot /></span>' },
  UButton: {
    props: ['label', 'disabled'],
    template: '<button type="button" :disabled="disabled"><slot>{{ label }}</slot></button>',
  },
  USwitch: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<button type="button" role="switch" :aria-checked="!!modelValue" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)" />',
  },
  TextInput: ValueInput,
  TextAreaInput: ValueInput,
  CodeInput: ValueInput,
  ImageInput: ValueInput,
  MentionInput: ValueInput,
  SelectInput: Select,
  RichTextAreaInput: true,
  SeoPreview: true,
  SeoCharacterMeter: true,
  SigningFlowBuilder: true,
  PresentationStyleSwitch: true,
  // The logo and cover both render through ImageWithSettings, which wraps an
  // ImageInput. Stub it as a value input rather than an inert placeholder so
  // the branding assertions below still see a writable field.
  ImageWithSettings: ValueInput,
  ColorInput: true,
  Icon: true,
  UIcon: true,
  UAlert: true,
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers, id = 1) {
  const plan = FALLBACK_PLAN_MATRIX.tiers[tier]
  workspace.value = {
    id,
    plan_tier: tier,
    features: { ...plan.features },
    limits: { ...plan.limits },
    max_file_size: plan.limits.file_size_bytes / 1000000,
    custom_domains: ['forms.example.test'],
  }
}

function render(component: Component, values: Record<string, unknown> = {}) {
  const store = useWorkingFormStore()
  store.set({
    id: 7,
    workspace_id: 1,
    title: 'Contact us',
    slug: 'contact-us',
    properties: [{ id: 'email', type: 'email', name: 'Email' }],
    presentation_style: 'classic',
    no_branding: false,
    enable_partial_submissions: false,
    enable_ip_tracking: false,
    editable_submissions: false,
    can_be_indexed: false,
    redirect_url: null,
    database_fields_update: null,
    analytics: { provider: null, tracking_id: null },
    custom_code: '<script>void 0</script>',
    custom_css: 'body { color: black; }',
    custom_domain: 'forms.example.test',
    seo_meta: { page_title: 'Saved title', page_description: null, page_thumbnail: null, page_favicon: null },
    ...values,
  })
  const wrapper = mount(component, { global: { stubs, mocks: { $t: t } } })
  wrappers.push(wrapper)
  return { wrapper, form: store.content }
}

function gate(wrapper: ReturnType<typeof mount>, feature: string, label?: string) {
  return wrapper.findAllComponents(PlanFeatureGate)
    .find(component => component.props('feature') === feature && (!label || component.props('label') === label))!
}

function expectUpgrade(code: string, plan: string) {
  expect(openUpgrade).toHaveBeenLastCalledWith(
    expect.objectContaining({ code, target_plan: plan }),
    expect.any(Object),
  )
}

beforeEach(() => {
  setActivePinia(createPinia())
  useTier('free')
  flags.value = { 'billing.enabled': true, custom_domains: true }
  locale.value = 'en'
  openUpgrade.mockReset()
  openWorkspaceSettings.mockReset()
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe.each(['en', 'he'] as const)('editor settings plan discovery in %s', language => {
  beforeEach(() => { locale.value = language })

  it.each([
    ['code', FormCustomCode],
    ['SEO', FormCustomSeo],
    ['analytics', FormAnalyticsSettings],
    ['branding', FormCustomization],
    ['submissions', FormSubmissionSettings],
  ] as const)('keeps every interactive %s badge on the form workspace', async (_name, component) => {
    const ownWorkspace = workspace.value
    useTier('pro', 9)
    const { wrapper } = render(component, { workspace: ownWorkspace })
    const badges = wrapper.findAllComponents(ProTag)
      .filter(badge => badge.props('interactive') && badge.find('button').exists())
    expect(badges.length).toBeGreaterThan(0)

    for (const badge of badges) {
      expect(badge.props('workspace').id).toBe(1)
      await badge.get('button').trigger('click')
      expect(openUpgrade).toHaveBeenLastCalledWith(
        expect.any(Object), expect.objectContaining({ workspaceId: 1 }),
      )
    }
  })

  it.each(['custom_code', 'custom_css'])('previews %s and opens Pro pricing without a transient write', async feature => {
    const { wrapper, form } = render(FormCustomCode)
    const writes: unknown[] = []
    const stop = watch(() => form[feature], value => writes.push(value), { flush: 'sync' })
    const preview = gate(wrapper, feature)
    expect(preview.get('[inert]').find('input').exists()).toBe(true)
    expect(preview.get('input').attributes('disabled')).toBeUndefined()
    expect(preview.get('button').attributes('aria-label')).toContain(t('plan_limits.plan_labels.pro'))
    await preview.get('button').trigger('click')
    expectUpgrade(feature, 'pro')
    await preview.get('input').setValue('Must not be saved')
    expect(writes).toEqual([])
    stop()
  })

  it('keeps SEO previews, readiness and free indexability available', async () => {
    const { wrapper, form } = render(FormCustomSeo)
    expect(wrapper.text()).toContain(t('editor.form_settings.seo.readiness_title'))
    expect(wrapper.findAllComponents(PlanFeatureGate).filter(gate => gate.props('feature') === 'seo_meta')).toHaveLength(4)
    const preview = gate(wrapper, 'seo_meta', t('editor.form_settings.seo.page_title'))
    expect(preview.get('button').attributes('aria-label')).toContain(t('plan_limits.plan_labels.lite'))
    await preview.get('button').trigger('click')
    expectUpgrade('seo_meta', 'lite')
    await preview.get('input').setValue('Locked title')
    expect(form.seo_meta.page_title).toBe('Saved title')
    openUpgrade.mockClear()

    await wrapper.get('#can_be_indexed').trigger('click')
    expect(form.can_be_indexed).toBe(true)
    expect(openUpgrade).not.toHaveBeenCalled()
    expect(wrapper.find('a[target="_blank"]').exists() || wrapper.text().includes(t('editor.form_settings.seo.card_address_title'))).toBe(true)
  })

  it('guards SEO autofill and paid checklist shortcuts rather than disabling them', async () => {
    const { wrapper, form } = render(FormCustomSeo, { seo_meta: {} })
    const initial = JSON.stringify(form.seo_meta)
    const autofill = wrapper.findAll('button').find(button => button.text() === t('editor.form_settings.seo.autofill'))!
    expect(autofill.attributes('disabled')).toBeUndefined()
    await autofill.trigger('click')
    expectUpgrade('seo_meta', 'lite')
    await wrapper.get('[data-seo-check="thumbnail"]').trigger('click')
    expectUpgrade('seo_meta', 'lite')
    expect(JSON.stringify(form.seo_meta)).toBe(initial)
  })

  it.each([
    ['enable_partial_submissions', 'partial_submissions'],
    ['enable_ip_tracking', 'ip_tracking'],
    ['editable_submissions', 'editable_submissions'],
  ])('checks %s before writing, then allows turning it off after a downgrade', async (key, feature) => {
    const { wrapper, form } = render(FormSubmissionSettings)
    const writes: unknown[] = []
    const stop = watch(() => form[key], value => writes.push(value), { flush: 'sync' })
    await wrapper.get(`#${key}`).trigger('click')
    expectUpgrade(feature, 'basic')
    expect(writes).toEqual([])
    expect(form[key]).toBe(false)

    useTier('basic')
    await nextTick()
    await wrapper.get(`#${key}`).trigger('click')
    expect(form[key]).toBe(true)
    useTier('free')
    await nextTick()
    openUpgrade.mockClear()
    await wrapper.get(`#${key}`).trigger('click')
    expect(form[key]).toBe(false)
    expect(openUpgrade).not.toHaveBeenCalled()
    stop()
  })

  it('offers save and continue later from Basic, reads as on by default there, and never writes on a plan without it', async () => {
    const { wrapper, form } = render(FormSubmissionSettings, { save_for_later: true })
    const writes: unknown[] = []
    const stop = watch(() => form.save_for_later, value => writes.push(value), { flush: 'sync' })
    expect(wrapper.get('#save_for_later').attributes('aria-checked')).toBe('false')
    await wrapper.get('#save_for_later').trigger('click')
    expectUpgrade('partial_submissions', 'basic')
    expect(writes).toEqual([])

    useTier('basic')
    await nextTick()
    expect(wrapper.get('#save_for_later').attributes('aria-checked')).toBe('true')
    await wrapper.get('#save_for_later').trigger('click')
    expect(form.save_for_later).toBe(false)
    await wrapper.get('#save_for_later').trigger('click')
    expect(form.save_for_later).toBe(true)
    stop()
  })

  it.each([
    [{ database_fields_update: ['email'] }, 'save_for_later_off_update'],
    [{ signing_evidence_profile: 'protected' }, 'save_for_later_off_evidence'],
    [{ privacy_preset: 'protected' }, 'save_for_later_off_protected'],
  ])('locks save and continue later off, and says why, beside %o', async (values, reason) => {
    useTier('basic')
    const { wrapper, form } = render(FormSubmissionSettings, { save_for_later: true, ...values })
    const toggle = wrapper.get('#save_for_later')
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(toggle.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(t(`editor.form_settings.submission.${reason}`))
    await toggle.trigger('click')
    expect(form.save_for_later).toBe(true)
  })

  it('keeps create-record and success-page choices free and guards their paid alternatives', async () => {
    const { wrapper, form } = render(FormSubmissionSettings)
    const records = wrapper.findAll('#databaseAction [role="radio"]')
    await records[1].trigger('keydown', { key: 'Enter' })
    expectUpgrade('database_fields_update', 'lite')
    expect(form.database_fields_update).toBeNull()
    expect(records[0].attributes('aria-checked')).toBe('true')

    const afterSubmit = wrapper.findAll('#submissionMode [role="option"]')
    expect(afterSubmit[1].find('button').exists()).toBe(false)
    expect(afterSubmit[1].text()).toContain(t('plan_limits.plan_labels.lite'))
    await afterSubmit[1].trigger('focus')
    await afterSubmit[1].trigger('keydown', { key: 'Enter' })
    expectUpgrade('redirect_url', 'lite')
    expect(form.redirect_url).toBeNull()
    expect(afterSubmit[0].attributes('aria-selected')).toBe('true')
    expect(wrapper.find('input[name="success_cta_text"]').exists()).toBe(true)
  })
})

describe('available settings and contextual exclusions', () => {
  it('persists allowed CSS and SEO edits without an upgrade', async () => {
    useTier('pro')
    const code = render(FormCustomCode)
    expect(code.wrapper.find('[inert]').exists()).toBe(false)
    await code.wrapper.get('input[name="custom_css"]').setValue('body { color: navy; }')
    expect(code.form.custom_css).toBe('body { color: navy; }')
    const seo = render(FormCustomSeo)
    await seo.wrapper.get('input[name="page_title"]').setValue('Published title')
    expect(seo.form.seo_meta.page_title).toBe('Published title')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('hides deployment-disabled scripts but keeps CSS and hosted-domain prerequisites distinct', () => {
    flags.value.self_hosted = true
    const selfHosted = render(FormCustomCode, { custom_domain: null })
    expect(selfHosted.wrapper.find('input[name="custom_code"]').exists()).toBe(false)
    expect(selfHosted.wrapper.find('input[name="custom_css"]').exists()).toBe(true)
    flags.value.self_hosted = false
    useTier('pro')
    const hosted = render(FormCustomCode, { custom_domain: null })
    expect(hosted.wrapper.get('input[name="custom_code"]').attributes('disabled')).toBeDefined()
    expect(hosted.wrapper.find('[inert]').exists()).toBe(false)
  })

  it('uses the edited form entitlement even when the current workspace is Pro', async () => {
    const freeWorkspace = workspace.value
    useTier('pro', 2)
    const { wrapper } = render(FormCustomCode, { workspace: freeWorkspace })
    expect(wrapper.text()).toContain('Pro')
    await gate(wrapper, 'custom_css').get('button').trigger('click')
    expectUpgrade('custom_css', 'pro')
  })

  it('guards branding before mutating the form and preserves free logo controls', async () => {
    const { wrapper, form } = render(FormCustomization)
    await wrapper.get('[aria-controls="field-settings-group-design-branding"]').trigger('click')
    const writes: unknown[] = []
    const stop = watch(() => form.no_branding, value => writes.push(value), { flush: 'sync' })
    await wrapper.get('#no_branding').trigger('click')
    expectUpgrade('remove_branding', 'lite')
    expect(writes).toEqual([])
    await wrapper.get('input[name="logo_picture"]').setValue('https://assets.test/logo.png')
    expect(form.logo_picture).toBe('https://assets.test/logo.png')
    stop()
  })

  it('does not gate a custom domain on SEO or allow Lite to activate a Basic domain', async () => {
    useTier('lite')
    const { wrapper, form } = render(FormCustomSeo, { custom_domain: null })
    expect(wrapper.text()).toContain('Basic')
    await wrapper.get('select[name="custom_domain"]').setValue('forms.example.test')
    expect(form.custom_domain).toBeNull()
    expect(openUpgrade).toHaveBeenLastCalledWith({ type: 'plan_limit', code: 'custom_domain' })
    useTier('basic')
    await nextTick()
    openUpgrade.mockClear()
    await wrapper.get('select[name="custom_domain"]').setValue('forms.example.test')
    expect(form.custom_domain).toBe('forms.example.test')
    expect(openUpgrade).not.toHaveBeenCalled()
    flags.value.custom_domains = false
    await nextTick()
    expect(wrapper.find('select[name="custom_domain"]').exists()).toBe(false)
  })

  it('opens pricing from an empty domain selector and keeps admin domain setup outside the gate', async () => {
    workspace.value = { ...workspace.value, is_admin: true, custom_domains: [] }
    const { wrapper, form } = render(FormCustomSeo, { custom_domain: null })
    const domainGate = wrapper.findAllComponents(PlanFeatureGate).find(gate => gate.props('scenario') === 'custom_domain')!
    await domainGate.get(':scope > button').trigger('click')
    expectUpgrade('custom_domain', 'basic')
    expect(form.custom_domain).toBeNull()
    const manage = wrapper.findAll('button').find(button => button.text() === t('workspaces.settings.domains.title'))!
    expect(manage.element.closest('[inert]')).toBeNull()
    openUpgrade.mockClear()
    await manage.trigger('click')
    expect(openWorkspaceSettings).toHaveBeenCalledWith('domains')
    expect(openUpgrade).not.toHaveBeenCalled()
    workspace.value.is_admin = false
    await nextTick()
    expect(wrapper.findAll('button').some(button => button.text() === t('workspaces.settings.domains.title'))).toBe(false)
  })

  it('lets a downgraded workspace remove an existing custom domain', async () => {
    const { wrapper, form } = render(FormCustomSeo)
    const domainGate = wrapper.findAllComponents(PlanFeatureGate).find(gate => gate.props('scenario') === 'custom_domain')!
    expect(domainGate.find('[inert]').exists()).toBe(false)
    await wrapper.get('select[name="custom_domain"]').setValue('')
    expect(form.custom_domain).toBeNull()
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps submission modes synchronized with hydration and undo without resetting an unfinished choice', async () => {
    useTier('lite')
    const { wrapper, form } = render(FormSubmissionSettings)
    await wrapper.findAll('#databaseAction [role="radio"]')[1].trigger('click')
    expect(wrapper.find('select[name="database_fields_update"]').exists()).toBe(true)
    expect(form.database_fields_update).toBeNull()
    form.redirect_url = 'https://example.test/done'
    await nextTick()
    expect(wrapper.find('input[name="redirect_url"]').exists()).toBe(true)
    expect(wrapper.find('select[name="database_fields_update"]').exists()).toBe(true)
    form.redirect_url = null
    await nextTick()
    expect(wrapper.find('input[name="redirect_url"]').exists()).toBe(false)
    expect(wrapper.find('input[name="success_cta_text"]').exists()).toBe(true)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each(['meta_pixel', 'google_analytics', 'gtm'])('keeps %s visible and refuses activation before writing its tracking settings', async (provider) => {
    const { wrapper, form } = render(FormAnalyticsSettings)
    const writes: unknown[] = []
    const stop = watch(() => form.analytics, value => writes.push(JSON.stringify(value)), { deep: true, flush: 'sync' })
    const options = wrapper.findAll('#analytics-provider-options [role="radio"]')
    const index = ['meta_pixel', 'google_analytics', 'gtm'].indexOf(provider)
    await options[index].trigger('click')
    expectUpgrade('analytics', 'basic')
    expect(writes).toEqual([])
    expect(form.analytics).toEqual({ provider: null, tracking_id: null })
    stop()
  })

  it('keeps an existing locked analytics ID visible, but allows disabling tracking', async () => {
    const { wrapper, form } = render(FormAnalyticsSettings, {
      analytics: { provider: 'google_analytics', tracking_id: 'G-EXISTING' },
    })
    const preview = gate(wrapper, 'analytics')
    expect(preview.get('input').element.value).toBe('G-EXISTING')
    await preview.get('button').trigger('click')
    expectUpgrade('analytics', 'basic')
    await preview.get('input').setValue('G-LOCKED')
    expect(form.analytics.tracking_id).toBe('G-EXISTING')
    openUpgrade.mockClear()
    await wrapper.findAll('#analytics-provider-options [role="radio"]')[1].trigger('click')
    expect(form.analytics).toEqual({ provider: null, tracking_id: null })
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('preserves billing-disabled deployments instead of locking their settings', async () => {
    flags.value['billing.enabled'] = false
    const { wrapper, form } = render(FormCustomCode)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    await wrapper.get('input[name="custom_css"]').setValue('body { color: green; }')
    expect(form.custom_css).toBe('body { color: green; }')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})
