import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_TEMPLATE_CARD_SLUGS,
  createTemplateCardCatalog,
  parseTemplateCardSlugs,
  templateCard,
} from '~/lib/templates/template-card-catalog.js'

/**
 * The related-template cards of /templates/<slug> render on the server from a
 * cached projection of the public catalog (server/routes/_templates/cards.get.js).
 */

const CATALOG = [
  {
    id: 1,
    slug: 'rental-agreement',
    name: 'הסכם שכירות',
    short_description: 'הסכם שכירות למילוי',
    image_url: 'https://cdn.example.test/rental.png',
    cover_image_url: 'https://cdn.example.test/rental-cover.png',
    publicly_listed: true,
    is_new: false,
    types: ['legal_forms'],
    industries: ['real_estate_forms'],
    related_templates: ['tenant-application'],
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-02T00:00:00Z',
  },
  {
    id: 2,
    slug: 'tenant-application',
    name: 'בקשת שוכר',
    short_description: null,
    image_url: null,
    cover_image_url: 'https://cdn.example.test/tenant-cover.png',
    is_new: true,
    types: [],
  },
  { id: 3, slug: 'unlisted-template', name: 'טיוטה', publicly_listed: false },
]

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('parseTemplateCardSlugs', () => {
  it('keeps distinct well-formed slugs in request order', () => {
    expect(parseTemplateCardSlugs('b-2, a1,b-2,,Bad,../etc,a1,%20,c')).toEqual(['b-2', 'a1', 'c'])
    expect(parseTemplateCardSlugs(['a', 'b,c'])).toEqual(['a', 'b', 'c'])
    expect(parseTemplateCardSlugs(undefined)).toEqual([])
    expect(parseTemplateCardSlugs(42)).toEqual([])
  })

  it('caps the list', () => {
    const many = Array.from({ length: 60 }, (_, index) => `slug-${index}`).join(',')
    expect(parseTemplateCardSlugs(many)).toHaveLength(MAX_TEMPLATE_CARD_SLUGS)
  })
})

describe('templateCard', () => {
  it('carries only what a card shows', () => {
    expect(templateCard(CATALOG[0])).toEqual({
      slug: 'rental-agreement',
      name: 'הסכם שכירות',
      short_description: 'הסכם שכירות למילוי',
      image_url: 'https://cdn.example.test/rental.png',
      is_new: false,
      types: ['legal_forms'],
      industries: ['real_estate_forms'],
    })
  })

  it('falls back to the cover image and drops empty fields', () => {
    expect(templateCard(CATALOG[1])).toEqual({
      slug: 'tenant-application',
      name: 'בקשת שוכר',
      image_url: 'https://cdn.example.test/tenant-cover.png',
      is_new: true,
      types: [],
    })
  })

  it('has no card for unlisted, retired or malformed entries', () => {
    expect(templateCard(CATALOG[2])).toBeNull()
    // Retired on 2026-11-05: its page answers 410 while the API still lists it.
    expect(templateCard({ slug: 'firearms-license-application-form-template', name: 'Firearm License', publicly_listed: true })).toBeNull()
    expect(templateCard({ name: 'no slug' })).toBeNull()
    expect(templateCard(null)).toBeNull()
  })
})

describe('createTemplateCardCatalog', () => {
  it('answers in the order asked, skipping unknown and unlisted slugs', async () => {
    const fetchCatalog = vi.fn(async () => CATALOG)
    const catalog = createTemplateCardCatalog({ fetchCatalog })

    const result = await catalog.cards(['tenant-application', 'missing', 'unlisted-template', 'rental-agreement'])
    expect(result.complete).toBe(true)
    expect(result.cards.map(card => card.slug)).toEqual(['tenant-application', 'rental-agreement'])
  })

  it('accepts a paginated response shape', async () => {
    const catalog = createTemplateCardCatalog({ fetchCatalog: async () => ({ data: CATALOG }) })
    expect((await catalog.cards(['rental-agreement'])).cards).toHaveLength(1)
  })

  it('fetches once while fresh and refreshes a stale copy in the background', async () => {
    let clock = 0
    const fetchCatalog = vi.fn(async () => CATALOG)
    const catalog = createTemplateCardCatalog({ fetchCatalog, ttlMs: 1000, now: () => clock })

    await catalog.cards(['rental-agreement'])
    await catalog.cards(['rental-agreement'])
    expect(fetchCatalog).toHaveBeenCalledTimes(1)

    clock = 5000
    const next = deferred()
    fetchCatalog.mockImplementationOnce(() => next.promise)
    const stale = await catalog.cards(['rental-agreement'])
    expect(stale.cards).toHaveLength(1)
    expect(fetchCatalog).toHaveBeenCalledTimes(2)

    next.resolve([{ slug: 'rental-agreement', name: 'הסכם שכירות מעודכן' }])
    await next.promise
    await Promise.resolve()
    const fresh = await catalog.cards(['rental-agreement'])
    expect(fresh.cards[0].name).toBe('הסכם שכירות מעודכן')
    expect(fetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('shares one request between concurrent first callers', async () => {
    const pending = deferred()
    const fetchCatalog = vi.fn(() => pending.promise)
    const catalog = createTemplateCardCatalog({ fetchCatalog })

    const first = catalog.cards(['rental-agreement'])
    const second = catalog.cards(['tenant-application'])
    pending.resolve(CATALOG)

    expect((await first).cards).toHaveLength(1)
    expect((await second).cards).toHaveLength(1)
    expect(fetchCatalog).toHaveBeenCalledTimes(1)
  })

  it('reports an unavailable catalog and backs off before asking again', async () => {
    let clock = 0
    const onError = vi.fn()
    const fetchCatalog = vi.fn(async () => {
      throw new Error('API down')
    })
    const catalog = createTemplateCardCatalog({ fetchCatalog, retryMs: 30_000, now: () => clock, onError })

    expect(await catalog.cards(['rental-agreement'])).toEqual({ cards: [], complete: false })
    expect(await catalog.cards(['rental-agreement'])).toEqual({ cards: [], complete: false })
    expect(fetchCatalog).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)

    clock = 31_000
    fetchCatalog.mockImplementationOnce(async () => CATALOG)
    expect((await catalog.cards(['rental-agreement'])).complete).toBe(true)
    expect(fetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('keeps serving the last good copy when a refresh fails', async () => {
    let clock = 0
    const fetchCatalog = vi.fn(async () => CATALOG)
    const catalog = createTemplateCardCatalog({ fetchCatalog, ttlMs: 1000, now: () => clock, onError: () => {} })
    await catalog.cards(['rental-agreement'])

    clock = 5000
    fetchCatalog.mockImplementationOnce(async () => {
      throw new Error('API down')
    })
    await catalog.cards(['rental-agreement'])
    await Promise.resolve()
    await Promise.resolve()
    const result = await catalog.cards(['rental-agreement'])
    expect(result).toMatchObject({ complete: true, cards: [{ slug: 'rental-agreement' }] })
  })

  it('does not hold the first request longer than the wait budget', async () => {
    vi.useFakeTimers()
    try {
      const pending = deferred()
      const catalog = createTemplateCardCatalog({ fetchCatalog: () => pending.promise, waitMs: 2000 })

      const first = catalog.cards(['rental-agreement'])
      await vi.advanceTimersByTimeAsync(2000)
      expect(await first).toEqual({ cards: [], complete: false })

      pending.resolve(CATALOG)
      await vi.advanceTimersByTimeAsync(0)
      expect((await catalog.cards(['rental-agreement'])).complete).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects a response that is not a catalog', async () => {
    const onError = vi.fn()
    const catalog = createTemplateCardCatalog({ fetchCatalog: async () => ({ message: 'nope' }), onError })
    expect(await catalog.cards(['rental-agreement'])).toEqual({ cards: [], complete: false })
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invalid template catalog response' }))
  })
})

describe('/_templates/cards route', () => {
  let handler
  let fetchCatalog
  let runtimeConfig

  async function call (path) {
    const req = new IncomingMessage(new Socket())
    req.method = 'GET'
    req.url = path
    req.headers = { host: 'formy.co.il' }
    const res = new ServerResponse(req)
    const body = await handler(createEvent(req, res))
    return { body, header: name => res.getHeader(name) }
  }

  beforeEach(async () => {
    runtimeConfig = {
      privateApiBase: 'http://api.internal/api/',
      apiSecret: 'secret',
      public: { apiBase: '/api', appUrl: 'https://formy.co.il' },
    }
    fetchCatalog = vi.fn(async () => CATALOG)
    vi.stubGlobal('defineEventHandler', fn => fn)
    vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
    vi.stubGlobal('$fetch', (...args) => fetchCatalog(...args))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.resetModules()
    handler = (await import('../../server/routes/_templates/cards.get.js')).default
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('serves the requested cards from the public catalog, unindexed and briefly cacheable', async () => {
    const { body, header } = await call('/_templates/cards?slugs=tenant-application,rental-agreement')

    expect(body).toEqual({
      complete: true,
      cards: [templateCard(CATALOG[1]), templateCard(CATALOG[0])],
    })
    expect(header('x-robots-tag')).toBe('noindex, nofollow')
    expect(header('cache-control')).toBe('public, max-age=300')
    expect(fetchCatalog).toHaveBeenCalledTimes(1)
    expect(fetchCatalog).toHaveBeenCalledWith('http://api.internal/api/templates', expect.objectContaining({
      query: { summary: true, public_only: true },
      headers: { accept: 'application/json', 'x-api-secret': 'secret' },
    }))
  })

  it('reads the catalog once for many pages', async () => {
    await call('/_templates/cards?slugs=rental-agreement')
    await call('/_templates/cards?slugs=tenant-application')
    expect(fetchCatalog).toHaveBeenCalledTimes(1)
  })

  it('falls back to the public API base', async () => {
    runtimeConfig = { public: { apiBase: '/api', appUrl: 'https://formy.co.il' } }
    await call('/_templates/cards?slugs=rental-agreement')
    expect(fetchCatalog).toHaveBeenCalledWith('https://formy.co.il/api/templates', expect.objectContaining({
      headers: { accept: 'application/json' },
    }))
  })

  it('answers an empty request without touching the API', async () => {
    const { body } = await call('/_templates/cards?slugs=../../etc')
    expect(body).toEqual({ cards: [], complete: true })
    expect(fetchCatalog).not.toHaveBeenCalled()
  })

  it('marks an answer from an unavailable catalog uncacheable', async () => {
    fetchCatalog.mockRejectedValueOnce(new Error('API down'))
    const { body, header } = await call('/_templates/cards?slugs=rental-agreement')
    expect(body).toEqual({ cards: [], complete: false })
    expect(header('cache-control')).toBe('no-store')
  })
})
