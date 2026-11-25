// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive, nextTick } from 'vue'
import FlatSelectInput from '~/components/forms/core/FlatSelectInput.vue'
import FocusedSelectorInput from '~/components/forms/core/FocusedSelectorInput.vue'
import SelectInput from '~/components/forms/core/SelectInput.vue'

const translate = (key: string) => key

// `$t` is injected globally by the i18n module at runtime; a bare `mount` has
// no such global, and these inputs have always used it for their aria labels.
const global = { mocks: { $t: translate } }

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }))

/**
 * "Other" has to work in both renderers, and the radio/checkbox one is the
 * reason it exists: it is where an author most expects the option, and the
 * setting that used to cover this case (`allow_creation`) is switched off
 * whenever the field is drawn as radio buttons.
 *
 * These mount the real inputs and drive them the way a respondent would, so
 * they cover the wiring the composable's own tests cannot: that the row renders
 * last, that the box appears on selection, and that the answer written back to
 * the form is the typed text rather than the sentinel behind the row.
 */
const OPTIONS = [
  { value: 'תלונה', name: 'תלונה' },
  { value: 'בקשה', name: 'בקשה' },
]

const mountFlat = (props = {}) => {
  const form = reactive({ q1: null })

  return {
    form,
    wrapper: mount(FlatSelectInput, {
      global,
      props: {
        name: 'q1',
        form,
        options: OPTIONS,
        allowOther: true,
        otherLabel: 'אחר',
        ...props,
      },
    }),
  }
}

describe('FlatSelectInput with an "other" row', () => {
  it('renders the row last, after every real choice', () => {
    const { wrapper } = mountFlat()
    const rows = wrapper.findAll('[role="radio"]')

    expect(rows).toHaveLength(3)
    expect(rows[2].text()).toContain('אחר')
  })

  it('does not render the row when the setting is off', () => {
    const { wrapper } = mountFlat({ allowOther: false })

    expect(wrapper.findAll('[role="radio"]')).toHaveLength(2)
  })

  it('shows no box until the row is picked', async () => {
    const { wrapper } = mountFlat()

    expect(wrapper.find('input[type="text"]').exists()).toBe(false)

    await wrapper.findAll('[role="radio"]')[2].trigger('click')

    expect(wrapper.find('input[type="text"]').exists()).toBe(true)
  })

  it('writes the typed text to the form, never the value behind the row', async () => {
    const { wrapper, form } = mountFlat()

    await wrapper.findAll('[role="radio"]')[2].trigger('click')
    // Picking the row alone answers nothing, so a required field still blocks.
    expect(form.q1).toBeNull()

    await wrapper.find('input[type="text"]').setValue('בקשת החזר')

    expect(form.q1).toBe('בקשת החזר')
  })

  it('closes the box and keeps the choice when a listed option is picked', async () => {
    const { wrapper, form } = mountFlat()

    await wrapper.findAll('[role="radio"]')[2].trigger('click')
    await wrapper.find('input[type="text"]').setValue('בקשת החזר')
    await wrapper.findAll('[role="radio"]')[0].trigger('click')

    expect(form.q1).toBe('תלונה')
    expect(wrapper.find('input[type="text"]').exists()).toBe(false)
  })

  it('reopens the box for an answer the form already carried', async () => {
    const form = reactive({ q1: 'משהו אחר' })
    const wrapper = mount(FlatSelectInput, {
      global,
      props: { name: 'q1', form, options: OPTIONS, allowOther: true, otherLabel: 'אחר' },
    })
    await nextTick()

    // A restored draft or a URL prefill lands here, and an answer matching no
    // option can only have come from the box.
    const box = wrapper.find('input[type="text"]')
    expect(box.exists()).toBe(true)
    expect((box.element as HTMLInputElement).value).toBe('משהו אחר')
  })

  it('keeps the typed text out of a multi-select answer as a sentinel', async () => {
    const form = reactive({ q1: [] })
    const wrapper = mount(FlatSelectInput, {
      global,
      props: { name: 'q1', form, options: OPTIONS, multiple: true, allowOther: true, otherLabel: 'אחר' },
    })

    await wrapper.findAll('[role="checkbox"]')[0].trigger('click')
    await wrapper.findAll('[role="checkbox"]')[2].trigger('click')
    await wrapper.find('input[type="text"]').setValue('בקשת החזר')

    expect(form.q1).toEqual(['תלונה', 'בקשת החזר'])
  })
})

describe('SelectInput with an "other" row', () => {
  const mountDropdown = (props = {}) => {
    const form = reactive({ q1: null })

    return {
      form,
      wrapper: mount(SelectInput, {
        global,
        props: {
          name: 'q1',
          form,
          options: OPTIONS,
          allowOther: true,
          otherLabel: 'אחר',
          ...props,
        },
      }),
    }
  }

  it('offers the row as the last entry in the list', () => {
    const { wrapper } = mountDropdown()

    expect(wrapper.vm.finalOptions.at(-1).name).toBe('אחר')
    expect(wrapper.vm.finalOptions).toHaveLength(3)
  })

  it('leaves the list untouched when the setting is off', () => {
    const { wrapper } = mountDropdown({ allowOther: false })

    expect(wrapper.vm.finalOptions).toHaveLength(2)
  })

  it('shows the box below the closed dropdown, where it stays reachable', async () => {
    const { wrapper, form } = mountDropdown()

    expect(wrapper.find('input[type="text"]').exists()).toBe(false)

    wrapper.vm.selectionValue = wrapper.vm.finalOptions.at(-1).value
    await nextTick()

    expect(wrapper.find('input[type="text"]').exists()).toBe(true)

    await wrapper.find('input[type="text"]').setValue('בקשת החזר')
    expect(form.q1).toBe('בקשת החזר')
  })
})

describe('FocusedSelectorInput with an "other" row', () => {
  const mountFocused = (props = {}) => {
    const form = reactive({ q1: null })

    return {
      form,
      wrapper: mount(FocusedSelectorInput, {
        global,
        props: {
          name: 'q1',
          form,
          options: OPTIONS,
          allowOther: true,
          otherLabel: 'אחר',
          ...props,
        },
      }),
    }
  }

  it('gives the row its own card and letter, at the end', () => {
    const { wrapper } = mountFocused()
    const cards = wrapper.findAll('[role="option"]')

    expect(cards).toHaveLength(3)
    expect(cards[2].text()).toContain('אחר')
    // Letters are positional, so the row picks up the next one for free.
    expect(cards[2].text()).toContain('C')
  })

  it('writes the typed text and does not slide on before it is typed', async () => {
    const { wrapper, form } = mountFocused()

    await wrapper.findAll('[role="option"]')[2].trigger('click')

    // Auto-advance here would carry the respondent past the box.
    expect(wrapper.emitted('input-filled')).toBeUndefined()

    await wrapper.find('input[type="text"]').setValue('בקשת החזר')
    expect(form.q1).toBe('בקשת החזר')
  })

  it('still advances normally for an ordinary choice', async () => {
    const { wrapper, form } = mountFocused()

    await wrapper.findAll('[role="option"]')[0].trigger('click')

    expect(form.q1).toBe('תלונה')
    expect(wrapper.find('input[type="text"]').exists()).toBe(false)
  })
})
