import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sentry = vi.hoisted(() => ({
  scope: null as any,
  captured: [] as unknown[],
  flush: null as any,
}))
vi.mock('@sentry/core', () => {
  sentry.flush = vi.fn(() => Promise.resolve(true))
  return {
    withScope: (fn: (scope: unknown) => void) => {
      sentry.scope = {
        setLevel: vi.fn(),
        setTag: vi.fn(),
        setFingerprint: vi.fn(),
        setContext: vi.fn(),
      }
      fn(sentry.scope)
    },
    captureException: (error: unknown) => void sentry.captured.push(error),
    flush: (...args: unknown[]) => sentry.flush(...args),
  }
})

const {
  startMountWatchdog,
  ownCodeProgress,
  reportPageNotMounted,
  MOUNT_DEADLINE_MS,
  PROGRESS_GRACE_MS,
  MOUNT_HARD_CAP_MS,
} = await import('../../lib/browser/mount-watchdog.js')

/** A page load seen through the watchdog: a clock, a visibility switch, and the code that has arrived. */
const pageLoad = () => {
  const state = { visible: true, chunks: [] as Array<{ name: string, responseEnd: number, nextHopProtocol?: string }> }
  const onStall = vi.fn()
  const watchdog = startMountWatchdog({
    onStall,
    now: () => Date.now(),
    visible: () => state.visible,
    resources: () => state.chunks,
  })
  const chunkArrived = (name = 'https://assets.formy.co.il/br/_nuxt/a.js') =>
    state.chunks.push({ name, responseEnd: Date.now(), nextHopProtocol: 'h2' })
  return { state, onStall, watchdog, chunkArrived }
}

describe('the mount watchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('calls a page stuck after 30 s on screen, with what it got so far', () => {
    const page = pageLoad()
    page.chunkArrived()
    vi.advanceTimersByTime(MOUNT_DEADLINE_MS - 1_000)
    expect(page.onStall).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1_000)
    expect(page.onStall).toHaveBeenCalledTimes(1)
    expect(page.onStall.mock.calls[0][0]).toMatchObject({
      visible_ms: MOUNT_DEADLINE_MS,
      chunks_loaded: 1,
      last_chunk_ago_ms: MOUNT_DEADLINE_MS,
      protocol: 'h2',
    })
  })

  it('calls it only once', () => {
    const page = pageLoad()
    vi.advanceTimersByTime(MOUNT_HARD_CAP_MS * 3)
    expect(page.onStall).toHaveBeenCalledTimes(1)
  })

  it('does not count time the page was not on screen', () => {
    const page = pageLoad()
    page.state.visible = false
    vi.advanceTimersByTime(5 * 60_000)
    expect(page.onStall).not.toHaveBeenCalled()

    page.state.visible = true
    vi.advanceTimersByTime(MOUNT_DEADLINE_MS)
    expect(page.onStall).toHaveBeenCalledTimes(1)
  })

  it('does not count a suspended tab\u2019s gap as waiting', () => {
    const page = pageLoad()
    // The timer was not running: the clock jumps, the tick comes late.
    vi.setSystemTime(20 * 60_000)
    vi.advanceTimersByTime(1_000)
    expect(page.onStall).not.toHaveBeenCalled()
  })

  it('waits while the page is still receiving its code, but not forever', () => {
    const page = pageLoad()
    vi.advanceTimersByTime(MOUNT_DEADLINE_MS - PROGRESS_GRACE_MS / 2)
    page.chunkArrived()
    vi.advanceTimersByTime(PROGRESS_GRACE_MS / 2)
    expect(page.onStall).not.toHaveBeenCalled()

    // Slow but moving: a file every few seconds keeps it waiting...
    const trickle = setInterval(() => page.chunkArrived(), 3_000)
    vi.advanceTimersByTime(MOUNT_HARD_CAP_MS - MOUNT_DEADLINE_MS - 1_000)
    expect(page.onStall).not.toHaveBeenCalled()

    // ...up to a minute on screen in all.
    vi.advanceTimersByTime(1_000)
    clearInterval(trickle)
    expect(page.onStall).toHaveBeenCalledTimes(1)
    expect(page.onStall.mock.calls[0][0].visible_ms).toBe(MOUNT_HARD_CAP_MS)
  })

  it('stands down when the page starts', () => {
    const page = pageLoad()
    vi.advanceTimersByTime(MOUNT_DEADLINE_MS - 1_000)
    page.watchdog.stop()
    vi.advanceTimersByTime(MOUNT_HARD_CAP_MS)
    expect(page.onStall).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('progress is measured on our own code only', () => {
  it('counts /_nuxt/ files and the last one to arrive', () => {
    expect(ownCodeProgress([
      { name: 'https://assets.formy.co.il/br/_nuxt/a.js', responseEnd: 120, nextHopProtocol: 'h2' },
      { name: 'https://www.googletagmanager.com/gtm.js', responseEnd: 900, nextHopProtocol: 'h3' },
      { name: 'https://formy.co.il/_nuxt/b.css', responseEnd: 400, nextHopProtocol: 'http/1.1' },
    ])).toEqual({ count: 2, lastEnd: 400, protocol: 'http/1.1' })
  })

  it('reads an empty page as no progress at all', () => {
    expect(ownCodeProgress([])).toEqual({ count: 0, lastEnd: -Infinity, protocol: '' })
    expect(ownCodeProgress(undefined)).toMatchObject({ count: 0 })
  })
})

describe('the stall report', () => {
  beforeEach(() => {
    sentry.captured.length = 0
    sentry.flush.mockReset()
    sentry.flush.mockImplementation(() => Promise.resolve(true))
  })

  it('files a named issue, separate for a reload and for giving up', async () => {
    await reportPageNotMounted('reloading', { visible_ms: 31_000 })
    const [error] = sentry.captured as Error[]
    expect(error.name).toBe('PageNotMounted')
    expect(sentry.scope.setLevel).toHaveBeenCalledWith('warning')
    expect(sentry.scope.setTag).toHaveBeenCalledWith('mount_watchdog', 'reloading')
    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith(['page-not-mounted', 'reloading'])
    expect(sentry.scope.setContext).toHaveBeenCalledWith('mount_watchdog', { visible_ms: 31_000 })

    await reportPageNotMounted('gave_up', {})
    expect(sentry.scope.setLevel).toHaveBeenCalledWith('error')
    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith(['page-not-mounted', 'gave_up'])
  })

  it('is not worded like the network noise beforeSend drops', async () => {
    await reportPageNotMounted('gave_up', { visible_ms: 60_000 })
    const { message } = sentry.captured[0] as Error
    expect(message).toContain('60s')
    for (const dropped of ['Failed to fetch', 'Load failed', 'Loading chunk', 'Failed to load resource', 'dynamically imported module']) {
      expect(message).not.toContain(dropped)
    }
  })

  it('never holds the recovery up for more than two seconds', async () => {
    vi.useFakeTimers()
    try {
      sentry.flush.mockImplementation(() => new Promise(() => {}))
      const settled = vi.fn()
      reportPageNotMounted('reloading', {}).then(settled)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(settled).toHaveBeenCalledWith(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('never stands between the visitor and the recovery', async () => {
    sentry.flush.mockImplementation(() => { throw new Error('no client') })
    await expect(reportPageNotMounted('reloading', {})).resolves.toBe(false)
  })
})
