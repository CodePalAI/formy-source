import { readdirSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { createApp, defineEventHandler, toNodeListener } from 'h3'
import { decodePath, encodePath } from 'ufo'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { leadingSlashesLocation } from '../../server/utils/leadingSlashes.js'

// A request path that starts with "//" is a host to WHATWG URL parsing, so
// Nuxt's renderer threw "Invalid URL" for `GET //` (Sentry FORMY-PHP-59).
// server/middleware/00.leading-slashes.js answers such paths first.

const ORIGIN = 'https://formy.co.il'
const SCANNER_TARGET = '//?/settings/mcp/approvals/invalid:/settings/mcp/consent&url_redirect=https://oast.me'
const FORMS_HE = '%D7%98%D7%A4%D7%A1%D7%99%D7%9D'

// Every location has to stay on the host the browser asked, whatever page it
// resolves against, and must not be redirected again: neither as sent nor as
// h3 decodes it for the handlers after the middleware.
function expectSameOriginPath(location: string | null) {
  expect(location).toMatch(/^\/(?![/\\])[\x21-\x7E]*$/)
  expect(new URL(location as string, `${ORIGIN}/a/b/c`).origin).toBe(ORIGIN)
  expect(leadingSlashesLocation(location as string)).toBeNull()
  expect(leadingSlashesLocation(h3Path(location as string))).toBeNull()
}

// h3 1.15.11's _decodePath, which sets event.path; the middleware suite below
// checks it against the real h3.
function h3Path(target: string) {
  const queryStart = target.indexOf('?')
  const path = queryStart === -1 ? target : target.slice(0, queryStart)
  const query = queryStart === -1 ? '' : target.slice(queryStart)
  return (path.includes('%25') ? decodePath(path.replace(/%25/g, '%2525')) : decodePath(path)) + query
}

// [target as sent, location]
const COLLAPSED: Array<[string, string]> = [
  ['//', '/'],
  ['//?x=1', '/?x=1'],
  ['///', '/'],
  ['//evil.example/path', '/evil.example/path'],
  ['//evil.example/path?next=//evil.example&b=%2F', '/evil.example/path?next=//evil.example&b=%2F'],
  ['/\\evil.example', '/evil.example'],
  ['\\/evil.example', '/evil.example'],
  ['/\\\\evil.example', '/evil.example'],
  ['/\\/\\evil.example/x', '/evil.example/x'],
  ['//..', '/'],
  ['//%2F%2Fevil.example', '/%2F%2Fevil.example'],
  [SCANNER_TARGET, SCANNER_TARGET.slice(1)],
]

// Single-slash paths whose dot segments resolve to a path that starts with
// "//", the way Nuxt resolves them when it builds a payload URL.
const DOT_SEGMENTS: Array<[string, string]> = [
  ['/blog/../..///_payload.json', '/_payload.json'],
  ['/blog/../..//evil.example?x=1', '/evil.example?x=1'],
  ['/blog\\..\\..\\\\evil.example', '/evil.example'],
  ['/x/%2e%2e/%2E%2E//evil.example', '/evil.example'],
  ['/x#/../..//evil.example', '/evil.example'],
]

// Paths that start with a host only once h3 has decoded them for the
// handlers after the middleware.
const DECODED: Array<[string, string]> = [
  ['/%5Cevil.example', '/evil.example'],
  ['/%5C%5Cevil.example', '/evil.example'],
  ['/%5c/evil.example', '/evil.example'],
  ['//%5C%5Cevil.example', '/evil.example'],
  ['/%5C%09/evil.example', '/%09/evil.example'],
  ['/x/..%5C..%5C%5Cevil.example', '/evil.example'],
  [`//${FORMS_HE}`, `/${FORMS_HE}`],
  ['//a%3Fb?x=1', '/a%3Fb?x=1'],
  ['//a%23b', '/a%23b'],
  // h3 decodes nothing when one sequence is malformed; these are decoded run
  // by run, so whatever h3 hands on is covered.
  ['//%5C/x%E0', '/x%E0'],
  ['/%5C/x%E0', '/x%E0'],
  ['//%5C%E0/x', '/%5C%E0/x'],
  ['//%5C/%E0/../x', '/x'],
]

// Browsers drop a raw tab, CR or LF from a URL, so a location of
// "/<TAB>/evil.example" would be "//evil.example". An encoded control
// character, or space, is path data: it stays encoded, wherever it is.
const CONTROLS: Array<[string, string]> = [
  ['//%09/evil.example', '/%09/evil.example'],
  ['//%0A/evil.example', '/%0A/evil.example'],
  ['//%0D/evil.example', '/%0D/evil.example'],
  ['//%0d%0a/evil.example', '/%0D%0A/evil.example'],
  ['//%00/evil.example', '/%00/evil.example'],
  ['//%20/evil.example', '/%20/evil.example'],
  ['//%7F/evil.example', '/%7F/evil.example'],
  ['//%09', '/%09'],
  ['//x%20', '/x%20'],
  ['//a%09b/c%0Ad', '/a%09b/c%0Ad'],
  ['//%09/evil.example?next=%09//evil.example', '/%09/evil.example?next=%09//evil.example'],
]

const UNTOUCHED = [
  '/',
  '/?x=1',
  '/pricing',
  '/templates/contact?ref=home',
  `/forms/${FORMS_HE}`,
  '/blog//post',
  '/ok?next=//evil.example',
  '/x/../pricing',
  '/x/..',
  '/x#y',
  '/a%5Cb',
  '/%2F%2Fevil.example',
  // Encoded control characters are path data, so these do not start with a
  // host; they answer as any unknown path does.
  '/%09/evil.example',
  '/%0A/evil.example',
  '/%0D/evil.example/',
  '/%09%5C/evil.example',
  '/blog/%09/evil.example',
  '/%E0%5C%5Cevil.example',
]

// Deterministic, so a failure names a target that reproduces it.
function* randomTargets(count: number) {
  const tokens = ['/', '\\', '%2F', '%2f', '%5C', '%5c', '%09', '%0A', '%0D', '%20', '%00', '%7F', '.', '..', '%2e', '%2E%2E',
    '%25', '%255C', '%E0', '%D7%98', '?', '#', 'a', 'evil.example', '%3F', '%23', ':', '@', '~']
  let seed = 0x5eed
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed
  }
  for (let i = 0; i < count; i++) {
    let target = next() % 4 === 0 ? '\\' : '/'
    const length = next() % 9
    for (let j = 0; j < length; j++) target += tokens[next() % tokens.length]
    yield target
  }
}

describe('leadingSlashesLocation', () => {
  it.each(COLLAPSED)('collapses the leading slashes of %s to %s', (target, location) => {
    expect(leadingSlashesLocation(target)).toBe(location)
    expectSameOriginPath(location)
  })

  it.each(DOT_SEGMENTS)('resolves %s to %s', (target, location) => {
    expect(leadingSlashesLocation(target)).toBe(location)
    expectSameOriginPath(location)
  })

  it.each(DECODED)('reads %s as h3 decodes it, and sends it to %s', (target, location) => {
    expect(leadingSlashesLocation(target)).toBe(location)
    expectSameOriginPath(location)
  })

  it.each(CONTROLS)('keeps the encoded control characters of %s in %s', (target, location) => {
    expect(leadingSlashesLocation(target)).toBe(location)
    expectSameOriginPath(location)
  })

  it.each(UNTOUCHED)('leaves %s alone', (target) => {
    expect(leadingSlashesLocation(target)).toBeNull()
    expect(leadingSlashesLocation(h3Path(target))).toBeNull()
  })

  it('leaves request targets that are not paths to the server', () => {
    // Node answers 400 to a target that starts with neither "/" nor "\\"
    // before any handler runs; see the middleware suite.
    for (const target of ['*', 'http://formy.co.il//', '%5C%5Cevil.example', '', undefined]) {
      expect(leadingSlashesLocation(target as string)).toBeNull()
    }
  })

  it('sends any target to a location that holds, or nowhere', () => {
    let redirected = 0
    for (const target of randomTargets(20000)) {
      const location = leadingSlashesLocation(target)
      if (location === null) continue
      redirected++
      try {
        expectSameOriginPath(location)
      } catch (error) {
        throw new Error(`${JSON.stringify(target)} -> ${JSON.stringify(location)}: ${(error as Error).message}`)
      }
    }
    expect(redirected).toBeGreaterThan(2000)
  })

  it('reproduces the failure it prevents', () => {
    expect(() => new URL('//', 'http://localhost')).toThrow('Invalid URL')
    expect(() => new URL('//?x=1', 'http://localhost')).toThrow('Invalid URL')
    expect(new URL('//evil.example/path', 'http://localhost').host).toBe('evil.example')
    expect(new URL('/\\evil.example', 'http://localhost').host).toBe('evil.example')
  })
})

describe('leading slashes middleware', () => {
  let server: Server
  let port: number
  let reached: string[]
  let decoded: Map<string, string>

  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', defineEventHandler)
    const { default: leadingSlashes } = await import('../../server/middleware/00.leading-slashes.js')

    const app = createApp()
    app.use(leadingSlashes)
    app.use(defineEventHandler((event) => {
      const originalUrl = event.node.req.originalUrl as string
      reached.push(originalUrl)
      decoded.set(originalUrl, event.path)
      // What the renderer parses when it builds a payload URL: the target as
      // sent in Nitro's cache, and event.path as Nuxt encodes it for the SSR
      // context.
      const queryStart = event.path.indexOf('?')
      const path = queryStart === -1 ? event.path : event.path.slice(0, queryStart)
      for (const url of [originalUrl, encodePath(path)]) {
        if (new URL(url, 'http://localhost').host !== 'localhost') throw new Error(`left the origin: ${url}`)
      }
      return 'rendered'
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
    decoded = new Map()
  })

  // fetch() would normalize the target ("\" to "/", dot segments resolved), so
  // send it as written, the way a scanner does.
  function send(path: string, { method = 'GET', headers = {} }: { method?: string, headers?: Record<string, string> } = {}) {
    return new Promise<{ status: number, location?: string, body: string }>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path, method, headers: { host: 'formy.co.il', ...headers } }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => { body += chunk })
        res.on('end', () => resolve({ status: res.statusCode as number, location: res.headers.location, body }))
      })
      req.on('error', reject)
      req.end()
    })
  }

  // Node rejects a target that starts with "\\", so it is not in these.
  const REDIRECTED = [...COLLAPSED, ...DOT_SEGMENTS, ...DECODED, ...CONTROLS].filter(([target]) => target.startsWith('/'))

  it.each(['GET', 'HEAD'])('answers %s with a 301 to the same path on the same host', async (method) => {
    for (const [target, location] of REDIRECTED) {
      const response = await send(target, { method })
      expect(response, target).toEqual({ status: 301, location, body: '' })
    }
    expect(reached).toEqual([])
  })

  it('never redirects its own location again', async () => {
    const locations = [...new Set(REDIRECTED.map(([, location]) => location))]
    for (const location of locations) {
      const response = await send(location)
      expect(response, location).toMatchObject({ status: 200, body: 'rendered' })
      // As h3 decodes it for the handlers after the middleware.
      expect(decoded.get(location), location).toBe(h3Path(location))
      expect(leadingSlashesLocation(decoded.get(location) as string), location).toBeNull()
    }
    expect(reached).toEqual(locations)
  })

  it('leaves a target that does not start with a slash to Node, which answers 400', async () => {
    for (const target of ['\\/evil.example', '\\\\evil.example', '%5C%5Cevil.example', '%5C/evil.example']) {
      const response = await send(target)
      expect(response.status, target).toBe(400)
      expect(response.location, target).toBeUndefined()
    }
    expect(reached).toEqual([])
  })

  it('keeps a customer domain on the customer domain', async () => {
    const host = 'forms.customer.co.il'
    const response = await send('//evil.example/path?x=1', { headers: { host, 'user-custom-domain': host } })

    expect(response).toMatchObject({ status: 301, location: '/evil.example/path?x=1' })
    expect(new URL(response.location as string, `https://${host}/`).host).toBe(host)
    expect(reached).toEqual([])
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('answers %s with a 404 and no redirect', async (method) => {
    for (const target of ['//', '//?x=1', '//evil.example/path', '/\\evil.example', '/blog/../..//evil.example']) {
      const response = await send(target, { method })
      expect(response, target).toEqual({ status: 404, location: undefined, body: '' })
    }
    expect(reached).toEqual([])
  })

  it('passes every other path through unchanged', async () => {
    for (const target of UNTOUCHED) {
      const response = await send(target)
      expect(response, target).toMatchObject({ status: 200, body: 'rendered' })
      expect(decoded.get(target), target).toBe(h3Path(target))
    }
    expect(reached).toEqual(UNTOUCHED)
  })

  it('runs before every other server middleware but the host check', () => {
    // Nitro registers scanned middleware sorted by path with localeCompare.
    const files = readdirSync(fileURLToPath(new URL('../../server/middleware', import.meta.url)))
      .sort((a, b) => a.localeCompare(b))

    expect(files.length).toBeGreaterThan(2)
    expect(files.slice(0, 2)).toEqual(['00.host-header.js', '00.leading-slashes.js'])
  })
})
