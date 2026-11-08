// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useConditionPopoverSide } from '../../composables/useConditionPopoverSide.js'

/**
 * The condition popover is 650px wide and hangs off the field inspector, which
 * is pinned to the shell's inline end. Below `xl` that inspector becomes an
 * overlay — full-viewport below `md` — and no side placement fits any more.
 *
 * Floating-ui flips between *left* and *right* but never changes axis, so when
 * neither side fits it leaves the popover off-screen rather than dropping it
 * below the trigger. Measured in a browser at a 349px viewport before this
 * existed: the content rendered at x=-305 with its right edge at 12px — the
 * whole rule editor was unreachable.
 */

type Listener = () => void

function stubMatchMedia(matches: boolean) {
  const listeners = new Set<Listener>()
  const media = {
    matches,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  }
  const matchMedia = vi.fn(() => media)
  Object.defineProperty(window, 'matchMedia', { value: matchMedia, configurable: true, writable: true })

  return {
    matchMedia,
    /** Simulate the viewport crossing the breakpoint. */
    set(next: boolean) {
      media.matches = next
      listeners.forEach((listener) => listener())
    },
    listenerCount: () => listeners.size,
  }
}

function mountWithSide() {
  return mount(
    defineComponent({
      setup() {
        const side = useConditionPopoverSide()
        return () => h('div', side.value)
      },
    }),
  )
}

describe('useConditionPopoverSide', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  it('opens beside the inspector when there is room for it', () => {
    stubMatchMedia(true)
    const wrapper = mountWithSide()

    expect(wrapper.text()).toBe('left')
    wrapper.unmount()
  })

  it('drops below the trigger when the inspector spans the viewport', () => {
    stubMatchMedia(false)
    const wrapper = mountWithSide()

    expect(wrapper.text()).toBe('bottom')
    wrapper.unmount()
  })

  it('follows the viewport across the breakpoint', async () => {
    const query = stubMatchMedia(true)
    const wrapper = mountWithSide()

    expect(wrapper.text()).toBe('left')

    query.set(false)
    await nextTick()
    expect(wrapper.text()).toBe('bottom')

    query.set(true)
    await nextTick()
    expect(wrapper.text()).toBe('left')

    wrapper.unmount()
  })

  it('stops listening when the editor goes away', () => {
    const query = stubMatchMedia(true)
    const wrapper = mountWithSide()

    expect(query.listenerCount()).toBe(1)
    wrapper.unmount()
    expect(query.listenerCount()).toBe(0)
  })

  it('falls back to the desktop placement when matchMedia is unavailable', () => {
    // SSR and old engines: never render the fallback axis by accident.
    Reflect.deleteProperty(window, 'matchMedia')
    const wrapper = mountWithSide()

    expect(wrapper.text()).toBe('left')
    wrapper.unmount()
  })

  it('queries the same breakpoint the inspector uses to stop being an overlay', () => {
    // Drifting from `EditorRightSidebar`'s `xl` would silently reintroduce the
    // off-screen placement at exactly the widths it was fixed for.
    const query = stubMatchMedia(true)
    const wrapper = mountWithSide()

    expect(query.matchMedia).toHaveBeenCalledWith('(min-width: 1280px)')
    wrapper.unmount()
  })
})
