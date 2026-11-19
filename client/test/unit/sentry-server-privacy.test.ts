import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrubPublicFormRequestQuery } from '../../lib/privacy/scrub-credential-urls.js'

/**
 * Loads the real Nitro Sentry config against a mocked SDK and checks what it
 * would send for a public form request whose query carries answers: a prefill
 * or bulk-send link, or a submit pressed before hydration. The browser config
 * already scrubbed these (test/unit/sentry-credential-privacy.test.ts); the
 * server sent them as received.
 */
const sentry = vi.hoisted(() => ({ init: vi.fn() }))

vi.mock('@sentry/nuxt', () => sentry)

const FIELD = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f'
const ANSWER = 'Dana+Cohen'
const TOKEN = 'LIVE-TOKEN-5f2c'

async function loadServerConfig () {
  vi.resetModules()
  sentry.init.mockClear()
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {
      env: 'production',
      appVersion: 'abc123',
      appUrl: 'https://formy.co.il',
      apiBase: 'https://formy.co.il/api',
      SENTRY_DSN_PUBLIC: 'https://public@o1.ingest.sentry.io/1',
      SENTRY_TRACES_SAMPLE_RATE: 0.1,
    },
    privateApiBase: 'http://api.formy.internal',
  }))
  await import('../../sentry.server.config')
  expect(sentry.init).toHaveBeenCalledTimes(1)
  return sentry.init.mock.calls[0][0]
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SSR errors from a public form opened with answers in its query', () => {
  it('carry no answer in the url, query string, headers, breadcrumbs or contexts', async () => {
    const options = await loadServerConfig()

    const sent = options.beforeSend({
      server_name: 'ip-10-0-1-23.ec2.internal',
      exception: { values: [{ type: 'Error', value: 'render failed' }] },
      request: {
        method: 'GET',
        url: `https://formy.co.il/forms/lease?${FIELD}=${ANSWER}&utm_source=whatsapp`,
        query_string: `${FIELD}=${ANSWER}&utm_source=whatsapp`,
        headers: {
          referer: `https://formy.co.il/forms/lease?${FIELD}=${ANSWER}`,
          'x-formy-edge-secret': 'edge-secret',
        },
      },
      contexts: { nuxt: { fullPath: `/forms/lease?${FIELD}=${ANSWER}` } },
      breadcrumbs: [{ category: 'navigation', data: { to: `/forms/lease?${FIELD}=${ANSWER}` } }],
    }, {})

    expect(JSON.stringify(sent)).not.toContain('Dana')
    expect(sent.request.url).toBe(`https://formy.co.il/forms/lease?${FIELD}=[redacted]&utm_source=whatsapp`)
    expect(sent.request.query_string).toBe(`${FIELD}=[redacted]&utm_source=whatsapp`)
    expect(sent.request.headers).toEqual({ referer: `https://formy.co.il/forms/lease?${FIELD}=[redacted]` })
    expect(sent.exception.values[0].value).toBe('render failed')
  })

  it('carry no bearer token from a credential url either', async () => {
    const options = await loadServerConfig()

    const sent = options.beforeSend({
      server_name: 'ip-10-0-1-23.ec2.internal',
      message: `Failed on https://formy.co.il/signing/${TOKEN}/submit`,
      request: { url: `https://formy.co.il/evidence/copies/${TOKEN}` },
    }, {})

    expect(JSON.stringify(sent)).not.toContain(TOKEN)
    expect(sent.request.url).toBe('https://formy.co.il/evidence/copies/[redacted]')
  })

  it('still drops a locally run server before scrubbing', async () => {
    const options = await loadServerConfig()

    expect(options.beforeSend({
      request: { url: `http://localhost:3000/forms/lease?${FIELD}=${ANSWER}` },
    }, {})).toBeNull()
  })
})

describe('SSR transactions for a public form opened with answers in its query', () => {
  it('carry no answer in the request or the span attributes', async () => {
    const options = await loadServerConfig()

    const sent = options.beforeSendTransaction({
      type: 'transaction',
      transaction: 'GET /forms/lease',
      request: {
        url: `https://formy.co.il/forms/lease?${FIELD}=${ANSWER}`,
        query_string: `${FIELD}=${ANSWER}`,
        headers: { 'x-formy-edge-secret': 'edge-secret', 'user-agent': 'Mozilla/5.0' },
      },
      contexts: {
        trace: {
          data: {
            'url.path': '/forms/lease',
            'url.query': `?${FIELD}=${ANSWER}&utm_campaign=spring`,
            'url.full': `https://formy.co.il/forms/lease?${FIELD}=${ANSWER}&utm_campaign=spring`,
            'http.target': `/forms/lease?${FIELD}=${ANSWER}&utm_campaign=spring`,
          },
        },
      },
      spans: [
        { description: 'GET /api/forms/lease', data: { 'url.path': '/api/forms/lease', 'http.query': `?${FIELD}=${ANSWER}` } },
        { description: 'render', data: { 'nuxt.route': `/forms/lease?${FIELD}=${ANSWER}` } },
      ],
    })

    expect(JSON.stringify(sent)).not.toContain('Dana')
    expect(sent.request.query_string).toBe(`${FIELD}=[redacted]`)
    expect(sent.request.headers).toEqual({ 'user-agent': 'Mozilla/5.0' })
    expect(sent.contexts.trace.data['url.query']).toBe(`?${FIELD}=[redacted]&utm_campaign=spring`)
    expect(sent.contexts.trace.data['url.path']).toBe('/forms/lease')
    expect(sent.spans[0].data['http.query']).toBe(`?${FIELD}=[redacted]`)
  })

  it('keeps the query of any other page', async () => {
    const options = await loadServerConfig()
    const transaction = {
      type: 'transaction',
      transaction: 'GET /templates/contact',
      request: { url: 'https://formy.co.il/templates/contact?category=hr', query_string: 'category=hr' },
      contexts: { trace: { data: { 'url.path': '/forms/lease/show/submissions', 'url.query': '?page=2' } } },
    }

    const sent = options.beforeSendTransaction(transaction)

    expect(sent.request.query_string).toBe('category=hr')
    expect(sent.contexts.trace.data['url.query']).toBe('?page=2')
  })
})

describe('scrubPublicFormRequestQuery', () => {
  it('scrubs the object and pair forms of a query string, keeping campaign and routing keys', () => {
    const asObject = scrubPublicFormRequestQuery({
      request: { url: '/forms/lease', query_string: { [FIELD]: 'Dana', utm_source: 'mail', embed: 'true' } },
    })
    const asPairs = scrubPublicFormRequestQuery({
      request: { url: '/forms/lease', query_string: [[FIELD, 'Dana'], ['ref', 'partner']] },
    })

    expect(asObject.request.query_string).toEqual({ [FIELD]: '[redacted]', utm_source: 'mail', embed: 'true' })
    expect(asPairs.request.query_string).toEqual([[FIELD, '[redacted]'], ['ref', 'partner']])
  })

  it('leaves events without a request or spans alone', () => {
    expect(scrubPublicFormRequestQuery(null)).toBeNull()
    expect(scrubPublicFormRequestQuery({ message: 'x' })).toEqual({ message: 'x' })
    expect(scrubPublicFormRequestQuery({ request: { url: '/forms/lease' } })).toEqual({ request: { url: '/forms/lease' } })
  })
})
