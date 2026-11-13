import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { useBackofficeShortcuts, BACKOFFICE_GOTO_KEYS } from '../../composables/useBackofficeShortcuts.js'

/**
 * These drive real `keydown` events at `window`, which is the only way to prove
 * the listener is actually attached and that the `g …` sequence survives the
 * gap between its two keys. Unit-testing the exported maps alone would not have
 * caught a handler that never registers.
 */
function mountShortcuts(handlers: Record<string, any> = {}) {
  const calls = {
    palette: vi.fn(),
    help: vi.fn(),
    focusSearch: vi.fn(),
    refresh: vi.fn(),
    navigate: vi.fn(),
  }

  const wrapper = mount(defineComponent({
    setup() {
      useBackofficeShortcuts({
        onPalette: calls.palette,
        onHelp: calls.help,
        onFocusSearch: calls.focusSearch,
        onRefresh: calls.refresh,
        navigate: calls.navigate,
        ...handlers,
      })
      return () => h('div')
    },
  }))

  return { wrapper, calls }
}

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

describe('useBackofficeShortcuts handler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('opens the palette on Cmd+K and on Ctrl+K', () => {
    const { calls } = mountShortcuts()

    expect(press('k', { metaKey: true }).defaultPrevented).toBe(true)
    expect(press('K', { ctrlKey: true }).defaultPrevented).toBe(true)
    expect(calls.palette).toHaveBeenCalledTimes(2)
  })

  it('opens the palette even while the operator is typing', () => {
    const { calls } = mountShortcuts()
    const input = document.createElement('input')
    document.body.appendChild(input)

    press('k', { metaKey: true }, input)
    expect(calls.palette).toHaveBeenCalledTimes(1)
  })

  it('navigates for every advertised g-sequence', () => {
    const { calls } = mountShortcuts()

    for (const [key, destination] of Object.entries(BACKOFFICE_GOTO_KEYS)) {
      calls.navigate.mockClear()
      press('g')
      expect(press(key).defaultPrevented).toBe(true)
      expect(calls.navigate).toHaveBeenCalledWith(destination)
    }
  })

  it('accepts an uppercase g as the sequence opener', () => {
    const { calls } = mountShortcuts()

    press('G')
    press('u')
    expect(calls.navigate).toHaveBeenCalledWith('/admin/users')
  })

  it('swallows the second key when it maps to nothing, without navigating', () => {
    const { calls } = mountShortcuts()

    press('g')
    expect(press('z').defaultPrevented).toBe(false)
    expect(calls.navigate).not.toHaveBeenCalled()

    // …and the sequence is over, so `r` behaves normally again.
    press('r')
    expect(calls.refresh).toHaveBeenCalledTimes(1)
  })

  it('expires a half-typed sequence so the next key is not swallowed', () => {
    const { calls } = mountShortcuts()

    press('g')
    vi.advanceTimersByTime(1000)
    press('u')

    expect(calls.navigate).not.toHaveBeenCalled()
  })

  it('cancels a pending sequence on Escape', () => {
    const { calls } = mountShortcuts()

    press('g')
    press('Escape')
    press('u')

    expect(calls.navigate).not.toHaveBeenCalled()
  })

  it('binds slash, question mark and r', () => {
    const { calls } = mountShortcuts()

    expect(press('/').defaultPrevented).toBe(true)
    expect(press('?').defaultPrevented).toBe(true)
    expect(press('r').defaultPrevented).toBe(true)

    expect(calls.focusSearch).toHaveBeenCalledTimes(1)
    expect(calls.help).toHaveBeenCalledTimes(1)
    expect(calls.refresh).toHaveBeenCalledTimes(1)
  })

  it('leaves single-key bindings alone inside a text field', () => {
    const { calls } = mountShortcuts()
    const input = document.createElement('input')
    document.body.appendChild(input)

    press('/', {}, input)
    press('r', {}, input)
    press('g', {}, input)
    press('u', {}, input)

    expect(calls.focusSearch).not.toHaveBeenCalled()
    expect(calls.refresh).not.toHaveBeenCalled()
    expect(calls.navigate).not.toHaveBeenCalled()
  })

  it('ignores single-key bindings that carry a modifier', () => {
    const { calls } = mountShortcuts()

    press('r', { ctrlKey: true })
    press('/', { altKey: true })

    expect(calls.refresh).not.toHaveBeenCalled()
    expect(calls.focusSearch).not.toHaveBeenCalled()
  })

  it('goes quiet while another surface owns the keyboard', () => {
    const enabled = ref(false)
    const { calls } = mountShortcuts({ isEnabled: () => enabled.value })

    press('r')
    press('k', { metaKey: true })
    expect(calls.refresh).not.toHaveBeenCalled()
    expect(calls.palette).not.toHaveBeenCalled()

    enabled.value = true
    press('r')
    expect(calls.refresh).toHaveBeenCalledTimes(1)
  })

  it('detaches the listener when the console unmounts', () => {
    const { wrapper, calls } = mountShortcuts()

    wrapper.unmount()
    press('r')

    expect(calls.refresh).not.toHaveBeenCalled()
  })
})
