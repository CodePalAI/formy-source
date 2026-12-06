import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import TextInput from '../../components/forms/core/TextInput.vue'

describe('text-input submission context', () => {
  function pressEnter(props = {}, submitOnEnter = false, isComposing = false) {
    const wrapper = mount(TextInput, {
      props: { name: 'field', modelValue: 'An answer', ...props },
      global: {
        provide: { formSubmitOnEnter: ref(submitOnEnter) },
        stubs: { InputWrapper: { template: '<div><slot /></div>' } },
      },
    })
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing })
    wrapper.get('input').element.dispatchEvent(event)
    const filled = wrapper.emitted('input-filled')
    wrapper.unmount()
    return { event, filled }
  }

  it('preserves the default prevention used by respondent forms', () => {
    const { event, filled } = pressEnter()
    expect(event.defaultPrevented).toBe(true)
    expect(filled).toHaveLength(1)
  })

  it('allows native submission in a form that explicitly opts in', () => {
    const { event } = pressEnter({}, true)
    expect(event.defaultPrevented).toBe(false)
  })

  it('keeps a staged input from submitting its surrounding settings form', () => {
    const { event, filled } = pressEnter({ preventEnter: true }, true)
    expect(event.defaultPrevented).toBe(true)
    expect(filled).toHaveLength(1)
  })

  it('preserves an explicit per-input opt-in outside a settings form', () => {
    expect(pressEnter({ preventEnter: false }).event.defaultPrevented).toBe(false)
  })

  it('does not treat IME composition confirmation as a completed answer', () => {
    expect(pressEnter({}, true, true).filled).toBeUndefined()
  })

  it('forwards fractional steps to the actual numeric input for accessible PDF coordinates', () => {
    const wrapper = mount(TextInput, {
      props: { name: 'document_zone_x', modelValue: 0.1, nativeType: 'number', min: 0, max: 1, step: 0.01 },
      global: { stubs: { InputWrapper: { template: '<div><slot /></div>' } } },
    })
    const input = wrapper.get('input').element
    expect(input.step).toBe('0.01')
    input.stepUp()
    expect(input.value).toBe('0.11')
    wrapper.unmount()
  })
})
