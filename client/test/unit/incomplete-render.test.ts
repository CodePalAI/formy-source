/*
  A page rendered on incomplete data is served, but never kept in the SWR
  cache (lib/seo/incomplete-render.js).

  On 19 November 2026 one production task served /templates with 8 template
  phone thumbnails instead of 131 for a whole cache window: its first render
  after boot ran before /_templates/thumbs had read the API, so only Formy's
  own templates had thumbnails, and Nitro's SWR cache kept that page.

  These tests run the installed Nitro response cache (the one an SWR route
  rule wraps the page renderer in), with only its storage and app stubbed.
*/
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, eventHandler, toNodeListener } from 'h3'
import {
  guardIncompleteRender,
  INCOMPLETE_RENDER_ETAG,
  markRenderIncomplete,
} from '~/lib/seo/incomplete-render.js'

const { store } = vi.hoisted(() => ({ store: new Map<string, string>() }))

// unstorage keeps values serialized, so a read never shares the object a
// write stored.
vi.mock('nitropack/runtime/internal/storage', () => ({
  useStorage: () => ({
    getItem: async (key: string) => (store.has(key) ? JSON.parse(store.get(key) as string) : null),
    setItem: async (key: string, value: unknown) => { store.set(key, JSON.stringify(value)) },
  }),
}))
vi.mock('nitropack/runtime/internal/app', () => ({
  useNitroApp: () => ({ captureError: () => {} }),
}))

const { cachedEventHandler } = await import('nitropack/runtime/internal/cache')

// The page renderer: what it renders, and whether the data it rendered was
// all there, as composables/useTemplateThumbs.js reports it.
const page = { renders: 0, rendered: 0, complete: true }
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function renderer() {
  return eventHandler(async (event) => {
    page.renders += 1
    const body = page.complete ? `complete #${page.renders}` : `partial #${page.renders}`
    if (!page.complete) markRenderIncomplete({ url: event.path, event }, 'test data incomplete')
    // A render takes a while, as a real one does.
    await sleep(5)
    event.node.res.setHeader('content-type', 'text/html;charset=utf-8')
    page.rendered += 1
    return body
  })
}

let server: Server
let origin = ''
let maxAge = 3600

beforeAll(async () => {
  const app = createApp()
  // server/plugins/incomplete-render.js, which hooks every request.
  app.use(eventHandler((event) => { guardIncompleteRender(event.node.res) }))
  // As an SWR route rule wraps the renderer (nitropack runtime/internal/app).
  const handlers = new Map<number, ReturnType<typeof cachedEventHandler>>()
  app.use(eventHandler((event) => {
    if (!handlers.has(maxAge)) {
      handlers.set(maxAge, cachedEventHandler(renderer(), { group: 'nitro/routes', swr: true, maxAge, staleMaxAge: 600 }))
    }
    return handlers.get(maxAge)!(event)
  }))
  server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())))

const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
beforeEach(() => {
  store.clear()
  page.renders = 0
  page.rendered = 0
  page.complete = true
})
afterEach(() => warn.mockClear())

const get = async (path = '/templates') => {
  const response = await fetch(`${origin}${path}`)
  return { response, body: await response.text() }
}

describe('a page rendered on incomplete data, behind an SWR route rule', () => {
  it('is served uncached, and the next complete render is the one the cache keeps', async () => {
    page.complete = false
    const first = await get()
    expect(first.response.status).toBe(200)
    expect(first.body).toBe('partial #1')
    expect(first.response.headers.get('cache-control')).toBe('no-store')
    expect(first.response.headers.get('x-formy-render')).toBe('incomplete')
    expect(first.response.headers.get('etag')).toBeNull()
    expect(first.response.headers.get('last-modified')).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('/templates: test data incomplete'))

    page.complete = true
    const second = await get()
    expect(second.body).toBe('complete #2')
    expect(second.response.headers.get('cache-control')).toContain('s-maxage=3600')
    expect(second.response.headers.get('x-formy-render')).toBeNull()
    expect(second.response.headers.get('etag')).toMatch(/^W\//)
    expect(second.response.headers.get('last-modified')).not.toBeNull()

    const third = await get()
    expect(third.body).toBe('complete #2')
    expect(page.renders).toBe(2)
  })

  it('is rendered again on every request while its data stays incomplete', async () => {
    page.complete = false
    expect((await get()).body).toBe('partial #1')
    expect((await get()).body).toBe('partial #2')
    expect(store.size).toBe(0)
  })

  it('never replaces a complete page the cache already holds', async () => {
    maxAge = 1
    try {
      const path = '/templates?stale'
      expect((await get(path)).body).toBe('complete #1')
      await sleep(1100)

      // Expired: SWR serves the kept page and renders again behind it.
      page.complete = false
      expect((await get(path)).body).toBe('complete #1')
      await vi.waitFor(() => expect(page.rendered).toBe(2))
      await sleep(20)

      // That render was incomplete, so the complete page is still the one kept.
      expect((await get(path)).body).toBe('complete #1')
    } finally {
      maxAge = 3600
    }
  })
})

describe('guardIncompleteRender', () => {
  const fakeResponse = () => {
    const headers: Record<string, unknown> = {}
    const res = {
      setHeader(name: string, value: unknown) {
        headers[name.toLowerCase()] = value
        return res
      },
      removeHeader(name: string) {
        delete headers[name.toLowerCase()]
      },
    }
    return { res, headers }
  }

  it('leaves every other response alone', () => {
    const { res, headers } = fakeResponse()
    guardIncompleteRender(res)
    res.setHeader('ETag', 'W/"abc"')
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600')
    expect(headers).toEqual({ 'etag': 'W/"abc"', 'cache-control': 's-maxage=3600, stale-while-revalidate=600' })
  })

  it('sends no-store and no Last-Modified whether Nitro sets them before or after the marker', () => {
    const values: Record<string, string> = {
      'etag': INCOMPLETE_RENDER_ETAG,
      'cache-control': 'public, max-age=3600, s-maxage=3600',
      'last-modified': 'Thu, 19 Nov 2026 06:35:25 GMT',
    }
    for (const order of [['last-modified', 'cache-control', 'etag'], ['etag', 'last-modified', 'cache-control']]) {
      const { res, headers } = fakeResponse()
      guardIncompleteRender(res)
      for (const name of order) res.setHeader(name, values[name])
      expect(headers).toEqual({ 'cache-control': 'no-store', 'x-formy-render': 'incomplete' })
    }
  })
})

describe('markRenderIncomplete', () => {
  it('changes nothing outside a server render', () => {
    expect(markRenderIncomplete(undefined, 'x')).toBe(false)
    expect(markRenderIncomplete({}, 'x')).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })
})
