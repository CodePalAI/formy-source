import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import AudienceBuilder from '../../components/backoffice/emails/AudienceBuilder.vue'

const filters = [
  { key: 'user_ids', label: 'User IDs', type: 'ids' },
  { key: 'forms_count', label: 'Forms', type: 'range' },
  { key: 'is_admin', label: 'Administrator', type: 'boolean' },
  { key: 'plan', label: 'Plan', type: 'select_multiple', options: ['free', 'pro'] },
]

type Filter = { all: { key: string, value: unknown }[] }

const Input = defineComponent({
  props: ['modelValue', 'modelModifiers'],
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () => h('input', {
      value: props.modelValue ?? '',
      onInput: (event: Event) => {
        if (event.target instanceof HTMLInputElement) {
          emit('update:modelValue', event.target.value)
        }
      },
    })
  },
})

const Select = defineComponent({
  props: ['modelValue', 'items'],
  emits: ['update:modelValue'],
  setup: () => () => h('button'),
})

function editor(initial: Filter, initialFilters = filters) {
  const model = ref(initial)
  const catalogue = ref(initialFilters)
  const wrapper = mount(defineComponent({
    setup: () => () => h(AudienceBuilder, {
      modelValue: model.value,
      filters: catalogue.value,
      'onUpdate:modelValue': (value: Filter) => { model.value = value },
    }),
  }), {
    global: {
      stubs: {
        UInput: Input,
        USelect: Select,
        USelectMenu: Select,
        UFormField: { template: '<div><slot /></div>' },
        UButton: { template: '<button><slot /></button>' },
      },
    },
  })
  return { wrapper, model, catalogue }
}

describe('email audience editor model synchronization', () => {
  it.each([0, 'false', 'OFF', '0'])('displays %s as false and preserves it when another clause changes', async (value) => {
    const { wrapper, model } = editor({
      all: [{ key: 'is_admin', value }, { key: 'user_ids', value: [4] }],
    })
    const boolean = wrapper.getComponent('[data-testid="broadcast-clause-value-0"]')
    expect(boolean.props('modelValue')).toBe(false)
    await wrapper.get('input').setValue('4, 9')
    expect(model.value.all).toEqual([
      { key: 'is_admin', value },
      { key: 'user_ids', value: [4, 9] },
    ])
    boolean.vm.$emit('update:modelValue', true)
    await nextTick()
    expect(model.value.all[0].value).toBe(true)
    wrapper.unmount()
  })

  it('keeps an unfinished ID list when the parent echoes its parsed value', async () => {
    const { wrapper, model } = editor({ all: [{ key: 'user_ids', value: [4, 9] }] })
    const input = wrapper.get('input')
    await input.setValue('4, 9, ')

    expect(model.value.all).toEqual([{ key: 'user_ids', value: [4, 9] }])
    expect(wrapper.get('input').element.value).toBe('4, 9, ')
    expect(wrapper.get('input').element).toBe(input.element)
    wrapper.unmount()
  })

  it('does not clear the value when the existing field is selected again', async () => {
    const { wrapper, model } = editor({ all: [{ key: 'user_ids', value: [4, 9] }] })
    wrapper.getComponent(Select).vm.$emit('update:modelValue', 'user_ids')
    await nextTick()

    expect(model.value.all).toEqual([{ key: 'user_ids', value: [4, 9] }])
    expect(wrapper.get('input').element.value).toBe('4, 9')

    wrapper.getComponent(Select).vm.$emit('update:modelValue', 'forms_count')
    await nextTick()
    expect(wrapper.findAll('input')).toHaveLength(2)
    expect(model.value.all).toEqual([{ key: 'forms_count', value: {} }])
    wrapper.unmount()
  })

  it('initializes a newly selected boolean field without changing saved boolean clauses', async () => {
    const { wrapper, model } = editor({ all: [{ key: 'user_ids', value: [4] }] })
    wrapper.getComponent('[data-testid="broadcast-clause-field-0"]').vm.$emit('update:modelValue', 'is_admin')
    await nextTick()
    expect(model.value.all).toEqual([{ key: 'is_admin', value: true }])
    expect(wrapper.getComponent('[data-testid="broadcast-clause-value-0"]').props('modelValue')).toBe(true)
    wrapper.unmount()
  })

  it('preserves all wire values when the catalogue arrives after the record', async () => {
    const initial = {
      all: [
        { key: 'user_ids', value: [4, 9] },
        { key: 'forms_count', value: { min: 1 } },
        { key: 'is_admin', value: false },
        { key: 'plan', value: ['free'] },
      ],
    }
    const { wrapper, model, catalogue } = editor(initial, [])
    catalogue.value = filters
    await nextTick()

    expect(model.value).toEqual(initial)
    const ids = wrapper.get<HTMLInputElement>('[data-testid="broadcast-clause-0"] input')
    const minimum = wrapper.get<HTMLInputElement>('[data-testid="broadcast-clause-1"] input')
    expect(ids.element.value).toBe('4, 9')
    expect(minimum.element.value).toBe('1')

    await ids.setValue('4, 9, 12')
    await minimum.setValue('2')
    expect(model.value.all).toEqual([
      { key: 'user_ids', value: [4, 9, 12] },
      { key: 'forms_count', value: { min: 2 } },
      { key: 'is_admin', value: false },
      { key: 'plan', value: ['free'] },
    ])
    wrapper.unmount()
  })

  it('keeps in-progress text and input identity on an equivalent catalogue refresh', async () => {
    const { wrapper, model, catalogue } = editor({ all: [{ key: 'user_ids', value: [4] }] })
    const input = wrapper.get('input')
    await input.setValue('4, ')
    catalogue.value = filters.map(filter => ({ ...filter, label: `${filter.label} updated` }))
    await nextTick()

    expect(model.value.all).toEqual([{ key: 'user_ids', value: [4] }])
    expect(wrapper.get('input').element.value).toBe('4, ')
    expect(wrapper.get('input').element).toBe(input.element)
    wrapper.unmount()
  })
})
