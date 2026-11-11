import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, defineEventHandler, getRequestURL, type H3Event, toNodeListener } from 'h3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { dropUnparseableHostHeaders } from '../../server/utils/requestHost.js'

// h3's getRequestURL threw "Invalid URL" for a Host such as "formy.co.il abc",
// which the load balancer passes on, so the request answered 500.

const PARSEABLE = [
  // The load balancer's health check, and the load balancer itself.
  '10.0.1.5:3000',
  '50.17.54.113',
  '[::1]:3000',
  '[2001:db8::1]',
  'localhost:3000',
  'formy.co.il',
  'formy.co.il.',
  'FORMY.CO.IL',
  // Customer domains.
  'forms.customer.example',
  'xn--5dbqzzl.example',
  'a_b.example',
]

const UNPARSEABLE = [
  'formy.co.il abc',
  '[formy.co.il',
  'formy.co.il]',
  'formy.co.il:abc',
  'formy.co.il:99999',
  'a%zz',
  '@',
  'formy.co.il<',
  '256.1.1.1',
]

function eventWith(headers: Record<string, string>) {
  return { context: {}, path: '/', node: { req: { url: '/', headers: { ...headers } } } } as unknown as H3Event
}

describe('dropUnparseableHostHeaders', () => {
  it.each(PARSEABLE)('keeps the Host %s', (host) => {
    const event = eventWith({ 'host': host, 'x-forwarded-host': host })
    expect(dropUnparseableHostHeaders(event)).toEqual([])
    expect(event.node.req.headers).toEqual({ 'host': host, 'x-forwarded-host': host })
  })

  it.each(UNPARSEABLE)('drops the Host %s', (host) => {
    expect(() => new URL('/', `https://${host}`)).toThrow(TypeError)

    const event = eventWith({ host })
    expect(dropUnparseableHostHeaders(event)).toEqual(['host'])
    expect(event.node.req.headers).toEqual({})
    expect(getRequestURL(event).href).toBe('http://localhost/')
  })

  it.each(UNPARSEABLE)('drops the X-Forwarded-Host %s', (host) => {
    const event = eventWith({ 'host': 'formy.co.il', 'x-forwarded-host': `${host}, formy.co.il` })
    expect(dropUnparseableHostHeaders(event)).toEqual(['x-forwarded-host'])
    expect(event.node.req.headers).toEqual({ host: 'formy.co.il' })
    expect(getRequestURL(event, { xForwardedHost: true }).href).toBe('http://formy.co.il/')
  })

  it('reads only the first X-Forwarded-Host entry, as h3 does', () => {
    expect(dropUnparseableHostHeaders(eventWith({ 'host': 'formy.co.il', 'x-forwarded-host': ' formy.co.il , [x' }))).toEqual([])
  })

  it('leaves a missing or empty Host to h3, which reads it as localhost', () => {
    expect(dropUnparseableHostHeaders(eventWith({}))).toEqual([])
    expect(dropUnparseableHostHeaders(eventWith({ 'host': '', 'x-forwarded-host': ' , ' }))).toEqual([])
  })

  it('answers again from the event once it has checked it', () => {
    const event = eventWith({ host: '[x' })
    expect(dropUnparseableHostHeaders(event)).toEqual(['host'])
    expect(dropUnparseableHostHeaders(event)).toEqual(['host'])
  })
})

describe('host header check', () => {
  let server: Server
  let port: number
  let reached: string[]
  let errors: unknown[]

  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', defineEventHandler)
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    const { default: hostHeaderPlugin } = await import('../../server/plugins/00.host-header.js')
    const { default: hostHeader } = await import('../../server/middleware/00.host-header.js')
    const { default: leadingSlashes } = await import('../../server/middleware/00.leading-slashes.js')

    // Nitro calls the plugins' request hooks before any handler, and its
    // response hooks build the request URL, the way seo-indexability.js does.
    const requestHooks: Array<(event: H3Event) => void> = []
    hostHeaderPlugin({ hooks: { hook: (name: string, hook: (event: H3Event) => void) => {
      if (name === 'request') requestHooks.push(hook)
    } } })
    expect(requestHooks).toHaveLength(1)

    const buildRequestURLs = (event: H3Event) => {
      try {
        getRequestURL(event)
        getRequestURL(event, { xForwardedHost: true })
      }
      catch (error) {
        errors.push(error)
      }
    }

    const app = createApp({
      onRequest: (event) => {
        for (const hook of requestHooks) hook(event)
      },
      onBeforeResponse: buildRequestURLs,
      onError: (error) => {
        errors.push(error)
      },
    })
    app.use(hostHeader)
    app.use(leadingSlashes)
    app.use(defineEventHandler((event) => {
      reached.push(event.node.req.headers.host as string)
      return getRequestURL(event, { xForwardedHost: true }).host
    }))

    server = createServer(toNodeListener(app))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    await new Promise(resolve => server.close(resolve))
  })

  beforeEach(() => {
    reached = []
    errors = []
  })

  function send(path: string, headers: Record<string, string>, method = 'GET') {
    return new Promise<{ status: number, location?: string, body: string }>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path, method, headers }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => { body += chunk })
        res.on('end', () => resolve({ status: res.statusCode as number, location: res.headers.location, body }))
      })
      req.on('error', reject)
      req.end()
    })
  }

  it('passes every parseable Host through', async () => {
    for (const host of PARSEABLE) {
      const response = await send('/forms/x?y=1', { host })
      expect(response, host).toEqual({ status: 200, location: undefined, body: new URL(`http://${host}`).host })
    }
    expect(reached).toEqual(PARSEABLE)
    expect(errors).toEqual([])
  })

  it.each(['GET', 'HEAD', 'POST'])('answers %s with an empty 400 for a Host no URL can have', async (method) => {
    for (const host of UNPARSEABLE) {
      const response = await send('/', { host }, method)
      expect(response, host).toEqual({ status: 400, location: undefined, body: '' })
    }
    expect(reached).toEqual([])
    expect(errors).toEqual([])
  })

  it('answers 400 for an X-Forwarded-Host no URL can have, whatever the Host', async () => {
    for (const host of UNPARSEABLE) {
      const response = await send('/', { 'host': 'formy.co.il', 'x-forwarded-host': host })
      expect(response, host).toEqual({ status: 400, location: undefined, body: '' })
    }
    expect(reached).toEqual([])
    expect(errors).toEqual([])
  })

  it('checks the Host before the path', async () => {
    expect(await send('//evil.example', { host: 'formy.co.il abc' })).toEqual({ status: 400, location: undefined, body: '' })
    expect(await send('//evil.example', { host: 'formy.co.il' })).toEqual({ status: 301, location: '/evil.example', body: '' })
    expect(errors).toEqual([])
  })
})
