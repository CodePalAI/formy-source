// Pages retired with a 410 (RETIRED_MARKETING_PAGES in
// lib/seo/indexability-contract.js): each one answers 410 Gone in every
// variant, is out of the sitemap, and is gone from the site, its page, data
// and every link to it. The fixture below exercises the response even while
// the map is empty.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  LEGACY_MARKETING_REDIRECTS,
  RETIRED_MARKETING_PAGES,
  RETIRED_MARKETING_PATHS,
  normalizePath,
  pathIsDisallowedByProductionRobots,
  pathIsInSitemapExclude,
  pathIsIndexableMarketingRoute,
  retiredMarketingPage,
} from '../../lib/seo/indexability-contract.js'
import { canonicalMarketingLocation } from '../../lib/seo/internal-ref.js'
import { isOfficialSourceUrl } from '../../data/seo/ymyl-sources.js'
import { blogPosts } from '../../data/seo/blog-posts.js'

const FIXTURE_PATH = '/blog/__retired-page-fixture__'

vi.mock('../../lib/seo/indexability-contract.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/seo/indexability-contract.js')>()
  const fixture = Object.freeze({ approval: 'item 9', decision: 'fixture', next: Object.freeze([]) })
  return {
    ...actual,
    retiredMarketingPage: (path: string) => actual.normalizePath(path) === '/blog/__retired-page-fixture__'
      ? fixture
      : actual.retiredMarketingPage(path),
  }
})

const clientRoot = fileURLToPath(new URL('../..', import.meta.url))
const repoRoot = resolve(clientRoot, '..')
// Items of the Owner's list, or the owner's decisions of 26 Nov 2026.
const OWNER_LIST_ITEMS = ['item 4', 'item 9', 'owner 2026-11-26']
const VARIANTS = ['', '/', '?ref=internal&utm_source=google', '/?ref=internal&utm_source=google']

let redirectHandler
let config

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', defineEventHandler)
  redirectHandler = (await import('../../server/middleware/canonical-marketing-redirect.js')).default
})

beforeEach(() => {
  config = { public: { env: 'production', appUrl: 'https://formy.co.il' } }
  vi.stubGlobal('useRuntimeConfig', () => config)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function request(path: string, { host = 'formy.co.il', method = 'GET', headers = {} } = {}) {
  const app = createApp()
  app.use(redirectHandler).use(defineEventHandler(() => 'unmodified'))
  return toWebHandler(app)(new Request(`https://${host}${path}`, {
    method,
    headers: { host, 'x-forwarded-proto': 'https', ...headers },
  }))
}

describe('a retired page answers 410 Gone', () => {
  it.each([FIXTURE_PATH, ...RETIRED_MARKETING_PATHS])('%s, in every variant, on the main and preview hosts', async (path) => {
    for (const host of ['formy.co.il', 'www.formy.co.il', 'preview.formy.co.il']) {
      for (const method of ['GET', 'HEAD']) {
        for (const suffix of VARIANTS) {
          const response = await request(`${path}${suffix}`, { host, method })
          expect(response.status, `${method} ${host}${path}${suffix}`).toBe(410)
          expect(response.headers.has('location'), `${method} ${host}${path}${suffix}`).toBe(false)
        }
      }
    }
  })

  it('wins over the 301 that would strip the slash or the ref', () => {
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${FIXTURE_PATH}/?ref=internal`))).toBe(FIXTURE_PATH)
  })

  it.each([
    ['a form on a custom domain', { host: 'forms.example.com' }],
    ['a request the proxy marked as a custom domain', { headers: { 'user-custom-domain': 'forms.example.com' } }],
    ['a POST', { method: 'POST' }],
  ])('leaves %s alone', async (_label, options) => {
    const response = await request(FIXTURE_PATH, options)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('unmodified')
  })

  it('leaves a neighbouring path alone', async () => {
    const response = await request(`${FIXTURE_PATH}-2`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('unmodified')
  })
})

describe('the error page of a retired page', () => {
  const errorPage = readFileSync(join(clientRoot, 'error.vue'), 'utf8')
  const he = JSON.parse(readFileSync(join(clientRoot, 'i18n/lang/he.json'), 'utf8'))
  const en = JSON.parse(readFileSync(join(clientRoot, 'i18n/lang/en.json'), 'utf8'))

  it('says the page was removed and offers its next links, read from the error URL', () => {
    expect(errorPage).toContain("statusCode.value === '410'")
    expect(errorPage).toContain('retiredMarketingPage(props.error?.url || route.path)')
    expect(errorPage).toContain("t('errors.retired_body')")
    expect(errorPage).toContain("t('errors.retired_next')")
  })

  it('has its copy in both languages', () => {
    for (const bundle of [he, en]) {
      expect(bundle.errors.status['410']).toContain('(410)')
      expect(bundle.errors.retired_body).toBeTruthy()
      expect(bundle.errors.retired_next).toBeTruthy()
    }
    for (const text of [he.errors.status['410'], he.errors.retired_body, he.errors.retired_next]) {
      expect(text).toMatch(/[\u0590-\u05FF]/)
    }
  })
})

describe('RETIRED_MARKETING_PAGES', () => {
  const entries = Object.entries(RETIRED_MARKETING_PAGES)

  it('is frozen, and the lookup normalizes the slash and the query', () => {
    expect(Object.isFrozen(RETIRED_MARKETING_PAGES)).toBe(true)
    for (const [path, page] of entries) {
      expect(retiredMarketingPage(`${path}/?ref=internal`)).toBe(page)
    }
    expect(retiredMarketingPage('/')).toBeNull()
    expect(retiredMarketingPage('/constructor')).toBeNull()
  })

  it.each(entries)('%s is approved, logged and pointed somewhere useful', (path, page) => {
    expect(normalizePath(path)).toBe(path)
    expect(path).toMatch(/^\/[a-z0-9][a-z0-9/-]*$/)
    expect(OWNER_LIST_ITEMS, 'the Owner\'s-list item that approved it').toContain(page.approval)
    expect(page.decision).toMatch(/^docs\/seo\/decision-log\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/)
    const decisionPath = join(repoRoot, page.decision)
    expect(existsSync(decisionPath), page.decision).toBe(true)
    expect(readFileSync(decisionPath, 'utf8'), `${page.decision} records ${path}`).toContain(path)
    expect(Object.isFrozen(page.next)).toBe(true)
    expect(new Set(page.next.map((link) => link.href)).size).toBe(page.next.length)
    for (const link of page.next) {
      expect(link.label).toMatch(/[\u0590-\u05FF]/)
      expect(
        isOfficialSourceUrl(link.href) || (link.href.startsWith('/') && pathIsIndexableMarketingRoute(link.href)),
        `${link.href} is an official source or an indexable page of ours`,
      ).toBe(true)
    }
  })

  it.each(entries)('%s is out of the sitemap and every redirect, and crawlable', (path) => {
    expect(pathIsInSitemapExclude(path)).toBe(true)
    expect(pathIsIndexableMarketingRoute(path)).toBe(false)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).not.toContain(path)
    expect(Object.keys(LEGACY_MARKETING_REDIRECTS)).not.toContain(path)
    expect(Object.values(LEGACY_MARKETING_REDIRECTS)).not.toContain(path)
    // A crawler that cannot fetch the URL never sees the 410.
    expect(pathIsDisallowedByProductionRobots(path)).toBe(false)
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${path}/?ref=internal`))).toBeNull()
  })

  it.each(entries)('%s has no page, post or template left', (path) => {
    expect(existsSync(join(clientRoot, `pages${path}.vue`))).toBe(false)
    expect(existsSync(join(clientRoot, `pages${path}/index.vue`))).toBe(false)
    const [, family, slug] = path.split('/')
    if (family === 'blog') expect(blogPosts.map((post) => post.slug)).not.toContain(slug)
    if (family === 'templates') {
      expect(existsSync(join(clientRoot, `data/templates/content/${slug}.json`))).toBe(false)
      expect(existsSync(join(clientRoot, `data/templates/pages/${slug}.json`))).toBe(false)
    }
  })

  it('leaves no link to a retired page anywhere on the site', () => {
    if (!entries.length) return
    const pattern = new RegExp(
      `(?:${RETIRED_MARKETING_PATHS.map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`,
    )
    const found = siteTextFiles()
      .filter((file) => pattern.test(readFileSync(file, 'utf8')))
      .map((file) => relative(repoRoot, file))
    expect(found).toEqual([])
  }, 60_000)
})

// The site's own source and content: what renders, links or configures a
// page. Tests, docs and the decision logs may name a retired page; so may the
// map itself, the frozen lastmod manifests (a record of what changed when) and
// the files git ignores: the lastmod map a test run generates from the
// committed history, and local Search Console exports.
const SITE_ROOTS = [
  'components', 'composables', 'data', 'i18n', 'layouts', 'lib', 'middleware', 'pages', 'plugins',
  'public', 'scripts', 'server', 'stores', 'utils',
]
const SITE_FILES = ['nuxt.config.ts', 'app.vue', 'error.vue', '../api/resources/data/forms/templates/catalog-status.csv']
const NOT_SITE = [
  'lib/seo/indexability-contract.js', 'data/seo/lastmod-neutral-manifests/',
  'data/seo/lastmod.generated.json', 'data/seo/gsc/', 'data/seo/index-monitor/',
]
const TEXT_FILE = /\.(?:vue|[cm]?[jt]s|json|txt|md|csv|xml|html|ya?ml)$/

function siteTextFiles() {
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      if (NOT_SITE.some((skip) => relative(clientRoot, file).startsWith(skip))) continue
      if (entry.isDirectory()) walk(file)
      else if (TEXT_FILE.test(entry.name)) files.push(file)
    }
  }
  for (const root of SITE_ROOTS) {
    if (existsSync(join(clientRoot, root))) walk(join(clientRoot, root))
  }
  return [...files, ...SITE_FILES.map((file) => join(clientRoot, file)).filter((file) => existsSync(file))]
}
