import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import keywordMap from '../../data/seo/keyword-map.json'
import templateIndustries from '../../data/forms/templates/industries.json'
import templateTypes from '../../data/forms/templates/types.json'
import { ownTemplateContentHe as templateContentHe } from '../support/template-content.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { helpArticles } from '../../data/help/catalog.js'
import { PUBLISHED_INTEGRATION_SLUGS, pathIsInSitemapExclude } from '../../lib/seo/indexability-contract.js'
import { changelogMonths } from '../../lib/changelog.js'
import { guides } from '../../data/guides/catalog.js'
import { developerDocs } from '../../data/developers/catalog.js'

// Board row 58. `keyword-map.json` is not just documentation: every
// `primaryTarget` is inspected against the URL Inspection API on every
// `npm run seo:index:monitor` run as the `commercial` tier — "the pages the
// business has declared it wants to rank". A target that is not a real route
// therefore produces a permanent false alarm, and it is indistinguishable from
// a genuine never-crawled page: a 404 and a live-but-uncrawled URL both inspect
// as "URL is unknown to Google" (see the trap documented in
// `scripts/seo/gsc-index-monitor.mjs`).
//
// That is exactly what happened. `/templates/industries` sat in this file as a
// primaryTarget for months while returning HTTP 404 — there is no
// `pages/templates/industries/index.vue`, only `[slug].vue` — so it was never
// in the sitemap, was never crawled, and was reported as a never-crawled
// commercial target on every run. These guards make that class of mistake fail
// in CI instead of in a weekly report.
const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// Template detail slugs, from the same committed sources
// `sitemap.js#getLocalTemplateDetailUrls` builds `/templates/{slug}` from, so
// the guard and the sitemap cannot drift apart.
const templateDetailSlugs = new Set<string>(Object.keys(templateContentHe as Record<string, unknown>))

// A static route exists when Nuxt has a page file for it — `pages/x/y.vue` or
// `pages/x/y/index.vue`. `/templates/industries` has neither, which is the
// whole point of this file.
const hasPageFile = (path: string): boolean => {
  const segments = path.replace(/^\/+|\/+$/g, '').split('/')
  if (!segments[0]) return existsSync(resolve(clientRoot, 'pages/index.vue'))
  return existsSync(resolve(clientRoot, `pages/${segments.join('/')}.vue`))
    || existsSync(resolve(clientRoot, `pages/${segments.join('/')}/index.vue`))
}

export const keywordTargetResolves = (path: string): boolean => {
  if (typeof path !== 'string' || !path.startsWith('/')) return false
  if (path === '/') return hasPageFile('/')

  let match: RegExpMatchArray | null
  if ((match = path.match(/^\/templates\/types\/([^/]+)$/))) {
    return Object.hasOwn(templateTypes as Record<string, unknown>, match[1])
  }
  if ((match = path.match(/^\/templates\/industries\/([^/]+)$/))) {
    return Object.hasOwn(templateIndustries as Record<string, unknown>, match[1])
  }
  // `/templates/israeli-government-forms` and `/templates/survey-templates` are
  // static pages that shadow `/templates/[slug]`, so the page file wins first.
  if ((match = path.match(/^\/templates\/([^/]+)$/))) {
    return hasPageFile(path) || templateDetailSlugs.has(match[1])
  }
  if ((match = path.match(/^\/blog\/([^/]+)$/))) {
    return blogPosts.some((post: { slug: string }) => post.slug === match![1])
  }
  if ((match = path.match(/^\/solutions\/([^/]+)$/))) {
    return solutionPages.some((page: { slug: string }) => page.slug === match![1])
  }
  if ((match = path.match(/^\/compare\/([^/]+)$/))) {
    return comparisonPages.some((page: { slug: string }) => page.slug === match![1])
  }
  // `/integrations/[slug]` serves the bundled guides only; any other slug is a
  // 404, so a keyword may target only a published one.
  if ((match = path.match(/^\/integrations\/([^/]+)$/))) {
    return PUBLISHED_INTEGRATION_SLUGS.includes(match[1])
  }
  // `/help/[slug]` serves the help catalog's articles only.
  if ((match = path.match(/^\/help\/([^/]+)$/))) {
    return helpArticles.some((article: { slug: string }) => article.slug === match![1])
  }
  // `/changelog/[month]` serves only the months that have entries
  // (client/data/changelog); any other month is a 404.
  if ((match = path.match(/^\/changelog\/([^/]+)$/))) {
    return changelogMonths().some((month: { slug: string }) => month.slug === match![1])
  }
  // `/guides/[slug]` serves the workflow-guide catalog's guides only.
  if ((match = path.match(/^\/guides\/([^/]+)$/))) {
    return guides.some((guide: { slug: string }) => guide.slug === match![1])
  }
  // `/developers/[slug]` serves the developer-docs catalog's pages only.
  if ((match = path.match(/^\/developers\/([^/]+)$/))) {
    return developerDocs.some((doc: { slug: string }) => doc.slug === match![1])
  }
  return hasPageFile(path)
}

const clusters = keywordMap.clusters as Array<{
  id: string
  primaryTarget: string
  status?: string
  keywords?: Array<{ keyword: string, target: string, status: string }>
}>

// A cluster marked `status: "planned"` registers the owner of an intent before
// its page exists, so a parallel writer knows which URL a query belongs to
// before building it (docs/seo/intent-registry-2026-10.md). It is the only
// kind of cluster whose primaryTarget may not resolve yet.
const isPlannedCluster = (cluster: { status?: string }): boolean => cluster.status === 'planned'

describe('keyword-map targets resolve to routes that exist', () => {
  it.each([
    ['טופס 135', '/templates/form-135'],
    ['יצירת טופס הצהרת בריאות', '/templates/health-declaration-form-template'],
    ['סוגי הצהרת בריאות', '/blog/health-declaration-form'],
    ['החזר מס 2026', '/templates/form-135'],
  ])('keeps the intended canonical destination for %s', (keyword, target) => {
    const matches = clusters.flatMap((cluster) => cluster.keywords ?? [])
      .filter((entry) => entry.keyword === keyword)
    expect(matches.length).toBeGreaterThan(0)
    expect([...new Set(matches.map((entry) => entry.target))]).toEqual([target])
    expect(keywordTargetResolves(target)).toBe(true)
  })

  it('resolves nothing for the category namespaces that are not routes', () => {
    // Both are directories of `[slug].vue` pages with no index page, and both
    // return HTTP 404 in production (verified 2026-07-31). If either ever
    // becomes a real page this assertion is the one to update — deliberately,
    // not by accident.
    expect(keywordTargetResolves('/templates/industries')).toBe(false)
    expect(keywordTargetResolves('/templates/types')).toBe(false)
    // Sanity: the resolver says yes to the real routes around them.
    expect(keywordTargetResolves('/templates')).toBe(true)
    expect(keywordTargetResolves('/templates/industries/human_resources_forms')).toBe(true)
    expect(keywordTargetResolves('/templates/types/legal_forms')).toBe(true)
    expect(keywordTargetResolves('/templates/israeli-government-forms')).toBe(true)
    expect(keywordTargetResolves('/templates/form-101')).toBe(true)
    expect(keywordTargetResolves('/tools/signature-maker')).toBe(true)
    expect(keywordTargetResolves('/solutions/forms-for-schools')).toBe(true)
  })

  it('points every cluster primaryTarget at a route that exists', () => {
    const offenders = clusters
      .filter((cluster) => !isPlannedCluster(cluster) && !keywordTargetResolves(cluster.primaryTarget))
      .map((cluster) => `${cluster.id} -> ${cluster.primaryTarget}`)
    expect(
      offenders,
      `keyword-map primaryTargets that do not resolve to a route (seo:index:monitor inspects every one of these as a commercial target):\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('promotes a planned cluster in the same commit that ships its page', () => {
    // seo:index:monitor leaves planned clusters out of the commercial tier, so a
    // shipped page still marked planned would never be inspected — and the
    // registry would go on telling the next writer the page does not exist.
    const offenders = clusters
      .filter((cluster) => isPlannedCluster(cluster) && keywordTargetResolves(cluster.primaryTarget))
      .map((cluster) => `${cluster.id} -> ${cluster.primaryTarget}`)
    expect(
      offenders,
      `these pages now exist, so their clusters are no longer planned. In keyword-map.json delete the cluster's "status": "planned" and set each keyword that targets the page to "status": "live":\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('keeps every keyword of a planned cluster planned while its page is unbuilt', () => {
    const offenders = clusters
      .filter(isPlannedCluster)
      .flatMap((cluster) => (cluster.keywords ?? [])
        .filter((entry) => entry.target === cluster.primaryTarget && entry.status !== 'planned')
        .map((entry) => `${cluster.id} :: "${entry.keyword}" is ${entry.status}`))
    expect(offenders, `keywords claiming an unbuilt page as live:\n${offenders.join('\n')}`).toEqual([])
  })

  it('points every live keyword target at a route that exists', () => {
    // `planned` and `backlog` keywords are allowed to name a page that has not
    // been built yet — that is what those statuses are for. `live` claims the
    // page is shipped, so it has to be.
    const offenders = clusters.flatMap((cluster) =>
      (cluster.keywords ?? [])
        .filter((entry) => entry.status === 'live' && !keywordTargetResolves(entry.target))
        .map((entry) => `${cluster.id} :: "${entry.keyword}" -> ${entry.target}`),
    )
    expect(
      offenders,
      `live keyword targets that do not resolve to a route:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('never makes a noindexed or sitemap-excluded URL a primaryTarget', () => {
    // A commercial target that the site itself keeps out of the index (e.g. one
    // of the 51 pruned `/templates/types/*` hubs) would be reported as a
    // problem forever, and the block is intentional. Pick a different owner for
    // the cluster instead of un-pruning the URL.
    const offenders = clusters
      .filter((cluster) => pathIsInSitemapExclude(cluster.primaryTarget))
      .map((cluster) => `${cluster.id} -> ${cluster.primaryTarget}`)
    expect(
      offenders,
      `primaryTargets excluded from the sitemap:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('keeps the "טפסים לפי תחום" cluster on the live /templates hub', () => {
    // Row 58: this cluster owned `/templates/industries`, a 404. It was NOT
    // rebuilt as a page — measured over the property's entire GSC history
    // (2026-01-01..2026-07-28, all countries, 3,760 distinct queries) zero
    // queries contain "לפי תחום", all 60 `/templates/industries/{slug}` URLs
    // are already crawled and indexed, and `/templates` already server-renders
    // a link to every one of them. A hub page would have been a fourth listing
    // of the same 60 links with no query of its own to rank for.
    const cluster = clusters.find((entry) => entry.id === 'industry')
    expect(cluster).toBeDefined()
    expect(cluster!.primaryTarget).toBe('/templates')
  })
})
