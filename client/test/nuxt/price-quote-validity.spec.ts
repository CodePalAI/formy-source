// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PriceQuoteGenerator from '~/components/tools/PriceQuoteGenerator.vue'

// The quote's "valid until" date defaults to two weeks after today. It was
// worked out as today plus 14 × 24 hours, which across Israel's clock change
// lands an hour off midnight: a quote opened just after midnight in the two
// weeks before the clocks go back was valid for 13 days, and one opened just
// before midnight ahead of the clocks going forward for 15.
describe('price quote generator: default validity', () => {
  const originalTimezone = process.env.TZ

  afterEach(() => {
    vi.useRealTimers()
    if (originalTimezone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimezone
  })

  it.each([
    ['just after midnight, before the clocks go back', [2026, 9, 20, 0, 30], '2026-10-20', '2026-11-03'],
    ['just before midnight, before the clocks go forward', [2027, 2, 20, 23, 30], '2027-03-20', '2027-04-03'],
    ['at midday', [2026, 9, 20, 12, 0], '2026-10-20', '2026-11-03'],
  ])('is fourteen calendar days after a quote opened %s', async (_when, [year, month, day, hour, minute], quoteDate, validUntil) => {
    process.env.TZ = 'Asia/Jerusalem'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(year, month, day, hour, minute))

    const wrapper = mount(PriceQuoteGenerator)
    await nextTick()

    const [quoteDateInput, validUntilInput] = wrapper.findAll('input[type="date"]')
    expect((quoteDateInput.element as HTMLInputElement).value).toBe(quoteDate)
    expect((validUntilInput.element as HTMLInputElement).value).toBe(validUntil)
    wrapper.unmount()
  })
})
