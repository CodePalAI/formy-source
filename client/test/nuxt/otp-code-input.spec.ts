import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import OtpCodeInput from '~/components/global/OtpCodeInput.vue'

const mountInput = (props = {}) => mount(OtpCodeInput, {
  props: { modelValue: '', ...props },
  attachTo: document.body,
})

const slotTexts = wrapper => wrapper.findAll('[aria-hidden="true"] > span').map(slot => slot.text())

describe('OtpCodeInput', () => {
  it('is one left-to-right numeric field, also inside a right-to-left page', () => {
    document.documentElement.setAttribute('dir', 'rtl')
    const wrapper = mountInput()
    const input = wrapper.get('[data-testid="otp-code-input"]')

    expect(wrapper.findAll('input')).toHaveLength(1)
    expect(wrapper.attributes('dir')).toBe('ltr')
    expect(input.attributes('dir')).toBe('ltr')
    expect(input.attributes('inputmode')).toBe('numeric')
    expect(input.attributes('autocomplete')).toBe('one-time-code')
    expect(input.attributes('maxlength')).toBeUndefined()

    wrapper.unmount()
    document.documentElement.removeAttribute('dir')
  })

  it('emits the digits in the order they were typed and draws them left to right', async () => {
    const wrapper = mountInput()
    await wrapper.get('input').setValue('569184')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['569184'])
    expect(wrapper.emitted('complete')).toEqual([['569184']])

    await wrapper.setProps({ modelValue: '569184' })
    expect(slotTexts(wrapper)).toEqual(['5', '6', '9', '1', '8', '4'])
    wrapper.unmount()
  })

  it('accepts a pasted grouped code and Arabic-Indic digits', async () => {
    const wrapper = mountInput()
    await wrapper.get('input').setValue('482 913')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['482913'])

    await wrapper.get('input').setValue('٤٨٢٩١٣')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['482913'])
    wrapper.unmount()
  })

  it('drops non-digits and anything past six digits', async () => {
    const wrapper = mountInput()
    const input = wrapper.get('input')
    await input.setValue('12a34567')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['123456'])
    expect((input.element as HTMLInputElement).value).toBe('123456')
    wrapper.unmount()
  })

  it('emits complete once per finished code', async () => {
    const wrapper = mountInput()
    const input = wrapper.get('input')

    await input.setValue('12345')
    expect(wrapper.emitted('complete')).toBeUndefined()

    await wrapper.setProps({ modelValue: '12345' })
    await input.setValue('123456')
    await wrapper.setProps({ modelValue: '123456' })
    await input.setValue('123456')

    expect(wrapper.emitted('complete')).toEqual([['123456']])
    wrapper.unmount()
  })

  it('marks the field invalid for assistive technology', () => {
    const wrapper = mountInput({ invalid: true, describedby: 'code-error' })
    const input = wrapper.get('input')

    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toBe('code-error')
    wrapper.unmount()
  })
})
