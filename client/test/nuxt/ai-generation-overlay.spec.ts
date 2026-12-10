// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import AiGenerationOverlay from '~/components/pages/forms/create/AiGenerationOverlay.vue'

const wrappers: ReturnType<typeof mount>[] = []
let now = 0

async function mountOverlay(cancellable = true, attachmentCount = 0, extraProps: Record<string, unknown> = {}) {
  const wrapper = mount(AiGenerationOverlay, {
    props: { open: true, cancellable, attachmentCount, ...extraProps },
    attachTo: document.body,
    global: {
      stubs: {
        teleport: true,
        UIcon: { template: '<i />' },
        UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
      },
    },
  })
  wrappers.push(wrapper)
  await nextTick()
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers()
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params?: { seconds: number }) => (
      params ? `${params.seconds}s` : key
    ),
  }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AI generation waiting dialog', () => {
  it('is named and indeterminate until an actual result arrives', async () => {
    const wrapper = await mountOverlay()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.attributes('aria-labelledby')).toBe(wrapper.get('h2').attributes('id'))
    // Nothing between the live region and the dialog may be marked busy, or
    // assistive tech is free to hold every step announcement back and speak
    // only the last one — silence for the whole wait it narrates.
    expect(wrapper.findAll('[aria-busy="true"]')).toHaveLength(0)
    expect(wrapper.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_understanding')
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBeUndefined()
    now = 120_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBeUndefined()
    expect(wrapper.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_polish')
    expect(wrapper.text()).toContain('120s')

    await wrapper.setProps({ completed: true })
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('100')
    expect(wrapper.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_done_title')
  })

  it('makes the cancel action reachable with Tab and Shift+Tab without escaping the dialog', async () => {
    const wrapper = await mountOverlay()
    const dialog = wrapper.get('[role="dialog"]')
    const cancel = wrapper.get('[data-testid="ai-generation-overlay-cancel"]')
    expect(document.activeElement).toBe(dialog.element)

    await dialog.trigger('keydown', { key: 'Tab' })
    expect(document.activeElement).toBe(cancel.element)
    await cancel.trigger('keydown', { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(cancel.element)
    await cancel.trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })

  it('reflects completion immediately and cannot cancel or lose focus while handing off', async () => {
    const schedule = vi.spyOn(globalThis, 'setInterval')
    const clear = vi.spyOn(globalThis, 'clearInterval')
    const wrapper = await mountOverlay()
    const timerIndex = schedule.mock.calls.findIndex(([, delay]) => delay === 1000)
    expect(timerIndex).toBeGreaterThanOrEqual(0)
    const timer = schedule.mock.results[timerIndex].value
    await wrapper.get('[role="dialog"]').trigger('keydown', { key: 'Tab' })
    now = 2400
    await wrapper.setProps({ completed: true })
    await nextTick()

    const dialog = wrapper.get('[role="dialog"]')
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('100')
    expect(wrapper.find('[data-testid="ai-generation-overlay-cancel"]').exists()).toBe(false)
    expect(document.activeElement).toBe(dialog.element)
    await dialog.trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('cancel')).toBeUndefined()
    expect(clear).toHaveBeenCalledWith(timer)
    now = 9000
    await vi.advanceTimersByTimeAsync(4000)
    expect(wrapper.text()).toContain('2s')
  })

  it('keeps background shortcuts out without disabling native keyboard behavior', async () => {
    const wrapper = await mountOverlay()
    const key = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
    const stop = vi.spyOn(key, 'stopPropagation')
    wrapper.get('[role="dialog"]').element.dispatchEvent(key)
    expect(stop).toHaveBeenCalled()
    expect(key.defaultPrevented).toBe(false)
  })

  it('keeps a non-cancellable dialog focused without inventing a cancel action', async () => {
    const wrapper = await mountOverlay(false)
    const dialog = wrapper.get('[role="dialog"]')
    await dialog.trigger('keydown', { key: 'Tab' })
    await dialog.trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(dialog.element)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.emitted('cancel')).toBeUndefined()
  })

  it('releases its timer and scroll lock on close, and resets elapsed time on reopening', async () => {
    const schedule = vi.spyOn(globalThis, 'setInterval')
    const clear = vi.spyOn(globalThis, 'clearInterval')
    const overflowBefore = document.body.style.overflow
    const wrapper = await mountOverlay()
    const timerIndex = schedule.mock.calls.findIndex(([, delay]) => delay === 1000)
    expect(timerIndex).toBeGreaterThanOrEqual(0)
    const timer = schedule.mock.results[timerIndex].value
    expect(document.body.style.overflow).toBe('hidden')
    await wrapper.setProps({ open: false })
    expect(clear).toHaveBeenCalledWith(timer)
    expect(document.body.style.overflow).toBe(overflowBefore)

    now = 5000
    await wrapper.setProps({ open: true })
    expect(wrapper.text()).toContain('0s')
    const newTimerIndex = schedule.mock.calls.findLastIndex(([, delay]) => delay === 1000)
    expect(newTimerIndex).toBeGreaterThan(timerIndex)
    wrappers.pop()?.unmount()
    expect(clear).toHaveBeenCalledWith(schedule.mock.results[newTimerIndex].value)
    expect(document.body.style.overflow).toBe(overflowBefore)
  })

  it('walks the phases in order and settles every one of them on a real result', async () => {
    const wrapper = await mountOverlay()
    const states = () => wrapper.findAll('.ai-step').map(step => step.attributes('data-state'))
    expect(states()).toEqual(['active', 'pending', 'pending', 'pending', 'pending'])

    now = 12_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(states()).toEqual(['done', 'done', 'active', 'pending', 'pending'])

    // The last phase has no successor: it stays lit until the server answers,
    // so no row can report itself finished before the work behind it is.
    now = 300_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(states()).toEqual(['done', 'done', 'done', 'done', 'active'])

    await wrapper.setProps({ completed: true })
    expect(states()).toEqual(['done', 'done', 'done', 'done', 'done'])
  })

  it('moves the rail without ever claiming a percentage it does not have', async () => {
    const wrapper = await mountOverlay()
    const width = () => Number(
      /inline-size:\s*([\d.]+)%/.exec(wrapper.get('.ai-rail__fill').attributes('style') || '')?.[1],
    )

    const start = width()
    expect(start).toBeGreaterThan(0)

    now = 30_000
    await vi.advanceTimersByTimeAsync(1000)
    const midway = width()
    expect(midway).toBeGreaterThan(start)

    // Three minutes in — the job's own ceiling — and the rail has still not
    // arrived, because arrival is something only a result may announce.
    now = 180_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(width()).toBeGreaterThan(midway)
    expect(width()).toBeLessThan(100)

    await wrapper.setProps({ completed: true })
    expect(width()).toBe(100)
  })

  it('opens by naming the read when the request carries files, and not when it does not', async () => {
    const plain = await mountOverlay()
    expect(plain.findAll('.ai-step').map(step => step.text())).not.toContain('forms.create.ai.overlay_step_reading')
    expect(plain.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_understanding')

    const withFiles = await mountOverlay(true, 3)
    expect(withFiles.findAll('.ai-step')[0].text()).toBe('forms.create.ai.overlay_step_reading')
    expect(withFiles.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_reading')

    // The phases behind the read start when the read plausibly ends, rather
    // than claiming the structure was planned while the pages were still
    // being turned into text.
    now = 12_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(withFiles.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_reading')

    now = 30_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(withFiles.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_structure')

    // And a result that lands early still finishes every row at once.
    await withFiles.setProps({ completed: true })
    expect(withFiles.findAll('.ai-step').every(step => step.attributes('data-state') === 'done')).toBe(true)
  })

  it('waits longer before calling a run slow when it has files to read first', async () => {
    const wrapper = await mountOverlay(true, 3)

    now = 46_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_hint')

    now = 70_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_slow_hint')
  })

  it('stops explaining the next step and says the run is alive once the wait outruns the estimate', async () => {
    const wrapper = await mountOverlay()
    expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_hint')

    now = 46_000
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_slow_hint')

    // Nothing left to reassure anyone about, and the line keeps its space so
    // the card does not resize under the result.
    await wrapper.setProps({ completed: true })
    expect(wrapper.get('.ai-hint').classes()).toContain('invisible')
  })

  describe('a run picked back up after a reload', () => {
    it('continues the clock, the phases and the rail from where the run really is', async () => {
      const fresh = await mountOverlay()
      const freshProgress = fresh.get('.ai-rail__fill').attributes('style')
      const resumed = await mountOverlay(true, 0, { resumed: true, elapsedOffset: 95 })

      // Ninety-five seconds in is past every phase's start: restarting the
      // narration at "understanding" would describe a wait that is long over.
      expect(resumed.get('.ai-elapsed').text()).toBe('95s')
      expect(resumed.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_polish')
      expect(resumed.get('.ai-rail__fill').attributes('style')).not.toBe(freshProgress)

      now = 10_000
      await vi.advanceTimersByTimeAsync(1000)
      expect(resumed.get('.ai-elapsed').text()).toBe('105s')
    })

    it('says it is the same request, for the whole of the wait', async () => {
      const wrapper = await mountOverlay(true, 0, { resumed: true, elapsedOffset: 12 })
      expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_resumed_hint')

      // Past the point a fresh run would be called slow: the person who came
      // back still most needs to know that nothing was lost or sent twice.
      now = 60_000
      await vi.advanceTimersByTimeAsync(1000)
      expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_resumed_hint')

      await wrapper.setProps({ completed: true })
      expect(wrapper.get('.ai-hint').classes()).toContain('invisible')
    })

    it('starts a later, fresh run from zero', async () => {
      const wrapper = await mountOverlay(true, 0, { resumed: true, elapsedOffset: 95 })
      await wrapper.setProps({ open: false })
      await wrapper.setProps({ resumed: false, elapsedOffset: 0 })
      await wrapper.setProps({ open: true })

      expect(wrapper.get('.ai-elapsed').text()).toBe('0s')
      expect(wrapper.get('[aria-live="polite"]').text()).toBe('forms.create.ai.overlay_step_understanding')
      expect(wrapper.get('.ai-hint').text()).toBe('forms.create.ai.overlay_hint')
    })
  })
})
