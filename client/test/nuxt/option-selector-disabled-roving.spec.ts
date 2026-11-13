import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import OptionSelectorInput from '../../components/forms/core/OptionSelectorInput.vue'

/**
 * A selection can outlive its own availability. The option display style is the
 * live case: a workspace that loses its plan keeps the `image_only` it chose
 * while both picture options turn disabled, so the *selected* option is a
 * disabled one.
 *
 * The listbox is a single tab stop, and it was handed to whichever option was
 * selected. Handing it to a disabled button removes every tab stop from the
 * control — the container is `tabindex="-1"` and every other option is `-1`
 * because it is not the roving one — so there is no way to tab in, the arrow
 * handler never fires, and the only route back to a usable mode is the mouse.
 */
const stubs = {
  InputWrapper: { template: '<div><slot /></div>' },
  UTooltip: { template: '<div><slot /></div>' },
  Icon: { template: '<i />' },
}

function mountSelector(options: any[], modelValue: string | null) {
  return mount(OptionSelectorInput, {
    props: { name: 'display', options, modelValue, optionKey: 'name' },
    global: { stubs, mocks: { $t: (key: string) => key } },
  })
}

const tabIndexes = (wrapper: ReturnType<typeof mountSelector>) =>
  wrapper.findAll('button').map(b => b.attributes('tabindex'))

const displayOptions = [
  { name: 'text_only', label: 'טקסט בלבד' },
  { name: 'text_and_image', label: 'טקסט ותמונה', disabled: true },
  { name: 'image_only', label: 'תמונה בלבד', disabled: true },
]

describe('OptionSelectorInput roving tab stop', () => {
  it('keeps a tab stop when the selected option is disabled', () => {
    const wrapper = mountSelector(displayOptions, 'image_only')

    expect(tabIndexes(wrapper)).toContain('0')
  })

  it('puts that tab stop on an option that can actually be chosen', () => {
    const wrapper = mountSelector(displayOptions, 'image_only')
    const indexes = tabIndexes(wrapper)

    expect(indexes[0]).toBe('0')
    expect(indexes[1]).toBe('-1')
    expect(indexes[2]).toBe('-1')
  })

  it('still gives the tab stop to the selection while it is usable', () => {
    const wrapper = mountSelector(
      [
        { name: 'small', label: 'קטן' },
        { name: 'medium', label: 'בינוני' },
        { name: 'large', label: 'גדול' },
      ],
      'medium',
    )

    expect(tabIndexes(wrapper)).toEqual(['-1', '0', '-1'])
  })

  it('leaves no tab stop when nothing in the control can be operated', () => {
    const wrapper = mountSelector(
      [
        { name: 'a', label: 'א', disabled: true },
        { name: 'b', label: 'ב', disabled: true },
      ],
      'a',
    )

    // Asserted on the roving index itself: every button in an all-disabled
    // list renders `-1` from the `option.disabled` arm of the same expression,
    // so reading tabindex here would pass with the fix reverted.
    expect((wrapper.vm as any).rovingIdx).toBe(-1)
  })
})

describe('OptionSelectorInput arrow keys', () => {
  it('steps over a disabled option instead of landing on one', async () => {
    const wrapper = mountSelector(
      [
        { name: 'a', label: 'א' },
        { name: 'b', label: 'ב', disabled: true },
        { name: 'c', label: 'ג' },
      ],
      'a',
    )

    // `.focus()` is a no-op on a disabled button, so stepping onto one leaves
    // focus where it was and the arrow key reads as dead.
    await wrapper.find('[role="listbox"]').trigger('keydown', { key: 'ArrowRight' })

    expect(wrapper.vm.focusedIdx ?? (wrapper.vm as any).focusedIdx).toBe(2)
  })
})
