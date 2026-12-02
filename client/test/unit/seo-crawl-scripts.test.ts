import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { comparisonPages, indexableComparePages } from '../../data/seo/comparison-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import templateTypes from '../../data/forms/templates/types.json'
import templateIndustries from '../../data/forms/templates/industries.json'
import {
  buildRobotsTxt,
  CRAWLABLE_NOINDEX_ENTRY_ROBOTS,
  INDEXABILITY_NEGATIVE_CONTROL_PATHS,
  INDEXABLE_STATIC_MARKETING_PATHS,
  isPrunedTemplateIndustrySlug,
  isPrunedTemplateTypeSlug,
  NOINDEXED_MARKETING_PATHS,
  NOINDEXED_TEMPLATE_PATHS,
  normalizePath,
  PUBLISHED_INTEGRATION_PATHS,
  RETIRED_MARKETING_PATHS,
} from '../../lib/seo/indexability-contract.js'
import { LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/internal-ref.js'

// A template the audit took out of the index, listed so the audit's check of
// NOINDEXED_TEMPLATES runs even while the list is empty.
const { NOINDEXED_FIXTURE } = vi.hoisted(() => ({ NOINDEXED_FIXTURE: '/templates/__noindexed-template-fixture__' }))

vi.mock('../../lib/seo/indexability-contract.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/seo/indexability-contract.js')>()
  return { ...actual, NOINDEXED_TEMPLATE_PATHS: Object.freeze([...actual.NOINDEXED_TEMPLATE_PATHS, NOINDEXED_FIXTURE]) }
})

const origin = 'https://formy.co.il'
const paths = [...new Set([
  ...INDEXABLE_STATIC_MARKETING_PATHS,
  ...PUBLISHED_INTEGRATION_PATHS,
  ...Object.values(LEGACY_MARKETING_REDIRECTS).filter((path) => !NOINDEXED_TEMPLATE_PATHS.includes(path) && !NOINDEXED_MARKETING_PATHS.includes(path)),
  ...solutionPages.map((page) => `/solutions/${page.slug}`).filter((path) => !NOINDEXED_MARKETING_PATHS.includes(path)),
  ...indexableComparePages.map((page) => `/compare/${page.slug}`),
  ...blogPosts.map((post) => `/blog/${post.slug}`).filter((path) => !NOINDEXED_MARKETING_PATHS.includes(path)),
  ...howToVideoCatalog.map((video) => `/videos/${video.slug}`),
  ...Object.values(templateTypes).filter((type) => !isPrunedTemplateTypeSlug(type.slug)).map((type) => `/templates/types/${type.slug}`),
  ...Object.values(templateIndustries).filter((industry) => !isPrunedTemplateIndustrySlug(industry.slug)).map((industry) => `/templates/industries/${industry.slug}`),
  '/templates/price-quote-form-template',
])]

let runAudit
let runSitemapSmoke
let checkUrl
let expectedDocumentLanguage

beforeAll(async () => {
  vi.stubEnv('SEO_AUDIT_BASE_URL', origin)
  vi.stubEnv('SEO_AUDIT_EXPECT_ORIGIN', origin)
  vi.stubEnv('SEO_SMOKE_ORIGIN', origin)
  const audit = await import('../../scripts/audit-indexability.mjs')
  const smoke = await import('../../scripts/seo-sitemap-smoke.mjs')
  runAudit = audit.runAudit
  runSitemapSmoke = smoke.runSitemapSmoke
  checkUrl = smoke.checkUrl
  expectedDocumentLanguage = smoke.expectedDocumentLanguage
})

beforeEach(() => {
  for (const method of ['log', 'warn', 'error', 'table'] as const) vi.spyOn(console, method).mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

afterAll(() => {
  vi.unstubAllEnvs()
})

function xml(urlPaths = paths, extra = '') {
  return `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urlPaths.map((path) =>
    `<url><loc>${origin}${path}</loc><lastmod>2026-08-01T00:00:00.000Z</lastmod></url>`,
  ).join('')}${extra}</urlset>`
}

// As production serves them: the developer docs (data/developers/catalog.js)
// and Formy's one English landing page are English, every other page is Hebrew.
const isDeveloperDoc = (path) => path === '/developers' || path.startsWith('/developers/')
const isEnglishLanding = (path) => path === '/hebrew-form-builder'

function html(path, {
  canonical = `${origin}${path}`,
  extraHead = '',
  links = paths,
  htmlAttrs = isDeveloperDoc(path) || isEnglishLanding(path) ? 'lang="en" dir="ltr"' : 'lang="he-IL" dir="rtl"',
  extraBody = '',
  description = 'מידע על בניית טפסים',
  title = 'טפסים לעסקים',
} = {}) {
  return `<html ${htmlAttrs}><head><title>${title}</title>
    <meta content="${description}" name="description">
    <meta content="טפסים לעסקים" property="og:title">
    <meta content="מידע על בניית טפסים" property="og:description">
    <link href="${canonical}" rel="canonical">${extraHead}</head><body><h1>טפסים לעסקים</h1>${extraBody}
    ${path === '/sitemap' ? links.map((link) => `<a href="${link}">קישור</a>`).join('') : ''}</body></html>`
}

function htmlResponse(path, options = {}, status = 200, headers = {}) {
  return new Response(html(path, options), { status, headers: { 'content-type': 'text/html', ...headers } })
}

function mockSite({ sitemap = xml(), fetchOrigin = origin, override = (_url: URL) => null } = {}) {
  const fetch = vi.fn((input, init) => {
    const url = new URL(String(input))
    expect(url.origin, 'the crawler must only contact its configured fetch origin').toBe(fetchOrigin)
    expect(init.redirect).toBe('manual')
    expect(init.signal).toBeInstanceOf(AbortSignal)
    const overridden = override(url)
    if (overridden) return Promise.resolve(overridden)
    if (url.pathname === '/robots.txt') {
      return Promise.resolve(new Response(buildRobotsTxt({ env: 'production', origin })))
    }
    if (url.pathname === '/sitemap.xml') return Promise.resolve(new Response(sitemap))
    if (RETIRED_MARKETING_PATHS.includes(normalizePath(url.pathname))) {
      return Promise.resolve(new Response('', { status: 410 }))
    }
    const destination = LEGACY_MARKETING_REDIRECTS[normalizePath(url.pathname)]
    if (destination) {
      return Promise.resolve(new Response('', {
        status: 301,
        headers: { location: `${destination}${url.search ? '?utm_source=seo-audit' : ''}` },
      }))
    }
    if ([...NOINDEXED_TEMPLATE_PATHS, ...NOINDEXED_MARKETING_PATHS].includes(url.pathname)) {
      return Promise.resolve(htmlResponse(
        url.pathname,
        { extraHead: '<meta name="robots" content="noindex, follow">' },
        200,
        { 'x-robots-tag': 'noindex, follow' },
      ))
    }
    if (INDEXABILITY_NEGATIVE_CONTROL_PATHS.includes(url.pathname)) {
      return Promise.resolve(htmlResponse(
        url.pathname,
        { extraHead: '<meta name="robots" content="noindex, follow">' },
        url.pathname.includes('__missing-') ? 404 : 200,
      ))
    }
    return Promise.resolve(htmlResponse(url.pathname))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function localSmoke() {
  vi.stubEnv('SEO_SMOKE_ORIGIN', origin)
  vi.stubEnv('SEO_SMOKE_FETCH_ORIGIN', 'http://127.0.0.1:35435')
  vi.stubEnv('SEO_SMOKE_REQUEST_HOST', 'formy.co.il')
  vi.stubEnv('SEO_SMOKE_MAX_URLS', '5000')
  vi.stubEnv('SEO_SMOKE_DELAY_MS', '0')
  vi.resetModules()
  return import('../../scripts/seo-sitemap-smoke.mjs')
}

describe('runtime indexability audit', () => {
  it('passes a coherent site, checks every content family and uses bounded manual requests', async () => {
    const fetch = mockSite()
    const result = await runAudit()
    expect(result.failures).toEqual([])
    expect(result.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: `/blog/${blogPosts[0].slug}` }),
      expect.objectContaining({ path: `/compare/${comparisonPages[0].slug}` }),
    ]))
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/?ref=seo_audit'))).toBe(true)
    for (const [source, destination] of Object.entries(LEGACY_MARKETING_REDIRECTS)) {
      expect(fetch.mock.calls.some(([url]) => String(url) === `${origin}${source}`)).toBe(true)
      // A destination out of the index for now (a template skeleton or a
      // feature waiting for its product) is audited as noindexed below.
      const noindexed = NOINDEXED_TEMPLATE_PATHS.includes(destination) || NOINDEXED_MARKETING_PATHS.includes(destination)
      expect(result.rows).toContainEqual(noindexed
        ? { path: destination, status: 200, sitemap: 'no', robots: 'noindex' }
        : { path: destination, status: 200, sitemap: 'yes', robots: 'indexable' })
    }
    for (const path of Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS)) {
      expect(result.rows).toContainEqual({ path, status: 200, sitemap: 'no', robots: 'noindex' })
    }
    expect(NOINDEXED_TEMPLATE_PATHS).toContain(NOINDEXED_FIXTURE)
    for (const path of [...NOINDEXED_TEMPLATE_PATHS, ...NOINDEXED_MARKETING_PATHS]) {
      expect(result.rows).toContainEqual({ path, status: 200, sitemap: 'no', robots: 'noindex' })
    }
  })

  it.each([
    ['no X-Robots-Tag', { extraHead: '<meta name="robots" content="noindex, follow">' }, {}, 'must send "noindex, follow" in its X-Robots-Tag; got ""'],
    ['no meta robots', {}, { 'x-robots-tag': 'noindex, follow' }, 'must send "noindex, follow" in its meta robots; got ""'],
    ['a nofollow', { extraHead: '<meta name="robots" content="noindex, nofollow">' }, { 'x-robots-tag': 'noindex, follow' }, 'must send "noindex, follow" in its meta robots; got "noindex, nofollow"'],
    ['"none"', { extraHead: '<meta name="robots" content="noindex, follow">' }, { 'x-robots-tag': 'none' }, 'must send "noindex, follow" in its X-Robots-Tag; got "none"'],
  ])('rejects a noindexed template with %s', async (_label, options, headers, failure) => {
    mockSite({ override: url => url.pathname === NOINDEXED_FIXTURE ? htmlResponse(NOINDEXED_FIXTURE, options, 200, headers) : null })
    expect((await runAudit()).failures).toContain(`${NOINDEXED_FIXTURE} ${failure}`)
  })

  it.each([404, 410, 503])('rejects a noindexed template that answers %s instead of staying live', async (status) => {
    mockSite({
      override: url => url.pathname === NOINDEXED_FIXTURE
        ? htmlResponse(NOINDEXED_FIXTURE, { extraHead: '<meta name="robots" content="noindex, follow">' }, status, { 'x-robots-tag': 'noindex, follow' })
        : null,
    })
    expect((await runAudit()).failures).toContain(`${NOINDEXED_FIXTURE} returned ${status}; a noindexed template stays live with 200`)
  })

  it('keeps a noindexed template out of the sitemap and open to crawlers', async () => {
    mockSite({
      sitemap: xml([...paths, NOINDEXED_FIXTURE]),
      override: url => url.pathname === '/robots.txt'
        ? new Response(`${buildRobotsTxt({ env: 'production', origin })}\nUser-agent: *\nDisallow: ${NOINDEXED_FIXTURE}\n`)
        : null,
    })
    const { failures } = await runAudit()
    expect(failures).toContain(`${NOINDEXED_FIXTURE} is noindexed but still present in sitemap.xml`)
    expect(failures).toContain(`${NOINDEXED_FIXTURE} is disallowed by robots.txt; crawlers must be able to read its noindex`)
  })

  it.each(['noindex, follow', 'none', 'googlebot: NOINDEX'])(
    'rejects %s headers on a bare marketing redirect source',
    async (robots) => {
      const source = '/templates/contact-form-template'
      mockSite({
        override: url => url.pathname === source ? new Response('', {
          status: 301,
          headers: { location: LEGACY_MARKETING_REDIRECTS[source], 'x-robots-tag': robots },
        }) : null,
      })
      expect((await runAudit()).failures).toContain(`${source} has X-Robots-Tag noindex on a marketing redirect`)
    },
  )

  it('rejects noindex on the normalized redirect variant too', async () => {
    const source = '/ai-form-builder'
    mockSite({
      override: url => url.pathname === `${source}/` ? new Response('', {
        status: 301,
        headers: { location: `${LEGACY_MARKETING_REDIRECTS[source]}?utm_source=seo-audit`, 'x-robots-tag': 'noindex' },
      }) : null,
    })
    expect((await runAudit()).failures).toContain(
      `${source}/?ref=seo_audit&utm_source=seo-audit has X-Robots-Tag noindex on a marketing redirect`,
    )
  })

  it('requires marketing redirect sources to remain crawlable', async () => {
    mockSite({
      override: url => url.pathname === '/robots.txt'
        ? new Response(`${buildRobotsTxt({ env: 'production', origin })}\nUser-agent: *\nDisallow: /ai-form-builder\n`)
        : null,
    })
    expect((await runAudit()).failures).toContain(
      '/ai-form-builder is disallowed by robots.txt; crawlers must be able to follow its redirect',
    )
  })

  it.each(RETIRED_MARKETING_PATHS)('fails %s while it still answers 200', async (path) => {
    mockSite({ override: url => normalizePath(url.pathname) === path ? htmlResponse(path) : null })
    const { failures } = await runAudit()
    expect(failures).toContain(`${path} is retired and must answer 410; got 200`)
    expect(failures).toContain(`${path}/?ref=seo_audit&utm_source=seo-audit is retired and must answer 410; got 200`)
  })

  it('audits every redirect destination instead of only sampled template pages', async () => {
    const destination = '/templates/customer-feedback-and-survey-form-template'
    mockSite({
      override: url => url.pathname === destination
        ? htmlResponse(destination, {}, 200, { 'x-robots-tag': 'noindex' })
        : null,
    })
    expect((await runAudit()).failures).toContain(`${destination} has X-Robots-Tag noindex`)
  })

  it.each(Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS))('rejects a robots block hiding the noindex on %s', async (path) => {
    const robots = buildRobotsTxt({ env: 'production', origin })
      .split('\n').filter(line => !line.startsWith(`Allow: ${path}`)).join('\n')
    mockSite({
      override: url => url.pathname === '/robots.txt' ? new Response(robots) : null,
    })
    expect((await runAudit()).failures).toContain(
      `${path} is disallowed by robots.txt; crawlers must be able to read its noindex`,
    )
  })

  it.each(Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS))('rejects a crawlable entry page losing noindex: %s', async (path) => {
    mockSite({ override: url => url.pathname === path ? htmlResponse(path) : null })
    expect((await runAudit()).failures).toContain(
      `${path} has no effective noindex directive; public entry pages must stay out of search`,
    )
  })

  it('keeps every crawlable-noindex entry page out of the sitemap', async () => {
    mockSite({ sitemap: xml([...paths, ...Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS)]) })
    const { failures } = await runAudit()
    for (const path of Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS)) {
      expect(failures).toContain(`${path} is blocked but still present in sitemap.xml`)
    }
  })

  it.each([301, 401, 403, 404, 410, 503])('does not accept a %s noindex response as a working public entry page', async (status) => {
    mockSite({
      override: url => url.pathname === '/register'
        ? htmlResponse('/register', { extraHead: '<meta name="robots" content="noindex">' }, status)
        : null,
    })
    expect((await runAudit()).failures).toContain(
      `/register returned ${status}; expected 200 for a crawlable noindex entry page`,
    )
  })

  it('combines wildcard groups and shared user-agent groups without inheriting named crawler blocks', async () => {
    mockSite({
      override: url => url.pathname === '/robots.txt' ? new Response([
        'User-agent: GPTBot',
        'Disallow: /',
        '',
        'User-agent: *',
        'Disallow: /register$',
        'Disallow: /forms/create/',
        '',
        'User-agent: ClaudeBot',
        'Disallow: /',
        '',
        'User-agent: *',
        'User-agent: ExampleCrawler',
        'Allow: /register$',
        'Allow: /forms/create/guest$',
        `Sitemap: ${origin}/sitemap.xml`,
      ].join('\n')) : null,
    })
    expect((await runAudit()).failures).toEqual([])
  })

  it('does not ignore a restrictive wildcard group after a named crawler group', async () => {
    const robots = `${buildRobotsTxt({ env: 'production', origin })}\nUser-agent: *\nDisallow: /pricing$\n`
    mockSite({ override: url => url.pathname === '/robots.txt' ? new Response(robots) : null })
    expect((await runAudit()).failures).toContain('/pricing is disallowed by robots.txt')
  })

  it('rejects redirected pages, wrong same-origin canonicals and robots-only exclusion', async () => {
    mockSite({
      override: (url) => {
        if (url.pathname === '/pricing') return htmlResponse('/pricing', {}, 301, { location: '/' })
        if (url.pathname === '/about') return htmlResponse('/about', { canonical: `${origin}/` })
        if (url.pathname === '/login') return htmlResponse('/login')
        if (url.pathname === '/integrations/__missing-integration__') {
          return htmlResponse(url.pathname, { extraHead: '<meta name="robots" content="noindex">' })
        }
        return null
      },
    })
    const { failures } = await runAudit()
    expect(failures).toEqual(expect.arrayContaining([
      expect.stringContaining('/pricing returned 301'),
      expect.stringContaining('/about canonical'),
      expect.stringContaining('/login has no effective noindex'),
      expect.stringContaining('/integrations/__missing-integration__ must return 404 or 410'),
    ]))
  })

  it('rejects duplicate, excluded, foreign-origin and invalid-lastmod sitemap entries', async () => {
    mockSite({
      sitemap: xml([...paths, '/pricing', '/login'], [
        '<url><loc>https://foreign.example/pricing</loc><lastmod>2026-08-01</lastmod></url>',
        `<url><loc>${origin}/bad-date</loc><lastmod>invalid</lastmod></url>`,
      ].join('')),
    })
    const { failures } = await runAudit()
    expect(failures).toEqual(expect.arrayContaining([
      expect.stringContaining('repeats sitemap URL'),
      expect.stringContaining('/login is excluded'),
      expect.stringContaining('noncanonical sitemap URL'),
      expect.stringContaining('/bad-date has a missing, invalid, or future'),
    ]))
  })

  it('does not accept a same-origin canonical query variant or duplicate canonical tags', async () => {
    mockSite({
      override: (url) => {
        if (url.pathname === '/about') return htmlResponse('/about', { canonical: `${origin}/about?ref=duplicate` })
        if (url.pathname === '/pricing') return htmlResponse('/pricing', { extraHead: `<link rel="canonical" href="${origin}/">` })
        return null
      },
    })
    expect((await runAudit()).failures).toEqual(expect.arrayContaining([
      expect.stringContaining('/about canonical'),
      expect.stringContaining('/pricing must have exactly one canonical'),
    ]))
  })
})

describe('sitemap smoke regression coverage', () => {
  it('crawls the entire production-valued sitemap through local transport, including nested XML', async () => {
    const smoke = await localSmoke()
    const fetch = mockSite({
      fetchOrigin: 'http://127.0.0.1:35435',
      sitemap: `<sitemapindex><sitemap><loc>${origin}/marketing-sitemap.xml</loc></sitemap></sitemapindex>`,
      override: (url) => url.pathname === '/marketing-sitemap.xml' ? new Response(xml()) : null,
    })

    expect(await smoke.runSitemapSmoke()).toEqual({ failures: [], checked: paths.length })
    expect(fetch).toHaveBeenCalledTimes(paths.length + 3)
    const fetchedPaths = new Set(fetch.mock.calls.map(([url]) => new URL(String(url)).pathname))
    expect(fetchedPaths).toEqual(new Set([...paths, '/sitemap.xml', '/marketing-sitemap.xml']))
    for (const [, init] of fetch.mock.calls) {
      expect(init.headers.get('host')).toBe('formy.co.il')
      expect(init.headers.get('x-forwarded-host')).toBe('formy.co.il')
      expect(init.headers.get('x-forwarded-proto')).toBe('https')
    }
  })

  it('reports redirects back to production without following them during a local census', async () => {
    const smoke = await localSmoke()
    const fetch = mockSite({
      fetchOrigin: 'http://127.0.0.1:35435',
      override: (url) => url.pathname === '/pricing'
        ? htmlResponse('/pricing', {}, 301, { location: `${origin}/pricing` })
        : null,
    })

    expect((await smoke.runSitemapSmoke()).failures).toEqual([
      { url: `${origin}/pricing`, errors: [expect.stringContaining('expected status 200, got 301')] },
    ])
    expect(fetch.mock.calls.every(([url]) => new URL(String(url)).origin === 'http://127.0.0.1:35435')).toBe(true)
  })

  it('passes a coherent sitemap and attribute-order-independent HTML metadata', async () => {
    mockSite()
    expect(await runSitemapSmoke()).toEqual({ failures: [], checked: 80 })
  })

  it('fails a page that does not show, with an alt text, an image its sitemap entry lists', async () => {
    const smoke = await localSmoke()
    const image = (name: string) => `https://assets.formy.co.il/br/img/figures/templates/${name}-780.0123456789ab.webp`
    const listed: Record<string, string[]> = { '/pricing': [image('shown')], '/about': [image('shown'), image('decoration')] }
    const entry = (path: string) => `<url><loc>${origin}${path}</loc><lastmod>2026-08-01T00:00:00.000Z</lastmod>${
      listed[path].map(src => `<image:image><image:loc>${src}</image:loc></image:image>`).join('')}</url>`
    mockSite({
      fetchOrigin: 'http://127.0.0.1:35435',
      sitemap: xml(paths.filter(path => !listed[path]), Object.keys(listed).map(entry).join('')),
      override: url => (listed[url.pathname]
        ? htmlResponse(url.pathname, { extraBody: `<img src="${image('shown')}" alt="הטופס בטלפון"><img src="${image('decoration')}" alt="">` })
        : null),
    })
    expect((await smoke.runSitemapSmoke()).failures).toEqual([
      { url: `${origin}/about`, errors: [`sitemap lists 1 image(s) the page does not show: ${image('decoration')}`] },
    ])
  })

  it('names the known cause when what a template page does not show is its own figures', async () => {
    const smoke = await localSmoke()
    const path = '/templates/work-log-form-template'
    const phone = `https://assets.formy.co.il/br/img/figures${path}-phone-780.0123456789ab.webp`
    mockSite({
      fetchOrigin: 'http://127.0.0.1:35435',
      sitemap: xml(paths.filter(item => item !== path), `<url><loc>${origin}${path}</loc><lastmod>2026-08-01T00:00:00.000Z</lastmod><image:image><image:loc>${phone}</image:loc></image:image></url>`),
    })
    expect(paths).toContain(path)
    expect((await smoke.runSitemapSmoke()).failures).toEqual([{
      url: `${origin}${path}`,
      errors: [`sitemap lists 1 image(s) the page does not show: ${phone} (known cause on a template page: its form was edited in the API; the page hides these figures at once, and the sitemap lists them until the server has read the API again and built the sitemap again)`],
    }])
  })

  it('walks sitemap indexes instead of treating child XML documents as pages', async () => {
    mockSite({
      sitemap: `<sitemapindex><sitemap><loc>${origin}/marketing-sitemap.xml</loc></sitemap></sitemapindex>`,
      override: (url) => url.pathname === '/marketing-sitemap.xml' ? new Response(xml()) : null,
    })
    expect((await runAudit()).failures).toEqual([])
    expect((await runSitemapSmoke()).failures).toEqual([])
  })

  it('detects missing blog and comparison families rather than sampling what remains', async () => {
    mockSite({ sitemap: xml(paths.filter((path) => !path.startsWith('/blog/') && !path.startsWith('/compare/'))) })
    const result = await runAudit()
    expect(result.failures).toEqual(expect.arrayContaining([
      expect.stringContaining(`/blog/${blogPosts[0].slug} is missing from sitemap.xml`),
      expect.stringContaining(`/compare/${comparisonPages[0].slug} is missing from sitemap.xml`),
    ]))
    await expect(runSitemapSmoke()).rejects.toThrow('missing contract-required URLs')
  })

  it.each([
    [`<url><loc>https://foreign.example/pricing</loc><lastmod>2026-08-01</lastmod></url>`, 'Noncanonical sitemap URL'],
    [`<url><loc>${origin}/pricing?ref=x&amp;utm_source=y</loc><lastmod>2026-08-01</lastmod></url>`, 'Noncanonical sitemap URL'],
    [`<url><loc>${origin}/pricing</loc><lastmod>2026-08-01</lastmod></url>`, 'Duplicate sitemap URL'],
    [`<url><loc>${origin}/signing/private-token</loc><lastmod>2026-08-01</lastmod></url>`, 'Excluded URL'],
    [`<url><loc>${origin}/new-page</loc></url>`, 'Missing, invalid, or future'],
    [`<url><loc>${origin}/new-page</loc><lastmod>3000-01-01</lastmod></url>`, 'Missing, invalid, or future'],
  ])('rejects invalid sitemap metadata before sampling: %s', async (entry, message) => {
    mockSite({ sitemap: xml(paths, entry) })
    await expect(runSitemapSmoke()).rejects.toThrow(message)
  })

  it('checks tools and blog links in the HTML sitemap', async () => {
    mockSite({
      override: (url) => url.pathname === '/sitemap'
        ? htmlResponse('/sitemap', { links: paths.filter((path) => !path.startsWith('/tools/') && !path.startsWith('/blog/')) })
        : null,
    })
    await expect(runSitemapSmoke()).rejects.toThrow('HTML sitemap is missing marketing links')
  })

  it.each([
    [{ canonical: `${origin}/pricing?ref=x` }, 'canonical mismatch'],
    [{ canonical: 'http://formy.co.il/pricing' }, 'canonical mismatch'],
    [{ canonical: '/pricing' }, 'invalid canonical URL'],
    [{ extraHead: `<link href="${origin}/pricing" rel="canonical">` }, 'exactly one canonical'],
    [{ extraHead: '<meta content="none" name="googlebot">' }, 'robots/googlebot meta'],
    [{ extraHead: '<meta content="noindex, follow" name="robots">' }, 'robots/googlebot meta'],
  ])('rejects invalid document indexing signals: %j', async (options, message) => {
    mockSite({ override: () => htmlResponse('/pricing', options) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual(expect.arrayContaining([expect.stringContaining(message)]))
  })

  it('rejects a JSON response advertised as a page', async () => {
    mockSite({ override: () => new Response('{}', { headers: { 'content-type': 'application/json' } }) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual(expect.arrayContaining([expect.stringContaining('expected an HTML page')]))
  })

  // The coordinator's rulings of 20 Nov 2026: no bidi mark in an ld+json block or a description tag
  // (client/plugins/seo-head-bidi-strip.js strips them; this catches one that gets past it).
  it.each([
    ['<meta name="description" content="מ-Basic,\u200F Pro">', ['bidi mark in <meta description>']],
    ['<meta property="og:description" content="Zapier,&rlm; Make">', ['bidi mark in <meta og:description>']],
    ['<meta content="it\'s&#x200F; done" name="twitter:description">', ['bidi mark in <meta twitter:description>']],
    ['<script type="application/ld+json">{"a":"x\u200Ey"}</script><script type="application/ld+json">{}</script>', ['bidi mark in 1 of 2 ld+json block(s)']],
    ['<script type="application/ld+json">{"a":"x&#8207;y"}</script>', ['bidi mark in 1 of 1 ld+json block(s)']],
    ['<meta property="og:title" content="Zapier,\u200F Make"><script>window.x = "\u200F"</script>', []],
  ])('checks the head text a machine reads for bidi marks: %s', async (extraHead, errors) => {
    mockSite({ override: () => htmlResponse('/pricing', { extraHead }) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual(errors)
  })

  // On a Hebrew page, no two Latin runs joined only by punctuation, spaces or "|" (the coordinator, 20 Nov 2026,
  // 19:36 item 4; lib/seo/joined-latin-runs.js).
  it.each([
    [{ title: 'טפסי PDF ו-Word | Formy' }, ['joined Latin run in <title> (shape A): "Word | Formy"']],
    [{ title: 'חיבור לטפסים (MCP) | Formy' }, ['joined Latin run in <title> (shape D): "MCP) | Formy"']],
    [{ description: 'סנכרון דרך Webhook או Make; SMS אחרי הגשה' }, ['joined Latin run in <description> (shape C): "Make; SMS"']],
    [{ description: 'מדריך ל-WordPress, Wix ו-Shopify' }, ['joined Latin run in <description> (shape B): "WordPress, Wix"']],
    [{ extraHead: '<meta name="twitter:title" content="טפסי PDF ו-Word &#124; Formy">' }, ['joined Latin run in <twitter:title> (shape A): "Word | Formy"']],
    [{ title: 'חיבור טופס למורנינג (חשבונית ירוקה) | Formy', description: 'מדריך ל-WordPress, ל-Wix ול-Shopify' }, []],
  ])('checks a Hebrew page for joined Latin runs: %j', async (options, errors) => {
    mockSite({ override: () => htmlResponse('/pricing', options) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual(errors)
  })

  it('leaves the English developer docs alone', async () => {
    mockSite({ override: (url) => htmlResponse(url.pathname, { title: 'Webhooks: payload, X-Formy-Signature and retries | Formy' }) })
    expect(await checkUrl(`${origin}/developers/webhooks`)).toEqual([])
  })

  // At most 160 characters, as a reader gets them (the coordinator, 20 Nov 2026, 18:47 item 4).
  it.each([
    ['א'.repeat(160), []],
    ['א'.repeat(161), ['meta description 161 > 160 (Google truncates the tail — value hook lost)']],
    [`&quot;${'א'.repeat(158)}&quot;`, []],
    [`${'א'.repeat(155)} &amp; ב`, []],
    [`${'א'.repeat(160)}&#x200F;`, ['bidi mark in <meta description>']],
  ])('caps the description: %s', async (description, errors) => {
    mockSite({ override: () => htmlResponse('/pricing', { description }) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual(errors)
  })
})

// The nightly smoke failed on production's /developers (runs 42156256366 and
// 42333702422): the docs are English by design and the smoke expected Hebrew.
// The full smoke at REL-2811's release (28 Nov 2026) failed the same way on
// /hebrew-form-builder, Formy's one English landing page.
describe('sitemap smoke document language', () => {
  it.each([
    ['/forms/contact', null],
    ['/developers', { lang: 'en', dir: 'ltr' }],
    ['/developers/api', { lang: 'en', dir: 'ltr' }],
    ['/developers-and-more', { lang: 'he-IL', dir: 'rtl' }],
    ['/hebrew-form-builder', { lang: 'en', dir: 'ltr' }],
    ['/hebrew-form-builder/other', { lang: 'he-IL', dir: 'rtl' }],
    ['/', { lang: 'he-IL', dir: 'rtl' }],
    ['/pricing', { lang: 'he-IL', dir: 'rtl' }],
    ['/templates/form-101', { lang: 'he-IL', dir: 'rtl' }],
  ])('expects %s to declare %j', (path, expected) => {
    expect(expectedDocumentLanguage(path)).toEqual(expected)
  })

  it('passes the English developer docs and rejects them in Hebrew', async () => {
    mockSite()
    expect(await checkUrl(`${origin}/developers`)).toEqual([])
    expect(await checkUrl(`${origin}/developers/webhooks`)).toEqual([])

    mockSite({ override: (url) => htmlResponse(url.pathname, { htmlAttrs: 'lang="he-IL" dir="rtl"' }) })
    expect(await checkUrl(`${origin}/developers/api`)).toEqual([
      'expected <html lang="en">, got "he-IL"',
      'expected <html dir="ltr">, got "rtl"',
    ])
  })

  it('passes the English landing page, its English title included, and rejects it in Hebrew', async () => {
    mockSite()
    expect(await checkUrl(`${origin}/hebrew-form-builder`)).toEqual([])
    // The Hebrew joined-Latin-run check skips a left-to-right page.
    mockSite({ override: (url) => htmlResponse(url.pathname, { htmlAttrs: 'lang="en" dir="ltr"', title: 'Hebrew Form Builder with E-Signatures | Formy' }) })
    expect(await checkUrl(`${origin}/hebrew-form-builder`)).toEqual([])

    mockSite({ override: (url) => htmlResponse(url.pathname, { htmlAttrs: 'lang="he-IL" dir="rtl"' }) })
    expect(await checkUrl(`${origin}/hebrew-form-builder`)).toEqual([
      'expected <html lang="en">, got "he-IL"',
      'expected <html dir="ltr">, got "rtl"',
    ])
  })

  it('still requires Hebrew everywhere else, with or without the region', async () => {
    mockSite({ override: (url) => htmlResponse(url.pathname, { htmlAttrs: 'lang="en" dir="ltr"' }) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual([
      'expected <html lang="he-IL">, got "en"',
      'expected <html dir="rtl">, got "ltr"',
    ])

    mockSite({ override: (url) => htmlResponse(url.pathname, { htmlAttrs: 'lang="he" dir="rtl"' }) })
    expect(await checkUrl(`${origin}/pricing`)).toEqual([])
  })

  it('checks links on the developer docs, and neither language nor links on a respondent form', async () => {
    mockSite({ override: (url) => htmlResponse(url.pathname, { htmlAttrs: 'lang="en" dir="ltr"', extraBody: '<a href="#">top</a>' }) })
    expect(await checkUrl(`${origin}/developers/embed`)).toEqual(['found 1 dummy <a href="#"> or empty href link(s)'])
    expect(await checkUrl(`${origin}/forms/contact`)).toEqual([])
  })
})
