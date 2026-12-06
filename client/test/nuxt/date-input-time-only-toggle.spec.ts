import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import DateInput from '../../components/forms/heavy/DateInput.vue'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))

/**
 * Flipping "hours only" in the editor changes what a stored value *means*, so
 * the input drops anything the new mode cannot represent.
 *
 * It must not drop a value the new mode *can* represent. The editor re-prefills
 * the field as the toggle flips — `prefill_today` means "prefill with the
 * current time" in hours-only mode — and both writes land in the same tick.
 * When the input cleared unconditionally it published `null` back over the
 * fresh prefill, so a field with the prefill switched on went blank and stayed
 * blank: flipping "hours only" again just cleared again, and only toggling the
 * prefill itself off and on recovered, because that leaves `timeOnly` alone.
 *
 * These specs bind with a real `v-model` so the published value feeds back into
 * the prop, which is what makes the clobber observable at all.
 */
// Midday UTC, so it is the 3rd of August in every timezone the CI matrix runs
// the suite under. A midnight-with-offset literal would be the previous day on
// a UTC runner, and this spec would only pass on its author's machine.
const A_DATE = '2026-08-03T12:00:00.000Z'
const A_TIME = '14:37'

describe('DateInput switching between date and hours-only', () => {
  const mountHost = (initial: unknown, initialTimeOnly = false) => {
    const value = ref(initial)
    const timeOnly = ref(initialTimeOnly)

    const wrapper = mount(defineComponent({
      setup: () => () => h(DateInput, {
        name: 'date',
        label: 'Date',
        modelValue: value.value,
        timeOnly: timeOnly.value,
        'onUpdate:modelValue': (next: unknown) => { value.value = next },
      }),
    }), {
      global: {
        stubs: {
          InputWrapper: {
            template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
          },
          DatePicker: true,
          Icon: true,
          UPopover: { template: '<div><slot /><slot name="content" /></div>' },
          VTransition: { template: '<div><slot /></div>' },
          ClockTimePicker: true,
        },
        provide: { form: undefined },
        mocks: { $t: (key: string) => key },
      },
    })

    const preview = () => wrapper.findComponent(DateInput).vm.formattedDatePreview
    return { value, timeOnly, preview }
  }

  const settle = async () => {
    await nextTick()
    await nextTick()
  }

  it('keeps a prefill that lands in the same tick as the toggle', async () => {
    // The editor's prefill sync and the `time_only` prop change arrive
    // together. This is the reported bug: the field went blank.
    const host = mountHost(A_DATE)
    expect(host.preview()).toBe('03/08/2026')

    host.timeOnly.value = true
    host.value.value = A_TIME
    await settle()

    expect(host.value.value).toBe(A_TIME)
    expect(host.preview()).toBe(A_TIME)
  })

  it('keeps a prefill that lands after the toggle', async () => {
    const host = mountHost(A_DATE)

    host.timeOnly.value = true
    await nextTick()
    host.value.value = A_TIME
    await settle()

    expect(host.value.value).toBe(A_TIME)
    expect(host.preview()).toBe(A_TIME)
  })

  it('keeps a prefill that lands before the toggle', async () => {
    const host = mountHost(A_DATE)

    host.value.value = A_TIME
    await nextTick()
    host.timeOnly.value = true
    await settle()

    expect(host.value.value).toBe(A_TIME)
    expect(host.preview()).toBe(A_TIME)
  })

  it('drops a date the hours-only mode cannot represent', async () => {
    const host = mountHost(A_DATE)

    host.timeOnly.value = true
    await settle()

    expect(host.value.value).toBeNull()
    expect(host.preview()).toBe('')
  })

  it('drops an hours-only value when the calendar comes back', async () => {
    const host = mountHost(A_TIME, true)
    expect(host.preview()).toBe(A_TIME)

    host.timeOnly.value = false
    await settle()

    expect(host.value.value).toBeNull()
    expect(host.preview()).toBe('')
  })

  it('keeps a date that lands as the calendar comes back', async () => {
    const host = mountHost(A_TIME, true)

    host.timeOnly.value = false
    host.value.value = A_DATE
    await settle()

    expect(host.value.value).toBe(A_DATE)
    expect(host.preview()).toBe('03/08/2026')
  })
})
