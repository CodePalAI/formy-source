import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LandingContactField from '../../components/landing/LandingContactField.vue'

/**
 * The hint/error paragraphs used to render INSIDE the <label>. The W3C Nu
 * validator flags this on the live homepage:
 *
 *   'Element "p" not allowed as child of element "label" in this context.'
 *
 * <label> only accepts phrasing content. Beyond validity, the accessible name
 * of a labelled control is computed from the label's whole subtree, so the hint
 * text was folded into the field's *name* — and then announced a second time as
 * its *description* via aria-describedby.
 */
describe('LandingContactField label content model', () => {
  const HINT = 'לאיזה סוג טופס אתם זקוקים?'
  const LABEL = 'הודעה'

  const createWrapper = (props = {}) =>
    mount(LandingContactField, {
      props: { id: 'lpc-message', label: LABEL, ...props },
    })

  it('keeps the hint paragraph outside the <label>', () => {
    const wrapper = createWrapper({ hint: HINT })
    const label = wrapper.get('label')

    expect(label.find('p').exists()).toBe(false)
    expect(wrapper.get('#lpc-message-hint').text()).toBe(HINT)
  })

  it('keeps the error paragraph outside the <label>', () => {
    const wrapper = createWrapper({ error: 'שדה חובה' })
    const label = wrapper.get('label')

    expect(label.find('p').exists()).toBe(false)
    expect(wrapper.get('#lpc-message-error').text()).toBe('שדה חובה')
  })

  it('does not fold the hint into the accessible name of the field', () => {
    const wrapper = createWrapper({ hint: HINT })

    // The accname of an input labelled via <label for> is the label subtree.
    expect(wrapper.get('label').text()).toContain(LABEL)
    expect(wrapper.get('label').text()).not.toContain(HINT)
  })

  it('still describes the field via aria-describedby', () => {
    const hinted = createWrapper({ hint: HINT })
    expect(hinted.get('input').attributes('aria-describedby')).toBe('lpc-message-hint')

    const errored = createWrapper({ error: 'שדה חובה' })
    expect(errored.get('input').attributes('aria-describedby')).toBe('lpc-message-error')
  })

  it('keeps the invalid styling hook on the <label>', () => {
    const wrapper = createWrapper({ error: 'שדה חובה' })

    // .lpcf-invalid .lpcf-input and .lpcf-input ~ .lpcf-label are scoped CSS
    // that only work while the class and the input/span sibling pair stay put.
    const label = wrapper.get('label')
    expect(label.classes()).toContain('lpcf-invalid')
    expect(label.find('input.lpcf-input').exists()).toBe(true)
    expect(label.find('span.lpcf-label').exists()).toBe(true)
  })
})
