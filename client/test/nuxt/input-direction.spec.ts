import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import TextInput from '../../components/forms/core/TextInput.vue'
import TextAreaInput from '../../components/forms/core/TextAreaInput.vue'
import InputWrapper from '../../components/forms/core/components/InputWrapper.vue'
import { FORM_DIRECTION_KEY } from '../../composables/useFormDirection'

/**
 * The shared field components decide every respondent field's direction and
 * most of the dashboard's. An English name in a Hebrew field had its
 * punctuation flipped, an email or phone was reordered by the bidi algorithm,
 * and an English form previewed inside the Hebrew editor got right-to-left
 * inputs inside a left-to-right form.
 */

const wrapperStub = { InputWrapper: { template: '<div><slot /></div>' } }

function mountField(component, { props = {}, formDirection = null } = {}) {
  return mount(component, {
    props: { name: 'field', ...props },
    global: {
      stubs: wrapperStub,
      provide: formDirection ? { [FORM_DIRECTION_KEY]: ref(formDirection) } : {},
    },
  })
}

describe('TextInput direction', () => {
  it('follows the Hebrew app while empty, so the placeholder and caret start on the right', () => {
    const wrapper = mountField(TextInput, { props: { modelValue: '', placeholder: 'שם מלא' } })
    expect(wrapper.get('input').attributes('dir')).toBe('rtl')
  })

  it('follows the enclosing form, not the app, when the form is English', () => {
    const wrapper = mountField(TextInput, { props: { modelValue: '' }, formDirection: 'ltr' })
    expect(wrapper.get('input').attributes('dir')).toBe('ltr')
  })

  it('reads typed Hebrew right to left and typed English by its own direction', () => {
    expect(mountField(TextInput, { props: { modelValue: 'Zoom עם הלקוח' }, formDirection: 'ltr' }).get('input').attributes('dir')).toBe('rtl')
    expect(mountField(TextInput, { props: { modelValue: 'Dana Cohen!' } }).get('input').attributes('dir')).toBe('auto')
  })

  it('sets an email, password, URL, phone, number or date left to right', () => {
    for (const nativeType of ['email', 'password', 'url', 'tel', 'number', 'date']) {
      const wrapper = mountField(TextInput, { props: { modelValue: '', nativeType } })
      expect(wrapper.get('input').attributes('dir'), nativeType).toBe('ltr')
    }
  })

  it('keeps an explicit direction', () => {
    const wrapper = mountField(TextInput, { props: { modelValue: 'שלום', dir: 'ltr' } })
    expect(wrapper.get('input').attributes('dir')).toBe('ltr')
  })
})

describe('TextAreaInput direction', () => {
  it('follows the app while empty and its own text once typed', () => {
    expect(mountField(TextAreaInput, { props: { modelValue: '' } }).get('textarea').attributes('dir')).toBe('rtl')
    expect(mountField(TextAreaInput, { props: { modelValue: 'Thanks for coming.' } }).get('textarea').attributes('dir')).toBe('auto')
    expect(mountField(TextAreaInput, { props: { modelValue: 'תודה' }, formDirection: 'ltr' }).get('textarea').attributes('dir')).toBe('rtl')
  })

  it('follows an English form while empty', () => {
    expect(mountField(TextAreaInput, { props: { modelValue: '' }, formDirection: 'ltr' }).get('textarea').attributes('dir')).toBe('ltr')
  })

  it('takes an explicit direction for left-to-right content', () => {
    const wrapper = mountField(TextAreaInput, { props: { modelValue: '+972501234567', dir: 'ltr' } })
    expect(wrapper.get('textarea').attributes('dir')).toBe('ltr')
    expect(wrapper.find('[dir="ltr"]').element.tagName).toBe('TEXTAREA')
  })
})

describe('InputWrapper direction', () => {
  it('lays the label and help out in the form\'s direction', () => {
    const inForm = mount(InputWrapper, {
      props: { name: 'field', label: 'Full name' },
      global: { provide: { [FORM_DIRECTION_KEY]: ref('ltr') }, stubs: { Icon: true } },
    })
    expect(inForm.attributes('dir')).toBe('ltr')

    const inApp = mount(InputWrapper, { props: { name: 'field', label: 'שם מלא' }, global: { stubs: { Icon: true } } })
    expect(inApp.attributes('dir')).toBe('rtl')
  })
})
