import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Loads the real browser Sentry config against a mocked SDK and checks how it
 * treats chunk load errors: dropped as stale-deploy noise, except for the one
 * report from a page load whose reload could not recover
 * (plugins/0.error-handler.client.js raises `__formyChunkRecoveryFailed`).
 */
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
  replayIntegration: vi.fn(() => ({ name: 'Replay' })),
  addEventProcessor: vi.fn(),
}))

vi.mock('@sentry/nuxt', () => sentry)

const PERSON = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const GOOGLEBOT = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.122 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

const windowState: Record<string, unknown> = {}

async function loadConfigAs (userAgent: string) {
  vi.resetModules()
  Object.values(sentry).forEach((mock) => mock.mockClear())
  for (const key of Object.keys(windowState)) delete windowState[key]
  const url = new URL('/templates/customer-complaint-form-template', 'https://formy.co.il')
  Object.assign(windowState, {
    location: { pathname: url.pathname, search: url.search, href: url.href, hostname: url.hostname },
  })
  vi.stubGlobal('window', windowState)
  vi.stubGlobal('navigator', { userAgent })
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {
      env: 'production',
      appVersion: 'abc123',
      appUrl: 'https://formy.co.il',
      apiBase: 'https://formy.co.il/api',
      SENTRY_DSN_PUBLIC: 'https://public@o1.ingest.sentry.io/1',
      SENTRY_REPLAY_SAMPLE_RATE: 0.02,
      SENTRY_ERROR_REPLAY_SAMPLE_RATE: 1,
      journey: { enabled: true, replay: false },
    },
  }))
  await import('../../sentry.client.config')
  expect(sentry.init).toHaveBeenCalledTimes(1)
  return sentry.init.mock.calls[0][0]
}

const chunkEvent = () => ({
  exception: { values: [{ type: 'TypeError', value: 'Failed to fetch dynamically imported module: https://formy.co.il/_nuxt/a.js' }] },
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('chunk load errors in Sentry', () => {
  it('drops the ordinary stale-deploy chunk error', async () => {
    const options = await loadConfigAs(PERSON)

    expect(options.beforeSend(chunkEvent(), {})).toBeNull()
  })

  it('reports a page load that could not recover once, then drops the rest of its burst', async () => {
    const options = await loadConfigAs(PERSON)
    windowState.__formyChunkRecoveryFailed = true

    const sent = options.beforeSend(chunkEvent(), {})
    expect(sent.tags.chunk_recovery).toBe('exhausted')
    expect(sent.level).toBe('error')

    expect(windowState.__formyChunkRecoveryFailed).toBe(false)
    expect(options.beforeSend(chunkEvent(), {})).toBeNull()
  })

  it('reports nothing for a crawler, which has no one waiting on the page', async () => {
    const options = await loadConfigAs(GOOGLEBOT)
    windowState.__formyChunkRecoveryFailed = true

    expect(options.beforeSend(chunkEvent(), {})).toBeNull()
  })
})
