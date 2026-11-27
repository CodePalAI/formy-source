import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { installMediaQueryListEvents, withMediaQueryListEvents } from '../../lib/browser/media-query-events.js'

// FORMY-PHP-4H: a crawler whose `matchMedia` stub has only the legacy
// `addListener` pair crashed VueUse's useMediaQuery with
// "a.addEventListener is not a function".
function legacyOnlyWindow(matches = false) {
  const listeners = new Set<(event: { matches: boolean }) => void>()
  const list = {
    matches,
    media: '(min-width: 640px)',
    addListener: (fn: (event: { matches: boolean }) => void) => listeners.add(fn),
    removeListener: (fn: (event: { matches: boolean }) => void) => listeners.delete(fn),
  }
  return { browser: { matchMedia: vi.fn(() => list) }, list, listeners }
}

describe('installMediaQueryListEvents', () => {
  it('leaves a browser with a real MediaQueryList untouched', () => {
    const native = { matches: true, media: 'all', addEventListener: vi.fn(), removeEventListener: vi.fn() }
    const matchMedia = vi.fn(() => native)
    const browser = { matchMedia }

    expect(installMediaQueryListEvents(browser as unknown as Window)).toBe(false)
    expect(browser.matchMedia).toBe(matchMedia)
    expect(browser.matchMedia('(min-width: 1px)')).toBe(native)
  })

  it('does nothing where there is no matchMedia at all', () => {
    const browser = {} as Record<string, unknown>

    expect(installMediaQueryListEvents(browser as unknown as Window)).toBe(false)
    expect(browser.matchMedia).toBeUndefined()
    expect(installMediaQueryListEvents(undefined)).toBe(false)
  })

  it('routes change listeners to a legacy-only stub', () => {
    const { browser, listeners } = legacyOnlyWindow(true)
    installMediaQueryListEvents(browser as unknown as Window)
    const list = browser.matchMedia('(min-width: 640px)') as unknown as MediaQueryList
    const listener = vi.fn()

    list.addEventListener('change', listener)
    expect(listeners.has(listener)).toBe(true)
    expect(list.matches).toBe(true)
    expect(list.media).toBe('(min-width: 640px)')

    list.removeEventListener('change', listener)
    expect(listeners.size).toBe(0)
  })

  it.each([
    ['returns nothing', () => undefined],
    ['throws', () => { throw new Error('stubbed') }],
  ])('answers "does not match" when the stub %s', (_case, stub) => {
    const browser = { matchMedia: stub }
    expect(installMediaQueryListEvents(browser as unknown as Window)).toBe(true)

    const list = browser.matchMedia('(prefers-reduced-motion: reduce)') as unknown as MediaQueryList
    expect(list.matches).toBe(false)
    expect(list.media).toBe('(prefers-reduced-motion: reduce)')
    expect(() => list.addEventListener('change', () => {})).not.toThrow()
    expect(() => list.removeEventListener('change', () => {})).not.toThrow()
  })

  it('passes a list that is already an EventTarget straight through', () => {
    const native = { matches: false, addEventListener() {}, removeEventListener() {} }
    expect(withMediaQueryListEvents(native, 'all')).toBe(native)
  })
})

describe('useMediaQuery behind a legacy-only matchMedia', () => {
  it('listens, follows changes and lets go on dispose', async () => {
    const { browser, list, listeners } = legacyOnlyWindow(false)
    installMediaQueryListEvents(browser as unknown as Window)

    const scope = effectScope()
    const matches = scope.run(() => useMediaQuery('(min-width: 640px)', { window: browser as unknown as Window }))!
    await nextTick()

    expect(matches.value).toBe(false)
    expect(listeners.size).toBe(1)

    list.matches = true
    listeners.forEach(listener => listener({ matches: true }))
    expect(matches.value).toBe(true)

    scope.stop()
    expect(listeners.size).toBe(0)
  })
})
