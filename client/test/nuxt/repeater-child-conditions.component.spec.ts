import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import RepeaterChildConditions from '~/components/open/forms/fields/components/RepeaterChildConditions.vue'
import { translateHe } from '../support/i18n'

const translate = (key: string, params?: Record<string, unknown>) => translateHe(key, params)
const tree = (scope = 'item', value = 'א') => ({
  operatorIdentifier: 'and',
  children: [{
    identifier: scope === 'item' ? 'item:group:category' : 'form:category',
    value: {
      property_meta: { id: scope === 'item' ? 'item:group:category' : 'form:category', type: 'select' },
      operator: 'equals',
      value,
    },
  }],
})

function mountConditions(overrides = {}) {
  const field = reactive({ id: 'subcategory', type: 'text', name: 'תת סעיף', hidden: false, ...overrides })
  const category = { id: 'category', type: 'select', name: 'סעיף', select: { options: [{ name: 'א' }, { name: 'ב' }] } }
  const repeater = reactive({ id: 'group', type: 'repeater', name: 'רשימת פריטים', repeater: { fields: [category, field] } })
  const form = reactive({ properties: [repeater, { ...category, name: 'סעיף כללי' }] })
  const wrapper = mount(RepeaterChildConditions, {
    props: { field, repeater, form },
    global: {
      mocks: { $t: translate },
      stubs: {
        UButton: {
          props: ['label', 'disabled'],
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
        ConditionEditor: {
          name: 'ConditionEditor',
          props: { modelValue: Object, form: Object, preserveOnError: Boolean },
          emits: ['update:modelValue'],
          template: '<div class="condition-editor" />',
        },
      },
    },
  })
  return { wrapper, field, repeater, form }
}

function button(wrapper: ReturnType<typeof mountConditions>['wrapper'], key: string) {
  return wrapper.findAll('button').find(item => item.text() === translate(`editor.field_options.repeater.${key}`))!
}

describe('RepeaterChildConditions', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  it('keeps an incomplete condition local until explicitly saved', async () => {
    const { wrapper, field } = mountConditions()
    await button(wrapper, 'condition_title').trigger('click')
    expect(button(wrapper, 'condition_save').attributes('disabled')).toBeDefined()
    expect(field).not.toHaveProperty('show_when')

    wrapper.findComponent({ name: 'ConditionEditor' }).vm.$emit('update:modelValue', tree())
    await wrapper.vm.$nextTick()
    expect(field).not.toHaveProperty('show_when')
    expect(button(wrapper, 'condition_save').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'condition_save').trigger('click')

    expect(field).toHaveProperty('show_when', {
      version: 1,
      conditions: {
        operatorIdentifier: 'and',
        children: [{
          identifier: 'category',
          value: { operator: 'equals', value: 'א', property_meta: { id: 'category', type: 'select', scope: 'item', repeater_id: 'group' } },
        }],
      },
    })
    expect(wrapper.emitted('change')).toHaveLength(1)
  })

  it('distinguishes an identically named form field from the current item', async () => {
    const { wrapper, field } = mountConditions()
    await button(wrapper, 'condition_title').trigger('click')
    const editor = wrapper.findComponent({ name: 'ConditionEditor' })
    expect(editor.props('form').properties.map(property => [property.id, property.condition_group])).toEqual([
      ['item:group:category', 'באותו פריט'],
      ['form:category', 'בשאר הטופס'],
    ])
    editor.vm.$emit('update:modelValue', tree('form'))
    await wrapper.vm.$nextTick()
    await button(wrapper, 'condition_save').trigger('click')
    expect(field).toHaveProperty('show_when.conditions.children.0.value.property_meta', { id: 'category', type: 'select', scope: 'form' })
    expect(editor.props('preserveOnError')).toBe(true)
  })

  it('keeps the rule definition stable through autosave status and unchanged server echoes', async () => {
    const { wrapper, form, repeater } = mountConditions()
    await button(wrapper, 'condition_title').trigger('click')
    const editor = wrapper.findComponent({ name: 'ConditionEditor' })
    const definition = editor.props('form')
    Object.assign(form, { busy: true, successful: false })
    await wrapper.vm.$nextTick()
    expect(editor.props('form')).toBe(definition)

    await wrapper.setProps({
      form: JSON.parse(JSON.stringify(form)),
      repeater: JSON.parse(JSON.stringify(repeater)),
    })
    expect(editor.props('form')).toBe(definition)

    await wrapper.setProps({
      repeater: {
        ...repeater,
        repeater: {
          fields: repeater.repeater.fields.map(field => field.id === 'category'
            ? { ...field, name: 'סעיף מעודכן' }
            : field),
        },
      },
    })
    expect(editor.props('form')).not.toBe(definition)
    expect(editor.props('form').properties[0].name).toBe('סעיף מעודכן')
    wrapper.unmount()
  })

  it('cancels without applying a draft and cannot add a condition to a permanently hidden field', async () => {
    const { wrapper, field } = mountConditions()
    await button(wrapper, 'condition_title').trigger('click')
    wrapper.findComponent({ name: 'ConditionEditor' }).vm.$emit('update:modelValue', tree())
    await button(wrapper, 'condition_cancel').trigger('click')
    expect(field).not.toHaveProperty('show_when')
    expect(wrapper.emitted('change')).toBeUndefined()

    field.hidden = true
    await wrapper.vm.$nextTick()
    expect(button(wrapper, 'condition_title').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(translate('editor.field_options.repeater.condition_hidden_help'))
  })
})
