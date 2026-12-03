// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { accessibleName } from '../support/accessible-name'

/**
 * A multi-select's empty value is `[]`, and an empty array is truthy. The
 * trigger tested `modelValue` directly, so it took the "something is selected"
 * branch and rendered the selected-option slot over nothing — producing a blank
 * box with no placeholder and no text.
 *
 * On a live university housing form that is a required question ("לומד/ת
 * במחלקה:") rendered as an empty rectangle: a respondent has no indication of
 * what it asks or that it opens, and a screen reader announces "button" with
 * nothing else (axe: `button-name`, critical). Single selects were fine, because
 * their empty value is `null`.
 */
const i18nStub = () => ({ t: (key: string) => key, locale: ref('he'), locales: ref(['he']) })
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

let SelectInput: unknown

beforeEach(async () => {
  setActivePinia(createPinia())
  Element.prototype.scrollIntoView = vi.fn()
  SelectInput = (await import('../../components/forms/core/SelectInput.vue')).default
})

const mountSelect = (props: Record<string, unknown>) =>
  mount(SelectInput as never, {
    props: {
      name: 'department',
      label: 'לומד/ת במחלקה',
      placeholder: 'בחרו אפשרויות',
      options: [{ id: 'bio', name: 'ביולוגיה' }, { id: 'eng', name: 'הנדסה' }],
      ...props,
    },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { UPopover: { template: '<div><slot name="anchor" /><slot /></div>' } },
    },
  })

describe('a select with nothing chosen shows its placeholder', () => {
  it('renders the placeholder for an empty multi-select', () => {
    const wrapper = mountSelect({ multiple: true, modelValue: [] })

    const trigger = wrapper.find('button[aria-haspopup="listbox"]')
    expect(trigger.exists()).toBe(true)
    expect(trigger.text()).toContain('בחרו אפשרויות')

    wrapper.unmount()
  })

  it('renders the placeholder for an empty single select', () => {
    const wrapper = mountSelect({ modelValue: null })

    expect(wrapper.find('button[aria-haspopup="listbox"]').text()).toContain('בחרו אפשרויות')

    wrapper.unmount()
  })

  /**
   * The other half of the branch: once something is chosen the trigger must
   * stop offering the placeholder. Asserted on the placeholder rather than on
   * the option's label, because how a selected option is rendered is
   * `SelectInput`'s business and is covered by its own specs.
   */
  it('stops showing the placeholder once something is chosen', () => {
    const wrapper = mountSelect({ multiple: true, modelValue: ['bio'] })

    expect(wrapper.find('button[aria-haspopup="listbox"]').text()).not.toContain('בחרו אפשרויות')

    wrapper.unmount()
  })

  /**
   * With no placeholder configured there is nothing for the button to announce,
   * so the field label becomes its accessible name.
   */
  it('names an empty multi-select from its label when it has no placeholder', () => {
    const wrapper = mountSelect({ multiple: true, modelValue: [], placeholder: '' })

    expect(accessibleName(wrapper, 'button[aria-haspopup="listbox"]')).toBe('לומד/ת במחלקה')

    wrapper.unmount()
  })

  it('does not override a name the button already announces', () => {
    const wrapper = mountSelect({ multiple: true, modelValue: [] })

    expect(wrapper.find('button[aria-haspopup="listbox"]').attributes('aria-label')).toBeUndefined()

    wrapper.unmount()
  })
})
