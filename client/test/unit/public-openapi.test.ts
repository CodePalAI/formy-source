import { existsSync, readFileSync } from 'node:fs'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { resolve } from 'node:path'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

import { buildPublicOpenApi, findEntry, SERVED_PATH, SOURCE_PATH } from '../../scripts/build-public-openapi.mjs'

const clientRoot = resolve(__dirname, '../..')
const source = readFileSync(SOURCE_PATH, 'utf8')
const served = readFileSync(SERVED_PATH, 'utf8')

// What formy.co.il does not publish yet (Tomer Gal, 2026-10-24). When one of
// these fails, a change to docs/api-reference/openapi.yaml has carried it into
// the public copy: leave it out in scripts/build-public-openapi.mjs (REMOVALS or
// REWRITES), unless it has launched and Tomer has decided to publish it.
const NOT_PUBLIC: Array<[string, RegExp]> = [
  ['payments in forms, which have not launched', /payment/i],
  ['payment detail by another name: cards, invoices, installments, payers, charges, shekel amounts', /card|invoice|installment|payer|charge|₪/i],
  ['payment providers by name', /cardcom|micropay/i],
  ['the payment provider\'s test terminal', /terminal|test_mode/i],
  ['fields only Formy staff can use, such as is_staff or staff_only', /staff/i],
  ['the Zapier pilot and its private app', /pilot|zapier app/i],
  ['server settings, such as the pilot\'s access list', /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/],
  ['self-hosting and licence terms that do not apply on formy.co.il', /upstream|pricing[- ]disabled|community cap|licen[cs]e|self-host/i],
]

const METHODS = ['get', 'post', 'put', 'patch', 'delete']
const operations = (spec: { paths: Record<string, Record<string, unknown>> }) => Object.entries(spec.paths)
  .flatMap(([path, item]) => Object.keys(item).filter(method => METHODS.includes(method)).map(method => `${method.toUpperCase()} ${path}`))
  .sort()

describe('the public OpenAPI spec at /api-reference/openapi.yaml', () => {
  it('is built from the full spec', () => {
    expect(served === buildPublicOpenApi(source), 'client/server/assets/api-reference/openapi.yaml is out of date: run `npm run api-reference:build` in client/').toBe(true)
  })

  it.each(NOT_PUBLIC)('leaves out %s', (_, pattern) => {
    const hits = served.split('\n').flatMap((line, index) => (pattern.test(line) ? [`line ${index + 1}: ${line.trim()}`] : []))
    expect(hits).toEqual([])
  })

  it('parses, and keeps every operation of the full spec', () => {
    expect(operations(parse(served))).toEqual(operations(parse(source)))
  })

  it('resolves every $ref', () => {
    const spec = parse(served)
    const refs = new Set<string>()
    JSON.stringify(spec, (key, value) => {
      if (key === '$ref') refs.add(value)
      return value
    })
    const unresolved = [...refs].filter(ref => !ref.startsWith('#/') || ref.slice(2).split('/')
      .reduce((node, part) => node?.[part.replaceAll('~1', '/').replaceAll('~0', '~')], spec) === undefined)

    expect(refs.size).toBeGreaterThan(0)
    expect(unresolved).toEqual([])
  })

  it('points requests at this site, with a personal access token', () => {
    const spec = parse(served)

    expect(spec.servers).toEqual([{ url: 'https://formy.co.il' }])
    expect(spec.components.securitySchemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer', description: 'Personal Access Token' })
    expect(spec.components.securitySchemes.bearerAuth.bearerFormat).toBeUndefined()
  })

  it('stops the build when a step no longer matches the full spec', () => {
    expect(() => buildPublicOpenApi(source.replace('        SubmissionPayment:\n', '        SubmissionPaymentV2:\n'))).toThrow(/SubmissionPayment is no longer/)
    expect(() => buildPublicOpenApi(source.replace('(`ZAPIER_PILOT_EMAILS`)', '(`ZAPIER_ACCESS_LIST`)'))).toThrow(/found it 0 times/)
  })
})

describe('the route that serves it', () => {
  let handler: (event: unknown) => Promise<string | null>
  let raw: unknown

  function call(headers: Record<string, string> = {}, method = 'GET', route = handler) {
    const req = new IncomingMessage(new Socket())
    req.method = method
    req.url = '/api-reference/openapi.yaml'
    req.headers = { host: 'formy.co.il', ...headers }
    const res = new ServerResponse(req)
    const event = createEvent(req, res)
    return { res, body: route(event) }
  }

  beforeEach(async () => {
    raw = readFileSync(SERVED_PATH)
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('useStorage', (base: string) => ({
      getItemRaw: async (key: string) => (base === 'assets:server' && key === 'api-reference/openapi.yaml' ? raw : null),
    }))
    vi.resetModules()
    handler = (await import('../../server/routes/api-reference/openapi.yaml.get.js')).default
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the built file byte for byte, as YAML that is not indexed', async () => {
    const { res, body } = call()

    expect(Buffer.from((await body) as string, 'utf8').equals(readFileSync(SERVED_PATH))).toBe(true)
    expect(res.statusCode).toBe(200)
    expect(res.getHeader('content-type')).toBe('text/yaml; charset=utf-8')
    expect(res.getHeader('x-robots-tag')).toBe('noindex')
    expect(res.getHeader('cache-control')).toBe('public, max-age=3600, s-maxage=3600')
    expect(res.getHeader('etag')).toMatch(/^W\/"[0-9a-f]{32}"$/)
  })

  it('sends the same bytes when a production build inlines the file as text', async () => {
    raw = readFileSync(SERVED_PATH, 'utf8')
    const { body } = call()

    expect(await body).toBe(served)
  })

  it('answers 304 to a client that already has it', async () => {
    const first = call()
    await first.body
    const { res, body } = call({ 'if-none-match': String(first.res.getHeader('etag')) })

    expect(await body).toBeNull()
    expect(res.statusCode).toBe(304)
  })

  it('serves nothing on a customer\'s form domain', async () => {
    await expect(call({ 'user-custom-domain': 'forms.example.com' }).body).rejects.toMatchObject({ statusCode: 404 })
  })

  it('answers HEAD with GET\'s status and headers, which h3 does not do by itself', async () => {
    const head = (await import('../../server/routes/api-reference/openapi.yaml.head.js')).default
    const get = call()
    await get.body
    const { res, body } = call({}, 'HEAD', head)
    await body

    expect(head).toBe(handler)
    expect(res.statusCode).toBe(200)
    for (const name of ['content-type', 'cache-control', 'etag', 'x-robots-tag', 'access-control-allow-origin']) {
      expect(res.getHeader(name), name).toBe(get.res.getHeader(name))
    }
  })

  it('lets API viewers on other sites read it', async () => {
    const { res, body } = call({ origin: 'https://editor.swagger.io' })
    await body

    expect(res.getHeader('access-control-allow-origin')).toBe('*')
    expect(res.getHeader('access-control-allow-credentials')).toBeUndefined()
  })

  it('adds no top-level public folder, which would cost CloudFront two more wildcard invalidations', () => {
    expect(existsSync(resolve(clientRoot, 'public/api-reference'))).toBe(false)
    expect(SERVED_PATH).toBe(resolve(clientRoot, 'server/assets/api-reference/openapi.yaml'))
  })
})

describe('findEntry', () => {
  const lines = [
    'a:',
    '    b:',
    '        c: 1',
    '        d:',
    '            - name: x',
    '              in: query',
    '',
    '            - name: y',
    '    e: 2',
  ]

  it('finds a nested key or a list item, without trailing blank lines', () => {
    expect(findEntry(lines, ['a', 'b', 'd'])).toEqual({ start: 3, end: 8 })
    expect(findEntry(lines, ['a', 'b', 'd', { name: 'x' }])).toEqual({ start: 4, end: 6 })
    expect(findEntry(lines, ['a', 'e'])).toEqual({ start: 8, end: 9 })
  })

  it('finds nothing at the wrong depth', () => {
    expect(findEntry(lines, ['a', 'c'])).toBeNull()
    expect(findEntry(lines, ['b'])).toBeNull()
    expect(findEntry(lines, ['a', 'b', 'c', 'd'])).toBeNull()
  })
})
