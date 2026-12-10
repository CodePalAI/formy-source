import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, defineEventHandler, toNodeListener } from 'h3'

let server: Server
let origin: string
let isSourceMapPath: (path: string) => boolean

beforeAll(async () => {
  let plugin: ((nitroApp: { h3App: ReturnType<typeof createApp> }) => void) | undefined
  vi.stubGlobal('defineNitroPlugin', (fn: typeof plugin) => {
    plugin = fn
    return fn
  })
  const module = await import('../../server/plugins/00.block-source-maps.js')
  isSourceMapPath = module.isSourceMapPath

  // Stands in for Nitro's static handler, which is already on the stack when
  // plugins run.
  const app = createApp()
  app.use(defineEventHandler(event => `served ${event.path}`))
  plugin!({ h3App: app })

  server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP listener')
  origin = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
  vi.unstubAllGlobals()
})

describe('source maps are never served', () => {
  it.each([
    '/_nuxt/D2g71tN6.js.map',
    '/_nuxt/entry.CSS.MAP',
    '/_nuxt/D2g71tN6.js.map.br',
    '/_nuxt/D2g71tN6.js.map.gz',
    '/_nuxt/D2g71tN6.js.map/',
    '/_nuxt/D2g71tN6.js%2Emap',
    '/_nuxt/D2g71tN6.js.map?v=1',
    '/widgets/embed.min.js.map',
  ])('answers %s with a plain 404 before the static handler', async (path) => {
    const response = await fetch(`${origin}${path}`)
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await response.text()).toBe('Not Found')
  })

  it.each([
    '/_nuxt/D2g71tN6.js',
    '/_nuxt/entry.css',
    '/sitemap.xml',
    '/forms/roadmap',
    '/',
  ])('leaves %s to the next handler', async (path) => {
    const response = await fetch(`${origin}${path}`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(`served ${path}`)
  })

  it('judges a malformed escape on its raw form', () => {
    expect(isSourceMapPath('/_nuxt/%E0%A4%A.js.map')).toBe(true)
    expect(isSourceMapPath('/_nuxt/%E0%A4%A.js')).toBe(false)
  })
})
