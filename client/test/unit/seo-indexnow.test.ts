import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BASELINE_MIN_SHARE,
  DEFAULT_MIN_URL_CAP,
  INDEXNOW_ENDPOINT,
  REMOVED_STILL_INDEXABLE,
  REMOVED_URL_RECHECK_PARAM,
  assessAnnouncedPage,
  assessRemovedPage,
  buildIndexNowPayload,
  defaultUrlCap,
  describeIndexNowResponse,
  diffSitemapEntries,
  entriesModifiedSince,
  filterSubmittableUrls,
  indexNowKeyPath,
  isSitemapIndex,
  normalizeBingSiteVerification,
  normalizeIndexNowKey,
  parseSitemapEntries,
  parseSitemapIndex,
  removedUrlRecheckUrl,
  selectChangedUrls,
  shouldServeIndexNowKey,
  sitemapReportsFailedSource,
} from '../../lib/seo/indexnow.js'
import {
  DEFAULTS,
  EXIT,
  TransientError,
  UsageError,
  formatMarkdown,
  loadSitemapEntries,
  parseArgs,
  resolveKey,
  run,
  verifyRemovedPages,
} from '../../scripts/seo/indexnow-submit.mjs'

/**
 * IndexNow announces changed sitemap URLs to Bing (which grounds ChatGPT search
 * and Copilot) at deploy time. These tests pin the three things that would make
 * it harmful rather than useless: announcing URLs that did not change, announcing
 * URLs that are not canonical indexable pages, and serving the key on a host
 * Formy does not own. See docs/seo-indexability.md, "Bing and IndexNow".
 */

const ORIGIN = 'https://formy.co.il'
// Letters and dashes only: a random-looking hex key here trips gitleaks'
// generic-api-key rule in the public source archive scan and blocks deploys.
const KEY = 'formy-indexnow-test-key'

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')

type Entry = [loc: string, lastmod?: string]

function sitemapXml(entries: Entry[], { failedSource = false } = {}) {
  const urls = entries.map(([loc, lastmod]) => [
    '<url>',
    `<loc>${loc}</loc>`,
    lastmod ? `<lastmod>${lastmod}</lastmod>` : '',
    `<xhtml:link rel="alternate" hreflang="he-IL" href="${loc}" />`,
    `<image:image><image:loc>${ORIGIN}/img/og.png</image:loc></image:image>`,
    '</url>',
  ].join('')).join('\n')
  const stylesheet = failedSource
    ? '/__sitemap__/style.xsl?errors=true&amp;error_messages=fetch+failed&amp;error_urls=%2F__sitemap__%2Fapi-urls'
    : '/__sitemap__/style.xsl'
  return `<?xml version="1.0" encoding="UTF-8"?><?xml-stylesheet type="text/xsl" href="${stylesheet}"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls}
</urlset>`
}

function pageHtml(url: string, { robots = '', canonical = url as string | null } = {}) {
  return `<!doctype html><html lang="he-IL" dir="rtl"><head><title>x</title>${canonical ? `<link rel="canonical" href="${canonical}">` : ''}${robots ? `<meta name="robots" content="${robots}">` : ''}</head><body><h1>x</h1></body></html>`
}

describe('IndexNow key and verification tokens', () => {
  it('accepts only the protocol key alphabet, 8 to 128 characters', () => {
    expect(normalizeIndexNowKey(`  ${KEY}\n`)).toBe(KEY)
    expect(normalizeIndexNowKey('formy-key-1')).toBe('formy-key-1')
    expect(normalizeIndexNowKey('a'.repeat(128))).toBe('a'.repeat(128))
    for (const invalid of [undefined, null, '', 'short7c', 'a'.repeat(129), `${KEY}.txt`, 'has space key', 'quote"key12', 'line\nbreak12', '../../etc/passwd']) {
      expect(normalizeIndexNowKey(invalid), String(invalid)).toBe('')
    }
    expect(indexNowKeyPath(KEY)).toBe(`/${KEY}.txt`)
  })

  it('accepts a Bing msvalidate.01 token, or the whole tag Bing shows, and nothing that could break out of the attribute', () => {
    expect(normalizeBingSiteVerification(' 1A2B3C4D5E6F708192A3B4C5D6E7F809 ')).toBe('1A2B3C4D5E6F708192A3B4C5D6E7F809')
    expect(normalizeBingSiteVerification('<meta name="msvalidate.01" content="1A2B3C4D5E6F708192A3B4C5D6E7F809" />')).toBe('1A2B3C4D5E6F708192A3B4C5D6E7F809')
    for (const invalid of [null, '', 'x', '"><script>alert(1)</script>', 'token with space', '<meta name="msvalidate.01" content="bad token">']) {
      expect(normalizeBingSiteVerification(invalid)).toBe('')
    }
  })

  it('serves the key only on the deployment host, never on a customer domain', () => {
    expect(shouldServeIndexNowKey({ host: 'formy.co.il', appUrl: ORIGIN })).toBe(true)
    expect(shouldServeIndexNowKey({ host: 'formy.co.il, 10.0.0.1', appUrl: ORIGIN })).toBe(true)
    expect(shouldServeIndexNowKey({ host: 'localhost:3000', appUrl: 'http://localhost:3000' })).toBe(true)
    expect(shouldServeIndexNowKey({ host: 'formy.co.il', appUrl: ORIGIN, customDomain: true })).toBe(false)
    expect(shouldServeIndexNowKey({ host: 'forms.customer.co.il', appUrl: ORIGIN })).toBe(false)
    expect(shouldServeIndexNowKey({ host: 'preview.formy.co.il', appUrl: ORIGIN })).toBe(false)
    expect(shouldServeIndexNowKey({ host: '', appUrl: ORIGIN })).toBe(false)
    expect(shouldServeIndexNowKey({ host: 'formy.co.il', appUrl: '' })).toBe(false)
  })
})

describe('sitemap parsing and diffing', () => {
  it('reads <loc> and <lastmod> per <url>, ignoring image and alternate-language children', () => {
    const entries = parseSitemapEntries(sitemapXml([
      [`${ORIGIN}/`, '2026-10-06T03:59:40Z'],
      [`${ORIGIN}/templates?a=1&amp;b=2`, '2026-10-08T09:51:34+03:00'],
      [`${ORIGIN}/pricing`],
    ]))
    expect(entries).toEqual([
      { loc: `${ORIGIN}/`, lastmod: '2026-10-06T03:59:40.000Z' },
      { loc: `${ORIGIN}/templates?a=1&b=2`, lastmod: '2026-10-08T06:51:34.000Z' },
      { loc: `${ORIGIN}/pricing`, lastmod: null },
    ])
    expect(parseSitemapEntries('')).toEqual([])
    expect(parseSitemapEntries('<urlset><url><lastmod>2026-01-01</lastmod></url></urlset>')).toEqual([])
  })

  it('notices when @nuxtjs/sitemap rendered without one of its sources', () => {
    expect(sitemapReportsFailedSource(sitemapXml([[`${ORIGIN}/`]], { failedSource: true }))).toBe(true)
    expect(sitemapReportsFailedSource(sitemapXml([[`${ORIGIN}/`]]))).toBe(false)
    expect(sitemapReportsFailedSource('<?xml version="1.0"?><urlset><url><loc>https://formy.co.il/?errors=true</loc></url></urlset>')).toBe(false)
  })

  it('caps a run at a quarter of the sitemap, never below 50 URLs', () => {
    expect(defaultUrlCap(539)).toBe(135)
    expect(defaultUrlCap(100)).toBe(DEFAULT_MIN_URL_CAP)
    expect(defaultUrlCap(0)).toBe(DEFAULT_MIN_URL_CAP)
  })

  it('recognises a sitemap index and lists its children', () => {
    const index = `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${ORIGIN}/__sitemap__/a.xml</loc></sitemap><sitemap><loc>${ORIGIN}/__sitemap__/b.xml</loc><lastmod>2026-10-01</lastmod></sitemap></sitemapindex>`
    expect(isSitemapIndex(index)).toBe(true)
    expect(isSitemapIndex(sitemapXml([[`${ORIGIN}/`]]))).toBe(false)
    expect(parseSitemapIndex(index)).toEqual([`${ORIGIN}/__sitemap__/a.xml`, `${ORIGIN}/__sitemap__/b.xml`])
  })

  it('reports added, re-dated (in either direction) and removed URLs', () => {
    const before = [
      { loc: `${ORIGIN}/`, lastmod: '2026-10-01T00:00:00.000Z' },
      { loc: `${ORIGIN}/pricing`, lastmod: '2026-10-01T00:00:00.000Z' },
      { loc: `${ORIGIN}/blog/reverted`, lastmod: '2026-10-05T00:00:00.000Z' },
      { loc: `${ORIGIN}/templates/retired`, lastmod: '2026-09-01T00:00:00.000Z' },
      { loc: `${ORIGIN}/features/dated-now`, lastmod: null },
    ]
    const after = [
      { loc: `${ORIGIN}/`, lastmod: '2026-10-01T00:00:00.000Z' },
      { loc: `${ORIGIN}/pricing`, lastmod: '2026-10-09T00:00:00.000Z' },
      { loc: `${ORIGIN}/blog/reverted`, lastmod: '2026-10-02T00:00:00.000Z' },
      { loc: `${ORIGIN}/features/dated-now`, lastmod: '2026-10-09T00:00:00.000Z' },
      { loc: `${ORIGIN}/templates/new`, lastmod: '2026-10-09T00:00:00.000Z' },
    ]
    expect(diffSitemapEntries(before, after)).toEqual({
      added: [`${ORIGIN}/templates/new`],
      updated: [`${ORIGIN}/blog/reverted`, `${ORIGIN}/features/dated-now`, `${ORIGIN}/pricing`],
      removed: [`${ORIGIN}/templates/retired`],
      unchanged: 1,
    })
    expect(diffSitemapEntries(after, after)).toEqual({ added: [], updated: [], removed: [], unchanged: 5 })
  })

  it('selects URLs re-dated at or after a date', () => {
    const entries = [
      { loc: `${ORIGIN}/a`, lastmod: '2026-10-07T00:00:00.000Z' },
      { loc: `${ORIGIN}/b`, lastmod: '2026-10-06T23:59:59.000Z' },
      { loc: `${ORIGIN}/c`, lastmod: null },
    ]
    expect(entriesModifiedSince(entries, '2026-10-07')).toEqual([`${ORIGIN}/a`])
    expect(() => entriesModifiedSince(entries, 'last week')).toThrow(TypeError)
  })

  it('announces only canonical URLs on the deployment origin', () => {
    expect(filterSubmittableUrls([
      `${ORIGIN}/pricing`,
      `${ORIGIN}/pricing`,
      `${ORIGIN}/`,
      'http://formy.co.il/pricing',
      'https://www.formy.co.il/pricing',
      'https://customer.example/forms/x',
      `${ORIGIN}/pricing?utm_source=x`,
      `${ORIGIN}/pricing#plans`,
      '/relative',
    ], ORIGIN)).toEqual({
      urls: [`${ORIGIN}/`, `${ORIGIN}/pricing`],
      rejected: [
        { url: 'http://formy.co.il/pricing', reason: `not on ${ORIGIN}` },
        { url: 'https://www.formy.co.il/pricing', reason: `not on ${ORIGIN}` },
        { url: 'https://customer.example/forms/x', reason: `not on ${ORIGIN}` },
        { url: `${ORIGIN}/pricing?utm_source=x`, reason: 'carries a query string or fragment' },
        { url: `${ORIGIN}/pricing#plans`, reason: 'carries a query string or fragment' },
        { url: '/relative', reason: 'not an absolute URL' },
      ],
    })
  })

  it('does not trust a baseline that lost most of its URLs to say what was added', () => {
    const after = Array.from({ length: 10 }, (_, i) => ({ loc: `${ORIGIN}/templates/t${i}`, lastmod: '2026-10-09T00:00:00.000Z' }))
    const partial = after.slice(0, 4).map((entry, i) => ({ ...entry, lastmod: i === 0 ? '2026-10-01T00:00:00.000Z' : entry.lastmod }))
    expect(partial.length).toBeLessThan(after.length * BASELINE_MIN_SHARE)

    const selected = selectChangedUrls({ before: partial, after, origin: ORIGIN })
    expect(selected.diff.added).toHaveLength(6)
    expect(selected.urls).toEqual([`${ORIGIN}/templates/t0`])
    expect(selected.warnings[0]).toContain('not trusted')

    const healthy = selectChangedUrls({ before: after.slice(0, 9), after, origin: ORIGIN })
    expect(healthy.urls).toEqual([`${ORIGIN}/templates/t9`])
    expect(healthy.warnings).toEqual([])
  })
})

describe('IndexNow protocol', () => {
  it('builds the JSON body the protocol documents, with the key file at the root', () => {
    expect(buildIndexNowPayload({ origin: `${ORIGIN}/ignored/path`, key: KEY, urlList: [`${ORIGIN}/pricing`] })).toEqual({
      host: 'formy.co.il',
      key: KEY,
      keyLocation: `${ORIGIN}/${KEY}.txt`,
      urlList: [`${ORIGIN}/pricing`],
    })
    expect(INDEXNOW_ENDPOINT).toBe('https://api.indexnow.org/indexnow')
  })

  it.each([
    [200, 'accepted'],
    [202, 'accepted'],
    [400, 'rejected'],
    [403, 'rejected'],
    [422, 'rejected'],
    [404, 'rejected'],
    [429, 'deferred'],
    [503, 'deferred'],
    [0, 'deferred'],
  ])('classifies HTTP %s as %s', (status, outcome) => {
    expect(describeIndexNowResponse(status).outcome).toBe(outcome)
  })

  it('re-checks that a page is a canonical, indexable 200 before announcing it', () => {
    const url = `${ORIGIN}/features/digital-signature`
    expect(assessAnnouncedPage({ url, status: 200, html: pageHtml(url) })).toBeNull()
    expect(assessAnnouncedPage({ url, status: 200, html: pageHtml(url, { canonical: null }) })).toBeNull()
    expect(assessAnnouncedPage({ url, status: 200, html: pageHtml(url, { canonical: '/features/digital-signature' }) })).toBeNull()
    expect(assessAnnouncedPage({ url, status: 301 })).toBe('HTTP 301')
    expect(assessAnnouncedPage({ url, status: 404 })).toBe('HTTP 404')
    expect(assessAnnouncedPage({ url, status: 200, robotsHeader: 'noindex, nofollow', html: pageHtml(url) })).toContain('X-Robots-Tag')
    expect(assessAnnouncedPage({ url, status: 200, html: pageHtml(url, { robots: 'noindex, follow' }) })).toContain('meta robots')
    expect(assessAnnouncedPage({ url, status: 200, html: pageHtml(url, { robots: 'none' }) })).toContain('meta robots')
    expect(assessAnnouncedPage({ url, status: 200, html: `<head><meta content="noindex" name="bingbot"><link href="${url}" rel="canonical"></head>` })).toContain('meta bingbot')
    expect(assessAnnouncedPage({ url, status: 200, html: pageHtml(url, { canonical: `${ORIGIN}/solutions/digital-signature` }) }))
      .toBe(`canonical points to ${ORIGIN}/solutions/digital-signature`)
    expect(assessAnnouncedPage({ url, status: 200, html: `${pageHtml(url)}<body><meta name="robots" content="noindex"></body>` })).toBeNull()
  })

  // Ticket 03, amended 2026-11-18 (docs/seo/decision-log/2026-11-18-indexnow-removed-urls.md):
  // a URL that left the sitemap is announced once the live site shows it out of the index.
  it('announces a removed URL only once it is gone, redirected on its own host, or noindex', () => {
    const url = `${ORIGIN}/compare/typeform`
    expect(assessRemovedPage({ url, status: 404 })).toEqual({ announce: true, reason: 'HTTP 404' })
    expect(assessRemovedPage({ url, status: 410 })).toEqual({ announce: true, reason: 'HTTP 410' })
    expect(assessRemovedPage({ url, status: 301, location: '/compare' })).toEqual({ announce: true, reason: 'HTTP 301 to /compare' })
    expect(assessRemovedPage({ url, status: 308, location: `${ORIGIN}/compare?${REMOVED_URL_RECHECK_PARAM}=1` })).toEqual({ announce: true, reason: 'HTTP 308 to /compare' })
    expect(assessRemovedPage({ url, status: 301, location: 'https://example.com/compare' }).announce).toBe(false)
    expect(assessRemovedPage({ url, status: 301 }).announce).toBe(false)
    expect(assessRemovedPage({ url, status: 301, location: `/compare/typeform?${REMOVED_URL_RECHECK_PARAM}=1` }))
      .toEqual({ announce: false, reason: 'HTTP 301 to the same path' })
    expect(assessRemovedPage({ url, status: 302, location: '/compare' }).announce).toBe(false)
    expect(assessRemovedPage({ url, status: 307, location: '/compare' }).announce).toBe(false)
    expect(assessRemovedPage({ url, status: 200, robotsHeader: 'noindex, follow', html: pageHtml(url) }))
      .toEqual({ announce: true, reason: 'X-Robots-Tag: noindex, follow' })
    expect(assessRemovedPage({ url, status: 200, html: pageHtml(url, { robots: 'noindex, follow' }) }))
      .toEqual({ announce: true, reason: 'meta robots: noindex, follow' })
    expect(assessRemovedPage({ url, status: 200, html: pageHtml(url) })).toEqual({ announce: false, reason: REMOVED_STILL_INDEXABLE })
    expect(REMOVED_STILL_INDEXABLE).toBe('removed, still indexable, not announced')
    expect(assessRemovedPage({ url, status: 503 })).toEqual({ announce: false, reason: 'HTTP 503' })
    expect(assessRemovedPage({ url, status: 0 })).toEqual({ announce: false, reason: 'no answer' })
  })

  it('re-checks a removed URL past every page cache, with a query string of its own', () => {
    expect(REMOVED_URL_RECHECK_PARAM).toBe('indexnow-recheck')
    expect(removedUrlRecheckUrl(`${ORIGIN}/compare/typeform`, '1763467200000-1'))
      .toBe(`${ORIGIN}/compare/typeform?indexnow-recheck=1763467200000-1`)
    expect(removedUrlRecheckUrl(`${ORIGIN}/compare/typeform`, 'b')).not.toBe(removedUrlRecheckUrl(`${ORIGIN}/compare/typeform`, 'a'))
  })
})

describe('key file middleware', () => {
  let handler
  let config

  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', defineEventHandler)
    handler = (await import('../../server/middleware/indexnow-key.js')).default
  })

  beforeEach(() => {
    config = { indexnowKey: KEY, public: { appUrl: ORIGIN } }
    vi.stubGlobal('useRuntimeConfig', () => config)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('defineEventHandler', defineEventHandler)
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  function request(path: string, { host = 'formy.co.il', method = 'GET', headers = {} } = {}) {
    const app = createApp()
    app.use(handler).use(defineEventHandler(() => 'unmodified'))
    return toWebHandler(app)(new Request(`https://${host}${path}`, { method, headers: { host, ...headers } }))
  }

  it.each(['GET', 'HEAD'])('serves the configured key as plain text for %s', async (method) => {
    const response = await request(`/${KEY}.txt`, { method })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    if (method === 'GET') expect(await response.text()).toBe(KEY)
  })

  it('passes every other request through untouched', async () => {
    for (const path of [`/${KEY.slice(1)}.txt`, `/${KEY}`, '/llms.txt', '/robots.txt', '/pricing']) {
      expect(await (await request(path)).text(), path).toBe('unmodified')
    }
    expect(await (await request(`/${KEY}.txt`, { method: 'POST' })).text()).toBe('unmodified')
  })

  it('serves nothing without a valid configured key', async () => {
    for (const indexnowKey of ['', undefined, 'short', `${KEY}"`]) {
      config = { indexnowKey, public: { appUrl: ORIGIN } }
      expect(await (await request(`/${KEY}.txt`)).text()).toBe('unmodified')
    }
  })

  it('never serves the key on a customer domain or another host', async () => {
    const custom = await request(`/${KEY}.txt`, { headers: { 'user-custom-domain': 'forms.customer.co.il' } })
    expect(await custom.text()).toBe('unmodified')
    expect(custom.headers.get('vary')).toContain('User-Custom-Domain')
    expect(await (await request(`/${KEY}.txt`, { host: 'forms.customer.co.il' })).text()).toBe('unmodified')
    expect(await (await request(`/${KEY}.txt`, { host: 'preview.formy.co.il' })).text()).toBe('unmodified')
  })
})

describe('indexnow-submit', () => {
  let dir: string
  const quiet = () => {}

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'indexnow-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function site(routes: Record<string, (init?: RequestInit) => Response>) {
    const calls: Array<{ url: string, init?: RequestInit }> = []
    const fetchImpl = async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      const route = routes[url]
      return route ? route(init) : new Response('not found', { status: 404 })
    }
    return { fetchImpl, calls, posts: () => calls.filter((call) => call.init?.method === 'POST') }
  }

  const ok = (body: string, headers: Record<string, string> = {}) => () => new Response(body, { status: 200, headers })
  const pages = (...urls: string[]) => Object.fromEntries(urls.map((url) => [url, ok(pageHtml(url), { 'content-type': 'text/html' })]))

  const before: Entry[] = [
    [`${ORIGIN}/`, '2026-10-01T00:00:00Z'],
    [`${ORIGIN}/pricing`, '2026-10-01T00:00:00Z'],
    [`${ORIGIN}/features/digital-signature`, '2026-10-01T00:00:00Z'],
    [`${ORIGIN}/templates/retired`, '2026-09-01T00:00:00Z'],
  ]
  const after: Entry[] = [
    [`${ORIGIN}/`, '2026-10-01T00:00:00Z'],
    [`${ORIGIN}/pricing`, '2026-10-09T08:00:00Z'],
    [`${ORIGIN}/features/digital-signature`, '2026-10-09T08:00:00Z'],
    [`${ORIGIN}/templates/new`, '2026-10-09T08:00:00Z'],
  ]
  const changed = [`${ORIGIN}/features/digital-signature`, `${ORIGIN}/pricing`, `${ORIGIN}/templates/new`]

  function baselineFile() {
    const file = join(dir, 'before.xml')
    writeFileSync(file, sitemapXml(before))
    return file
  }

  const args = (...extra: string[]) => ['--key-file', join(dir, 'missing.key'), ...extra]

  it('parses repeatable --url and --removed-url, and boolean flags', () => {
    expect(parseArgs(['--url', 'a', '--submit', '--url', 'b', '--max-urls', '5', '--json', '--removed-url', 'c'])).toEqual({
      url: ['a', 'b'], 'removed-url': ['c'], submit: true, 'max-urls': '5', json: true,
    })
  })

  it('captures a baseline snapshot and refuses an empty one', async () => {
    const { fetchImpl } = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)) })
    const file = join(dir, 'snapshot.json')
    expect(await run(args('--snapshot', file), { fetchImpl, env: {}, log: quiet, now: () => new Date('2026-10-10T09:00:00Z') })).toBe(EXIT.ok)
    const snapshot = JSON.parse(readFileSync(file, 'utf8'))
    expect(snapshot).toMatchObject({ capturedAt: '2026-10-10T09:00:00.000Z', source: `${ORIGIN}/sitemap.xml` })
    expect(snapshot.entries).toHaveLength(4)
    expect((await loadSitemapEntries(file)).entries).toEqual(snapshot.entries)

    const empty = site({ [`${ORIGIN}/sitemap.xml`]: ok('<urlset></urlset>') })
    await expect(run(args('--snapshot', join(dir, 'empty.json')), { fetchImpl: empty.fetchImpl, env: {}, log: quiet })).rejects.toThrow(TransientError)
    expect(existsSync(join(dir, 'empty.json'))).toBe(false)
  })

  it('lists exactly the added and re-dated URLs in a dry run and sends nothing', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)), ...pages(...changed) })
    const log = join(dir, 'runs.jsonl')
    expect(await run(args('--before', baselineFile(), '--log', log), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).toBe(EXIT.ok)
    expect(live.posts()).toEqual([])

    const record = JSON.parse(readFileSync(log, 'utf8').trim())
    // The removed template answers 404, so it is announced after the changed pages.
    expect(record).toMatchObject({
      mode: 'dry-run',
      note: 'no IndexNow key configured',
      announced: [...changed, `${ORIGIN}/templates/retired`],
      removal: { announced: [{ url: `${ORIGIN}/templates/retired`, reason: 'HTTP 404' }], kept: [] },
      selection: { method: 'diff', added: 1, updated: 2, removed: 1, removedUrls: [`${ORIGIN}/templates/retired`], sitemapUrls: 4, baselineUrls: 4 },
    })
  })

  it('announces the changed pages once, with the key file at the root, and logs without the key', async () => {
    const live = site({
      [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
      [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
      [INDEXNOW_ENDPOINT]: () => new Response('', { status: 202 }),
      ...pages(...changed),
    })
    const log = join(dir, 'runs.jsonl')
    const code = await run(args('--before', baselineFile(), '--submit', '--log', log), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet })
    expect(code).toBe(EXIT.ok)

    const [post] = live.posts()
    expect(live.posts()).toHaveLength(1)
    expect(post.url).toBe(INDEXNOW_ENDPOINT)
    const urlList = [...changed, `${ORIGIN}/templates/retired`]
    expect(JSON.parse(String(post.init?.body))).toEqual({ host: 'formy.co.il', key: KEY, keyLocation: `${ORIGIN}/${KEY}.txt`, urlList })

    const logged = readFileSync(log, 'utf8')
    expect(logged).not.toContain(KEY)
    expect(JSON.parse(logged)).toMatchObject({ mode: 'submit', announced: urlList, response: { status: 202, outcome: 'accepted' } })
  })

  it('skips pages that redirect, are noindexed or name another canonical', async () => {
    const live = site({
      [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
      [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
      [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }),
      [`${ORIGIN}/pricing`]: () => new Response('', { status: 301, headers: { location: '/pricing/' } }),
      [`${ORIGIN}/templates/new`]: ok(pageHtml(`${ORIGIN}/templates/new`, { robots: 'noindex' })),
      [`${ORIGIN}/features/digital-signature`]: ok(pageHtml(`${ORIGIN}/features/digital-signature`)),
    })
    const log = join(dir, 'runs.jsonl')
    expect(await run(args('--before', baselineFile(), '--submit', '--log', log), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet })).toBe(EXIT.ok)
    expect(JSON.parse(String(live.posts()[0].init?.body)).urlList).toEqual([`${ORIGIN}/features/digital-signature`, `${ORIGIN}/templates/retired`])
    expect(JSON.parse(readFileSync(log, 'utf8')).rejected).toEqual([
      { url: `${ORIGIN}/pricing`, reason: 'HTTP 301' },
      { url: `${ORIGIN}/templates/new`, reason: 'meta robots: noindex' },
    ])
  })

  it('sends nothing when no page changed', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(before)), [`${ORIGIN}/${KEY}.txt`]: ok(KEY) })
    expect(await run(args('--before', baselineFile(), '--submit'), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet })).toBe(EXIT.ok)
    expect(live.posts()).toEqual([])
  })

  it('refuses to submit when production does not serve the key, but only warns in a dry run', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)), [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }), ...pages(...changed) })
    await expect(run(args('--before', baselineFile(), '--submit'), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet })).rejects.toThrow(UsageError)
    expect(live.posts()).toEqual([])

    const log = join(dir, 'runs.jsonl')
    expect(await run(args('--before', baselineFile(), '--log', log), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet })).toBe(EXIT.ok)
    expect(JSON.parse(readFileSync(log, 'utf8')).warnings[0]).toContain('does not serve this key')
  })

  it('needs a key to submit and rejects a malformed one', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)), ...pages(...changed) })
    await expect(run(args('--before', baselineFile(), '--submit'), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).rejects.toThrow(/needs the IndexNow key/)
    expect(() => resolveKey({ env: { INDEXNOW_KEY: 'bad key' }, keyFile: '' })).toThrow(UsageError)
    const keyFile = join(dir, 'indexnow.key')
    writeFileSync(keyFile, `${KEY}\n`)
    expect(resolveKey({ env: {}, keyFile })).toEqual({ key: KEY, source: keyFile })
    expect(resolveKey({ env: { INDEXNOW_KEY: KEY }, keyFile })).toEqual({ key: KEY, source: 'INDEXNOW_KEY' })
  })

  it.each([
    [403, EXIT.error, 1],
    [422, EXIT.error, 1],
    [429, EXIT.transient, 1],
    [503, EXIT.transient, 2],
  ])('maps an IndexNow HTTP %s to exit %s after %s POST(s)', async (status, exit, attempts) => {
    const live = site({
      [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
      [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
      [INDEXNOW_ENDPOINT]: () => new Response('', { status }),
      ...pages(...changed),
    })
    const sleep = vi.fn(async () => {})
    expect(await run(args('--before', baselineFile(), '--submit'), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet, sleep })).toBe(exit)
    expect(live.posts()).toHaveLength(attempts)
  })

  it('refuses a selection larger than --max-urls instead of truncating it', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)) })
    await expect(run(args('--before', baselineFile(), '--max-urls', '2'), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).rejects.toThrow(/more than the cap of 2/)
  })

  it('refuses to announce most of the sitemap at once unless asked to', async () => {
    const urls = Array.from({ length: 80 }, (_, i) => `${ORIGIN}/templates/t${i}`)
    const baseline = join(dir, 'sweep-before.xml')
    writeFileSync(baseline, sitemapXml(urls.map((loc) => [loc, '2026-09-01T00:00:00Z'])))
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(urls.map((loc) => [loc, '2026-10-10T07:00:00Z']))), ...pages(...urls) })
    await expect(run(args('--before', baseline), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).rejects.toThrow(/80 URLs selected \(80 added or re-dated, 0 removed\), more than the cap of 50/)
    expect(await run(args('--before', baseline, '--max-urls', '100'), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).toBe(EXIT.ok)
  })

  it.each([
    ['the live sitemap', { after: true, before: false }],
    ['the baseline', { after: false, before: true }],
  ])('announces nothing when %s rendered without one of its sources', async (_, failed) => {
    const baseline = join(dir, 'before.xml')
    writeFileSync(baseline, sitemapXml(before, { failedSource: failed.before }))
    const live = site({
      [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after, { failedSource: failed.after })),
      [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
      [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }),
      ...pages(...changed),
    })
    const log = join(dir, 'runs.jsonl')
    expect(await run(args('--before', baseline, '--submit', '--log', log), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet })).toBe(EXIT.transient)
    expect(live.posts()).toEqual([])
    const record = JSON.parse(readFileSync(log, 'utf8'))
    expect(record.announced).toEqual([])
    expect(record.warnings[0]).toContain('reports a failed source')
  })

  it('saves no baseline from a sitemap that rendered without one of its sources', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after, { failedSource: true })) })
    const file = join(dir, 'snapshot.json')
    await expect(run(args('--snapshot', file), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).rejects.toThrow(TransientError)
    expect(existsSync(file)).toBe(false)
  })

  it('announces requested URLs only when the sitemap lists them, and needs exactly one selection', async () => {
    const live = site({ [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)), ...pages(`${ORIGIN}/pricing`) })
    const log = join(dir, 'runs.jsonl')
    await run(args('--url', `${ORIGIN}/pricing`, '--url', `${ORIGIN}/register`, '--log', log), { fetchImpl: live.fetchImpl, env: {}, log: quiet })
    expect(JSON.parse(readFileSync(log, 'utf8'))).toMatchObject({
      announced: [`${ORIGIN}/pricing`],
      rejected: [{ url: `${ORIGIN}/register`, reason: 'not in the sitemap' }],
    })
    await expect(run(args(), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).rejects.toThrow(/exactly one/)
    await expect(run(args('--since', '2026-10-01', '--url', `${ORIGIN}/pricing`), { fetchImpl: live.fetchImpl, env: {}, log: quiet })).rejects.toThrow(/exactly one/)
  })

  describe('URLs that left the sitemap', () => {
    const NOW = new Date('2026-11-18T12:00:00Z')
    const removed = `${ORIGIN}/templates/retired`
    const recheck = (attempt: number) => removedUrlRecheckUrl(removed, `${NOW.getTime()}-${attempt}`)
    const indexable = () => new Response(pageHtml(removed), { status: 200 })
    const noindexed = () => new Response(pageHtml(removed), { status: 200, headers: { 'x-robots-tag': 'noindex, follow' } })

    it('re-checks with no cache, and announces the URL once a later check finds it out of the index', async () => {
      const live = site({
        [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
        [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
        [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }),
        ...pages(...changed),
        [recheck(1)]: indexable,
        [recheck(2)]: indexable,
        [recheck(3)]: noindexed,
      })
      const sleep = vi.fn(async () => {})
      const log = join(dir, 'runs.jsonl')
      expect(await run(args('--before', baselineFile(), '--submit', '--log', log), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet, sleep, now: () => NOW })).toBe(EXIT.ok)
      expect(sleep.mock.calls).toEqual([[60000], [60000]])
      const checks = live.calls.filter((call) => call.url.startsWith(`${removed}?`))
      expect(checks.map((call) => call.url)).toEqual([recheck(1), recheck(2), recheck(3)])
      for (const call of checks) {
        expect(call.init?.redirect).toBe('manual')
        expect(new Headers(call.init?.headers).get('cache-control')).toBe('no-cache')
      }
      // One POST: the changed pages, then the removed one.
      expect(live.posts()).toHaveLength(1)
      expect(JSON.parse(String(live.posts()[0].init?.body)).urlList).toEqual([...changed, removed])
      expect(JSON.parse(readFileSync(log, 'utf8')).removal).toEqual({
        announced: [{ url: removed, reason: 'X-Robots-Tag: noindex, follow' }],
        kept: [],
      })
    })

    it('reports a removed URL that stays indexable after three re-checks, never announces it, and stays green', async () => {
      const live = site({
        [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
        [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
        [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }),
        ...pages(...changed),
        [recheck(1)]: indexable,
        [recheck(2)]: indexable,
        [recheck(3)]: indexable,
        [recheck(4)]: indexable,
      })
      const sleep = vi.fn(async () => {})
      const log = join(dir, 'runs.jsonl')
      expect(await run(args('--before', baselineFile(), '--submit', '--log', log), { fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet, sleep, now: () => NOW })).toBe(EXIT.ok)
      expect(sleep.mock.calls).toEqual([[60000], [60000], [60000]])
      expect(live.calls.filter((call) => call.url.startsWith(`${removed}?`))).toHaveLength(4)
      expect(JSON.parse(String(live.posts()[0].init?.body)).urlList).toEqual(changed)
      const record = JSON.parse(readFileSync(log, 'utf8'))
      expect(record.removal).toEqual({ announced: [], kept: [{ url: removed, reason: 'removed, still indexable, not announced' }] })
      expect(formatMarkdown(record)).toContain('still indexable or not confirmed, not announced: 1')
    })

    it('announces a URL removed by hand only when it left the sitemap and the site confirms it', async () => {
      const live = site({
        [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
        [`${ORIGIN}/${KEY}.txt`]: ok(KEY),
        [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }),
        [removedUrlRecheckUrl(`${ORIGIN}/compare/typeform`, `${NOW.getTime()}-1`)]: () => new Response('', { status: 410 }),
      })
      const log = join(dir, 'runs.jsonl')
      const code = await run(args('--removed-url', `${ORIGIN}/compare/typeform`, '--removed-url', `${ORIGIN}/pricing`, '--submit', '--log', log), {
        fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet, sleep: vi.fn(async () => {}), now: () => NOW,
      })
      expect(code).toBe(EXIT.ok)
      expect(JSON.parse(String(live.posts()[0].init?.body)).urlList).toEqual([`${ORIGIN}/compare/typeform`])
      expect(JSON.parse(readFileSync(log, 'utf8'))).toMatchObject({
        selection: { method: 'removed', removedCandidates: 1 },
        rejected: [{ url: `${ORIGIN}/pricing`, reason: 'still in the sitemap' }],
        announced: [`${ORIGIN}/compare/typeform`],
      })
      await expect(run(args('--url', `${ORIGIN}/pricing`, '--removed-url', `${ORIGIN}/compare/typeform`), { fetchImpl: live.fetchImpl, env: {}, log: quiet }))
        .rejects.toThrow(/exactly one/)
    })

    it('checks the key file before it announces a removal on its own', async () => {
      const live = site({
        [`${ORIGIN}/sitemap.xml`]: ok(sitemapXml(after)),
        [INDEXNOW_ENDPOINT]: () => new Response('', { status: 200 }),
        [removedUrlRecheckUrl(`${ORIGIN}/compare/typeform`, `${NOW.getTime()}-1`)]: () => new Response('', { status: 410 }),
      })
      await expect(run(args('--removed-url', `${ORIGIN}/compare/typeform`, '--submit'), {
        fetchImpl: live.fetchImpl, env: { INDEXNOW_KEY: KEY }, log: quiet, sleep: vi.fn(async () => {}), now: () => NOW,
      })).rejects.toThrow(/does not serve this key/)
      expect(live.posts()).toHaveLength(0)
    })

    it('fits the worst case of its re-checks in the job\'s ten minutes', () => {
      // Twelve removals (batch H1b: the 11 switching pages and the merged form systems comparison), two at a
      // time, every fetch timing out, and three waits.
      const rounds = Math.ceil(12 / DEFAULTS.pageConcurrency)
      expect((DEFAULTS.removedRechecks + 1) * rounds * DEFAULTS.removedRecheckTimeoutMs + DEFAULTS.removedRechecks * DEFAULTS.removedRecheckDelayMs)
        .toBeLessThanOrEqual(7 * 60_000)
      expect(read('.github/workflows/deploy-prod.yml')).toMatch(/name: Announce changed URLs to IndexNow[\s\S]*?timeout-minutes: 10\n/)
    })

    it('checks each removed URL once per round, two at a time', async () => {
      const urls = [`${ORIGIN}/a`, `${ORIGIN}/b`, `${ORIGIN}/a`]
      const seen: string[] = []
      const fetchImpl = async (input: string | URL) => {
        seen.push(String(input))
        return new Response('', { status: 404 })
      }
      const result = await verifyRemovedPages(fetchImpl as typeof fetch, urls, { sleep: async () => {}, now: () => NOW })
      expect(result).toEqual({ announced: [{ url: `${ORIGIN}/a`, reason: 'HTTP 404' }, { url: `${ORIGIN}/b`, reason: 'HTTP 404' }], kept: [] })
      expect(seen).toHaveLength(2)
    })
  })

  it('summarises a run for the deploy job summary', () => {
    const markdown = formatMarkdown({
      mode: 'submit',
      selection: { method: 'diff', added: 1, updated: 2, removed: 1, removedUrls: [`${ORIGIN}/templates/retired`], baselineUrls: 539, sitemapUrls: 539 },
      warnings: [],
      response: { status: 202, outcome: 'accepted', meaning: 'URLs received; the engine is still validating the key' },
      announced: changed,
      rejected: [],
    })
    expect(markdown).toContain('1 added, 2 re-dated, 1 removed')
    expect(markdown).toContain('IndexNow: HTTP 202, accepted')
    expect(markdown).toContain(`- ${ORIGIN}/templates/new`)
    expect(markdown).toContain('removed from the sitemap (not announced)')
  })
})

describe('Bing and IndexNow wiring', () => {
  const runtimeConfig = readFileSync(resolve(clientRoot, 'runtimeConfig.js'), 'utf8')
  const serviceClient = read('infra/terraform/service_client.tf')
  const variables = read('infra/terraform/variables.tf')
  const workflow = read('.github/workflows/deploy-prod.yml')

  it('keeps the key server-side and the Bing token public, both overridable at runtime', () => {
    const publicBlock = runtimeConfig.slice(runtimeConfig.indexOf('public: {'), runtimeConfig.indexOf('apiSecret:'))
    expect(publicBlock).not.toContain('indexnowKey')
    expect(runtimeConfig).toMatch(/^ {2}indexnowKey: process\.env\.NUXT_INDEXNOW_KEY \|\| '',$/m)
    expect(publicBlock).toMatch(/bingSiteVerification: process\.env\.NUXT_PUBLIC_SEO_BING_SITE_VERIFICATION/)
  })

  it('injects both into the client task only when configured, with the key sensitive and no plan-blocking validation', () => {
    expect(serviceClient).toContain('{ name = "NUXT_INDEXNOW_KEY", value = trimspace(var.indexnow_key) }')
    expect(serviceClient).toContain('{ name = "NUXT_PUBLIC_SEO_BING_SITE_VERIFICATION", value = trimspace(var.bing_site_verification) }')
    expect(serviceClient).toMatch(/local\.client_sentry_environment, local\.client_cdn_environment, local\.client_search_engine_environment\)/)
    const block = (name: string) => variables.slice(variables.indexOf(`variable "${name}" {`), variables.indexOf('\n}\n', variables.indexOf(`variable "${name}" {`)))
    expect(block('indexnow_key')).toMatch(/default\s+= ""\s+sensitive\s+= true/)
    expect(block('bing_site_verification')).toMatch(/default\s+= ""/)
    // A typo in either value must not stop `terraform plan` for every push.
    expect(block('indexnow_key')).not.toContain('validation')
    expect(block('bing_site_verification')).not.toContain('validation')
  })

  it('reads the key secret only in the jobs that need it', () => {
    const lines = workflow.split('\n').filter((line) => line.includes('secrets.INDEXNOW_KEY'))
    expect(lines.map((line) => line.trim())).toEqual([
      'TF_VAR_indexnow_key: ${{ secrets.INDEXNOW_KEY }}',
      'INDEXNOW_KEY: ${{ secrets.INDEXNOW_KEY }}',
    ])
    const workflowEnv = workflow.slice(workflow.indexOf('\nenv:'), workflow.indexOf('\njobs:'))
    expect(workflowEnv).not.toContain('INDEXNOW_KEY')
    expect(workflowEnv).toContain("TF_VAR_bing_site_verification: ${{ vars.BING_SITE_VERIFICATION || '' }}")
  })

  it('diffs the sitemap captured before the rollout against the one after every service rolled and the smoke tests passed', () => {
    const baselineJob = workflow.slice(workflow.indexOf('\n  indexnow-baseline:'), workflow.indexOf('\n  ci:'))
    expect(baselineJob).toContain("if: needs.changes.outputs.deploy == 'true'")
    expect(baselineJob).toContain('node scripts/seo/indexnow-submit.mjs --snapshot')

    const indexnowJob = workflow.slice(workflow.indexOf('\n  indexnow:'), workflow.indexOf('\n  notify:'))
    expect(indexnowJob).toContain('needs: [indexnow-baseline, wait-web, wait-workers, smoke, smoke-mcp]')
    for (const need of ['indexnow-baseline', 'wait-web', 'wait-workers', 'smoke', 'smoke-mcp']) {
      expect(indexnowJob).toContain(`needs.${need}.result == 'success'`)
    }
    // By id, so a re-run attempt reads the baseline its own attempt captured.
    expect(baselineJob).toContain('artifact-id: ${{ steps.upload.outputs.artifact-id }}')
    expect(indexnowJob).toContain('artifact-ids: ${{ needs.indexnow-baseline.outputs.artifact-id }}')
    expect(indexnowJob).toContain('--before')
    expect(indexnowJob).toContain('--submit')
  })

  it('checks out only the IndexNow script and its modules, and uses the runner\'s Node when it is new enough', () => {
    const baselineJob = workflow.slice(workflow.indexOf('\n  indexnow-baseline:'), workflow.indexOf('\n  ci:'))
    const indexnowJob = workflow.slice(workflow.indexOf('\n  indexnow:'), workflow.indexOf('\n  notify:'))
    for (const job of [baselineJob, indexnowJob]) {
      expect(job).toContain('        with:\n          sparse-checkout: |\n            client/scripts/seo\n            client/lib/seo\n')
      expect(job).toContain("        if: steps.node.outputs.setup == 'true'\n        with:\n          node-version-file: client/.nvmrc\n")
      expect(job.indexOf('name: Check for Node')).toBeLessThan(job.indexOf('actions/setup-node@'))
    }
    // Everything the script imports, transitively, is inside the checkout.
    const seen = new Set<string>()
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      for (const [, specifier] of readFileSync(resolve(clientRoot, file), 'utf8').matchAll(/^(?:import|export)[^'"]*?from\s+'([^']+)'/gm)) {
        if (specifier.startsWith('node:')) continue
        expect(specifier.startsWith('.'), `${file} imports ${specifier}`).toBe(true)
        visit(relative(clientRoot, resolve(dirname(resolve(clientRoot, file)), specifier)))
      }
    }
    visit('scripts/seo/indexnow-submit.mjs')
    for (const file of seen) expect(file, file).toMatch(/^(?:scripts|lib)\/seo\//)
    expect(seen.size).toBeGreaterThan(1)
  })
})
