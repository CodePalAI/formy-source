import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { describe, expect, it } from 'vitest'
import ColumnCondition from '../../components/open/forms/components/form-logic-components/ColumnCondition.vue'

const budgetField = { id: 'budget', name: 'Budget', type: 'number' }
const emailField = { id: 'email', name: 'Email', type: 'email' }
const totalField = { id: 'computed_total', name: 'Total', type: 'computed' }
const taxField = { id: 'computed_tax', name: 'Tax', type: 'computed' }

const startTimeField = { id: 'start_time', name: 'שעת התחלה', type: 'date', time_only: true }
const endTimeField = { id: 'end_time', name: 'שעת סיום', type: 'date', time_only: true }
const startDateField = { id: 'start_date', name: 'Start date', type: 'date' }
const endDateTimeField = { id: 'end_datetime', name: 'End datetime', type: 'date', with_time: true }
const stayRangeField = { id: 'stay', name: 'Stay', type: 'date', date_range: true }

const dateFields = [
  startTimeField,
  endTimeField,
  startDateField,
  endDateTimeField,
  stayRangeField,
  budgetField,
]

const fieldReference = (fieldId: string, fieldName: string) =>
  `<span mention="true" mention-field-id="${fieldId}" mention-field-name="${fieldName}"`
  + ` mention-fallback="" contenteditable="false" class="mention-item">${fieldName}</span>`

const mentionInputStub = defineComponent({
  name: 'MentionInput',
  inheritAttrs: false,
  props: {
    mentions: { type: Array, default: () => [] },
    modelValue: { type: [String, Number], default: null },
  },
  emits: ['update:modelValue'],
  template: '<div data-test="mention-input" />',
})

const dateInputStub = defineComponent({
  name: 'DateInput',
  inheritAttrs: false,
  props: {
    modelValue: { type: [String, Array], default: null },
  },
  emits: ['update:modelValue'],
  template: '<div data-test="date-input" />',
})

/**
 * The real USelectMenu is a headless combobox; this renders its items flat so a
 * test can click one and read back what the component was handed.
 */
const selectMenuStub = defineComponent({
  name: 'USelectMenu',
  inheritAttrs: false,
  props: {
    modelValue: { type: [String, Number, Object, Array], default: null },
    items: { type: Array, default: () => [] },
    valueKey: { type: String, default: null },
    placeholder: { type: String, default: '' },
    ariaLabel: { type: String, default: '' },
  },
  emits: ['update:modelValue'],
  template: `
    <div
      data-test="select-menu"
      :data-aria-label="ariaLabel || null"
      :data-placeholder="placeholder || null"
      :data-model-value="modelValue === null || modelValue === undefined ? null : String(modelValue)"
    >
      <button
        v-for="item in items"
        :key="String(item.value)"
        type="button"
        data-test="select-option"
        :data-value="String(item.value)"
        :data-disabled="item.disabled === true ? 'true' : 'false'"
        @click="$emit('update:modelValue', valueKey ? item[valueKey] : item)"
      >{{ item.label }}</button>
    </div>
  `,
})

function mountColumnCondition({
  property = {
    id: 'computed_total',
    name: 'Total',
    type: 'computed',
  },
  formProperties = [budgetField, emailField, totalField, taxField],
  modelValue = {
    operator: 'greater_than',
    value: null,
  },
  customValidation = false,
} = {}) {
  ;(ColumnCondition as any).components.MentionInput = mentionInputStub
  ;(ColumnCondition as any).components.DateInput = dateInputStub

  const TestColumnCondition = defineComponent({
    extends: ColumnCondition,
    computed: {
      property() {
        return property
      },
      formProperties() {
        return formProperties
      },
      viewContext() {
        return {
          form_slug: 'test-form',
          workspace_id: 1,
        }
      },
    },
  })

  return mount(TestColumnCondition, {
    props: {
      modelValue,
      customValidation,
    },
    global: {
      mocks: {
        $t: (key: string) => key,
      },
      stubs: {
        USelectMenu: selectMenuStub,
        MentionInput: mentionInputStub,
        DateInput: dateInputStub,
      },
    },
  })
}

const sourceSelect = (wrapper: any) =>
  wrapper.find('[data-aria-label="form_logic.value_source.label"]')
const fieldSelect = (wrapper: any) =>
  wrapper.find('[data-placeholder="form_logic.field_reference_placeholder"]')

async function chooseFieldSource(wrapper: any) {
  await sourceSelect(wrapper).find('[data-value="field"]').trigger('click')
}

describe('ColumnCondition computed mentions', () => {
  it('renders MentionInput for computed conditions', async () => {
    const wrapper = mountColumnCondition()
    await flushPromises()

    expect(wrapper.vm.inputComponentData.component).toBe('MentionInput')
    expect(wrapper.find('[data-test="mention-input"]').exists()).toBe(true)
  })

  it('passes form fields and excludes the current computed field from mention targets', () => {
    const wrapper = mountColumnCondition()

    expect(wrapper.vm.inputComponentData.mentions).toEqual([budgetField, emailField, taxField])
  })

  it('casts numeric computed literals but preserves mention HTML values', () => {
    const wrapper = mountColumnCondition()
    wrapper.vm.content.operator = 'greater_than'

    expect(wrapper.vm.castContent({ value: '100' }).value).toBe(100)

    const mentionValue = '<span mention="true" mention-field-id="budget" mention-field-name="Budget" mention-fallback="">@Budget</span>'
    expect(wrapper.vm.castContent({ value: mentionValue }).value).toBe(mentionValue)
  })
})

describe('ColumnCondition incomplete rule hint', () => {
  it('stays quiet on a condition the author has only just added', async () => {
    const wrapper = mountColumnCondition({
      property: { id: 'end_time', name: 'End time', type: 'date' },
      modelValue: null,
    })
    await flushPromises()

    // `refreshContent()` defaults the operator, so the rule *is* incomplete —
    // it just is not the author's doing yet.
    expect(wrapper.vm.isIncomplete).toBe(true)
    expect(wrapper.vm.showIncompleteHint).toBe(false)
    expect(wrapper.text()).not.toContain('form_logic.incomplete_rule_hint')
  })

  it('warns once the author picks an operator and leaves the value empty', async () => {
    const wrapper = mountColumnCondition({
      property: { id: 'end_time', name: 'End time', type: 'date' },
      modelValue: null,
    })
    await flushPromises()

    wrapper.vm.onOperatorSelected()
    await flushPromises()

    expect(wrapper.vm.showIncompleteHint).toBe(true)
    expect(wrapper.text()).toContain('form_logic.incomplete_rule_hint')
  })

  it('warns while a value-taking operator has no value yet', async () => {
    const wrapper = mountColumnCondition({
      property: { id: 'end_time', name: 'End time', type: 'date' },
      modelValue: { operator: 'before' },
    })
    await flushPromises()

    expect(wrapper.vm.isIncomplete).toBe(true)
    expect(wrapper.text()).toContain('form_logic.incomplete_rule_hint')
  })

  it('clears the warning once a value is set', async () => {
    const wrapper = mountColumnCondition({
      property: { id: 'end_time', name: 'End time', type: 'date' },
      modelValue: { operator: 'before', value: '2026-01-01' },
    })
    await flushPromises()

    expect(wrapper.vm.isIncomplete).toBe(false)
    expect(wrapper.text()).not.toContain('form_logic.incomplete_rule_hint')
  })

  it('does not warn for operators that take no value', async () => {
    const wrapper = mountColumnCondition({
      property: { id: 'note', name: 'Note', type: 'text' },
      modelValue: { operator: 'is_empty' },
    })
    await flushPromises()

    expect(wrapper.vm.isIncomplete).toBe(false)
  })
})
describe('ColumnCondition date picker shape', () => {
  it.each(['matches_regex', 'does_not_match_regex'])('takes a typed pattern for %s, not a picked date', (operator) => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator, value: null },
    })

    expect(wrapper.vm.inputComponentData.component).toBe('TextInput')
  })

  it('gives an hours-only field a clock picker, not a calendar', () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    expect(wrapper.vm.inputComponentData).toMatchObject({
      component: 'DateInput',
      timeOnly: true,
      withTime: false,
      timeFormat: '24',
    })
  })

  it('gives a date-and-time field a picker that also asks for the hour', () => {
    const wrapper = mountColumnCondition({
      property: endDateTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    expect(wrapper.vm.inputComponentData).toMatchObject({
      timeOnly: false,
      withTime: true,
    })
  })

  it('honours a 12 hour field format', () => {
    const wrapper = mountColumnCondition({
      property: { ...endTimeField, time_format: '12' },
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    expect(wrapper.vm.inputComponentData.timeFormat).toBe('12')
  })

  it('still uses a plain number input for the relative day operators', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'within_past_x_days', value: null },
    })

    expect(wrapper.vm.inputComponentData.component).toBe('TextInput')
    expect(wrapper.vm.inputComponentData.timeOnly).toBeUndefined()
  })
})

describe('ColumnCondition field reference', () => {
  it('offers the choice between a fixed value and another field', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })
    await flushPromises()

    expect(sourceSelect(wrapper).exists()).toBe(true)
    expect(sourceSelect(wrapper).attributes('data-model-value')).toBe('value')
    expect(wrapper.find('[data-test="date-input"]').exists()).toBe(true)
    expect(fieldSelect(wrapper).exists()).toBe(false)
  })

  it('swaps the calendar for a field list once the author asks for a field', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    await chooseFieldSource(wrapper)

    expect(fieldSelect(wrapper).exists()).toBe(true)
    expect(wrapper.find('[data-test="date-input"]').exists()).toBe(false)
  })

  it('lists other date fields, greying out the ones that cannot be compared', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    await chooseFieldSource(wrapper)

    const options = fieldSelect(wrapper).findAll('[data-test="select-option"]')
    expect(options.map((option: any) => option.attributes('data-value'))).toEqual([
      'start_time',
      'start_date',
      'end_datetime',
      'stay',
    ])
    expect(options.map((option: any) => option.attributes('data-disabled'))).toEqual([
      'false',
      'true',
      'true',
      'true',
    ])
    expect(options[0].text()).toBe('שעת התחלה')
    expect(options[1].text()).toContain('form_logic.field_reference_reasons.not_time_only')
    expect(options[3].text()).toContain('form_logic.field_reference_reasons.date_range')
  })

  it('emits the picked field as a mention span the checkers already understand', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    await chooseFieldSource(wrapper)
    await fieldSelect(wrapper).find('[data-value="start_time"]').trigger('click')

    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted?.at(-1)?.[0]).toMatchObject({
      operator: 'before',
      value: fieldReference('start_time', 'שעת התחלה'),
    })
  })

  it('refuses to write a reference to an incompatible field', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    await chooseFieldSource(wrapper)
    await fieldSelect(wrapper).find('[data-value="stay"]').trigger('click')

    expect(wrapper.vm.content.value).toBeNull()
  })

  it('reads an existing reference back as the selected field', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('start_time', 'שעת התחלה') },
    })
    await flushPromises()

    expect(sourceSelect(wrapper).attributes('data-model-value')).toBe('field')
    expect(fieldSelect(wrapper).attributes('data-model-value')).toBe('start_time')
    expect(wrapper.vm.fieldReferenceWarning).toBeNull()
  })

  it('drops the reference when switching back to a fixed value', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('start_time', 'שעת התחלה') },
    })

    await sourceSelect(wrapper).find('[data-value="value"]').trigger('click')

    expect(wrapper.vm.content.value).toBeNull()
    expect(wrapper.find('[data-test="date-input"]').exists()).toBe(true)
  })

  it('never offers the field the condition is about', async () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'after', value: null },
    })

    await chooseFieldSource(wrapper)

    const values = fieldSelect(wrapper)
      .findAll('[data-test="select-option"]')
      .map((option: any) => option.attributes('data-value'))
    expect(values).not.toContain('start_date')
    expect(values).not.toContain('budget')
  })

  it('offers nothing at all for a date-range field', () => {
    const wrapper = mountColumnCondition({
      property: stayRangeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    expect(wrapper.vm.canReferenceField).toBe(false)
    expect(sourceSelect(wrapper).exists()).toBe(false)
  })

  it('offers nothing when the form has no other date field', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: [startDateField, budgetField],
      modelValue: { operator: 'before', value: null },
    })

    expect(wrapper.vm.canReferenceField).toBe(false)
  })

  it('hides the choice for operators that expect a number of days', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'within_past_x_days', value: null },
    })

    expect(wrapper.vm.canReferenceField).toBe(false)
    expect(sourceSelect(wrapper).exists()).toBe(false)
  })

  it('clears a reference when the operator stops supporting one', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('end_datetime', 'End datetime') },
    })

    wrapper.vm.content.operator = 'within_past_x_days'
    wrapper.vm.operatorChanged()

    expect(wrapper.vm.content.value).toBeNull()
    expect(wrapper.vm.valueSource).toBe('value')
  })

  it('keeps a reference across two operators that both support one', () => {
    const value = fieldReference('end_datetime', 'End datetime')
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value },
    })

    wrapper.vm.content.operator = 'on_or_before'
    wrapper.vm.operatorChanged()

    expect(wrapper.vm.content.value).toBe(value)
  })

  it('warns about a reference to a field that no longer exists', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: [startDateField, endDateTimeField],
      modelValue: { operator: 'before', value: fieldReference('deleted', 'Deleted') },
    })

    expect(wrapper.vm.fieldReferenceWarning).toBe('form_logic.field_reference_missing')
  })

  it('warns when the referenced field was switched to an incomparable shape', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('start_time', 'שעת התחלה') },
    })

    expect(wrapper.vm.fieldReferenceWarning).toBe('form_logic.field_reference_incompatible')
  })

  it('warns when the rule\'s own field was switched to a date range', () => {
    // The affordance disappears with the switch, so the reference would sit
    // invisibly inside an empty date picker with nothing to explain it.
    const wrapper = mountColumnCondition({
      property: { ...startDateField, date_range: true },
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('end_datetime', 'End datetime') },
    })

    expect(wrapper.vm.canReferenceField).toBe(false)
    expect(wrapper.vm.fieldReferenceWarning).toBe('form_logic.field_reference_incompatible')
  })

  it('leaves a text condition\'s mention alone', () => {
    // Text conditions have always carried mentions and are not gated, so the
    // date warning must not reach them.
    const wrapper = mountColumnCondition({
      property: emailField,
      formProperties: dateFields,
      modelValue: { operator: 'equals', value: fieldReference('budget', 'Budget') },
    })

    expect(wrapper.vm.fieldReferenceWarning).toBeNull()
  })

  it('hints, but does not block, when only one side carries an hour', () => {
    const wrapper = mountColumnCondition({
      property: startDateField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('end_datetime', 'End datetime') },
    })

    expect(wrapper.vm.fieldReferenceWarning).toBeNull()
    expect(wrapper.vm.fieldReferenceTimeHint).toBe('form_logic.field_reference_time_hint')
  })

  it('stays quiet when both sides carry the same granularity', () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: fieldReference('start_time', 'שעת התחלה') },
    })

    expect(wrapper.vm.fieldReferenceTimeHint).toBeNull()
  })

  it('leaves a reference untouched when the value is cast for storage', () => {
    const value = fieldReference('start_time', 'שעת התחלה')
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value },
    })

    expect(wrapper.vm.castContent({ value }).value).toBe(value)
  })

  /**
   * The query builder rebuilds the rule and hands it straight back down, so the
   * component re-reads its own emission. The source dropdown must not snap back
   * to "fixed value" between asking for a field and picking one.
   */
  it('keeps the field source while the parent echoes the emitted value back', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    await chooseFieldSource(wrapper)
    await wrapper.setProps({ modelValue: { ...wrapper.vm.content } })

    expect(wrapper.vm.valueSource).toBe('field')
    expect(fieldSelect(wrapper).exists()).toBe(true)

    await fieldSelect(wrapper).find('[data-value="start_time"]').trigger('click')
    await wrapper.setProps({ modelValue: { ...wrapper.vm.content } })

    expect(fieldSelect(wrapper).attributes('data-model-value')).toBe('start_time')
  })

  it('follows the parent back to a fixed value when one arrives', async () => {
    const wrapper = mountColumnCondition({
      property: endTimeField,
      formProperties: dateFields,
      modelValue: { operator: 'before', value: null },
    })

    await chooseFieldSource(wrapper)
    await wrapper.setProps({ modelValue: { operator: 'before', value: '09:30' } })

    expect(wrapper.vm.valueSource).toBe('value')
    expect(wrapper.find('[data-test="date-input"]').exists()).toBe(true)
  })
})

