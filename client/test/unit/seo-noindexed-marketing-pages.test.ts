// Marketing pages other than templates that are out of the index
// (NOINDEXED_MARKETING_PAGES in lib/seo/indexability-contract.js): each one
// stays live with "noindex, follow" in its route rule and its meta robots,
// leaves every sitemap and every list of indexable pages, keeps the shared
// footer and its canonical 301, and carries out either a noindex verdict of
// the audit or a switching page of the comparisons ('host verdict 1').
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { INDEXED_SWITCH_PAGE_SLUGS, comparisonPages, comparisonSwitchPages } from '../../data/seo/comparison-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  LEGACY_MARKETING_REDIRECTS,
  NOINDEXED_MARKETING_PAGES,
  NOINDEXED_MARKETING_PATHS,
  NOINDEX_ROUTE_RULE_PATTERNS,
  OWNER_SWEEP_APPROVAL,
  RETIRED_MARKETING_PATHS,
  SITEMAP_EXCLUDE_PATTERNS,
  isNoindexedMarketingPath,
  pathIsDisallowedByProductionRobots,
  pathIsInSitemapExclude,
  pathIsIndexableMarketingRoute,
  routeRendersSharedSiteFooter,
} from '../../lib/seo/indexability-contract.js'
import { canonicalMarketingLocation } from '../../lib/seo/internal-ref.js'
import { verdictsJsonPath } from '../../scripts/seo/helpful-content-verdicts-md.mjs'

const clientRoot = fileURLToPath(new URL('../..', import.meta.url))
const repoRoot = resolve(clientRoot, '..')
const nuxtConfig = readFileSync(join(clientRoot, 'nuxt.config.ts'), 'utf8')
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The page file that renders a path, and whether that page is live.
const pageOf = (path: string) => {
  if (path.startsWith('/solutions/')) {
    return {
      file: 'pages/solutions/[slug].vue',
      live: solutionPages.some((page: { slug: string }) => `/solutions/${page.slug}` === path),
    }
  }
  if (path.startsWith('/blog/')) {
    return {
      file: 'pages/blog/[slug].vue',
      live: blogPosts.some((post: { slug: string }) => `/blog/${post.slug}` === path),
    }
  }
  if (path.startsWith('/compare/')) {
    return {
      file: 'pages/compare/[slug].vue',
      live: comparisonSwitchPages.some((page: { slug: string }) => `/compare/${page.slug}` === path),
    }
  }
  const file = [`pages${path}.vue`, `pages${path}/index.vue`].find((candidate) => existsSync(join(clientRoot, candidate)))
  return { file, live: Boolean(file) }
}

describe('NOINDEXED_MARKETING_PAGES', () => {
  const entries = Object.entries(NOINDEXED_MARKETING_PAGES)

  it('is frozen, and its paths are derived from it', () => {
    expect(Object.isFrozen(NOINDEXED_MARKETING_PAGES)).toBe(true)
    expect(NOINDEXED_MARKETING_PATHS).toEqual(Object.keys(NOINDEXED_MARKETING_PAGES))
    expect(isNoindexedMarketingPath('/solutions/__not-listed__')).toBe(false)
  })

  it.each(entries)('%s is approved and logged', (path, entry) => {
    expect(Object.isFrozen(entry)).toBe(true)
    expect(path).toMatch(/^\/[a-z0-9][a-z0-9/-]*[a-z0-9]$/)
    expect(path.startsWith('/templates/'), 'a template is listed in NOINDEXED_TEMPLATES').toBe(false)
    // The Owner's-list item that approved it, a switching page of the
    // comparisons, or the owner's decisions of 26 Nov 2026 (the tax and
    // National Insurance guides, until a professional reviews them).
    expect(['item 9', 'host verdict 1', OWNER_SWEEP_APPROVAL]).toContain(entry.approval)
    expect(entry.decision).toMatch(/^docs\/seo\/decision-log\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/)
    const decisionPath = join(repoRoot, entry.decision)
    expect(existsSync(decisionPath), entry.decision).toBe(true)
    expect(readFileSync(decisionPath, 'utf8'), `${entry.decision} records ${path}`).toContain(path)
  })

  it.each(entries)('%s stays live and says "noindex, follow" in its header and its meta robots', (path) => {
    const { file, live } = pageOf(path)
    expect(live, 'its page stays live').toBe(true)
    expect(readFileSync(join(clientRoot, file!), 'utf8'), `${file} gives it meta robots`).toContain('isNoindexedMarketingPath(')
    expect(isNoindexedMarketingPath(path)).toBe(true)
    expect(isNoindexedMarketingPath(`${path}/`)).toBe(true)
    // The rule keeps the family's cache and adds the header to the cached copy.
    expect(nuxtConfig).toMatch(new RegExp(
      `'${escapeRegExp(path)}':\\s*\\{swr:\\s*\\d+,\\s*headers:\\s*\\{'X-Robots-Tag':\\s*'noindex, follow'\\}\\}`,
    ))
    expect(NOINDEX_ROUTE_RULE_PATTERNS).toContain(path)
  })

  it.each(entries)('%s leaves the sitemap but stays crawlable, with its footer and canonical 301', (path) => {
    expect(SITEMAP_EXCLUDE_PATTERNS).toContain(path)
    expect(pathIsInSitemapExclude(path)).toBe(true)
    expect(pathIsIndexableMarketingRoute(path)).toBe(false)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).not.toContain(path)
    // A page that goes entirely is a 301 or a 410, never a noindex.
    expect(RETIRED_MARKETING_PATHS).not.toContain(path)
    expect(Object.keys(LEGACY_MARKETING_REDIRECTS)).not.toContain(path)
    // A crawler that cannot fetch the URL never reads the noindex.
    expect(pathIsDisallowedByProductionRobots(path)).toBe(false)
    expect(routeRendersSharedSiteFooter({ path })).toBe(true)
    expect(routeRendersSharedSiteFooter({ path: `${path}/` })).toBe(true)
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${path}/?ref=internal`))).toBe(path)
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${path}`))).toBeNull()
  })
})

describe('the audit records behind NOINDEXED_MARKETING_PAGES', () => {
  const audit = JSON.parse(readFileSync(verdictsJsonPath, 'utf8'))
  const records = new Map<string, any>(audit.pages.map((page: any) => [page.path, page]))
  const byApproval = (approval: string) => Object.entries(NOINDEXED_MARKETING_PAGES)
    .filter(([, entry]) => entry.approval === approval)
    .map(([path]) => path)

  it.each(byApproval('item 9'))('%s carries out a noindex verdict of the audit', (path) => {
    expect(records.get(path)?.verdict).toBe('noindex')
  })
})

// A /compare page rewritten on Formy's facts, for a reader moving from the
// product it names, stays out of the index, except the six the owner put
// back on 26 and 28 Nov 2026 (INDEXED_SWITCH_PAGE_SLUGS). The decision log has a row
// for each page, with the product's host and a source link.
describe('switching pages of the comparisons ("host verdict 1")', () => {
  const switchPaths = Object.entries(NOINDEXED_MARKETING_PAGES)
    .filter(([, entry]) => entry.approval === 'host verdict 1')
    .map(([path]) => path)

  it('lists every switching page outside the index, and no comparison', () => {
    expect(switchPaths.sort()).toEqual(comparisonSwitchPages
      .filter((page: { slug: string }) => !INDEXED_SWITCH_PAGE_SLUGS.includes(page.slug))
      .map((page: { slug: string }) => `/compare/${page.slug}`).sort())
    for (const page of comparisonPages) expect(isNoindexedMarketingPath(`/compare/${page.slug}`), page.slug).toBe(false)
    for (const slug of INDEXED_SWITCH_PAGE_SLUGS) {
      expect(isNoindexedMarketingPath(`/compare/${slug}`), slug).toBe(false)
      expect(pathIsInSitemapExclude(`/compare/${slug}`), slug).toBe(false)
      expect(nuxtConfig).not.toMatch(new RegExp(`'/compare/${escapeRegExp(slug)}':\\s*\\{swr:\\s*\\d+,\\s*headers`))
    }
  })

  it.each(comparisonSwitchPages.map((page: any) => [page.slug, page]))('/compare/%s is a switching page whose log names its host', (slug, page: any) => {
    expect(page.kind).toBe('switch')
    expect(page.hostVerdict).toBe(1)
    const log = readFileSync(join(repoRoot, 'docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md'), 'utf8')
    const pathPattern = new RegExp(`/compare/${escapeRegExp(slug)}(?![a-z0-9-])`)
    const row = log.split('\n').find((line) => line.startsWith('|') && pathPattern.test(line))
    expect(row, `the log's table has a row for /compare/${slug}`).toBeTruthy()
    const host = new URL(page.vendorLinks[0].href).hostname.replace(/^www\./, '')
    expect(row, `the row names ${host}`).toContain(host)
    expect(row, 'the row carries a source link').toMatch(/https:\/\/[^ |]+/)
  })
})
