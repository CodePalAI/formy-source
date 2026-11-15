import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Loads the real browser Sentry config against a mocked SDK and checks what it
 * would let leave the browser from pages whose URL holds a bearer token
 * (signing links, password resets, evidence copies).
 */
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
  replayIntegration: vi.fn(() => ({ name: 'Replay' })),
  addEventProcessor: vi.fn(),
}))

vi.mock('@sentry/nuxt', () => sentry)

const TOKEN = 'LIVE-TOKEN-5f2c'

async function loadConfigOn (path: string) {
  vi.resetModules()
  Object.values(sentry).forEach((mock) => mock.mockClear())
  const url = new URL(path, 'https://formy.co.il')
  vi.stubGlobal('window', { location: { pathname: url.pathname, search: url.search, href: url.href, hostname: url.hostname } })
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {
      env: 'production',
      appVersion: 'abc123',
      appUrl: 'https://formy.co.il',
      apiBase: 'https://formy.co.il/api',
      SENTRY_DSN_PUBLIC: 'https://public@o1.ingest.sentry.io/1',
      // The production defaults (infra/terraform/variables.tf).
      SENTRY_REPLAY_SAMPLE_RATE: 0.02,
      SENTRY_ERROR_REPLAY_SAMPLE_RATE: 1,
      journey: { enabled: true, replay: false },
    },
  }))
  await import('../../sentry.client.config')
  expect(sentry.init).toHaveBeenCalledTimes(1)
  return sentry.init.mock.calls[0][0]
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Session Replay on credential pages', () => {
  it.each([
    `/evidence/copies/${TOKEN}`,
    `/signing/${TOKEN}`,
    `/Signing/${TOKEN}`,
    `/password/reset/${TOKEN}`,
    // Signed email links carry their credential in the query.
    `/email/unsubscribe?email=reader%40example.com&category=lifecycle&signature=${TOKEN}`,
    `/settings/notifications?email=reader%40example.com&signature=${TOKEN}`,
    // A prefill or bulk-send link carries the respondent's answers.
    '/forms/contact-us?name=%D7%93%D7%A0%D7%94&phone=0501234567',
  ])('never records a document opened on %s', async (pathname) => {
    const options = await loadConfigOn(pathname)

    expect(sentry.replayIntegration).not.toHaveBeenCalled()
    expect(options.integrations.map((integration: { name: string }) => integration.name)).toEqual(['BrowserTracing'])
  })

  it('still records other pages at the configured rates', async () => {
    const options = await loadConfigOn('/forms/contact-us?utm_source=whatsapp')

    expect(sentry.replayIntegration).toHaveBeenCalledTimes(1)
    expect(options.integrations.map((integration: { name: string }) => integration.name)).toEqual(['BrowserTracing', 'Replay'])
    expect(options.replaysOnErrorSampleRate).toBe(1)
  })
})

describe('events sent from a credential page', () => {
  it('carry no token in the url, breadcrumbs or message', async () => {
    const options = await loadConfigOn('/forms/contact-us')

    const sent = options.beforeSend({
      message: `Failed on https://formy.co.il/signing/${TOKEN}/submit`,
      request: { url: `https://formy.co.il/evidence/copies/${TOKEN}` },
      breadcrumbs: [
        { category: 'fetch', data: { url: `/api/evidence/copies/${TOKEN}/package`, status_code: 200 } },
        { category: 'navigation', data: { from: '/', to: `/Signing/${TOKEN}` } },
      ],
    }, {})

    expect(JSON.stringify(sent)).not.toContain(TOKEN)
    expect(sent.request.url).toBe('https://formy.co.il/evidence/copies/[redacted]')
    expect(sent.breadcrumbs[0].data.status_code).toBe(200)
  })

  it('scrubs the event that is reported after a failed chunk recovery too', async () => {
    const options = await loadConfigOn('/forms/contact-us')
    ;(globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed = true

    const sent = options.beforeSend({
      exception: { values: [{ value: 'Failed to fetch dynamically imported module' }] },
      request: { url: `https://formy.co.il/signing/${TOKEN}` },
    }, {})

    expect(sent.tags.chunk_recovery).toBe('exhausted')
    expect(JSON.stringify(sent)).not.toContain(TOKEN)
  })

  it('scrubs transactions and the replay event that lists visited urls', async () => {
    const options = await loadConfigOn('/forms/contact-us')

    const transaction = options.beforeSendTransaction({
      transaction: `/evidence/copies/${TOKEN}`,
      spans: [{ description: `GET /api/evidence/copies/${TOKEN}` }],
    })
    expect(JSON.stringify(transaction)).not.toContain(TOKEN)

    expect(sentry.addEventProcessor).toHaveBeenCalledTimes(1)
    const processor = sentry.addEventProcessor.mock.calls[0][0]
    const replayEvent = processor({ type: 'replay_event', urls: [`https://formy.co.il/signing/${TOKEN}`] })
    expect(replayEvent.urls).toEqual(['https://formy.co.il/signing/[redacted]'])

    const errorEvent = { message: 'untouched' }
    expect(processor(errorEvent)).toBe(errorEvent)
  })
})
