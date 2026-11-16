import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ClockTimePicker from '../../components/forms/heavy/ClockTimePicker.vue'

/**
 * The hours-only field used to render v-calendar's time picker, which showed
 * `0NaN undefined` for an empty value and was near-impossible to click. This
 * pins the replacement: an empty picker stays empty, the dial commits a padded
 * `HH:mm`, and the keyboard path works without a pointer.
 */
describe('ClockTimePicker', () => {
  const DIAL_SIZE = 224

  const createWrapper = (props = {}) => mount(ClockTimePicker, {
    props: { modelValue: null, ...props },
    global: {
      stubs: { Icon: true },
      mocks: { $t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${params.value}` : key) },
    },
  })

  const dial = (wrapper: ReturnType<typeof createWrapper>) => {
    const element = wrapper.find('div.touch-none')
    // jsdom has no layout, so the dial reports a zero-sized box unless we fake it.
    element.element.getBoundingClientRect = () => ({
      left: 0, top: 0, width: DIAL_SIZE, height: DIAL_SIZE, right: DIAL_SIZE, bottom: DIAL_SIZE, x: 0, y: 0, toJSON: () => ({}),
    })
    return element
  }

  // Angles run clockwise from 12 o'clock, like a real clock face.
  const pointAt = (angleDeg: number, radius: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180
    return {
      clientX: DIAL_SIZE / 2 + Math.cos(rad) * radius,
      clientY: DIAL_SIZE / 2 + Math.sin(rad) * radius,
      pointerId: 1,
    }
  }

  const lastValue = (wrapper: ReturnType<typeof createWrapper>) => {
    const emitted = wrapper.emitted('update:modelValue')
    return emitted ? emitted[emitted.length - 1][0] : undefined
  }

  const segments = (wrapper: ReturnType<typeof createWrapper>) => wrapper.findAll('button[aria-pressed]')

  it('renders placeholders instead of NaN when nothing is picked yet', () => {
    const wrapper = createWrapper()

    expect(wrapper.text()).not.toMatch(/NaN|undefined/i)
    expect(segments(wrapper)[0].text()).toBe('--')
    expect(segments(wrapper)[1].text()).toBe('--')
    expect(wrapper.find('svg line').exists()).toBe(false)
  })

  it('commits a zero-padded HH:mm from the dial and moves on to minutes', async () => {
    const wrapper = createWrapper()
    const element = dial(wrapper)

    // 9 o'clock position on the outer ring is hour 09 in 24h mode.
    await element.trigger('pointerdown', pointAt(270, 94))
    await element.trigger('pointerup', pointAt(270, 94))
    expect(lastValue(wrapper)).toBe('09:00')

    await wrapper.setProps({ modelValue: '09:00' })
    await element.trigger('pointerdown', pointAt(37 * 6, 94))
    expect(lastValue(wrapper)).toBe('09:37')
  })

  it('reads hours 12-23 off the inner ring of the 24h dial', async () => {
    const wrapper = createWrapper({ modelValue: '09:37' })
    const element = dial(wrapper)

    await element.trigger('pointerdown', pointAt(90, 52))
    expect(lastValue(wrapper)).toBe('15:37')
  })

  it('keeps the 12h dial on a single ring and respects the meridiem', async () => {
    const wrapper = createWrapper({ modelValue: null, timeFormat: '12' })
    const element = dial(wrapper)

    await element.trigger('pointerdown', pointAt(90, 52))
    expect(lastValue(wrapper)).toBe('03:00')

    await wrapper.setProps({ modelValue: '03:00' })
    const meridiemButtons = segments(wrapper)
    await meridiemButtons[3].trigger('click')
    expect(lastValue(wrapper)).toBe('15:00')
  })

  it('accepts typed digits and hands off to the minutes segment', async () => {
    const wrapper = createWrapper()
    const [hourSegment, minuteSegment] = segments(wrapper)

    await hourSegment.trigger('keydown', { key: '2' })
    await wrapper.setProps({ modelValue: lastValue(wrapper) as string })
    await hourSegment.trigger('keydown', { key: '3' })
    expect(lastValue(wrapper)).toBe('23:00')

    await wrapper.setProps({ modelValue: '23:00' })
    await minuteSegment.trigger('keydown', { key: '4' })
    await wrapper.setProps({ modelValue: lastValue(wrapper) as string })
    await minuteSegment.trigger('keydown', { key: '5' })
    expect(lastValue(wrapper)).toBe('23:45')
  })

  it('steps and wraps with the arrow keys', async () => {
    const wrapper = createWrapper({ modelValue: '00:00' })
    const [hourSegment, minuteSegment] = segments(wrapper)

    await hourSegment.trigger('keydown', { key: 'ArrowDown' })
    expect(lastValue(wrapper)).toBe('23:00')

    await minuteSegment.trigger('keydown', { key: 'ArrowDown' })
    expect(lastValue(wrapper)).toBe('00:59')
  })

  it('fills in the current time from the "now" shortcut', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 7, 3, 9, 4))

    const wrapper = createWrapper()
    const [nowButton] = wrapper.findAll('button:not([aria-pressed])')
    await nowButton.trigger('click')

    expect(lastValue(wrapper)).toBe('09:04')
    vi.useRealTimers()
  })

  it('asks the field to close from the confirm button', async () => {
    const wrapper = createWrapper({ modelValue: '09:04' })
    const buttons = wrapper.findAll('button:not([aria-pressed])')
    await buttons[buttons.length - 1].trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
