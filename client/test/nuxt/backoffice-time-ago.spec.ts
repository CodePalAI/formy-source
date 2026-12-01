// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import BackofficeTimeAgo from '../../components/backoffice/BackofficeTimeAgo.vue'
import { BACKOFFICE_CLOCK_TICK_MS } from '../../composables/useBackofficeClock.js'

/**
 * Every timestamp in the admin console goes through this component, so the
 * things it must never do are worth pinning down: print an absolute time where
 * a distance belongs, lose the exact moment an operator needs to correlate a
 * row against a log, freeze once rendered, or leave a timer running after the
 * last row is gone.
 */

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

const NOW = new Date('2026-08-03T12:00:00Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

// The clock's reference count is module state shared by the whole file, so a
// wrapper left mounted by a failing assertion would pin it above zero and make
// the teardown test fail for the wrong reason.
const mounted: ReturnType<typeof mount>[] = []

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  vi.useRealTimers()
})

function render(props: Record<string, unknown> = {}) {
  const wrapper = mount(BackofficeTimeAgo, { props })
  mounted.push(wrapper)
  return wrapper
}

describe('BackofficeTimeAgo', () => {
  it('shows the distance and keeps the exact moment on hover', () => {
    const wrapper = render({ value: '2026-08-03T07:00:00Z' })
    const time = wrapper.get('time')

    // Five hours back reads as a distance...
    expect(time.text()).toContain('לפני')
    expect(time.text()).toContain('5')
    // ...and never as a clock time.
    expect(time.text()).not.toContain('10:00')

    // ...while the precise value stays one hover away.
    const title = time.attributes('title') || ''
    expect(title).toContain('2026')
    expect(title).toContain('10:00')
  })

  it('exposes a machine-readable timestamp and an accessible name carrying both readings', () => {
    const wrapper = render({ value: '2026-08-03T07:00:00Z' })
    const time = wrapper.get('time')

    expect(time.attributes('datetime')).toBe('2026-08-03T07:00:00.000Z')

    const label = time.attributes('aria-label') || ''
    expect(label).toContain('לפני')
    expect(label).toContain('2026')
  })

  it('never renders the clamped "לפני 0 שניות" a between-tick value produces', () => {
    // The shared ticker only wakes every 30s, so a row that arrives mid-tick is
    // momentarily in the future. That is clamped to zero, which must surface as
    // the console's just-now phrasing rather than a distance of nothing.
    const wrapper = render({ value: new Date(NOW + 5000).toISOString() })

    expect(wrapper.get('time').text()).toBe('admin.backoffice.list.just_now')
  })

  it('lets a caller override the just-now phrasing', () => {
    const wrapper = render({ value: new Date(NOW - 3000).toISOString(), justNowText: 'זה עתה' })

    expect(wrapper.get('time').text()).toBe('זה עתה')
  })

  it('explains a missing value instead of rendering an empty cell', () => {
    const withReason = render({ value: null, emptyText: 'טרם נצפה' })
    expect(withReason.text()).toBe('טרם נצפה')
    expect(withReason.find('time').exists()).toBe(false)

    expect(render({ value: null }).text()).toBe('—')

    // An unparsable value is a missing value, not a crash.
    expect(render({ value: 'not-a-date' }).text()).toBe('—')
  })

  it('keeps counting as the shared clock advances', async () => {
    // A table left open must not freeze on the distance it was first painted
    // with — that is the failure mode of computing the distance once.
    const wrapper = render({ value: new Date(NOW - 90 * 1000).toISOString() })
    expect(wrapper.get('time').text()).toBe('לפני דקה')

    vi.advanceTimersByTime(BACKOFFICE_CLOCK_TICK_MS * 4)
    await nextTick()

    expect(wrapper.get('time').text()).toBe('לפני 3 דקות')
  })

  it('stops ticking once the last timestamp leaves the page', () => {
    const clear = vi.spyOn(globalThis, 'clearInterval')

    const first = render({ value: '2026-08-03T07:00:00Z' })
    const second = render({ value: '2026-08-03T06:00:00Z' })

    // One subscriber leaving is not the last one: the clock keeps running for
    // everything still mounted.
    first.unmount()
    expect(clear).not.toHaveBeenCalled()

    second.unmount()
    expect(clear).toHaveBeenCalled()

    clear.mockRestore()
  })
})
