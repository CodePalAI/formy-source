import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import InputLabel from '../../components/forms/core/components/InputLabel.vue'

/**
 * InputWrapper always passes `:presentation` to InputLabel, but InputLabel used
 * to declare no such prop. Two things went wrong at once:
 *
 *  1. Vue fell the value through to the root <label> as a bare
 *     `presentation="classic"` HTML attribute. The W3C validator flags this on
 *     the live login page: 'Attribute "presentation" not allowed on element
 *     "label" at this point.'
 *  2. It never reached the tv() call, so `defaultVariants.presentation` won and
 *     the theme's `presentation: 'focused'` compound variants never applied —
 *     every label in a focused (one-question-at-a-time) form rendered one font
 *     size too small.
 */
describe('InputLabel presentation prop', () => {
  const createWrapper = (props = {}) =>
    mount(InputLabel, {
      props: { label: 'שם מלא', ...props },
      global: { stubs: { Icon: true } },
    })

  it('does not leak `presentation` onto the <label> as an invalid attribute', () => {
    const label = createWrapper({ presentation: 'classic' }).find('label')

    expect(label.exists()).toBe(true)
    expect(label.attributes('presentation')).toBeUndefined()
  })

  it('applies the focused compound variant instead of the classic default', () => {
    const classic = createWrapper({ presentation: 'classic', size: 'md' })
    const focused = createWrapper({ presentation: 'focused', size: 'md' })

    expect(classic.find('label').classes()).toContain('text-sm')
    expect(focused.find('label').classes()).toContain('text-base')
    expect(focused.find('label').classes()).not.toContain('text-sm')
  })

  it('steps the label size up for every size in focused presentation', () => {
    const expected: Record<string, [string, string]> = {
      xs: ['text-xs', 'text-sm'],
      sm: ['text-xs', 'text-sm'],
      md: ['text-sm', 'text-base'],
      lg: ['text-base', 'text-xl'],
    }

    for (const [size, [classicClass, focusedClass]] of Object.entries(expected)) {
      expect(
        createWrapper({ presentation: 'classic', size }).find('label').classes(),
        `${size} classic`,
      ).toContain(classicClass)
      expect(
        createWrapper({ presentation: 'focused', size }).find('label').classes(),
        `${size} focused`,
      ).toContain(focusedClass)
    }
  })

  it('defaults to classic when the prop is omitted', () => {
    const label = createWrapper({ size: 'lg' }).find('label')

    expect(label.classes()).toContain('text-base')
    expect(label.attributes('presentation')).toBeUndefined()
  })
})
