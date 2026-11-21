// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, reactive, ref, watch } from 'vue'
import type { Component } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import get from 'lodash/get'
import set from 'lodash/set'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, unknown>>({})
const flags = ref<Record<string, boolean>>({})
const locale = ref<'en' | 'he'>('en')
const openUpgrade = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback = false) => flags.value[key] ?? fallback,
  useFeatureFlagRef: (key: string, fallback = false) => computed(() => flags.value[key] ?? fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: vi.fn() }),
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
vi.mock('~/components/forms/heavy/RichTextAreaInput.client.vue', () => ({
  default: { name: 'RichTextAreaInput', template: '<textarea />' },
}))
vi.mock('~/components/forms/heavy/ImageInput.vue', () => ({
  default: { name: 'ImageInput', template: '<input />' },
}))
vi.mock('~/components/open/forms/components/form-logic-components/ConditionEditor.client.vue', () => ({
  default: { name: 'ConditionEditor', template: '<div class="condition-editor" />' },
}))

import FieldOptions from '../../components/open/forms/fields/components/FieldOptions.vue'
import SelectOptionEditor from '../../components/open/forms/fields/components/SelectOptionEditor.vue'
import RepeaterFieldOptions from '../../components/open/forms/fields/components/RepeaterFieldOptions.vue'
import BlockOptions from '../../components/open/forms/fields/components/BlockOptions.vue'
import PlanFeatureGate from '../../components/app/PlanFeatureGate.vue'
import ProTag from '../../components/app/ProTag.vue'

const ValueInput = defineComponent({
  props: ['name', 'form', 'modelValue', 'label', 'disabled', 'max'],
  emits: ['update:modelValue', 'blur'],
  setup(props, { emit, slots }) {
    return () => h('label', [
      props.label,
      h('input', {
        name: props.name,
        value: props.form ? get(props.form, props.name) : props.modelValue,
        disabled: props.disabled,
        max: props.max,
        onInput(event: Event) {
          if (!(event.target instanceof HTMLInputElement)) return
          if (props.form) set(props.form, props.name, event.target.value)
          else emit('update:modelValue', event.target.value)
        },
        onBlur: () => emit('blur'),
      }),
      slots.help?.(),
    ])
  },
})
const stubs = {
  InputWrapper: { template: '<div><slot name="label" /><slot /><slot name="help" /></div>' },
  UTooltip: { template: '<span><slot /></span>' },
  UCollapsible: { template: '<div><slot /><slot name="content" /></div>' },
  VueDraggable: { template: '<div><slot /></div>' },
  UButton: {
    props: ['label', 'disabled'],
    template: '<button type="button" :disabled="disabled"><slot>{{ label }}</slot></button>',
  },
  UCheckbox: {
    props: ['modelValue', 'name', 'disabled'],
    emits: ['update:modelValue'],
    template: '<input type="checkbox" :name="name" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />',
  },
  USwitch: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<button type="button" role="switch" :aria-checked="!!modelValue" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)" />',
  },
  UModal: {
    props: ['open'],
    template: '<section v-if="open" role="dialog"><slot name="body" /><slot name="footer" /></section>',
  },
  TextInput: ValueInput,
  TextAreaInput: ValueInput,
  ImageInput: ValueInput,
  CodeInput: ValueInput,
  RichTextAreaInput: ValueInput,
  SelectInput: {
    props: ['modelValue', 'form', 'name', 'options', 'disabled'],
    emits: ['update:modelValue'],
    template: '<select :name="name" :value="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :key="option.id || option.value" :value="option.id || option.value">{{ option.name }}</option></select>',
  },
  PdfDisplayOptions: true,
  InputMaskOptions: true,
  CopyContent: true,
  HiddenRequiredDisabled: true,
  EmailFieldSubmissionCopySettings: true,
  BlockMediaOptions: true,
  ComputedFieldOptions: true,
  PaymentFieldOptions: true,
  SelectOptionScores: { template: '<div data-testid="free-option-scores" />' },
  UAlert: true,
  Icon: true,
  UIcon: true,
}

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  const plan = FALLBACK_PLAN_MATRIX.tiers[tier]
  workspace.value = {
    id: 1,
    plan_tier: tier,
    features: { ...plan.features },
    limits: { ...plan.limits },
    max_file_size: plan.limits.file_size_bytes / 1000000,
  }
}

function render(component: Component, field: Record<string, unknown>, formValues: Record<string, unknown> = {}) {
  const form = reactive({
    id: 7,
    workspace_id: 1,
    presentation_style: 'classic',
    custom_domain: 'forms.example.test',
    properties: [field],
    ...formValues,
  })
  useWorkingFormStore().set(form)
  const wrapper = mount(component, {
    props: { field, form },
    attachTo: document.body,
    global: { stubs, mocks: { $t: t } },
  })
  wrappers.push(wrapper)
  return wrapper
}

function selectField(values: Record<string, unknown> = {}) {
  return reactive({
    id: 'choices',
    type: 'select',
    name: 'Your choice',
    select: { options: [{ id: 'first', name: 'First', image: 'https://assets.test/first.png' }] },
    ...values,
  })
}

function repeaterField() {
  return reactive({
    id: 'group',
    type: 'repeater',
    name: 'Line items',
    repeater: { fields: [{ id: 'amount', type: 'number', name: 'Amount', required: false }] },
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  useTier('free')
  flags.value = {
    'billing.enabled': true,
    'upstream_v2.select_option_images': true,
    repeatable_groups: true,
  }
  locale.value = 'en'
  openUpgrade.mockReset()
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe.each(['en', 'he'] as const)('paid field controls in %s', language => {
  beforeEach(() => { locale.value = language })

  it.each([
    ['secret_input', 'secret_input'],
    ['generates_uuid', 'generated_ids'],
    ['generates_auto_increment_id', 'generated_ids'],
  ])('keeps %s visible and checks Lite before changing any related field data', async (key, feature) => {
    const field = reactive({
      id: 'text',
      type: 'text',
      name: 'Reference',
      hidden: false,
      multi_lines: true,
      secret_input: false,
      generates_uuid: false,
      generates_auto_increment_id: false,
    })
    const wrapper = render(FieldOptions, field)
    const control = wrapper.get(`[data-setting="${key}"]`)
    expect(control.text()).toContain(t('plan_limits.plan_labels.lite'))
    expect(control.get('[role="switch"]').attributes('disabled')).toBeUndefined()
    const initial = JSON.stringify(field)
    const writes: string[] = []
    const stop = watch(field, () => writes.push(JSON.stringify(field)), { flush: 'sync', deep: true })
    await control.get('[role="switch"]').trigger('click')
    expect(openUpgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: feature, target_plan: 'lite' }),
      expect.any(Object),
    )
    expect(JSON.stringify(field)).toBe(initial)
    expect(writes).toEqual([])
    expect(control.get('[role="switch"]').attributes('aria-checked')).toBe('false')
    stop()
  })

  it('keeps image modes keyboard reachable without gating text options, scores or conditions', async () => {
    const field = selectField()
    const wrapper = render(SelectOptionEditor, field)
    const choices = wrapper.findAll('#option_display_mode [role="option"]')
    expect(choices).toHaveLength(3)
    expect(choices[1].text()).toContain(t('plan_limits.plan_labels.lite'))
    expect(choices[1].attributes('aria-disabled')).not.toBe('true')
    expect(choices[1].find('button').exists()).toBe(false)
    choices[0].element.focus()
    await wrapper.get('#option_display_mode').trigger('keydown', { key: 'ArrowRight' })
    await nextTick()
    expect(document.activeElement).toBe(choices[1].element)
    await wrapper.get('#option_display_mode').trigger('keydown', { key: 'Enter' })
    expect(openUpgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'file_upload', target_plan: 'lite' }),
      expect.any(Object),
    )
    expect(field.option_display_mode).toBeUndefined()
    expect(field.option_image_size).toBeUndefined()

    openUpgrade.mockClear()
    await wrapper.get('input[name="option_0_name"]').setValue('Renamed')
    await wrapper.get('#field-setting-allow_other').trigger('click')
    expect(field.select.options[0].name).toBe('Renamed')
    expect(field.allow_other).toBe(true)
    expect(wrapper.get('[data-testid="free-option-scores"]').element.closest('[inert]')).toBeNull()
    const conditions = wrapper.findAll('button[title]').find(button =>
      button.attributes('title') === t('editor.field_options.option_conditions_title'))!
    await conditions.trigger('click')
    expect(wrapper.find('[role="dialog"] .condition-editor').exists()).toBe(true)
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('file uploads and code blocks', () => {
  it('previews upload configuration while keeping the field identity editable', async () => {
    const field = reactive({ id: 'files', type: 'files', name: 'Attachment', multiple: false, max_file_size: 5 })
    const wrapper = render(FieldOptions, field)
    const gates = wrapper.findAllComponents(PlanFeatureGate)
    expect(gates).toHaveLength(2)
    expect(gates.every(gate => gate.props('feature') === 'file_upload')).toBe(true)
    await gates[0].get(':scope > button').trigger('click')
    expect(openUpgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'file_upload', target_plan: 'lite' }),
      expect.any(Object),
    )
    await wrapper.get('#field-setting-multiple').trigger('click')
    expect(field.multiple).toBe(false)
    openUpgrade.mockClear()
    await wrapper.get('input[name="name"]').setValue('Invoice')
    expect(field.name).toBe('Invoice')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each([[11, 'basic'], [26, 'pro'], [51, 'enterprise']] as const)(
    'targets the first plan covering a %i MB upload, before changing the saved limit',
    async (size, plan) => {
      useTier('lite')
      const field = reactive({ id: 'files', type: 'files', name: 'Attachment', max_file_size: 5 })
      const wrapper = render(FieldOptions, field)
      expect(wrapper.get('input[name="max_file_size"]').attributes('max')).toBe('100')
      await wrapper.get('input[name="max_file_size"]').setValue(String(size))
      expect(field.max_file_size).toBe(5)
      expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
        code: 'file_upload_size',
        target_plan: plan,
        current: size * 1000000,
      }))
      await wrapper.get('input[name="max_file_size"]').setValue('8')
      expect(Number(field.max_file_size)).toBe(8)
    },
  )

  it.each([
    { context: 'custom domain', selfHosted: false, codeEnabled: false, domain: 'forms.example.test' },
    { context: 'enabled self-hosted code', selfHosted: true, codeEnabled: true, domain: null },
    { context: 'custom-domain self-hosted code', selfHosted: true, codeEnabled: false, domain: 'forms.example.test' },
  ])('keeps HTML editing free with $context', async ({ selfHosted, codeEnabled, domain }) => {
    flags.value.self_hosted = selfHosted
    flags.value['custom_code.enable_self_hosted'] = codeEnabled
    const field = reactive({ id: 'code', type: 'nf-code', name: 'Embed', content: '<p>Saved</p>' })
    const wrapper = render(BlockOptions, field, { custom_domain: domain })
    expect(wrapper.findComponent(PlanFeatureGate).exists()).toBe(false)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.get('input[name="content"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('input[name="content"]').setValue('<p>Updated</p>')
    expect(field.content).toBe('<p>Updated</p>')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('refuses unsafe HTML writes before mutation, including a stale open editor', async () => {
    const field = reactive({ id: 'code', type: 'nf-code', name: 'Embed', content: '<p>Saved</p>' })
    const wrapper = render(BlockOptions, field, { custom_domain: null })
    const alert = vi.spyOn(useWorkingFormStore(), 'showCustomCodeDisabledAlert').mockImplementation(() => {})
    const editor = wrapper.findAllComponents(ValueInput).find(input => input.props('name') === 'content')!
    const writes: string[] = []
    const stop = watch(() => field.content, value => writes.push(value), { flush: 'sync' })
    expect(wrapper.get('input[name="content"]').attributes('disabled')).toBeDefined()
    editor.props('form').content = '<p>Unsafe</p>'
    expect(field.content).toBe('<p>Saved</p>')
    expect(writes).toEqual([])
    expect(alert).toHaveBeenCalledTimes(1)

    wrapper.props('form').custom_domain = 'forms.example.test'
    await nextTick()
    expect(wrapper.get('input[name="content"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('input[name="content"]').setValue('<p>Allowed</p>')
    expect(writes).toEqual(['<p>Allowed</p>'])

    wrapper.props('form').custom_domain = null
    await nextTick()
    editor.props('form').content = '<p>Stale</p>'
    expect(field.content).toBe('<p>Allowed</p>')
    expect(writes).toEqual(['<p>Allowed</p>'])
    expect(alert).toHaveBeenCalledTimes(2)
    expect(openUpgrade).not.toHaveBeenCalled()
    stop()
    alert.mockRestore()
  })

  it('hides HTML configuration when self-hosted safety disables it', () => {
    flags.value.self_hosted = true
    flags.value['custom_code.enable_self_hosted'] = false
    const field = reactive({ id: 'code', type: 'nf-code', name: 'Embed', content: '<p>Saved</p>' })
    const wrapper = render(BlockOptions, field, { custom_domain: null })
    expect(wrapper.find('input[name="content"]').exists()).toBe(false)
    expect(wrapper.findComponent(PlanFeatureGate).exists()).toBe(false)
    expect(field.content).toBe('<p>Saved</p>')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('saved image configurations and repeater children', () => {
  it.each(['select', 'multi_select'])('keeps %s suggestions discoverable only in their supported top-level scope', async type => {
    const field = selectField({ type, [type]: { options: [{ id: 'first', name: 'First' }] } })
    const wrapper = render(SelectOptionEditor, field)
    const suggestions = '[data-setting="suggest_past_answers"]'
    expect(wrapper.find(suggestions).exists()).toBe(true)
    expect(wrapper.get(`${suggestions} [role="switch"]`).attributes('disabled')).toBeDefined()
    field.allow_creation = true
    await nextTick()
    expect(wrapper.find(suggestions).exists()).toBe(true)
    await wrapper.setProps({ repeaterId: 'group' })
    expect(wrapper.find(suggestions).exists()).toBe(false)
    field.allow_creation = false
    await nextTick()
    expect(wrapper.find(suggestions).exists()).toBe(false)
    await wrapper.setProps({ repeaterId: null })
    expect(wrapper.find(suggestions).exists()).toBe(true)
  })

  it('keeps locked images visible, refuses image edits, and permits returning to text-only', async () => {
    const field = selectField({ option_display_mode: 'text_and_image', option_image_size: 'md' })
    const wrapper = render(SelectOptionEditor, field)
    expect(wrapper.findAllComponents(PlanFeatureGate)).toHaveLength(2)
    const image = wrapper.get('input[name="option_0_image"]')
    expect(image.element.value).toBe('https://assets.test/first.png')
    await image.setValue('https://assets.test/locked.png')
    expect(field.select.options[0].image).toBe('https://assets.test/first.png')
    expect(openUpgrade).toHaveBeenCalled()
    openUpgrade.mockClear()
    await wrapper.findAll('#option_display_mode [role="option"]')[0].trigger('click')
    expect(field.option_display_mode).toBe('text_only')
    expect(wrapper.findAllComponents(PlanFeatureGate)).toHaveLength(0)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('hides deployment-disabled image controls, not their free option editor', async () => {
    flags.value['upstream_v2.select_option_images'] = false
    const field = selectField({ option_display_mode: 'text_and_image' })
    const wrapper = render(SelectOptionEditor, field)
    expect(wrapper.find('#option_display_mode').exists()).toBe(false)
    expect(wrapper.find('input[name="option_0_image"]').exists()).toBe(false)
    await wrapper.get('input[name="option_0_name"]').setValue('Available')
    expect(field.select.options[0].name).toBe('Available')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each(['en', 'he'] as const)('keeps existing group edits usable after a downgrade in %s', async language => {
    locale.value = language
    useTier('lite')
    const field = repeaterField()
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [{ id: 'invoice', type: 'number', name: 'Invoice total' }, field],
    })
    const initial = JSON.stringify(field)
    useTier('free')
    await nextTick()
    expect(JSON.stringify(field)).toBe(initial)
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)

    await wrapper.get('input[name="repeater_child_name_amount"]').setValue('Net amount')
    await wrapper.get('input[name="repeater_child_required_amount"]').setValue(true)
    await wrapper.get('input[name="repeater_add_label"]').setValue('Add line')
    await wrapper.get('input[name="repeater_entry_label"]').setValue('Line')
    await wrapper.get('input[name="repeater_min_entries"]').setValue('2')
    await wrapper.get('input[name="repeater_max_entries"]').setValue('5')
    expect(field.repeater.fields[0]).toMatchObject({ id: 'amount', name: 'Net amount', required: true })
    expect(field).toMatchObject({ add_label: 'Add line', entry_label: 'Line', min_entries: '2', max_entries: '5' })

    await wrapper.get('input[name="repeater_totals_enabled"]').setValue(true)
    await wrapper.get('input[name="repeater_total_label"]').setValue('Total')
    await wrapper.get('input[name="repeater_total_match_enabled"]').setValue(true)
    expect(field).toMatchObject({ total_field: 'amount', total_label: 'Total', total_must_equal: 'invoice' })
    await wrapper.get('select[name="repeater_child_type_amount"]').setValue('text')
    expect(field.repeater.fields[0]).toMatchObject({ id: 'amount', type: 'text' })
    expect(field).toMatchObject({ total_field: null, total_label: null, total_must_equal: null })
    const remove = wrapper.findAll('button').find(button =>
      button.attributes('aria-label') === t('editor.field_options.repeater.remove_field', { name: 'Net amount' }))!
    await remove.trigger('click')
    expect(field.repeater.fields).toEqual([])
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('allows rebuilding an existing empty group without requiring Lite again', async () => {
    const field = reactive({ id: 'group', type: 'repeater', name: 'Line items' })
    const wrapper = render(RepeaterFieldOptions, field)
    expect(field.repeater).toEqual({ fields: [] })
    const starter = wrapper.findAll('button').find(button =>
      button.text() === t('editor.field_options.repeater.starter.category_amount'))!
    await starter.trigger('click')
    expect(field.repeater.fields.map(child => child.type)).toEqual(['select', 'number'])
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('allows adding and reordering children in a grandfathered group', async () => {
    const field = repeaterField()
    const wrapper = render(RepeaterFieldOptions, field)
    const add = wrapper.findAll('button').find(button =>
      button.text() === t('editor.field_options.repeater.add_field'))!
    await add.trigger('click')
    expect(field.repeater.fields).toHaveLength(2)
    const addedId = field.repeater.fields[1].id
    const move = wrapper.findAll('button').filter(button =>
      button.attributes('aria-label') === t('editor.field_options.repeater.move_up'))
    expect(move[0].attributes('disabled')).toBeDefined()
    await move[1].trigger('click')
    expect(field.repeater.fields.map(child => child.id)).toEqual([addedId, 'amount'])
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not grandfather independent image entitlements inside saved groups', async () => {
    const child = selectField()
    const field = reactive({ id: 'group', type: 'repeater', name: 'Line items', repeater: { fields: [child] } })
    const wrapper = render(RepeaterFieldOptions, field)
    const mode = wrapper.get('#option_display_mode')
    expect(mode.element.closest('[inert]')).toBeNull()
    const imageChoice = mode.findAll('[role="option"]')[1]
    expect(imageChoice.text()).toContain('Lite')
    await imageChoice.trigger('click')
    expect(child.option_display_mode).toBeUndefined()
    expect(openUpgrade).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'file_upload', target_plan: 'lite' }),
      expect.any(Object),
    )
    openUpgrade.mockClear()
    await wrapper.get(`input[name="type-select-group-${child.id}-option-0-name"]`).setValue('Available')
    expect(child.select.options[0].name).toBe('Available')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('checks the whole-form field cap when adding a repeater child', async () => {
    const field = repeaterField()
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [...Array.from({ length: 28 }, (_, index) => ({ id: `field-${index}`, type: 'text' })), field],
    })
    const add = wrapper.findAll('button').find(button =>
      button.text().startsWith(t('editor.field_options.repeater.add_field')))!
    expect(add.text()).toContain('Lite')
    expect(add.attributes('disabled')).toBeUndefined()
    await add.trigger('click')
    expect(field.repeater.fields).toHaveLength(1)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'fields_per_form',
      target_plan: 'lite',
      limit: 30,
      current: 31,
    }))
  })

  it('counts other repeaters and their children without counting layout blocks', async () => {
    const field = repeaterField()
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [
        ...Array.from({ length: 24 }, (_, index) => ({ id: `field-${index}`, type: 'text' })),
        { id: 'heading', type: 'nf-text' },
        { id: 'page', type: 'nf-page-break' },
        {
          id: 'other-group',
          type: 'repeater',
          repeater: { fields: [{ type: 'text' }, { type: 'number' }, { type: 'email' }] },
        },
        field,
      ],
    })
    const add = wrapper.findAll('button').find(button =>
      button.text().startsWith(t('editor.field_options.repeater.add_field')))!
    const writes: string[] = []
    const stop = watch(field, () => writes.push(JSON.stringify(field)), { flush: 'sync', deep: true })
    await add.trigger('click')
    expect(writes).toEqual([])
    expect(field.repeater.fields).toHaveLength(1)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'fields_per_form', target_plan: 'lite', limit: 30, current: 31,
    }))
    stop()
  })

  it('permits the thirtieth question and ignores decorative blocks for the cap', async () => {
    const field = repeaterField()
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [
        ...Array.from({ length: 27 }, (_, index) => ({ id: `field-${index}`, type: 'text' })),
        { id: 'heading', type: 'nf-text' },
        { id: 'page', type: 'nf-page-break' },
        field,
      ],
    })
    const add = wrapper.findAll('button').find(button =>
      button.text() === t('editor.field_options.repeater.add_field'))!
    expect(add.findComponent(ProTag).exists()).toBe(false)
    await add.trigger('click')
    expect(field.repeater.fields).toHaveLength(2)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not impose billing caps on a billing-disabled deployment', async () => {
    flags.value['billing.enabled'] = false
    const field = repeaterField()
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [...Array.from({ length: 28 }, (_, index) => ({ id: `field-${index}`, type: 'text' })), field],
    })
    const add = wrapper.findAll('button').find(button =>
      button.text() === t('editor.field_options.repeater.add_field'))!
    await add.trigger('click')
    expect(field.repeater.fields).toHaveLength(2)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not advertise an upgrade past the structural child-field ceiling', async () => {
    const field = reactive({
      id: 'group',
      type: 'repeater',
      name: 'Line items',
      repeater: {
        fields: Array.from({ length: 10 }, (_, index) => ({ id: `child-${index}`, type: 'text', name: `Item ${index}` })),
      },
    })
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [...Array.from({ length: 20 }, (_, index) => ({ id: `field-${index}`, type: 'text' })), field],
    })
    const add = wrapper.findAll('button').find(button =>
      button.text() === t('editor.field_options.repeater.add_field'))!
    expect(add.attributes('disabled')).toBeDefined()
    expect(add.findComponent(ProTag).exists()).toBe(false)
    expect(wrapper.text()).toContain(t('editor.field_options.repeater.at_field_limit', { max: 10 }))
    await add.trigger('click')
    expect(field.repeater.fields).toHaveLength(10)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('badges only starters that exceed the field cap and leaves a smaller starter usable', async () => {
    const field = reactive({ id: 'group', type: 'repeater', name: 'Line items', repeater: { fields: [] } })
    const wrapper = render(RepeaterFieldOptions, field, {
      properties: [...Array.from({ length: 28 }, (_, index) => ({ id: `field-${index}`, type: 'text' })), field],
    })
    const large = wrapper.findAll('button').find(button =>
      button.text().startsWith(t('editor.field_options.repeater.starter.category_amount')))!
    expect(large.text()).toContain('Lite')
    await large.trigger('click')
    expect(field.repeater.fields).toHaveLength(0)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'fields_per_form', target_plan: 'lite', current: 31,
    }))
    const small = wrapper.findAll('button').find(button =>
      button.text() === t('editor.field_options.repeater.starter.blank'))!
    openUpgrade.mockClear()
    await small.trigger('click')
    expect(field.repeater.fields).toHaveLength(1)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('hides a deployment-disabled repeater without initializing it', () => {
    useTier('basic')
    flags.value.repeatable_groups = false
    const field = reactive({ id: 'group', type: 'repeater', name: 'Line items' })
    const wrapper = render(RepeaterFieldOptions, field)
    expect(wrapper.find('input[name="repeater_add_label"]').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(field.repeater).toBeUndefined()
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps supported focused item-list settings editable', () => {
    useTier('basic')
    const field = reactive({ id: 'group', type: 'repeater', name: 'Line items' })
    const wrapper = render(RepeaterFieldOptions, field, { presentation_style: 'focused' })
    expect(wrapper.find('input[name="repeater_add_label"]').exists()).toBe(true)
    expect(field.repeater).toEqual({ fields: [] })
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not render payment configuration when the deployment disables payments', () => {
    const wrapper = render(FieldOptions, reactive({ id: 'payment', type: 'payment', name: 'Payment' }))
    expect(wrapper.findComponent({ name: 'PaymentFieldOptions' }).exists()).toBe(false)
    expect(wrapper.findAllComponents(ProTag)).toHaveLength(0)
  })
})
