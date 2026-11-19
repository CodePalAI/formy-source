// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import RepeaterFieldOptions from '~/components/open/forms/fields/components/RepeaterFieldOptions.vue'
import { translateHe } from '../support/i18n'

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1 }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (_key: string, fallback = false) => fallback,
  useFeatureFlagRef: (_key: string, fallback = false) => ref(fallback),
}))
/**
 * The authoring panel for a repeatable group, mounted for real.
 *
 * The failures worth catching here are the quiet ones: a total left pointing
 * at a field the author deleted, which then validates against nothing; a
 * starting configuration offered next to work the author already did, where
 * one click replaces it; a dropdown whose choices vanish because its type
 * changed and came back.
 */

const translate = (key: string, params?: Record<string, unknown>) => translateHe(key, params)

const form = (properties: Array<Record<string, unknown>> = []) => ({
  language: 'he',
  properties: [
    { id: 'invoice', type: 'number', name: 'סכום החשבונית' },
    { id: 'group-1', type: 'repeater', name: 'חלוקה תקציבית' },
    ...properties,
  ],
})

const groupField = (overrides: Record<string, unknown> = {}) => ({
  id: 'group-1',
  type: 'repeater',
  name: 'חלוקה תקציבית',
  repeater: { fields: [] },
  ...overrides,
})

const FormSelect = {
  props: ['modelValue', 'form', 'id', 'label', 'name', 'options', 'disableOptions'],
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return {
      change(event) {
        const value = event.target.value
        if (props.form) props.form[props.name] = value
        emit('update:modelValue', value)
      },
    }
  },
  template: '<label :data-name="name">{{ label }}<select :id="id" :value="form ? form[name] : modelValue" @change="change"><option v-for="o in options" :key="o.value" :value="o.value" :disabled="disableOptions?.includes(o.value)">{{ o.name }}</option></select></label>',
}

const mountPanel = (field: Record<string, unknown>, formConfig = form()) => mount(RepeaterFieldOptions, {
  props: { field: reactive(field), form: reactive(formConfig) },
  global: {
    mocks: { $t: translate },
    stubs: {
      Icon: true,
      UIcon: true,
      UAlert: { props: ['description'], template: '<div class="alert">{{ description }}</div>' },
      UButton: {
        props: ['label', 'disabled'],
        emits: ['click'],
        template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot />{{ label }}</button>',
      },
      UCheckbox: {
        props: ['modelValue', 'label', 'disabled', 'name'],
        template: '<label :data-name="name"><input type="checkbox" :disabled="disabled" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
      },
      UCollapsible: { name: 'UCollapsible', props: ['open'], template: '<div><slot /><slot name="content" /></div>' },
      FieldSettingsGroup: { props: ['description'], template: '<section>{{ description }}<slot /></section>' },
      UTooltip: { template: '<div><slot /></div>' },
      UDropdownMenu: {
        props: ['items'],
        template: '<div><slot /><template v-for="group in items"><button v-for="item in group" @click="item.onSelect()">{{ item.label }}</button></template></div>',
      },
      SelectOptionEditor: { props: ['field'], template: '<div class="option-editor" />' },
      'text-input': {
        props: ['modelValue', 'label', 'name'],
        template: '<label :data-name="name">{{ label }}<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
      },
      'select-input': FormSelect,
      'flat-select-input': FormSelect,
      'toggle-switch-input': true,
    },
  },
})

const control = (wrapper: ReturnType<typeof mountPanel>, name: string) =>
  wrapper.find(`[data-name="${name}"]`)

describe('RepeaterFieldOptions (mounted)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  it('creates the container a group needs before anything writes into it', () => {
    const field = { id: 'group-1', type: 'repeater', name: 'חלוקה' }
    mountPanel(field)

    expect(field.repeater).toEqual({ fields: [] })
  })

  it('leaves other field types untouched', () => {
    // The panel's `v-if` sits on its own root, so `<script setup>` still runs
    // for whichever field the author opened. An unguarded seed put an empty
    // group container onto every text and date field in the form.
    const field = { id: 'note', type: 'text', name: 'הערה' }
    mountPanel(field)

    expect(field.repeater).toBeUndefined()
  })

  it('does not offer browser saving in the child field editor', () => {
    const wrapper = mountPanel(groupField({ repeater: { fields: [
      { id: 'name', name: 'שם', type: 'text' },
      { id: 'email', name: 'אימייל', type: 'email' },
      { id: 'phone', name: 'טלפון', type: 'phone_number' },
    ] } }))
    expect(wrapper.find('[data-setting="remember_on_device"]').exists()).toBe(false)
    expect(wrapper.find('[name="remember_on_device"]').exists()).toBe(false)
    wrapper.props('field').repeater.fields.forEach((child) => {
      expect(child).not.toHaveProperty('remember_on_device')
    })
    wrapper.unmount()
  })

  it.each([
    { id: 'report', type: 'computed', name: 'סכום לדוח', formula: '1' },
    { id: 'internal', type: 'text', name: 'ערך פנימי', hidden: true },
  ])('explains why a group with only $type values cannot be filled', async (child) => {
    const wrapper = mountPanel(groupField({ repeater: { fields: [child] } }))
    const warning = translate('editor.field_options.repeater.needs_visible_input')
    expect(wrapper.text()).toContain(warning)
    wrapper.props('field').repeater.fields.push({ id: 'amount', type: 'number', name: 'סכום' })
    await nextTick()
    expect(wrapper.text()).not.toContain(warning)
  })

  it('offers starting configurations only while the group is empty', async () => {
    const field = groupField()
    const wrapper = mountPanel(field)

    expect(wrapper.text()).toContain('סעיף וסכום')

    await wrapper.findAll('button').find(button => button.text().includes('סעיף וסכום'))!.trigger('click')
    await nextTick()

    expect(field.repeater.fields.map((child: Record<string, unknown>) => child.type)).toEqual(['select', 'number'])
    // Gone once there is work to lose.
    expect(wrapper.text()).not.toContain('סעיף וסכום')
  })

  it('keeps configured children compact and opens only the selected settings', async () => {
    const wrapper = mountPanel(groupField({
      repeater: { fields: [
        { id: 'first', type: 'text', name: 'ראשון' },
        { id: 'second', type: 'text', name: 'שני' },
      ] },
    }))
    const disclosures = wrapper.findAllComponents({ name: 'UCollapsible' })
    expect(wrapper.emitted('active-child-change')?.at(-1)).toEqual([
      { repeaterId: 'group-1', fieldId: null },
    ])
    expect(disclosures[0].props('open')).toBe(false)
    expect(disclosures[1].props('open')).toBe(false)
    disclosures[0].vm.$emit('update:open', true)
    await nextTick()
    expect(disclosures[0].props('open')).toBe(true)
    expect(wrapper.emitted('active-child-change')?.at(-1)).toEqual([
      { repeaterId: 'group-1', fieldId: 'first' },
    ])
    disclosures[1].vm.$emit('update:open', true)
    await nextTick()
    expect(disclosures[0].props('open')).toBe(false)
    expect(disclosures[1].props('open')).toBe(true)
    wrapper.unmount()
  })

  it('warns about a required list whose inputs are all conditional without cancelling its minimum', async () => {
    const field = groupField({
      required: true,
      min_entries: 2,
      repeater: { fields: [{
        id: 'detail', type: 'text', name: 'פרטים',
        show_when: { version: 1, conditions: { operatorIdentifier: 'and', children: [{
          identifier: 'invoice',
          value: { operator: 'greater_than', value: 0, property_meta: { id: 'invoice', type: 'number', scope: 'form' } },
        }] } },
      }] },
    })
    const wrapper = mountPanel(field)
    const warning = translate('editor.field_options.repeater.required_conditional_help')
    expect(wrapper.text()).toContain(warning)
    expect(wrapper.props('field').min_entries).toBe(2)
    wrapper.props('field').required = false
    await nextTick()
    expect(wrapper.text()).not.toContain(warning)
    expect(wrapper.props('field').min_entries).toBe(2)
    wrapper.unmount()
  })

  it('stops offering new fields at the platform limit', async () => {
    const field = groupField({
      repeater: {
        fields: Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, type: 'text', name: `שדה ${i}` })),
      },
    })
    const wrapper = mountPanel(field)
    await nextTick()

    const addButton = wrapper.findAll('button').find(button => button.text().includes('הוספת שדה'))
    expect(addButton?.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('הגעתם ל-10 שדות בפריט אחד.')
  })

  it('says what is still missing before the group can be filled', async () => {
    const wrapper = mountPanel(groupField())
    await nextTick()
    expect(wrapper.find('.alert').text()).toContain('הוסיפו לפחות שדה אחד')

    const named = mountPanel(groupField({
      repeater: { fields: [{ id: 'a', type: 'text', name: '' }] },
    }))
    await nextTick()
    expect(named.find('.alert').text()).toContain('צריך שם')

    const dropdown = mountPanel(groupField({
      repeater: { fields: [{ id: 'a', type: 'select', name: 'סעיף', select: { options: [] } }] },
    }))
    await nextTick()
    expect(dropdown.find('.alert').text()).toContain('סעיף')
  })

  it('keeps totals out of the way until there is a number to total', async () => {
    const wrapper = mountPanel(groupField({
      repeater: { fields: [{ id: 'a', type: 'text', name: 'תיאור' }] },
    }))
    await nextTick()

    expect(wrapper.text()).toContain('הוסיפו שדה מספר לפריט')
    expect(control(wrapper, 'repeater_total_field').exists()).toBe(false)
  })

  it('reveals the matching question only after a total is chosen', async () => {
    const field = groupField({
      repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
    })
    const wrapper = mountPanel(field)
    await nextTick()

    expect(wrapper.text()).not.toContain('הסכום חייב להתאים לשדה אחר')

    await control(wrapper, 'repeater_totals_enabled').find('input').setValue(true)
    await nextTick()

    expect(field.total_field).toBe('amount')
    expect(wrapper.text()).toContain('הסכום חייב להתאים לשדה אחר')
    // Still not the field picker: that is one more decision, made separately.
    expect(control(wrapper, 'repeater_total_must_equal').exists()).toBe(false)
  })

  it('clears the total when its field is deleted', async () => {
    const field = groupField({
      repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
      total_field: 'amount',
      total_must_equal: 'invoice',
      total_label: 'סה"כ',
    })
    const wrapper = mountPanel(field)
    await nextTick()

    await wrapper.find('button[aria-label="הסרת השדה סכום"]').trigger('click')
    await nextTick()

    expect(field.repeater.fields).toEqual([])
    expect(field.total_field).toBeNull()
    expect(field.total_must_equal).toBeNull()
  })

  it('clears the total when its field stops being a number', async () => {
    const field = groupField({
      repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
      total_field: 'amount',
      total_must_equal: 'invoice',
    })
    const wrapper = mountPanel(field)
    await nextTick()

    await control(wrapper, 'repeater_child_type_amount').find('select').setValue('text')
    await nextTick()

    expect(field.repeater.fields[0].type).toBe('text')
    expect(field.total_field).toBeNull()
  })

  it('keeps a child\'s id when its type changes', async () => {
    // The id is what a collected answer, a spreadsheet column and a validation
    // error path all point at. Minting a new one on a type change orphans
    // every response already filed under the old one.
    const field = groupField({
      repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
    })
    const wrapper = mountPanel(field)
    await nextTick()

    await control(wrapper, 'repeater_child_type_amount').find('select').setValue('select')
    await nextTick()

    expect(field.repeater.fields[0].id).toBe('amount')
    expect(field.repeater.fields[0].select).toEqual({ options: [] })
  })

  it('drops a leftover options container when a dropdown becomes something else', async () => {
    const field = groupField({
      repeater: { fields: [{ id: 'cat', type: 'select', name: 'סעיף', select: { options: [{ id: 'x', name: 'סעיף א' }] } }] },
    })
    const wrapper = mountPanel(field)
    await nextTick()

    await control(wrapper, 'repeater_child_type_cat').find('select').setValue('text')
    await nextTick()

    expect(field.repeater.fields[0].select).toBeUndefined()
  })

  it('reorders fields without losing one', async () => {
    const field = groupField({
      repeater: {
        fields: [
          { id: 'a', type: 'text', name: 'ראשון' },
          { id: 'b', type: 'text', name: 'שני' },
        ],
      },
    })
    const wrapper = mountPanel(field)
    await nextTick()

    const up = wrapper.findAll('button[aria-label="העברה למעלה"]')
    expect(up[0].attributes('disabled')).toBeDefined()

    await up[1].trigger('click')
    await nextTick()

    expect(field.repeater.fields.map((child: Record<string, unknown>) => child.id)).toEqual(['b', 'a'])
  })

  it('cannot match a total against the group itself', async () => {
    const field = groupField({
      repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
      total_field: 'amount',
      total_must_equal: 'invoice',
    })
    const wrapper = mountPanel(field)
    await nextTick()

    const options = control(wrapper, 'repeater_total_must_equal')
      .findAll('option')
      .map(option => option.attributes('value'))

    expect(options).toEqual(['invoice'])
  })

  it('says that a group is still one response', async () => {
    const wrapper = mountPanel(groupField())
    await nextTick()

    expect(wrapper.text()).toContain('ממלאים פעם אחת, גם כשמוסיפים כמה פריטים.')
  })

  it('points at where per-item rows are actually configured', async () => {
    // Creating a group changes no integration. Saying so here is cheaper than
    // an owner discovering it from a spreadsheet that did not change.
    const wrapper = mountPanel(groupField())
    await nextTick()

    expect(wrapper.text()).toContain('Google Sheets')
  })

  it('lists distinct meaningful child types using the actual select value contract', async () => {
    const field = groupField({ repeater: { fields: [{ id: 'report', type: 'text', name: 'סכום לדוח' }] } })
    const wrapper = mountPanel(field)
    const options = control(wrapper, 'repeater_child_type_report').findAll('option')
    expect(options.map(option => option.attributes('value'))).toContain('computed')
    expect(new Set(options.map(option => option.text())).size).toBe(options.length)
    expect(options.filter(option => option.text() === 'טקסט')).toHaveLength(1)
    await control(wrapper, 'repeater_child_type_report').find('select').setValue('computed')
    expect(field.repeater.fields[0]).toMatchObject({ id: 'report', type: 'computed', required: false, formula: '' })
    expect(wrapper.findComponent({ name: 'ComputedFieldOptions' }).exists()).toBe(true)
  })

  it('authors a hidden per-item negation with the real guided calculation editor', async () => {
    const field = groupField({ repeater: { fields: [
      { id: 'amount', type: 'number', name: 'סכום' },
      { id: 'report', type: 'text', name: 'סכום לדוח', required: true },
    ] } })
    const wrapper = mountPanel(field)
    await control(wrapper, 'repeater_child_type_report').find('select').setValue('computed')
    const editor = wrapper.findComponent({ name: 'ComputedFieldOptions' })
    const referenceName = translate('editor.field_options.computed.reference_entry', { name: 'סכום' })
    await editor.findAll('button').find(button => button.text() === referenceName)!.trigger('click')
    await editor.find('[data-name="kind"] select').setValue('negate')
    await control(wrapper, 'repeater_child_hidden_report').find('input').setValue(true)
    expect(field.repeater.fields[1]).toMatchObject({ formula: '-{amount}', hidden: true, required: false })
    expect(control(wrapper, 'repeater_child_required_report').exists()).toBe(false)
    expect(editor.findComponent({ name: 'AiFormulaGenerator' }).exists()).toBe(false)
    expect(wrapper.text()).toContain(translate('editor.field_options.repeater.hidden_computed_help'))
  })

  it('clears required immediately when hiding a child and keeps the control disabled', async () => {
    const field = groupField({ repeater: { fields: [
      { id: 'note', type: 'text', name: 'הערה', required: true },
      { id: 'amount', type: 'number', name: 'סכום' },
    ] } })
    const wrapper = mountPanel(field)
    await control(wrapper, 'repeater_child_hidden_note').find('input').setValue(true)

    expect(field.repeater.fields[0]).toMatchObject({ hidden: true, required: false })
    expect(control(wrapper, 'repeater_child_required_note').find('input').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(translate('editor.field_options.repeater.hidden_required_help'))

    await control(wrapper, 'repeater_child_hidden_note').find('input').setValue(false)
    expect(control(wrapper, 'repeater_child_required_note').find('input').attributes('disabled')).toBeUndefined()
    expect(field.repeater.fields[0].required).toBe(false)
  })

  it('passes an explicit item capability context to each choice editor', () => {
    const wrapper = mountPanel(groupField({ repeater: { fields: [
      { id: 'category', type: 'select', name: 'סעיף', select: { options: [{ name: 'א' }] } },
    ] } }))
    expect(wrapper.find('.option-editor').attributes('repeater-id')).toBe('group-1')
    expect(wrapper.find('[data-repeater-child-id="category"]').attributes('id')).toBe('repeater-child-group-1-category')
  })

  it('offers calendar parts from sibling or top-level dates without requiring an advanced formula', async () => {
    const field = groupField({ repeater: { fields: [
      { id: 'amount', type: 'number', name: 'סכום' },
      { id: 'month', type: 'computed', name: 'חודש', formula: '' },
    ] } })
    const wrapper = mountPanel(field, form([
      { id: 'invoice_date', type: 'date', name: 'תאריך החשבונית' },
      { id: 'clock', type: 'date', time_only: true, name: 'שעה' },
    ]))
    const editor = wrapper.findComponent({ name: 'ComputedFieldOptions' })
    await editor.find('[data-name="mode"] select').setValue('date_part')
    expect(field.repeater.fields[1]).toMatchObject({ mode: 'date_part', date_field: 'invoice_date', date_part: 'month', formula: 'MONTH({invoice_date})' })
    expect(editor.find('[data-name="date_field"]').findAll('option').map(option => option.attributes('value'))).toEqual(['invoice_date'])
    await editor.find('[data-name="date_part"] select').setValue('year')
    expect(field.repeater.fields[1].formula).toBe('YEAR({invoice_date})')
    expect(editor.text()).toContain(translate('editor.field_options.computed.date_part_help'))
    await editor.find('[data-name="mode"] select').setValue('number')
    expect(editor.find('textarea').element.value).toBe('YEAR({invoice_date})')
  })
})
