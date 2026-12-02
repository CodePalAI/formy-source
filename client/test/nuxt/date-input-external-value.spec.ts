import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import DateInput from '../../components/forms/heavy/DateInput.vue'

// `useI18n` is auto-imported in the app but the i18n module is disabled under
// the Nuxt test environment, so the component's setup needs it stubbed.
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))

/**
 * The form editor's live preview keeps a mounted DateInput and changes its
 * bound value from the outside (e.g. toggling "prefill with today's date").
 * These specs pin that the displayed date follows those external changes —
 * including clearing — instead of only picking up the very first value.
 */
describe('DateInput external value changes', () => {
  const createWrapper = (props = {}) => mount(DateInput, {
    props: {
      name: 'date',
      label: 'Date',
      modelValue: null,
      ...props,
    },
    global: {
      stubs: {
        InputWrapper: {
          template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
        },
        DatePicker: true,
        Icon: true,
        UPopover: { template: '<div><slot /><slot name="content" /></div>' },
        VTransition: { template: '<div><slot /></div>' },
      },
      provide: {
        form: undefined,
      },
      mocks: { $t: (key: string) => key },
    },
  })

  it('shows a value set after mount', async () => {
    const wrapper = createWrapper()
    expect(wrapper.vm.formattedDatePreview).toBe('')

    await wrapper.setProps({ modelValue: '2026-08-02T09:00:00.000Z' })

    expect(wrapper.vm.formattedDatePreview).toBe('02/08/2026')
  })

  it('clears the displayed date when the value is removed', async () => {
    const wrapper = createWrapper({ modelValue: '2026-08-02T09:00:00.000Z' })
    expect(wrapper.vm.formattedDatePreview).toBe('02/08/2026')

    await wrapper.setProps({ modelValue: null })

    expect(wrapper.vm.formattedDatePreview).toBe('')
  })

  it('follows a replacement value', async () => {
    const wrapper = createWrapper({ modelValue: '2026-08-02T09:00:00.000Z' })

    await wrapper.setProps({ modelValue: '2026-09-15T09:00:00.000Z' })

    expect(wrapper.vm.formattedDatePreview).toBe('15/09/2026')
  })

  it('publishes an emptied range as null rather than an array of nulls', async () => {
    const wrapper = createWrapper({ dateRange: true, modelValue: ['2026-08-02T09:00:00.000Z', '2026-08-05T09:00:00.000Z'] })
    expect(wrapper.vm.formattedDatePreview).toBe('02/08/2026 - 05/08/2026')

    await wrapper.setProps({ modelValue: null })

    expect(wrapper.vm.formattedDatePreview).toBe('')
    const emitted = wrapper.emitted('update:modelValue') ?? []
    for (const [value] of emitted) {
      expect(Array.isArray(value) && value.every(entry => entry === null)).toBe(false)
    }
  })
})
