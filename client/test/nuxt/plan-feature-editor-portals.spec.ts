// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, reactive, ref, Teleport, watch } from 'vue'
import type { Component } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { inputProps, useFormInput } from '~/components/forms/useFormInput'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, unknown>>({})
const flags = ref<Record<string, boolean>>({})
const openUpgrade = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const controls = new Map<string, { write: (value: unknown) => void }>()
const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback = false) => flags.value[key] ?? fallback,
  useFeatureFlagRef: (key: string, fallback = false) => computed(() => flags.value[key] ?? fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
  handlePlanLimitError: () => false,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn(), openWorkspaceSettings: vi.fn() }),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: vi.fn() }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({ list: () => ({ data: ref([]), isPending: ref(false) }) }),
}))
vi.mock('~/composables/query/forms/usePastAnswerSuggestions', () => ({
  usePastAnswerSuggestions: () => ({
    query: { isLoading: ref(false), isError: ref(false) },
    forField: () => ref([]),
    dismissedCount: () => ref(0),
    isParticipating: () => ref(false),
    dismiss: { mutate: vi.fn() },
    restore: { mutate: vi.fn() },
  }),
}))
vi.mock('~/components/forms/heavy/CodeInput.client.vue', () => ({
  default: { name: 'CodeInput', template: '<input />' },
}))
vi.mock('~/components/forms/heavy/ImageInput.vue', () => ({
  default: { name: 'ImageInput', template: '<input />' },
}))
vi.mock('~/components/forms/heavy/RichTextAreaInput.client.vue', () => ({
  default: { name: 'RichTextAreaInput', template: '<textarea />' },
}))

import FormCustomCode from '../../components/open/forms/components/form-components/FormCustomCode.vue'
import FormCustomSeo from '../../components/open/forms/components/form-components/FormCustomSeo.vue'
import FormSubmissionSettings from '../../components/open/forms/components/form-components/FormSubmissionSettings.vue'
import FieldOptions from '../../components/open/forms/fields/components/FieldOptions.vue'
import SelectOptionEditor from '../../components/open/forms/fields/components/SelectOptionEditor.vue'
import RepeaterFieldOptions from '../../components/open/forms/fields/components/RepeaterFieldOptions.vue'
import BlockOptions from '../../components/open/forms/fields/components/BlockOptions.vue'
import PlanFeatureGate from '../../components/app/PlanFeatureGate.vue'

// Keep the real write-before-emit input contract and put the editor outside the
// gate's DOM, as the production dropdowns, image dialogs and fullscreen editors do.
const PortalInput = defineComponent({
  props: inputProps,
  emits: ['update:modelValue'],
  setup(props, context) {
    const open = ref(false)
    const { compVal } = useFormInput(props, context)
    const write = (value: unknown) => { compVal.value = value }
    const instance = { write }
    controls.set(props.name, instance)
    onBeforeUnmount(() => {
      if (controls.get(props.name) === instance) controls.delete(props.name)
    })
    return () => h('div', [
      context.slots.label?.(),
      h('button', {
        type: 'button',
        'data-open-portal': props.name,
        disabled: props.disabled,
        onClick: () => { open.value = true },
      }, props.label || props.name),
      h('span', String(compVal.value ?? '')),
      open.value ? h(Teleport, { to: 'body' }, h('section', {
        role: 'dialog',
        'data-editor-portal': props.name,
      }, [
        h('input', {
          value: String(compVal.value ?? ''),
          onInput: (event: Event) => {
            if (event.target instanceof HTMLInputElement) write(event.target.value)
          },
        }),
        h('button', { type: 'button', onClick: () => { open.value = false } }, 'Close'),
      ])) : null,
    ])
  },
})

const TextInput = defineComponent({
  props: inputProps,
  emits: ['update:modelValue'],
  setup(props, context) {
    const { compVal } = useFormInput(props, context)
    return () => h('label', [
      props.label,
      h('input', {
        name: props.name,
        value: compVal.value,
        onInput: (event: Event) => {
          if (event.target instanceof HTMLInputElement) compVal.value = event.target.value
        },
      }),
      context.slots.label?.(),
      context.slots.help?.(),
    ])
  },
})

const section = { template: '<section><slot name="badge" /><slot /><slot name="actions" /></section>' }
const stubs = {
  VForm: { template: '<form @submit.prevent><slot /></form>' },
  InputWrapper: { template: '<div><slot name="label" /><slot /><slot name="help" /></div>' },
  SettingsSection: section,
  SettingsTabHeader: section,
  SettingsReveal: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
  UCollapsible: { template: '<div><slot /><slot name="content" /></div>' },
  UTooltip: { template: '<span><slot /></span>' },
  UButton: {
    props: ['label', 'disabled'],
    template: '<button type="button" :disabled="disabled"><slot>{{ label }}</slot></button>',
  },
  USwitch: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<button type="button" role="switch" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)" />',
  },
  UCheckbox: true,
  UAlert: true,
  UModal: true,
  Icon: true,
  UIcon: true,
  VueDraggable: { template: '<div><slot /></div>' },
  TextInput,
  TextAreaInput: TextInput,
  CodeInput: PortalInput,
  ImageInput: PortalInput,
  SelectInput: PortalInput,
  MentionInput: PortalInput,
  FileInput: PortalInput,
  RichTextAreaInput: true,
  SeoPreview: true,
  SeoCharacterMeter: true,
  SigningFlowBuilder: true,
  PdfDisplayOptions: true,
  InputMaskOptions: true,
  CopyContent: true,
  HiddenRequiredDisabled: true,
  EmailFieldSubmissionCopySettings: true,
  BlockMediaOptions: true,
  ComputedFieldOptions: true,
  PaymentFieldOptions: true,
  SelectOptionScores: true,
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  const plan = FALLBACK_PLAN_MATRIX.tiers[tier]
  workspace.value = {
    id: 1,
    plan_tier: tier,
    features: { ...plan.features },
    limits: { ...plan.limits },
    custom_domains: ['forms.example.test'],
    max_file_size: plan.limits.file_size_bytes / 1000000,
  }
}

function mountSurface(component: Component, values: Record<string, unknown> = {}, field?: Record<string, unknown>) {
  const store = useWorkingFormStore()
  const selected = field ? reactive(field) : null
  store.set({
    id: 7,
    workspace_id: 1,
    title: 'Portal form',
    slug: 'portal-form',
    properties: selected ? [selected] : [{ id: 'email', type: 'email', name: 'Email' }],
    presentation_style: 'classic',
    custom_domain: 'forms.example.test',
    custom_code: '<script>void 0</script>',
    custom_css: 'body { color: black; }',
    seo_meta: { page_title: 'Saved', page_description: null, page_thumbnail: null, page_favicon: null },
    database_fields_update: null,
    redirect_url: null,
    editable_submissions: false,
    ...values,
  })
  const wrapper = mount(component, {
    props: selected ? { field: selected, form: store.content } : {},
    attachTo: document.body,
    global: { stubs, mocks: { $t: t } },
  })
  wrappers.push(wrapper)
  return { wrapper, form: store.content, field: selected }
}

function control(name: string) {
  const instance = controls.get(name)
  expect(instance, `Mounted portal control: ${name}`).toBeDefined()
  return instance!
}

function portal(name: string) {
  return document.querySelector(`[data-editor-portal="${name}"]`)
}

beforeEach(() => {
  setActivePinia(createPinia())
  useTier('pro')
  flags.value = {
    'billing.enabled': true,
    custom_domains: true,
    repeatable_groups: true,
    'upstream_v2.select_option_images': true,
  }
  openUpgrade.mockReset()
  controls.clear()
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  expect(document.querySelector('[data-editor-portal]')).toBeNull()
  expect(controls.size).toBe(0)
})

describe('paid controls with already-open portals', () => {
  it.each([
    { component: FormCustomCode, name: 'custom_code', feature: 'custom_code', values: {}, attempted: '<script>changed</script>' },
    { component: FormCustomCode, name: 'custom_css', feature: 'custom_css', values: {}, attempted: 'body { color: red; }' },
    { component: FormCustomSeo, name: 'page_thumbnail', feature: 'seo_meta', values: {}, attempted: 'https://images.test/new.png' },
    { component: FormCustomSeo, name: 'page_favicon', feature: 'seo_meta', values: {}, attempted: 'https://images.test/new.png' },
    {
      component: FormSubmissionSettings,
      name: 'database_fields_update',
      feature: 'database_fields_update',
      values: { database_fields_update: ['email'] },
      attempted: ['other'],
    },
    {
      component: FormSubmissionSettings,
      name: 'redirect_url',
      feature: 'redirect_url',
      values: { redirect_url: 'https://example.test/thanks' },
      attempted: 'https://example.test/changed',
    },
  ])('closes $name on actual entitlement loss without a write', async ({ component, name, feature, values, attempted }) => {
    const { wrapper, form } = mountSurface(component, values)
    expect(wrapper.findAllComponents(PlanFeatureGate).length).toBeGreaterThan(0)
    const originalControl = control(name)
    const staleWrite = originalControl.write
    await wrapper.get(`[data-open-portal="${name}"]`).trigger('click')
    expect(portal(name)).not.toBeNull()
    expect(wrapper.element.contains(portal(name))).toBe(false)
    const original = JSON.stringify(form)
    const writes: string[] = []
    const stop = watch(form, () => writes.push(JSON.stringify(form)), { deep: true, flush: 'sync' })

    workspace.value = {
      ...workspace.value,
      features: { ...FALLBACK_PLAN_MATRIX.tiers.pro.features, [feature]: false },
    }
    await nextTick()
    expect(portal(name)).toBeNull()
    expect(control(name)).not.toBe(originalControl)
    expect(JSON.stringify(form)).toBe(original)
    expect(writes).toEqual([])
    expect(openUpgrade).not.toHaveBeenCalled()

    staleWrite(attempted)
    expect(JSON.stringify(form)).toBe(original)
    expect(writes).toEqual([])
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ code: feature }), expect.any(Object))
    stop()
  })

  it('closes the domain menu on downgrade while keeping removal available', async () => {
    const { wrapper, form } = mountSurface(FormCustomSeo)
    await wrapper.get('[data-open-portal="custom_domain"]').trigger('click')
    expect(portal('custom_domain')).not.toBeNull()
    const original = JSON.stringify(form)
    useTier('lite')
    await nextTick()
    expect(portal('custom_domain')).toBeNull()
    expect(JSON.stringify(form)).toBe(original)
    expect(wrapper.get('[data-open-portal="custom_domain"]').element.closest('[inert]')).toBeNull()
    control('custom_domain').write(null)
    expect(form.custom_domain).toBeNull()
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('closes the upload-prefill control on downgrade without removing its saved files', async () => {
    const { wrapper, field } = mountSurface(FieldOptions, {}, {
      id: 'files', type: 'files', name: 'Upload', multiple: false, prefill: ['saved-file.pdf'],
    })
    await wrapper.get('[data-open-portal="prefill"]').trigger('click')
    expect(portal('prefill')).not.toBeNull()
    const original = JSON.stringify(field)
    useTier('free')
    await nextTick()
    expect(portal('prefill')).toBeNull()
    expect(JSON.stringify(field)).toBe(original)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each(['standalone', 'repeater'] as const)('closes a %s choice-image dialog without remounting free option text', async kind => {
    const choice = {
      id: 'choice', type: 'select', name: 'Choice', option_display_mode: 'text_and_image',
      select: { options: [{ id: 'first', name: 'First', image: 'https://images.test/saved.png' }] },
    }
    const field = kind === 'standalone'
      ? choice
      : { id: 'group', type: 'repeater', name: 'Saved items', repeater: { fields: [choice] } }
    const { wrapper, form } = mountSurface(kind === 'standalone' ? SelectOptionEditor : RepeaterFieldOptions, {}, field)
    const textName = kind === 'standalone' ? 'option_0_name' : 'type-select-group-choice-option-0-name'
    const imageName = kind === 'standalone' ? 'option_0_image' : 'type-select-group-choice-option-0-image'
    const text = wrapper.get(`input[name="${textName}"]`).element
    await wrapper.get(`[data-open-portal="${imageName}"]`).trigger('click')
    expect(portal(imageName)).not.toBeNull()
    const original = JSON.stringify(form)
    useTier('free')
    await nextTick()
    expect(portal(imageName)).toBeNull()
    expect(JSON.stringify(form)).toBe(original)
    expect(wrapper.get(`input[name="${textName}"]`).element).toBe(text)
    expect(text.closest('[inert]')).toBeNull()
    await wrapper.get(`input[name="${textName}"]`).setValue('Renamed')
    expect(choice.select.options[0].name).toBe('Renamed')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('contextual portal lifecycle', () => {
  it.each(['form-code', 'html-block'] as const)('closes %s when its domain prerequisite disappears', async kind => {
    const field = { id: 'code', type: 'nf-code', name: 'HTML', content: '<p>Saved</p>' }
    const { wrapper, form } = kind === 'form-code'
      ? mountSurface(FormCustomCode)
      : mountSurface(BlockOptions, {}, field)
    const name = kind === 'form-code' ? 'custom_code' : 'content'
    await wrapper.get(`[data-open-portal="${name}"]`).trigger('click')
    expect(portal(name)).not.toBeNull()
    const originalCode = kind === 'form-code' ? form.custom_code : field.content
    form.custom_domain = null
    await nextTick()
    expect(portal(name)).toBeNull()
    expect(kind === 'form-code' ? form.custom_code : field.content).toBe(originalCode)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not close an image dialog when a different plan still grants SEO', async () => {
    const { wrapper, form } = mountSurface(FormCustomSeo)
    await wrapper.get('[data-open-portal="page_thumbnail"]').trigger('click')
    const originalPortal = portal('page_thumbnail')
    const originalControl = control('page_thumbnail')
    useTier('basic')
    await nextTick()
    expect(portal('page_thumbnail')).toBe(originalPortal)
    expect(control('page_thumbnail')).toBe(originalControl)
    control('page_thumbnail').write('https://images.test/allowed.png')
    expect(form.seo_meta.page_thumbnail).toBe('https://images.test/allowed.png')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps an allowed CSS editor open when only script permission is removed', async () => {
    const { wrapper, form } = mountSurface(FormCustomCode)
    await wrapper.get('[data-open-portal="custom_css"]').trigger('click')
    const originalPortal = portal('custom_css')
    workspace.value = {
      ...workspace.value,
      features: { ...FALLBACK_PLAN_MATRIX.tiers.pro.features, custom_code: false },
    }
    await nextTick()
    expect(portal('custom_css')).toBe(originalPortal)
    control('custom_css').write('body { color: green; }')
    expect(form.custom_css).toBe('body { color: green; }')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})
