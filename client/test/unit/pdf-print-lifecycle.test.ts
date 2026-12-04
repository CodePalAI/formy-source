import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRINT_WHEN_READY_SCRIPT } from '~/lib/forms/pdf/buildPdfHtml.js'
import { PDF_PAGINATED_ATTR, PDF_PAGINATED_READY } from '~/lib/forms/pdf/measuredPagination.js'

// The print frame's own script (usePdfExport): it prints once the document has
// paginated, and tells the page that printing ended only at `afterprint`. iOS
// Safari's print() returns while its print sheet is still open; ending on a
// timer there let the page remove the frame mid-print, which printed blank.

function frame({ printThrows = false } = {}) {
  const listeners: Record<string, Array<() => void>> = {}
  const posted: unknown[] = []
  const attributes: Record<string, string> = {}
  const window = {
    focus: vi.fn(),
    print: vi.fn(() => { if (printThrows) throw new Error('blocked') }),
    addEventListener: (type: string, listener: () => void) => { (listeners[type] ||= []).push(listener) },
  }
  const document = { documentElement: { getAttribute: (name: string) => attributes[name] ?? null } }
  const parent = { postMessage: (message: unknown) => posted.push(message) }
  new Function('window', 'document', 'parent', PRINT_WHEN_READY_SCRIPT)(window, document, parent)
  return {
    window,
    posted,
    paginate: () => { attributes[PDF_PAGINATED_ATTR] = PDF_PAGINATED_READY },
    fire: (type: string) => (listeners[type] || []).forEach(listener => listener()),
  }
}

describe('the print frame\'s lifecycle', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('prints once the document has paginated', () => {
    const { window, paginate } = frame()
    vi.advanceTimersByTime(500)
    expect(window.print).not.toHaveBeenCalled()

    paginate()
    vi.advanceTimersByTime(200)
    expect(window.print).toHaveBeenCalledTimes(1)
  })

  it('prints what it has when pagination never reports', () => {
    const { window } = frame()
    vi.advanceTimersByTime(7000)
    expect(window.print).toHaveBeenCalledTimes(1)
  })

  it('keeps the frame while a print sheet that did not block is still open', () => {
    const { window, posted, paginate } = frame()
    paginate()
    vi.advanceTimersByTime(200)
    expect(window.print).toHaveBeenCalledTimes(1)

    // Long past the old one-second timer, and still printing.
    vi.advanceTimersByTime(30_000)
    expect(posted).toEqual([])
  })

  it('tells the page once, at afterprint', () => {
    const { posted, paginate, fire } = frame()
    paginate()
    vi.advanceTimersByTime(200)

    fire('afterprint')
    fire('afterprint')
    expect(posted).toEqual([{ type: 'formy-pdf-print-done' }])
  })

  it('tells the page at once when it may not print at all', () => {
    const { posted, paginate } = frame({ printThrows: true })
    paginate()
    vi.advanceTimersByTime(200)
    expect(posted).toEqual([{ type: 'formy-pdf-print-done' }])
  })
})
