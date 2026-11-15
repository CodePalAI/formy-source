import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineEventHandler } from 'h3'
import { canWriteResponseHeaders } from '../../server/utils/responseHeaders.js'

vi.mock('../../runtimeConfig', () => ({ default: {} }))
vi.mock('../../lib/ensure-server-local-storage', () => ({}))

let indexabilityHook
let compressionHook

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', defineEventHandler)
  vi.stubGlobal('defineNitroPlugin', plugin => plugin)

  const indexability = (await import('../../server/plugins/seo-indexability.js')).default
  indexability({ hooks: { hook: (name, handler) => {
    if (name === 'beforeResponse') indexabilityHook = handler
  } } })

  const compression = (await import('../../server/plugins/01.ssr-compression.js')).default
  compression({ hooks: { hook: (name, handler) => {
    if (name === 'beforeResponse') compressionHook = handler
  } } })
})

beforeEach(() => {
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: { env: 'production', appUrl: 'https://formy.co.il' },
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// A Nitro cached (SWR/ISR) route reaches `beforeResponse` with the response
// already written to the socket. Node throws ERR_HTTP_HEADERS_SENT on any
// further header write, which h3 turns into a 500 on a page the visitor
// already received in full.
function flushedEvent(state: Record<string, boolean>) {
  const setHeader = vi.fn(() => {
    throw Object.assign(
      new Error('Cannot set headers after they are sent to the client'),
      { code: 'ERR_HTTP_HEADERS_SENT' },
    )
  })
  const res = {
    headersSent: false,
    writableEnded: false,
    finished: false,
    ...state,
    statusCode: 200,
    setHeader,
    getHeader: () => undefined,
    getHeaders: () => ({}),
    removeHeader: setHeader,
  }
  const event = {
    node: {
      res,
      req: {
        url: '/blog/some-post',
        method: 'GET',
        headers: { host: 'formy.co.il', 'accept-encoding': 'br, gzip' },
      },
    },
    path: '/blog/some-post',
    method: 'GET',
    headers: new Headers({ host: 'formy.co.il', 'accept-encoding': 'br, gzip' }),
  }
  return { event, setHeader }
}

const FLUSHED_STATES = ['headersSent', 'writableEnded', 'finished']

describe('canWriteResponseHeaders', () => {
  it('permits writes only on a response that is still open', () => {
    const { event } = flushedEvent({})
    expect(canWriteResponseHeaders(event)).toBe(true)
  })

  it.each(FLUSHED_STATES)('refuses writes once %s is set', (flag) => {
    const { event } = flushedEvent({ [flag]: true })
    expect(canWriteResponseHeaders(event)).toBe(false)
  })

  it('refuses writes when there is no Node response at all', () => {
    expect(canWriteResponseHeaders({})).toBe(false)
    expect(canWriteResponseHeaders(undefined)).toBe(false)
  })
})

describe('beforeResponse hooks on an already-flushed response', () => {
  it.each(FLUSHED_STATES)('seo-indexability writes no header once %s is set', (flag) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { event, setHeader } = flushedEvent({ [flag]: true })

    expect(() => indexabilityHook(event, { body: 'rendered page' })).not.toThrow()
    // Not merely "did not throw": the hook must not have attempted the write
    // at all, so nothing was swallowed on the way to a delivered response.
    expect(setHeader).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each(FLUSHED_STATES)('ssr-compression writes no header once %s is set', async (flag) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { event, setHeader } = flushedEvent({ [flag]: true })
    const body = `<html>${'x'.repeat(4096)}</html>`
    const response = { body, headers: { 'content-type': 'text/html' } }

    await compressionHook(response, { event })

    expect(setHeader).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
    // The body must survive untouched: the visitor already has it.
    expect(response.body).toBe(body)
  })

  it('seo-indexability still sets its headers on an open response', () => {
    const { event, setHeader } = flushedEvent({})
    setHeader.mockImplementation(() => {})

    indexabilityHook(event, { body: 'rendered page' })

    expect(setHeader).toHaveBeenCalled()
  })
})
