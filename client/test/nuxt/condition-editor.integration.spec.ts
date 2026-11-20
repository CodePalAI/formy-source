import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import ConditionEditor from '../../components/open/forms/components/form-logic-components/ConditionEditor.client.vue'
import ColumnCondition from '../../components/open/forms/components/form-logic-components/ColumnCondition.vue'
import QueryBuilder from '../../components/tools/query-builder/QueryBuilder.vue'
import { conditionsMet } from '../../lib/forms/FormLogicConditionChecker.js'

const budgetField = { id: 'budget', name: 'Budget', type: 'number' }
const emailField = { id: 'email', name: 'Email', type: 'email' }
const totalField = { id: 'computed_total', name: 'Total', type: 'computed', formula: '{budget}' }
const taxField = { id: 'computed_tax', name: 'Tax', type: 'computed', formula: '{budget} * 0.17' }

const mentionInputStub = defineComponent({
  name: 'MentionInput',
  inheritAttrs: false,
  props: {
    name: { type: String, default: null },
    mentions: { type: Array, default: () => [] },
    modelValue: { type: [String, Number], default: null },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    function insertBudgetMention() {
      const field = props.mentions[0]
      emit('update:modelValue', `<span mention="true" mention-field-id="${field.id}" mention-field-name="${field.name}" mention-fallback="">@${field.name}</span>`)
    }

    return {
      insertBudgetMention,
    }
  },
  template: '<button type="button" data-test="insert-mention" @click="insertBudgetMention">Insert mention</button>',
})

function mountConditionEditor(extraProps: Record<string, unknown> = {}) {
  ;(ColumnCondition as any).components.MentionInput = mentionInputStub

  return mount(ConditionEditor, {
    props: {
      form: {
        workspace_id: 1,
        slug: 'guest-form',
        properties: [budgetField, emailField, totalField, taxField],
      },
      modelValue: {
        operatorIdentifier: 'and',
        children: [
          {
            identifier: 'computed_total',
            value: {
              operator: 'greater_than',
              value: null,
            },
          },
        ],
      },
      ...extraProps,
    },
    global: {
      mocks: {
        $t: (key: string) => key,
      },
      stubs: {
        UAlert: true,
        UIcon: true,
        USelectMenu: {
          template: '<div data-test="select-menu" />',
          props: ['modelValue', 'items'],
        },
        UDropdownMenu: {
          template: '<div><slot /></div>',
        },
        UButton: {
          template: '<button type="button"><slot /></button>',
        },
        Icon: true,
        MentionInput: mentionInputStub,
      },
    },
  })
}

describe('ConditionEditor computed mentions integration', () => {
  it('lets computed field rules author mention values', async () => {
    const wrapper = mountConditionEditor()
    await flushPromises()

    const mentionInput = wrapper.findComponent({ name: 'MentionInput' })
    expect(mentionInput.exists()).toBe(true)
    expect(mentionInput.props('mentions')).toEqual([budgetField, emailField, taxField])

    await wrapper.find('[data-test="insert-mention"]').trigger('click')
    await nextTick()

    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted).toBeTruthy()

    const lastQuery = emitted?.at(-1)?.[0]
    expect(lastQuery.children[0].identifier).toBe('computed_total')
    expect(lastQuery.children[0].value.value).toContain('mention-field-id="budget"')
  })

  it('keeps compact layout and distinct value-input IDs in generated rule components', async () => {
    const wrapper = mountConditionEditor({
      compact: true,
      modelValue: {
        operatorIdentifier: 'and',
        children: ['greater_than', 'less_than'].map(operator => ({
          identifier: 'computed_total',
          value: { operator, value: null },
        })),
      },
    })
    await flushPromises()

    expect(wrapper.findComponent(QueryBuilder).props('config').compact).toBe(true)
    const names = wrapper.findAllComponents({ name: 'MentionInput' }).map(input => input.props('name'))
    expect(names).toHaveLength(2)
    expect(names.every(name => typeof name === 'string' && name.startsWith('condition-value-'))).toBe(true)
    expect(new Set(names).size).toBe(2)
    wrapper.unmount()
  })
})

/**
 * The date-reference affordance lives on computeds that `ConditionEditor`
 * builds per field, overriding `property` and `formProperties`. The component
 * spec supplies those overrides itself, so only this file proves the real
 * wiring hands them over — and that the query builder's echo of the emitted
 * rule does not undo the author's choice.
 */
describe('ConditionEditor date field reference integration', () => {
  const endTime = { id: 'end_time', name: 'שעת סיום', type: 'date', time_only: true }
  const startTime = { id: 'start_time', name: 'שעת התחלה', type: 'date', time_only: true }
  const checkIn = { id: 'check_in', name: 'תאריך הגעה', type: 'date' }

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
          :data-value="String(item.value)"
          :data-disabled="item.disabled === true ? 'true' : 'false'"
          @click="$emit('update:modelValue', valueKey ? item[valueKey] : item)"
        >{{ item.label }}</button>
      </div>
    `,
  })

  const dateInputStub = defineComponent({
    name: 'DateInput',
    inheritAttrs: false,
    props: { modelValue: { type: [String, Array], default: null } },
    emits: ['update:modelValue'],
    template: '<div data-test="date-input" />',
  })

  function mountDateEditor() {
    // ColumnCondition registers DateInput itself with defineAsyncComponent, and
    // a local registration wins over a global stub.
    ;(ColumnCondition as any).components.DateInput = dateInputStub

    return mount(ConditionEditor, {
      props: {
        form: {
          workspace_id: 1,
          slug: 'booking-form',
          properties: [endTime, startTime, checkIn],
        },
        customValidation: true,
        modelValue: {
          operatorIdentifier: 'and',
          children: [
            {
              identifier: 'end_time',
              value: { operator: 'before', value: null },
            },
          ],
        },
      },
      global: {
        mocks: { $t: (key: string) => key },
        stubs: {
          UAlert: true,
          UIcon: true,
          USelectMenu: selectMenuStub,
          UDropdownMenu: { template: '<div><slot /></div>' },
          UButton: { template: '<button type="button"><slot /></button>' },
          Icon: true,
        },
      },
    })
  }

  const sourceSelect = (wrapper: any) =>
    wrapper.find('[data-aria-label="form_logic.value_source.label"]')
  const fieldSelect = (wrapper: any) =>
    wrapper.find('[data-placeholder="form_logic.field_reference_placeholder"]')

  it('authors "when end time is before start time" end to end', async () => {
    const wrapper = mountDateEditor()
    await flushPromises()

    // A fixed date until the author says otherwise.
    expect(wrapper.find('[data-test="date-input"]').exists()).toBe(true)
    expect(sourceSelect(wrapper).exists()).toBe(true)

    await sourceSelect(wrapper).find('[data-value="field"]').trigger('click')
    await flushPromises()

    // The choice has to survive the query builder handing the rule back down.
    expect(sourceSelect(wrapper).attributes('data-model-value')).toBe('field')
    expect(wrapper.find('[data-test="date-input"]').exists()).toBe(false)

    const options = fieldSelect(wrapper).findAll('button')
    expect(options.map((o: any) => o.attributes('data-value'))).toEqual(['start_time', 'check_in'])
    // A plain date field cannot be compared with an hours-only one.
    expect(options[0].attributes('data-disabled')).toBe('false')
    expect(options[1].attributes('data-disabled')).toBe('true')

    await options[0].trigger('click')
    await flushPromises()

    const emitted = wrapper.emitted('update:modelValue')
    const rule = emitted?.at(-1)?.[0].children[0]
    expect(rule.identifier).toBe('end_time')
    expect(rule.value.operator).toBe('before')
    expect(rule.value.value).toContain('mention-field-id="start_time"')
    expect(rule.value.property_meta).toEqual({ id: 'end_time', type: 'date' })

    // And it still reads back as a field reference after the round trip.
    expect(sourceSelect(wrapper).attributes('data-model-value')).toBe('field')
    expect(fieldSelect(wrapper).attributes('data-model-value')).toBe('start_time')
  })

  it('the rule it emits is the one the checker evaluates', async () => {
    const wrapper = mountDateEditor()
    await flushPromises()

    await sourceSelect(wrapper).find('[data-value="field"]').trigger('click')
    await flushPromises()
    await fieldSelect(wrapper).find('[data-value="start_time"]').trigger('click')
    await flushPromises()

    const query = wrapper.emitted('update:modelValue')?.at(-1)?.[0]

    expect(conditionsMet(query, { end_time: '09:30', start_time: '17:00' })).toBe(true)
    expect(conditionsMet(query, { end_time: '17:00', start_time: '09:30' })).toBe(false)
    expect(conditionsMet(query, { end_time: null, start_time: null })).toBeFalsy()
  })
})

/**
 * open_filters.json maps no comparators for a signature or a repeater, and
 * LogicPropertyValidator refuses a condition on either. Offered in the picker,
 * a row for one threw inside ColumnCondition, and ConditionEditor's error
 * handler then cleared the whole tree — every condition the author had already
 * written. "Add condition" picks the first field offered, so a form opening
 * with a signature lost its logic on a single click.
 */
describe('ConditionEditor field picker', () => {
  const signature = { id: 'signature', name: 'Signature', type: 'signature' }
  const items = { id: 'items', name: 'Items', type: 'repeater', repeater: { fields: [] } }
  const budgetRule = {
    identifier: 'budget',
    value: { operator: 'greater_than', value: 5, property_meta: { id: 'budget', type: 'number' } },
  }

  const mountPicker = () => mountConditionEditor({
    form: { workspace_id: 1, slug: 'signed-form', properties: [signature, budgetField, items, emailField] },
    modelValue: { operatorIdentifier: 'and', children: [budgetRule] },
  })

  it('offers only fields a condition can be written on', async () => {
    const wrapper = mountPicker()
    await flushPromises()

    expect(wrapper.vm.rules.map((rule: { identifier: string }) => rule.identifier)).toEqual(['budget', 'email'])
  })

  it('keeps the conditions already written when another is added', async () => {
    const wrapper = mountPicker()
    await flushPromises()

    const addCondition = wrapper.findAll('button').find(button => button.attributes('icon') === 'i-heroicons-plus')
    await addCondition!.trigger('click')
    await flushPromises()

    const query = wrapper.emitted('update:modelValue')?.at(-1)?.[0]
    expect(query).not.toBeNull()
    expect(query.children).toHaveLength(2)
    expect(query.children[0]).toEqual(budgetRule)
    expect(query.children[1].identifier).toBe('budget')
  })
})
