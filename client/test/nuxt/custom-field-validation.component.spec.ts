import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import CustomFieldValidation from '../../components/open/forms/components/CustomFieldValidation.vue'

const completeRow = {
  identifier: 'end_time',
  value: {
    operator: 'before',
    property_meta: { id: 'end_time', type: 'date' },
    value: '2026-01-01',
  },
}

const rowMissingValue = {
  identifier: 'end_time',
  value: {
    operator: 'before',
    property_meta: { id: 'end_time', type: 'date' },
  },
}

function mountValidation(conditions: unknown) {
  return mount(CustomFieldValidation, {
    props: {
      field: {
        id: 'return_time',
        name: 'Estimated return time',
        type: 'date',
        validation: {
          error_conditions: { conditions, actions: [] },
          error_message: 'Nope',
        },
      },
      form: {
        properties: [
          { id: 'end_time', name: 'End time', type: 'date' },
          { id: 'return_time', name: 'Estimated return time', type: 'date' },
        ],
      },
    },
    global: {
      mocks: {
        $t: (key: string) => key,
      },
      stubs: {
        UPopover: { template: '<div><slot /></div>' },
        UButton: { template: '<button><slot /></button>' },
        UModal: { template: '<div />' },
        UAlert: { template: '<div />' },
        UIcon: { template: '<i />' },
        USelectMenu: { template: '<div />' },
        ScrollableContainer: { template: '<div><slot /></div>' },
        ConditionEditor: { template: '<div data-test="condition-editor" />' },
        TextInput: { template: '<div />' },
      },
    },
  })
}

describe('CustomFieldValidation incomplete rule warning', () => {
  it('warns when a saved rule is missing its value', () => {
    const wrapper = mountValidation({
      operatorIdentifier: 'and',
      children: [rowMissingValue],
    })

    expect(wrapper.text()).toContain('editor.validation.incomplete_rule_warning')
  })

  it('stays quiet when every condition is fully configured', () => {
    const wrapper = mountValidation({
      operatorIdentifier: 'and',
      children: [completeRow],
    })

    expect(wrapper.text()).not.toContain('editor.validation.incomplete_rule_warning')
  })

  it('warns even when only one of several conditions is unfinished', () => {
    const wrapper = mountValidation({
      operatorIdentifier: 'and',
      children: [completeRow, rowMissingValue],
    })

    expect(wrapper.text()).toContain('editor.validation.incomplete_rule_warning')
  })

  it('stays quiet when no rule has been added at all', () => {
    const wrapper = mountValidation(null)

    expect(wrapper.text()).not.toContain('editor.validation.incomplete_rule_warning')
  })
})
