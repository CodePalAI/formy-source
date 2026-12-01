// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { PiniaHistory } from '~/plugins/pinia-history.js'
import { useForm } from '~/composables/useForm.js'
import { useWorkingFormStore } from '~/stores/working_form.js'
import CustomFieldValidation from '~/components/open/forms/components/CustomFieldValidation.vue'
import { retargetConditionField } from '~/lib/forms/condition-references.js'

/**
 * A custom validation rule is usually about the field that carries it. Copied
 * verbatim, a duplicated field — or one that took the rule through "copy from"
 * — went on checking the original field's answer and never read its own.
 */
const rule = (fieldId: string, operator = 'matches_regex', value: unknown = '^05\\d{8}$') => ({
  identifier: fieldId,
  value: { operator, value, property_meta: { id: fieldId, type: 'text' } },
})

const mobile = {
  id: 'mobile', type: 'text', name: 'Mobile',
  validation: {
    error_message: 'Not a mobile number',
    error_conditions: {
      actions: [],
      conditions: { operatorIdentifier: 'and', children: [rule('mobile'), rule('country', 'equals', 'IL')] },
    },
  },
}
const country = { id: 'country', type: 'text', name: 'Country' }
const second = { id: 'second', type: 'text', name: 'Second mobile' }

describe('retargetConditionField', () => {
  it('moves references to the field and leaves every other field alone', () => {
    const moved = retargetConditionField(mobile.validation.error_conditions.conditions, 'mobile', 'copy')

    expect(moved.children[0].identifier).toBe('copy')
    expect(moved.children[0].value.property_meta.id).toBe('copy')
    expect(moved.children[1]).toEqual(rule('country', 'equals', 'IL'))
    expect(mobile.validation.error_conditions.conditions.children[0].identifier).toBe('mobile')
  })
})

describe('duplicating a field with a rule about itself', () => {
  let store: ReturnType<typeof useWorkingFormStore>

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const pinia = createPinia()
    pinia.use(PiniaHistory)
    createApp({}).use(pinia)
    setActivePinia(pinia)
    store = useWorkingFormStore()
    store.set(useForm({ title: 'Duplicate', properties: structuredClone([mobile, country]) }))
  })

  afterEach(() => {
    store.$dispose()
    vi.restoreAllMocks()
  })

  it('makes the copy check its own answer', () => {
    store.duplicateField(0)

    const copy = store.content.properties[1]
    const [self, other] = copy.validation.error_conditions.conditions.children
    expect(copy.id).not.toBe('mobile')
    expect(self.identifier).toBe(copy.id)
    expect(self.value.property_meta.id).toBe(copy.id)
    expect(other.value.property_meta.id).toBe('country')
    expect(store.content.properties[0].validation.error_conditions.conditions.children[0].identifier).toBe('mobile')
  })
})

describe('copying a rule between fields in the validation panel', () => {
  const mountPanel = (field: Record<string, unknown>, properties: Record<string, unknown>[]) => mount(CustomFieldValidation, {
    props: { field, form: { properties } },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        UPopover: { template: '<div><slot /></div>' },
        UButton: { template: '<button><slot /></button>' },
        UModal: { template: '<div />' },
        UAlert: { template: '<div />' },
        UIcon: { template: '<i />' },
        USelectMenu: { template: '<div />' },
        ScrollableContainer: { template: '<div><slot /></div>' },
        ConditionEditor: { template: '<div />' },
        TextInput: { template: '<div />' },
      },
    },
  })

  it('aims a rule copied from another field at this one', () => {
    const target = structuredClone(second)
    const wrapper = mountPanel(target, [structuredClone(mobile), target, country])

    ;(wrapper.vm as any).copyFrom = 'mobile'
    ;(wrapper.vm as any).copyValidation()

    const [self, other] = (wrapper.vm as any).validation.conditions.children
    expect(self.value.property_meta.id).toBe('second')
    expect(other.value.property_meta.id).toBe('country')
  })

  it('aims a rule copied to other fields at each of them', () => {
    const source = structuredClone(mobile)
    const target = structuredClone(second)
    const wrapper = mountPanel(source, [source, target, country])

    ;(wrapper.vm as any).copyTo = ['second']
    ;(wrapper.vm as any).copyValidationToFields()

    const [self, other] = target.validation.error_conditions.conditions.children
    expect(self.identifier).toBe('second')
    expect(self.value.property_meta.id).toBe('second')
    expect(other.value.property_meta.id).toBe('country')
    expect(source.validation.error_conditions.conditions.children[0].identifier).toBe('mobile')
  })
})
