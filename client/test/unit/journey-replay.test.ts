import { afterEach, describe, expect, it, vi } from 'vitest'
import { createJourneyRecorder } from '../../lib/journey/replay.js'

const sdk = vi.hoisted(() => ({ record: vi.fn() }))
vi.mock('@rrweb/record', () => ({ record: sdk.record }))
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
const snapshot = () => ({
  type: 2, timestamp: Date.now(),
  data: { node: { id: 1, type: 0, childNodes: [
    { id: 2, type: 2, tagName: 'html', attributes: {}, childNodes: [
      { id: 3, type: 2, tagName: 'head', attributes: {}, childNodes: [] },
      { id: 4, type: 2, tagName: 'body', attributes: {}, childNodes: [] },
    ] },
  ] } },
})

function fixture(nodes = 3, capabilities: { hardwareConcurrency?: number; connection?: { saveData: boolean } } = {}) {
  const callbacks = new Map<number, (deadline: { timeRemaining: () => number }) => void>()
  let index = 0
  let walked = 0
  let time = 0
  let walkTime = 0
  const stop = vi.fn()
  const upload = vi.fn().mockResolvedValue({ ok: true })
  const status = vi.fn()
  sdk.record.mockImplementation(() => stop)
  const browser = {
    navigator: { hardwareConcurrency: 8, ...capabilities },
    requestIdleCallback: vi.fn(fn => { callbacks.set(++index, fn); return index }),
    cancelIdleCallback: vi.fn(id => callbacks.delete(id)),
    setInterval: vi.fn(() => 1), clearInterval: vi.fn(),
  }
  const document = {
    visibilityState: 'visible', hasFocus: () => true,
    documentElement: {},
    createTreeWalker: () => ({ nextNode: () => { time += walkTime; return ++walked <= nodes } }),
  }
  const recorder = createJourneyRecorder({
    visit: { id: 'test', path: '/pricing' }, upload, status,
    document, window: browser, now: () => time,
  })
  async function idle(budget = 30) {
    const next = callbacks.entries().next().value
    if (next) {
      callbacks.delete(next[0])
      next[1]({ timeRemaining: () => budget })
      await vi.dynamicImportSettled()
      await settle()
    }
  }
  return {
    recorder, browser, document, stop, upload, status, idle,
    advance: (ms: number) => { time += ms },
    setWalkTime: (ms: number) => { walkTime = ms },
  }
}

afterEach(() => vi.clearAllMocks())

describe('UX-first replay lifecycle', () => {
  it.each([{ hardwareConcurrency: 2 }, { connection: { saveData: true } }])('does not initialize on constrained devices: %j', async (capabilities) => {
    const app = fixture(3, capabilities)
    await app.idle()
    expect(app.browser.requestIdleCallback).not.toHaveBeenCalled()
    expect(sdk.record).not.toHaveBeenCalled()
    expect(app.upload).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('performance')
  })

  it('does not initialize before idle and cannot initialize after route teardown', async () => {
    const app = fixture()
    expect(sdk.record).not.toHaveBeenCalled()
    await app.idle()
    expect(sdk.record).not.toHaveBeenCalled()
    app.recorder.stop('privacy')
    await app.idle()
    expect(sdk.record).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('privacy')
  })

  it('skips oversized DOM rather than install an observer', async () => {
    const app = fixture(2000)
    await app.idle()
    expect(sdk.record).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('performance')
  })

  it('stops preflight when scanning exceeds three milliseconds', async () => {
    const app = fixture()
    app.setWalkTime(2)
    await app.idle()
    expect(sdk.record).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('performance')
  })

  it('refuses startup when fewer than four usable idle milliseconds remain', async () => {
    const app = fixture()
    await app.idle()
    await app.idle(5.9)
    expect(sdk.record).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('performance')
  })

  it.each([12.1, 6.1])('stops initialization that exceeds its real idle budget (%sms)', async (cost) => {
    const app = fixture()
    sdk.record.mockImplementation(() => {
      app.advance(cost)
      return app.stop
    })
    await app.idle()
    await app.idle(cost > 12 ? 50 : 8)
    expect(app.stop).toHaveBeenCalledOnce()
    expect(app.status).toHaveBeenLastCalledWith('performance')
    expect(app.browser.setInterval).not.toHaveBeenCalled()
  })

  it('masks all recorder content and never lets recorder teardown block navigation', async () => {
    const app = fixture()
    await app.idle()
    await app.idle()
    expect(sdk.record).toHaveBeenCalledOnce()
    const options = sdk.record.mock.calls[0][0]
    expect(options.maskAllInputs).toBe(true)
    expect(options.maskTextSelector).toBe('*')
    expect(options.recordCanvas).toBe(false)
    expect(options.recordCrossOriginIframes).toBe(false)
    app.stop.mockImplementation(() => { throw new Error('PRIVATE') })
    expect(() => app.recorder.stop('privacy')).not.toThrow()
    expect(app.status.mock.calls.flat()).not.toContain('PRIVATE')
  })

  it('drops unsupported input events before any buffer or upload', async () => {
    const app = fixture()
    await app.idle()
    await app.idle()
    const emit = sdk.record.mock.calls[0][0].emit
    emit({ type: 3, timestamp: 1, data: { source: 5, text: 'PRIVATE ANSWER' } })
    app.recorder.stop()
    await settle()
    expect(app.upload).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('not_recorded')
  })

  it('contains recorder startup errors without recording private exception text', async () => {
    const app = fixture()
    sdk.record.mockImplementation(() => { throw new Error('PRIVATE') })
    await app.idle()
    await expect(app.idle()).resolves.toBeUndefined()
    expect(app.status).toHaveBeenLastCalledWith('incomplete')
    expect(app.status.mock.calls.flat()).not.toContain('PRIVATE')
  })

  it('reports an incomplete recorder rather than claim initialization succeeded', async () => {
    const app = fixture()
    sdk.record.mockReturnValue(undefined)
    await app.idle()
    await app.idle()
    expect(app.status).toHaveBeenLastCalledWith('incomplete')
  })

  it('finishes a safe upload after synchronous teardown without accepting late events', async () => {
    const app = fixture()
    await app.idle()
    await app.idle()
    const emit = sdk.record.mock.calls[0][0].emit
    emit({ type: 4, timestamp: 1, data: { href: 'https://private.test/token', width: 800, height: 600 } })
    emit(snapshot())
    app.recorder.stop()
    emit({ type: 4, timestamp: 2, data: { href: 'https://private.test/late', width: 800, height: 600 } })
    await settle()
    expect(app.stop).toHaveBeenCalledOnce()
    expect(app.upload).toHaveBeenCalledOnce()
    expect(app.upload.mock.calls[0][0].events).toHaveLength(2)
    expect(JSON.stringify(app.upload.mock.calls)).not.toContain('private.test')
    expect(app.status).toHaveBeenLastCalledWith('ready')
  })

  it('marks failed uploads incomplete and never retries them', async () => {
    const app = fixture()
    await app.idle()
    await app.idle()
    app.upload.mockRejectedValue(new Error('offline'))
    sdk.record.mock.calls[0][0].emit(snapshot())
    app.recorder.stop()
    await settle()
    expect(app.upload).toHaveBeenCalledOnce()
    expect(app.status).toHaveBeenLastCalledWith('incomplete')
  })

  it('starts each segment with its own snapshot and rotates only in idle time', async () => {
    const app = fixture()
    await app.idle()
    await app.idle()
    const emit = sdk.record.mock.calls[0][0].emit
    Object.assign(sdk.record, { takeFullSnapshot: vi.fn(() => emit(snapshot())) })
    emit(snapshot())
    emit({ type: 3, timestamp: Date.now(), data: { source: 3, id: 4, x: 0, y: 20 } })
    const tick = app.browser.setInterval.mock.calls[0][0]
    tick()
    expect(app.upload).not.toHaveBeenCalled()
    await app.idle()
    expect(app.upload).toHaveBeenCalledOnce()
    app.recorder.stop()
    await settle()
    expect(app.upload).toHaveBeenCalledTimes(2)
    for (const [segment] of app.upload.mock.calls) expect(segment.events[0].type).toBe(2)
    expect(app.status).toHaveBeenLastCalledWith('ready')
  })

  it('never sends incremental-only data when no safe snapshot exists', async () => {
    const app = fixture()
    await app.idle()
    await app.idle()
    sdk.record.mock.calls[0][0].emit({ type: 3, timestamp: 1, data: { source: 3, id: 4, x: 0, y: 20 } })
    app.recorder.stop()
    await settle()
    expect(app.upload).not.toHaveBeenCalled()
    expect(app.status).toHaveBeenLastCalledWith('not_recorded')
  })
})
