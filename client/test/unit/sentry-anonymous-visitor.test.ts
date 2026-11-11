import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * A visitor with no account is counted in Sentry by a random id that lasts one
 * visit (this tab's sessionStorage), and no browser event carries an IP
 * address. Before this, Sentry filled in the address every envelope arrived
 * from, which through the `/_e` tunnel is always our own NAT gateway, and
 * counted every respondent as that one "user".
 */

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
  replayIntegration: vi.fn(() => ({ name: 'Replay' })),
  addEventProcessor: vi.fn(),
}))
vi.mock('@sentry/nuxt', () => sentry)

const ANON_ID = /^anon:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function memoryStorage () {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
    clear: () => { values.clear() },
    values,
  }
}

/** A fresh page load: the module's in-memory state starts over. */
async function loadPage () {
  vi.resetModules()
  return import('../../lib/sentry/anonymousVisitor.js')
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('anonymous visitor id', () => {
  it('is a random anon:<uuid> kept for the whole visit', async () => {
    const tab = memoryStorage()
    vi.stubGlobal('sessionStorage', tab)
    const page = await loadPage()

    const id = page.anonymousVisitorId()

    expect(id).toMatch(ANON_ID)
    expect(page.anonymousVisitorId()).toBe(id)
    expect(page.anonymousVisitorUser()).toEqual({ id })
    expect(tab.values.get(page.ANONYMOUS_VISITOR_KEY)).toBe(id)
  })

  it('survives a reload in the same tab', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    const first = (await loadPage()).anonymousVisitorId()

    expect((await loadPage()).anonymousVisitorId()).toBe(first)
  })

  it('is new for a new visit', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    const first = (await loadPage()).anonymousVisitorId()

    vi.stubGlobal('sessionStorage', memoryStorage())
    const second = (await loadPage()).anonymousVisitorId()

    expect(second).toMatch(ANON_ID)
    expect(second).not.toBe(first)
  })

  it('is drawn from crypto alone, never from the device or network', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.stubGlobal('crypto', { randomUUID: () => '0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90' })

    expect((await loadPage()).anonymousVisitorId()).toBe('anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90')
  })

  it('replaces a stored value that is not one of ours', async () => {
    const tab = memoryStorage()
    vi.stubGlobal('sessionStorage', tab)
    const page = await loadPage()
    tab.setItem(page.ANONYMOUS_VISITOR_KEY, 'anon:someone@example.test')

    const id = page.anonymousVisitorId()

    expect(id).toMatch(ANON_ID)
    expect(tab.values.get(page.ANONYMOUS_VISITOR_KEY)).toBe(id)
  })

  it('falls back to one id per page when storage is blocked', async () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get () { throw new DOMException('The operation is insecure.', 'SecurityError') },
    })
    try {
      const page = await loadPage()
      const id = page.anonymousVisitorId()

      expect(id).toMatch(ANON_ID)
      expect(page.anonymousVisitorId()).toBe(id)
      expect((await loadPage()).anonymousVisitorId()).not.toBe(id)
    } finally {
      delete (globalThis as Record<string, unknown>).sessionStorage
    }
  })

  it('uses getRandomValues where randomUUID is missing (an http:// embed)', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xab) })

    expect((await loadPage()).anonymousVisitorId()).toBe('anon:abababab-abab-4bab-abab-abababababab')
  })

  it('sets no user at all rather than a weak id when there is no crypto', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.stubGlobal('crypto', undefined)
    const page = await loadPage()

    expect(page.anonymousVisitorId()).toBeNull()
    expect(page.anonymousVisitorUser()).toBeNull()
  })
})

describe('no IP address on browser events', () => {
  it('removes any address and tells Sentry never to infer one', async () => {
    const { withoutIpAddress } = await import('../../lib/sentry/noIpAddress.js')

    const event = withoutIpAddress({
      user: { id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90', ip_address: '{{auto}}' },
      sdk: { name: 'sentry.javascript.nuxt', version: '9.47.1', settings: { other: 'kept' } },
    })

    expect(event.user).toEqual({ id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90' })
    expect(event.sdk).toEqual({
      name: 'sentry.javascript.nuxt',
      version: '9.47.1',
      settings: { other: 'kept', infer_ip: 'never' },
    })
  })

  it('covers an event with no user or sdk block yet', async () => {
    const { withoutIpAddress } = await import('../../lib/sentry/noIpAddress.js')

    expect(withoutIpAddress({ message: 'x' })).toEqual({ message: 'x', sdk: { settings: { infer_ip: 'never' } } })
    expect(withoutIpAddress(null)).toBeNull()
  })
})

describe('the real browser config', () => {
  async function loadConfig () {
    vi.resetModules()
    Object.values(sentry).forEach(mock => mock.mockClear())
    vi.stubGlobal('window', { location: { pathname: '/forms/contact-us', href: 'https://formy.co.il/forms/contact-us', origin: 'https://formy.co.il', hostname: 'formy.co.il' } })
    vi.stubGlobal('useRuntimeConfig', () => ({
      public: {
        env: 'production',
        appVersion: 'abc123',
        appUrl: 'https://formy.co.il',
        apiBase: 'https://formy.co.il/api',
        SENTRY_DSN_PUBLIC: 'https://public@o1.ingest.sentry.io/1',
        SENTRY_ERROR_REPLAY_SAMPLE_RATE: 1,
        journey: { enabled: true, replay: false },
      },
    }))
    await import('../../sentry.client.config')
    return { options: sentry.init.mock.calls[0][0], processor: sentry.addEventProcessor.mock.calls[0][0] }
  }

  it('never opts into the SDK sending addresses', async () => {
    const { options } = await loadConfig()

    expect(options.sendDefaultPii).toBeFalsy()
  })

  it.each([
    ['an error', { exception: { values: [{ type: 'Error' }] } }],
    ['a transaction', { type: 'transaction', transaction: '/forms/:slug' }],
    ['a replay event', { type: 'replay_event', urls: ['https://formy.co.il/forms/contact-us'] }],
  ])('sends %s with no address and infer_ip never', async (_label, event) => {
    const { processor } = await loadConfig()

    const sent = processor({ ...event, user: { id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90', ip_address: '18.235.205.131' } })

    expect(sent.user).toEqual({ id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90' })
    expect(sent.sdk.settings.infer_ip).toBe('never')
  })
})

describe('what the SDK actually puts on the wire', () => {
  it('keeps infer_ip never and the visit id through envelope creation', async () => {
    vi.resetModules()
    const { BrowserClient, createTransport, getCurrentScope, getIsolationScope, setCurrentClient } = await import('@sentry/vue')
    const { parseEnvelope } = await import('@sentry/core')
    const { withoutIpAddress } = await import('../../lib/sentry/noIpAddress.js')
    const bodies: string[] = []

    const client = new BrowserClient({
      dsn: 'https://public@o1.ingest.sentry.io/1',
      tunnel: '/_e',
      integrations: [],
      stackParser: () => [],
      sendClientReports: false,
      transport: options => createTransport(options, (request) => {
        bodies.push(String(request.body))
        return Promise.resolve({ statusCode: 200 })
      }),
    })
    try {
      setCurrentClient(client)
      client.init()
      getIsolationScope().addEventProcessor(event => withoutIpAddress(event))
      getIsolationScope().setUser({ id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90' })

      client.captureException(new Error('visible'), undefined, getCurrentScope())
      await client.flush(1000)

      const [, [[, event]]] = parseEnvelope(bodies[0]) as unknown as [unknown, Array<[unknown, Record<string, any>]>]
      expect(event.platform).toBe('javascript')
      expect(event.user).toEqual({ id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90' })
      expect(event.sdk.settings).toEqual({ infer_ip: 'never' })
      expect(event.sdk.name).toBe('sentry.javascript.browser')
    } finally {
      getIsolationScope().clear()
      getCurrentScope().clear()
      getCurrentScope().setClient(undefined)
    }
  })
})
