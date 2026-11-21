import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import ColorInput from '~/components/forms/core/ColorInput.vue'
import Errors from '~/composables/lib/vForm/Errors'
import { translateHe } from '../support/i18n'

enableAutoUnmount(afterEach)

describe('shared input accessibility seams', () => {
  it('associates child-only errors and clears them when the field changes', async () => {
    const form = reactive({ answer: '', errors: new Errors() })
    const wrapper = mount(TextInput, {
      props: { name: 'answer', label: 'תשובה', form },
      global: { stubs: { Icon: true }, mocks: { $t: translateHe } },
    })
    form.errors.set({ 'answer.0': ['הפריט אינו תקין'], 'answer_other.0': ['שדה אחר'] })
    await nextTick()
    const input = wrapper.get('input')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toContain('answer-error')
    expect(wrapper.get('#answer-error').text()).toContain('הפריט אינו תקין')
    expect(wrapper.get('#answer-error').text()).not.toContain('שדה אחר')
    await input.setValue('תשובה מתוקנת')
    expect(input.attributes('aria-invalid')).toBeUndefined()
    expect(input.attributes('aria-describedby')).toBeUndefined()
    expect(form.errors.all()).toEqual({ 'answer_other.0': ['שדה אחר'] })
  })

  it('finds custom help slots even when a script-setup field forwards only emit', () => {
    const wrapper = mount(ColorInput, {
      props: { name: 'brand', label: 'צבע' },
      slots: { help: '<p>יש לבחור צבע עם ניגודיות מספקת</p>' },
      global: { stubs: { Icon: true } },
    })
    expect(wrapper.get('input').attributes('aria-describedby')).toBe('brand-help')
    expect(wrapper.findAll('#brand-help')).toHaveLength(1)
    expect(wrapper.get('#brand-help').text()).toContain('ניגודיות מספקת')
  })
})
