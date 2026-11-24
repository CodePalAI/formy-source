// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import ScaleInput from '~/components/forms/core/ScaleInput.vue'
import SliderInput from '~/components/forms/core/SliderInput.vue'
import RatingInput from '~/components/forms/heavy/RatingInput.vue'

/**
 * The three numeric inputs, driven with the values the editor could hand them.
 *
 * Each case here was reachable from the settings panel. `<input type="number">`
 * enforces `min` and `max` on its stepper only, so an author typing straight
 * into the box could save a negative step, a maximum below its minimum, or five
 * hundred stars — and every one of those reached the renderer unchecked.
 */

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

const globalConfig = {
  mocks: { $t: translate },
  stubs: { Icon: true, UIcon: true },
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})

const mountScale = (props: Record<string, unknown>) => mount(ScaleInput, {
  props: { name: 'q', ...props },
  global: globalConfig,
})

const buttons = (wrapper: ReturnType<typeof mountScale>) => wrapper.findAll('[role="radio"]')

describe('ScaleInput bounds', () => {
  it('terminates on a negative step instead of looping forever', () => {
    // The old loop was `for (i = min; i <= max; i += step)`. With a negative
    // step it never reached `max`, pushed values until the array exhausted
    // memory, and took the browser tab down with it.
    const wrapper = mountScale({ minScale: 1, maxScale: 5, stepScale: -1 })

    expect(buttons(wrapper).length).toBe(1)
  })

  it('still renders a control when the maximum sits below the minimum', () => {
    const wrapper = mountScale({ minScale: 5, maxScale: 1, stepScale: 1 })

    // An empty list drew a labelled radiogroup with nothing in it, which reads
    // as a broken form rather than a mis-configured field.
    expect(buttons(wrapper).length).toBe(1)
  })

  it('caps a range that would emit thousands of buttons', () => {
    const wrapper = mountScale({ minScale: 0, maxScale: 100000, stepScale: 1 })

    expect(buttons(wrapper).length).toBeLessThanOrEqual(100)
  })

  it('fits its columns to the number of values, not to a hardcoded five', () => {
    // 1–10 used to wrap into two rows of five; 1–3 drew three buttons squeezed
    // into the left two fifths of the field.
    const ten = mountScale({ minScale: 1, maxScale: 10, stepScale: 1 })
    const three = mountScale({ minScale: 1, maxScale: 3, stepScale: 1 })

    expect(buttons(ten).length).toBe(10)
    expect(three.find('[role="radiogroup"]').attributes('style')).toContain('repeat(3,')
  })

  it('walks a fractional step without accumulating float error', () => {
    const wrapper = mountScale({ minScale: 0, maxScale: 1, stepScale: 0.1 })
    const labels = buttons(wrapper).map(node => node.text())

    expect(labels).toHaveLength(11)
    expect(labels).toContain('0.3')
  })
})

describe('RatingInput bounds', () => {
  it('refuses to render a rating row that no screen can hold', () => {
    const wrapper = mount(RatingInput, {
      props: { name: 'q', numberOfStars: 500 },
      global: globalConfig,
    })

    expect(wrapper.findAll('[role="radio"]').length).toBe(20)
  })

  it('falls back to five for a value that is not a usable count', () => {
    const wrapper = mount(RatingInput, {
      props: { name: 'q', numberOfStars: 0 },
      global: globalConfig,
    })

    expect(wrapper.findAll('[role="radio"]').length).toBe(5)
  })
})

describe('SliderInput bounds', () => {
  it('keeps the floating value label on the track for a degenerate range', () => {
    // `(value - min) / (max - min)` is Infinity when the two bounds are equal,
    // which threw the label off the end of the slider.
    const wrapper = mount(SliderInput, {
      props: { name: 'q', minSlider: 10, maxSlider: 10, stepSlider: 1, modelValue: 10 },
      global: globalConfig,
    })

    const label = wrapper.find('.font-medium.text-sm.absolute')
    const offset = label.attributes('style')?.match(/inset-inline-start:\s*([\d.]+)px/)?.[1]

    // Half a thumb in from the start of the track — a real coordinate, where
    // the unguarded division produced `NaNpx` and dropped the label entirely.
    expect(offset).toBeDefined()
    expect(Number(offset)).toBe(8)
  })
})
