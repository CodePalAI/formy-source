import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CheckboxInput from '../../components/forms/core/CheckboxInput.vue'
import Errors from '~/composables/lib/vForm/Errors'

describe('CheckboxInput', () => {
  const createWrapper = (props = {}) => {
    return mount(CheckboxInput, {
      props: {
        name: 'terms',
        label: 'I accept the terms',
        modelValue: false,
        ...props,
      },
      global: {
        stubs: {
          InputWrapper: {
            props: ['inputStyle'],
            template: '<div :style="inputStyle"><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
          },
          Icon: true,
        },
        provide: {
          form: undefined,
        },
      },
    })
  }

  it('associates the visible label with the checkbox input', () => {
    const wrapper = createWrapper({ id: 'terms-checkbox' })

    const input = wrapper.find('input[type="checkbox"]')
    const labels = wrapper.findAll('label')
    const visibleLabel = labels.find(label => label.text().includes('I accept the terms'))

    expect(input.attributes('id')).toBe('terms-checkbox')
    expect(visibleLabel?.attributes('for')).toBe('terms-checkbox')
  })

  it('falls back to the field name when no id is provided', () => {
    const wrapper = createWrapper()

    const input = wrapper.find('input[type="checkbox"]')
    const labels = wrapper.findAll('label')
    const visibleLabel = labels.find(label => label.text().includes('I accept the terms'))

    expect(input.attributes('id')).toBe('terms')
    expect(visibleLabel?.attributes('for')).toBe('terms')
  })

  /**
   * `VCheckbox` used to render its `<label>` unconditionally. `CheckboxInput`
   * gives it no slot content — it renders its own `InputLabel` beside the box
   * — so every checkbox field in the product emitted a second, *empty* label
   * pointing at the same input. Browsers concatenate all associated labels so
   * the name still came out right, but older screen readers announce only the
   * first one, which was the blank one. On a required consent tick box that is
   * the difference between "I have read the terms" and silence.
   */
  it('associates exactly one label with the checkbox', () => {
    const wrapper = createWrapper({ id: 'terms-checkbox' })

    const associated = wrapper.findAll('label')
      .filter(label => label.attributes('for') === 'terms-checkbox')

    expect(associated).toHaveLength(1)
    expect(associated[0].text()).toContain('I accept the terms')
  })

  it('leaves no empty label anywhere in the field', () => {
    const wrapper = createWrapper()

    const empty = wrapper.findAll('label').filter(label => label.text().trim() === '')

    expect(empty).toHaveLength(0)
  })

  /**
   * The 8px between box and text used to come from the label's `ms-2`. With the
   * label gone that gap would have silently closed on every form, so it moved
   * onto the input itself.
   */
  it('keeps the gap between the box and its text', () => {
    const wrapper = createWrapper()

    expect(wrapper.find('input[type="checkbox"]').classes()).toContain('me-2')
  })

  /**
   * A consent tick box is the field most likely to be the one a respondent
   * missed, and on a signing form it is the one with legal weight. After a
   * failed submit it carried no `aria-invalid` and no pointer to its own error
   * text, so a screen reader user tabbing back through the form heard nothing
   * to distinguish it from the fields that had been accepted.
   */
  describe('when the field has failed validation', () => {
    const withError = () => {
      const form = { errors: new Errors() }
      form.errors.set('terms', 'You must accept the terms.')
      return mount(CheckboxInput, {
        props: { name: 'terms', label: 'I accept the terms', modelValue: false, form },
        global: {
          stubs: {
            InputWrapper: {
              template: '<div><slot name="label" /><slot /><slot name="error" /></div>',
            },
            Icon: true,
          },
        },
      })
    }

    it('marks the checkbox itself as invalid', () => {
      expect(withError().find('input[type="checkbox"]').attributes('aria-invalid')).toBe('true')
    })

    it('points the checkbox at its own error text', () => {
      const described = withError().find('input[type="checkbox"]').attributes('aria-describedby')

      expect(described).toContain('terms-error')
    })

    it('puts the aria attributes on the control, not the wrapper', () => {
      const wrapper = withError()

      expect(wrapper.find('div[aria-invalid]').exists()).toBe(false)
    })

    it('leaves the attribute off entirely when the field is valid', () => {
      const wrapper = createWrapper()

      expect(wrapper.find('input[type="checkbox"]').attributes('aria-invalid')).toBeUndefined()
    })
  })

  /**
   * The tick box and its label are two separate targets — clicking either
   * toggles the field. The box is 20px, and the label was a single 15px line,
   * so on a consent question the two things a thumb can aim at were both under
   * the 24px WCAG 2.2 asks for.
   */
  it('gives the clickable label a 24px minimum height', () => {
    const wrapper = createWrapper({ id: 'terms-checkbox' })
    const label = wrapper.findAll('label').find(l => l.text().includes('I accept the terms'))

    expect(label?.classes()).toContain('min-h-6')
    expect(label?.classes()).toContain('inline-flex')
  })
})
