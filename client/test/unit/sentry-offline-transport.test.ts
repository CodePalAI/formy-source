import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The `/_e` tunnel and the keepalive transport both fixed sends that never
 * *left* the browser. Neither helps an envelope whose request genuinely fails —
 * a deploy rolling the containers that serve `/_e`, a navigation cancelling an
 * over-budget send, a phone dropping off the network. Those events were
 * discarded client-side as `network_error`, which was the largest bucket in the
 * outcome report by a wide margin.
 *
 * These tests pin the composition that fixes it: the offline transport must
 * wrap *our* keepalive-safe transport (not the stock fetch one, which would
 * silently undo the earlier fix) and must carry a queue cap large enough to
 * survive a deploy-window burst.
 */

const wrapped = vi.fn(() => ({ send: vi.fn(), flush: vi.fn() }))
const makeBrowserOfflineTransport = vi.fn(() => wrapped)

vi.mock('@sentry/vue', () => ({
  get makeBrowserOfflineTransport () {
    return makeBrowserOfflineTransport
  },
}))

async function loadModule () {
  vi.resetModules()
  return import('../../lib/sentry/offlineTransport.js')
}

function readSource (relativePath) {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8')
}

describe('sentry offline transport', () => {
  beforeEach(() => {
    makeBrowserOfflineTransport.mockClear()
    wrapped.mockClear()
  })

  it('wraps the keepalive-safe transport, not the stock fetch transport', async () => {
    await loadModule()

    const { makeKeepaliveSafeFetchTransport } = await import('../../lib/sentry/keepaliveTransport.js')

    expect(makeBrowserOfflineTransport).toHaveBeenCalledTimes(1)
    expect(makeBrowserOfflineTransport).toHaveBeenCalledWith(makeKeepaliveSafeFetchTransport)
  })

  it('applies a queue cap without the caller having to wire transportOptions', async () => {
    const { makeOfflineSafeTransport, MAX_QUEUE_SIZE } = await loadModule()

    makeOfflineSafeTransport({ url: 'https://example.test/_e' })

    expect(wrapped).toHaveBeenCalledWith(
      expect.objectContaining({ maxQueueSize: MAX_QUEUE_SIZE }),
    )
  })

  it('keeps enough envelopes to outlast a deploy-window burst', async () => {
    const { MAX_QUEUE_SIZE } = await loadModule()

    // The SDK default is 30, which a single tab can exceed while the containers
    // behind `/_e` are rolling.
    expect(MAX_QUEUE_SIZE).toBeGreaterThan(30)
  })

  it('passes the caller options through to the wrapped transport', async () => {
    const { makeOfflineSafeTransport } = await loadModule()
    const recordDroppedEvent = () => {}

    makeOfflineSafeTransport({ url: 'https://example.test/_e', recordDroppedEvent })

    expect(wrapped).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.test/_e', recordDroppedEvent }),
    )
  })

  it('lets an explicit maxQueueSize win over the default', async () => {
    const { makeOfflineSafeTransport } = await loadModule()

    makeOfflineSafeTransport({ url: 'https://example.test/_e', maxQueueSize: 5 })

    expect(wrapped).toHaveBeenCalledWith(expect.objectContaining({ maxQueueSize: 5 }))
  })

  it('returns whatever the wrapped transport returns', async () => {
    const { makeOfflineSafeTransport } = await loadModule()
    const transport = { send: vi.fn(), flush: vi.fn() }
    wrapped.mockReturnValueOnce(transport)

    expect(makeOfflineSafeTransport({ url: 'https://example.test/_e' })).toBe(transport)
  })

  it('is the transport the browser SDK is actually initialised with', () => {
    const config = readSource('sentry.client.config.ts')

    expect(config).toMatch(/transport:\s*makeOfflineSafeTransport/)
    expect(config).toMatch(/from ["']\.\/lib\/sentry\/offlineTransport(\.js)?["']/)

    // The keepalive transport must reach the SDK only through the offline
    // wrapper; wiring it directly would drop failed envelopes again.
    expect(config).not.toMatch(/transport:\s*makeKeepaliveSafeFetchTransport/)
  })

  describe('bounded retries', () => {
    it('wires a shouldStore bound without the caller having to', async () => {
      const { makeOfflineSafeTransport, MAX_RETRY_DELAY_MS } = await loadModule()

      makeOfflineSafeTransport({ url: 'https://example.test/_e' })

      const { shouldStore } = wrapped.mock.calls[0][0]
      expect(shouldStore).toBeTypeOf('function')
      expect(shouldStore({}, new Error('offline'), 5_000)).toBe(true)
      expect(shouldStore({}, new Error('offline'), MAX_RETRY_DELAY_MS + 1)).toBe(false)
    })

    it('lets a caller-supplied shouldStore win', async () => {
      const { makeOfflineSafeTransport } = await loadModule()
      const shouldStore = () => true

      makeOfflineSafeTransport({ url: 'https://example.test/_e', shouldStore })

      expect(wrapped).toHaveBeenCalledWith(expect.objectContaining({ shouldStore }))
    })

    it('keeps re-queueing while the backoff is still inside the window', async () => {
      const { shouldStoreEnvelope, MAX_RETRY_DELAY_MS } = await loadModule()

      // 5s is the SDK's START_DELAY; it doubles on every failure.
      for (const delay of [5_000, 10_000, 20_000, 40_000, 80_000, 160_000]) {
        expect(shouldStoreEnvelope({}, new Error('offline'), delay)).toBe(true)
      }

      expect(shouldStoreEnvelope({}, new Error('offline'), MAX_RETRY_DELAY_MS)).toBe(true)
    })

    it('gives up once an envelope has backed off past the window', async () => {
      const { shouldStoreEnvelope, MAX_RETRY_DELAY_MS } = await loadModule()

      expect(shouldStoreEnvelope({}, new Error('offline'), MAX_RETRY_DELAY_MS + 1)).toBe(false)
      // 1 hour is the SDK's MAX_DELAY ceiling.
      expect(shouldStoreEnvelope({}, new Error('offline'), 3.6e6)).toBe(false)
    })

    it('outlasts a deploy rolling the containers behind /_e', async () => {
      const { MAX_RETRY_DELAY_MS } = await loadModule()

      // Doubling from 5s, the retries span roughly ten minutes in total, which
      // has to be longer than a container roll for the queue to be worth having.
      expect(MAX_RETRY_DELAY_MS).toBeGreaterThanOrEqual(60_000)
      // ...but must stay well under the SDK's 1 hour ceiling, or a stuck
      // envelope blocks the queue for an hour and starves it into overflow.
      expect(MAX_RETRY_DELAY_MS).toBeLessThan(3.6e6)
    })
  })
})
