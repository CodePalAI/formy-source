// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import ScaleInput from '~/components/forms/core/ScaleInput.vue'
import SliderInput from '~/components/forms/core/SliderInput.vue'

/**
 * Endpoint captions on a `scale` and a `slider`.
 *
 * A bare 1-5 row does not say which end is good, which is the entire question a
 * Likert or NPS scale asks. Without these the author's only way to say it was to
 * write it into the field name or the help text, where it sits far from the
 * numbers it describes.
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

describe('scale endpoint captions', () => {
  const mountScale = (props: Record<string, unknown>) => mount(ScaleInput, {
    props: { name: 'q', minScale: 1, maxScale: 5, stepScale: 1, ...props },
    global: globalConfig,
  })

  it('offers the top value of a fractional scale', () => {
    // 0.3 / 0.1 is 2.9999999999999996: a plain floor drew 0, 0.1 and 0.2 and
    // left the configured maximum impossible to choose.
    const wrapper = mountScale({ minScale: 0, maxScale: 0.3, stepScale: 0.1 })

    expect((wrapper.vm as unknown as { scaleList: number[] }).scaleList).toEqual([0, 0.1, 0.2, 0.3])
  })

  it('renders both captions when both are set', () => {
    const wrapper = mountScale({ minLabel: 'בכלל לא', maxLabel: 'במידה רבה' })

    expect(wrapper.text()).toContain('בכלל לא')
    expect(wrapper.text()).toContain('במידה רבה')
  })

  it('renders no caption row at all when neither is set', () => {
    // An empty flex row would still take vertical space under every scale that
    // does not use captions.
    const wrapper = mountScale({})

    expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(false)
  })

  it('names the endpoint for a screen reader, which cannot see the caption', () => {
    // The caption row is `aria-hidden`, so the meaning has to travel on the
    // radio itself or it is lost entirely.
    const wrapper = mountScale({ minLabel: 'גרוע', maxLabel: 'מצוין' })
    const radios = wrapper.findAll('[role="radio"]')

    expect(radios[0].attributes('aria-label')).toContain('גרוע')
    expect(radios[radios.length - 1].attributes('aria-label')).toContain('מצוין')
  })

  it('leaves the values in between named by their number alone', () => {
    const wrapper = mountScale({ minLabel: 'גרוע', maxLabel: 'מצוין' })
    const middle = wrapper.findAll('[role="radio"]')[2]

    expect(middle.attributes('aria-label')).not.toContain('גרוע')
    expect(middle.attributes('aria-label')).not.toContain('מצוין')
  })

  it('names the value once the scale wraps and the ends move', () => {
    // A 0-10 NPS scale wraps into two rows of six, so the end of the first row
    // is 6, not 10. A caption pinned to the container edge would sit under 6
    // and read as a caption for it.
    const wrapper = mountScale({
      minScale: 0, maxScale: 10, stepScale: 1, minLabel: 'בכלל לא', maxLabel: 'בהחלט',
    })

    expect(wrapper.text()).toContain('0 — בכלל לא')
    expect(wrapper.text()).toContain('10 — בהחלט')
  })

  it('leaves the captions bare while the scale still fits one row', () => {
    const wrapper = mountScale({ minLabel: 'גרוע', maxLabel: 'מצוין' })

    expect(wrapper.text()).not.toContain('1 — גרוע')
    expect(wrapper.text()).toContain('גרוע')
  })
})

describe('slider endpoint captions', () => {
  const mountSlider = (props: Record<string, unknown>) => mount(SliderInput, {
    props: { name: 'q', minSlider: 0, maxSlider: 10, stepSlider: 1, ...props },
    global: globalConfig,
  })

  it('renders the captions under the track', () => {
    const wrapper = mountSlider({ minLabel: 'לא חשוב', maxLabel: 'קריטי' })

    expect(wrapper.text()).toContain('לא חשוב')
    expect(wrapper.text()).toContain('קריטי')
  })

  it('announces the caption when the thumb sits on that end', () => {
    const wrapper = mountSlider({ minLabel: 'לא חשוב', maxLabel: 'קריטי', modelValue: 10 })

    expect(wrapper.find('input[type="range"]').attributes('aria-valuetext')).toContain('קריטי')
  })

  it('announces nothing extra in the middle of the range', () => {
    const wrapper = mountSlider({ minLabel: 'לא חשוב', maxLabel: 'קריטי', modelValue: 5 })

    expect(wrapper.find('input[type="range"]').attributes('aria-valuetext')).toBeUndefined()
  })

  it('gives the range an id so its label can point at it', () => {
    const wrapper = mountSlider({})

    expect(wrapper.find('input[type="range"]').attributes('id')).toBe('q')
  })
})
