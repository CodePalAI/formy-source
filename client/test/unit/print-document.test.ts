import { describe, expect, it, vi } from 'vitest'
import { printLocalDocument } from '../../lib/browser/print-document.js'

function setup(popup: boolean | object = false) {
  const onReady = vi.fn()
  const onRequested = vi.fn()
  const onError = vi.fn()
  const target = {
    focus: vi.fn(), print: vi.fn(), close: vi.fn(), addEventListener: vi.fn(),
    document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
    onload: null as null | (() => void),
  }
  const frame = {
    contentWindow: target, setAttribute: vi.fn(), style: { cssText: '' }, srcdoc: '',
    remove: vi.fn(), onload: null as null | (() => void), onerror: null,
  }
  const browser = {
    open: vi.fn(() => (popup === true ? target : popup || null)),
    document: { createElement: vi.fn(() => frame), body: { appendChild: vi.fn() } },
  }
  return { onReady, onRequested, onError, target, frame, browser }
}

const securityError = (message: string) => () => { throw new DOMException(message, 'SecurityError') }

describe('local print result and failure boundaries', () => {
  it('loads the local popup before requesting print and never reports a saved PDF', () => {
    const state = setup(true)
    printLocalDocument('<p>local private result</p>', state, state.browser)
    expect(state.target.document.write).toHaveBeenCalledWith('<p>local private result</p>')
    expect(state.onReady).not.toHaveBeenCalled()
    expect(state.onRequested).not.toHaveBeenCalled()
    state.target.onload?.()
    expect(state.target.print).toHaveBeenCalledOnce()
    expect(state.onRequested).toHaveBeenCalledExactlyOnceWith()
    state.target.onload?.()
    expect(state.onRequested).toHaveBeenCalledOnce()
    expect(state.onError).not.toHaveBeenCalled()
  })

  it('keeps a blocked-popup fallback alive beyond two seconds, until afterprint or disposal', () => {
    vi.useFakeTimers()
    try {
      const state = setup()
      const dispose = printLocalDocument('<p>local result</p>', state, state.browser)
      expect(state.frame.srcdoc).toBe('<p>local result</p>')
      state.frame.onload?.()
      vi.advanceTimersByTime(60000)
      expect(state.frame.remove).not.toHaveBeenCalled()
      const afterprint = state.target.addEventListener.mock.calls.find(([name]) => name === 'afterprint')?.[1]
      afterprint()
      expect(state.frame.remove).toHaveBeenCalledOnce()
      dispose()
      expect(state.onError).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('surfaces a failed print without an apparent successful print request or raw exception payload', () => {
    const state = setup()
    state.target.print.mockImplementation(() => { throw new Error('private customer text') })
    printLocalDocument('<p>result</p>', state, state.browser)
    state.frame.onload?.()
    expect(state.onReady).toHaveBeenCalledExactlyOnceWith()
    expect(state.onRequested).not.toHaveBeenCalled()
    expect(state.onError).toHaveBeenCalledExactlyOnceWith('print_unavailable')
    expect(state.frame.remove).toHaveBeenCalledOnce()
  })

  it('does not print or replay events if the owner is unmounted before load', () => {
    const state = setup()
    const dispose = printLocalDocument('<p>result</p>', state, state.browser)
    dispose()
    state.frame.onload?.()
    expect(state.onReady).not.toHaveBeenCalled()
    expect(state.target.print).not.toHaveBeenCalled()
    expect(state.onRequested).not.toHaveBeenCalled()
  })

  it('closes a popup it cannot write into and prints through the local frame instead', () => {
    const state = setup(true)
    state.target.document.write.mockImplementation(() => { throw new Error('restricted') })
    printLocalDocument('<p>result</p>', state, state.browser)
    expect(state.target.close).toHaveBeenCalledOnce()
    expect(state.target.onload).toBeNull()
    expect(state.frame.srcdoc).toBe('<p>result</p>')
    state.frame.onload?.()
    expect(state.target.print).toHaveBeenCalledOnce()
    expect(state.onRequested).toHaveBeenCalledExactlyOnceWith()
    expect(state.onError).not.toHaveBeenCalled()
  })

  it('falls back to the frame when the opened popup refuses this page access to its document', () => {
    // iOS Safari: open() returned a window whose document read threw (FORMY-PHP-3R).
    const popup = { onload: null, close: vi.fn() }
    Object.defineProperty(popup, 'document', {
      get: securityError('Blocked a frame with origin "https://formy.co.il" from accessing a cross-origin frame.'),
    })
    const state = setup(popup)
    expect(() => printLocalDocument('<p>result</p>', state, state.browser)).not.toThrow()
    expect(popup.close).toHaveBeenCalledOnce()
    state.frame.onload?.()
    expect(state.target.print).toHaveBeenCalledOnce()
    expect(state.onRequested).toHaveBeenCalledOnce()
    expect(state.onError).not.toHaveBeenCalled()
  })

  it('disposes a popup that was since closed or navigated away, and the next print still opens', () => {
    // Chrome: the second print button press disposed a popup it could no longer script (FORMY-PHP-43).
    const first = setup(true)
    const dispose = printLocalDocument('<p>first</p>', first, first.browser)
    first.target.onload?.()
    expect(first.onRequested).toHaveBeenCalledOnce()
    Object.defineProperty(first.target, 'onload', {
      get: () => null,
      set: securityError("Failed to set a named property 'onload' on 'Window'"),
    })
    expect(() => dispose()).not.toThrow()
    const next = setup(true)
    printLocalDocument('<p>second</p>', next, next.browser)
    next.target.onload?.()
    expect(next.target.print).toHaveBeenCalledOnce()
    expect(next.onError).not.toHaveBeenCalled()
  })

  it('reports a popup that became unreachable before it loaded instead of throwing from its load handler', () => {
    const state = setup(true)
    printLocalDocument('<p>result</p>', state, state.browser)
    const load = state.target.onload
    Object.defineProperty(state.target, 'print', { get: securityError('Blocked a frame from accessing a cross-origin frame.') })
    expect(() => load?.()).not.toThrow()
    expect(state.onReady).not.toHaveBeenCalled()
    expect(state.onRequested).not.toHaveBeenCalled()
    expect(state.onError).toHaveBeenCalledExactlyOnceWith('print_unavailable')
  })

  it('fails explicitly when neither a popup nor the local frame is available', () => {
    const fallback = setup()
    fallback.browser.open.mockImplementation(() => { throw new Error('blocked') })
    fallback.browser.document.body.appendChild.mockImplementation(() => { throw new Error('no frame') })
    printLocalDocument('<p>result</p>', fallback, fallback.browser)
    expect(fallback.onError).toHaveBeenCalledExactlyOnceWith('print_unavailable')
    expect(fallback.onRequested).not.toHaveBeenCalled()
  })
})
