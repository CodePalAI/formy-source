#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { solutionPages } from '../data/seo/solution-pages.js'
import { indexableComparePages } from '../data/seo/comparison-pages.js'
import { blogPosts } from '../data/seo/blog-posts.js'
import { howToVideoCatalog } from '../data/seo/how-to-videos.catalog.js'
import { LEGACY_MARKETING_REDIRECTS } from '../lib/seo/internal-ref.js'
import { createAuditFetch } from './seo/audit-transport.mjs'
import {
  INDEXABILITY_NEGATIVE_CONTROL_PATHS,
  INDEXABLE_STATIC_MARKETING_PATHS,
  NOINDEXED_MARKETING_PATHS,
  NOINDEXED_TEMPLATE_PATHS,
  PUBLISHED_INTEGRATION_PATHS,
  RETIRED_MARKETING_PATHS,
  getCrawlableNoindexRobots,
  isNoindexedMarketingPath,
  isPrunedTemplateIndustrySlug,
  isPrunedTemplateTypeSlug,
  normalizeOrigin,
  normalizePath,
  pathIsDisallowedByRobotsRules,
  pathIsInSitemapExclude,
} from '../lib/seo/indexability-contract.js'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const clientRoot = path.resolve(scriptDir, '..')
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

const rawBaseUrl = process.env.SEO_AUDIT_BASE_URL || (isMain ? process.argv[2] : '')
if (!rawBaseUrl && isMain) {
  console.error('Usage: SEO_AUDIT_BASE_URL=https://formy.co.il npm run audit:seo:indexability')
  console.error('Optional: SEO_AUDIT_EXPECT_ORIGIN=https://formy.co.il SEO_AUDIT_DYNAMIC_SAMPLE_LIMIT=5')
  process.exit(1)
}

const baseUrl = new URL(rawBaseUrl || 'https://formy.co.il')
const expectedOrigin = normalizeOrigin(
  process.env.SEO_AUDIT_EXPECT_ORIGIN || process.env.NUXT_PUBLIC_APP_URL || baseUrl.origin,
)
const dynamicSampleLimit = parseInteger(process.env.SEO_AUDIT_DYNAMIC_SAMPLE_LIMIT, 5)
const requireDynamicSamples = process.env.SEO_AUDIT_REQUIRE_DYNAMIC_SAMPLES === 'true' || baseUrl.hostname === 'formy.co.il'
const requestTimeoutMs = parseInteger(process.env.SEO_AUDIT_TIMEOUT_MS, 20000)
const auditFetch = createAuditFetch({
  expectedOrigin,
  fetchOrigin: baseUrl.origin,
  requestHost: process.env.SEO_AUDIT_REQUEST_HOST || '',
  delayMs: process.env.SEO_AUDIT_DELAY_MS || 0,
})

const failures = []
const warnings = []
const rows = []

const templateTypes = readJson('data/forms/templates/types.json')
const templateIndustries = readJson('data/forms/templates/industries.json')

function isNoindexedPath(pagePath) {
  return isNoindexedMarketingPath(pagePath) || NOINDEXED_TEMPLATE_PATHS.includes(normalizePath(pagePath))
}

const requiredIndexablePaths = dedupe([
  ...INDEXABLE_STATIC_MARKETING_PATHS,
  // Audited as a required set, not sampled from the sitemap: sampling made the
  // audit fail open, so a sitemap that had already dropped all eight
  // integration URLs still passed. Every one of them must be advertised and
  // indexable.
  ...PUBLISHED_INTEGRATION_PATHS,
  // A redirect may land on a noindexed page (a template or feature page out
  // of the index, live and followed); that one is audited below as noindexed.
  ...Object.values(LEGACY_MARKETING_REDIRECTS).filter((pagePath) => !isNoindexedPath(pagePath)),
  // A noindexed solution page or blog post (NOINDEXED_MARKETING_PAGES) is
  // audited below as noindexed instead.
  ...solutionPages.map((page) => `/solutions/${page.slug}`).filter((pagePath) => !isNoindexedMarketingPath(pagePath)),
  ...indexableComparePages.map((page) => `/compare/${page.slug}`),
  ...blogPosts.map((post) => `/blog/${post.slug}`).filter((pagePath) => !isNoindexedMarketingPath(pagePath)),
  ...howToVideoCatalog.map((video) => `/videos/${video.slug}`),
  // Rows 8 + 44: the pruned type hubs are intentionally noindexed and out of
  // the sitemap, so they must not be asserted as indexable here.
  ...Object.values(templateTypes)
    .filter((entry) => entry?.slug && !isPrunedTemplateTypeSlug(entry.slug))
    .map((entry) => `/templates/types/${entry.slug}`),
  ...Object.values(templateIndustries)
    .filter((entry) => entry?.slug && !isPrunedTemplateIndustrySlug(entry.slug))
    .map((entry) => `/templates/industries/${entry.slug}`),
])

export async function runAudit() {
  failures.length = 0
  warnings.length = 0
  rows.length = 0
  const robotsResponse = await fetchText('/robots.txt')
  if (robotsResponse.status !== 200) {
    failures.push(`/robots.txt returned ${robotsResponse.status}`)
  }
  const robotsRules = parseRobotsUserAgentStarRules(robotsResponse.body)
  if (!robotsResponse.body.split(/\r?\n/).some((line) => line.trim() === `Sitemap: ${expectedOrigin}/sitemap.xml`)) {
    failures.push('/robots.txt does not advertise the canonical sitemap URL')
  }

  const sitemapPaths = await collectSitemapPaths('/sitemap.xml')
  for (const sitemapPath of sitemapPaths) {
    if (pathIsDisallowedByRobotsRules(sitemapPath, robotsRules)) {
      failures.push(`${sitemapPath} is advertised in the sitemap but disallowed by robots.txt`)
    }
  }

  const templateDetailSamples = takeFirst(
    Array.from(sitemapPaths).filter(isTemplateDetailPath),
    dynamicSampleLimit,
  )

  if (!templateDetailSamples.length) {
    const message = 'No template detail samples found in sitemap'
    if (requireDynamicSamples) failures.push(message)
    else warnings.push(message)
  }

  for (const pagePath of dedupe([...requiredIndexablePaths, ...templateDetailSamples])) {
    await auditIndexablePage(pagePath, { sitemapRequired: true, robotsRules, sitemapPaths })
  }

  for (const pagePath of INDEXABILITY_NEGATIVE_CONTROL_PATHS) {
    await auditBlockedControl(pagePath, { sitemapPaths, robotsRules })
  }

  for (const pagePath of [...NOINDEXED_TEMPLATE_PATHS, ...NOINDEXED_MARKETING_PATHS]) {
    await auditNoindexedPage(pagePath, { sitemapPaths, robotsRules })
  }

  for (const [source, destination] of Object.entries(LEGACY_MARKETING_REDIRECTS)) {
    for (const suffix of ['', '/?ref=seo_audit&utm_source=seo-audit']) {
      const pagePath = `${source}${suffix}`
      const expectedLocation = `${destination}${suffix ? '?utm_source=seo-audit' : ''}`
      const response = await fetchText(pagePath)
      const location = response.headers.get('location')
      if (response.status !== 301 || location !== expectedLocation) {
        failures.push(`${pagePath} must 301 in one hop to ${expectedLocation}; got ${response.status} ${location || ''}`)
      }
      if (/\b(?:noindex|none)\b/i.test(response.headers.get('x-robots-tag') || '')) {
        failures.push(`${pagePath} has X-Robots-Tag noindex on a marketing redirect`)
      }
      if (pathIsDisallowedByRobotsRules(pagePath, robotsRules)) {
        failures.push(`${pagePath} is disallowed by robots.txt; crawlers must be able to follow its redirect`)
      }
    }
  }

  // A retired page answers 410 Gone itself, never a 301 or the page it was.
  for (const retiredPath of RETIRED_MARKETING_PATHS) {
    for (const suffix of ['', '/?ref=seo_audit&utm_source=seo-audit']) {
      const pagePath = `${retiredPath}${suffix}`
      const response = await fetchText(pagePath)
      if (response.status !== 410) {
        failures.push(`${pagePath} is retired and must answer 410; got ${response.status} ${response.headers.get('location') || ''}`.trim())
      }
    }
    if (pathIsDisallowedByRobotsRules(retiredPath, robotsRules)) {
      failures.push(`${retiredPath} is disallowed by robots.txt; crawlers must be able to see its 410`)
    }
  }

  if (rows.length) console.table(rows)
  if (warnings.length) {
    console.warn('\nWarnings:')
    for (const warning of warnings) console.warn(`- ${warning}`)
  }

  if (failures.length) {
    console.error('\nIndexability audit failed:')
    for (const failure of failures) console.error(`- ${failure}`)
  } else {
    console.log(`Indexability audit passed for ${baseUrl.origin}`)
  }
  return { failures: [...failures], warnings: [...warnings], rows: [...rows] }
}

if (isMain) {
  const result = await runAudit()
  if (result.failures.length) process.exitCode = 1
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(path.resolve(clientRoot, relativePath), 'utf8'))
}

function parseInteger(value, fallback) {
  const parsed = Number.parseInt(String(value || ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function dedupe(values) {
  return Array.from(new Set(values.filter(Boolean)))
}

function takeFirst(values, limit) {
  return values.slice(0, limit)
}

async function fetchText(pagePath) {
  const url = new URL(pagePath, baseUrl)
  try {
    const response = await auditFetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(requestTimeoutMs),
      headers: { 'User-Agent': 'FormyIndexabilityAudit/1.0' },
    })
    return {
      ok: response.ok,
      status: response.status,
      url: response.url,
      headers: response.headers,
      body: await response.text(),
    }
  } catch (error) {
    failures.push(`${url.pathname} failed to fetch: ${error?.message || String(error)}`)
    return { ok: false, status: 0, url: String(url), headers: new Headers(), body: '' }
  }
}

async function collectSitemapPaths(pagePath, depth = 0, seen = new Set(), seenUrls = new Set()) {
  if (depth > 2 || seen.has(pagePath)) {
    failures.push(`${pagePath} exceeds sitemap nesting limits or forms a cycle`)
    return new Set()
  }
  seen.add(pagePath)

  const response = await fetchText(pagePath)
  const paths = new Set()
  if (response.status !== 200) {
    failures.push(`${pagePath} returned ${response.status}`)
    return paths
  }

  const locs = parseXmlLocs(response.body)
  const isSitemapIndex = /<sitemapindex[\s>]/i.test(response.body)

  if (isSitemapIndex) {
    for (const loc of locs) {
      const nestedUrl = parseSitemapLocation(loc, pagePath)
      if (!nestedUrl) continue
      const nestedPaths = await collectSitemapPaths(nestedUrl.pathname, depth + 1, seen, seenUrls)
      for (const nestedPath of nestedPaths) paths.add(nestedPath)
    }
    return paths
  }

  const entries = Array.from(response.body.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi), (match) => match[1])
  if (!/<urlset[\s>]/i.test(response.body) || !entries.length) {
    failures.push(`${pagePath} is not a populated XML sitemap`)
  }
  for (const entry of entries) {
    const entryLocs = parseXmlLocs(entry)
    if (entryLocs.length !== 1) {
      failures.push(`${pagePath} contains an entry without exactly one loc`)
      continue
    }
    const locUrl = parseSitemapLocation(entryLocs[0], pagePath)
    if (!locUrl) continue
    if (seenUrls.has(locUrl.href)) failures.push(`${pagePath} repeats sitemap URL ${locUrl.href}`)
    seenUrls.add(locUrl.href)
    if (pathIsInSitemapExclude(locUrl.pathname)) {
      failures.push(`${locUrl.pathname} is excluded by the indexability contract but advertised in the sitemap`)
    }
    const lastmod = matchFirst(entry, /<lastmod>([\s\S]*?)<\/lastmod>/i)
    const modifiedAt = Date.parse(lastmod)
    if (!lastmod || !Number.isFinite(modifiedAt) || modifiedAt > Date.now() + 300000) {
      failures.push(`${locUrl.pathname} has a missing, invalid, or future sitemap lastmod`)
    }
    paths.add(locUrl.pathname)
  }
  return paths
}

function parseSitemapLocation(loc, pagePath) {
  try {
    const url = new URL(loc)
    if (url.origin !== expectedOrigin || url.username || url.password || url.search || url.hash || url.pathname !== normalizePath(url.pathname)) {
      failures.push(`${pagePath} contains a noncanonical sitemap URL: ${loc}`)
      return null
    }
    return url
  } catch {
    failures.push(`${pagePath} contains an invalid absolute sitemap URL: ${loc}`)
    return null
  }
}

function parseXmlLocs(xml) {
  return Array.from(xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi), (match) => decodeXmlEntity(match[1].trim()))
}

function decodeXmlEntity(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function parseRobotsUserAgentStarRules(robotsTxt) {
  const lines = robotsTxt.split(/\r?\n/)
  const rules = { allow: [], disallow: [] }
  let appliesToStar = false
  let readingRules = false

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*/, '').trim()
    if (!line) continue
    const [rawKey, ...rawValueParts] = line.split(':')
    const key = rawKey.trim().toLowerCase()
    const value = rawValueParts.join(':').trim()

    if (key === 'user-agent') {
      if (readingRules) {
        appliesToStar = false
        readingRules = false
      }
      appliesToStar ||= value === '*'
      continue
    }

    if (key === 'allow' || key === 'disallow') {
      readingRules = true
      if (appliesToStar && value) rules[key].push(value)
    }
  }

  return rules
}

async function auditIndexablePage(pagePath, { sitemapRequired, robotsRules, sitemapPaths }) {
  const response = await fetchText(pagePath)
  const htmlMeta = parseHtmlMeta(response.body)
  const robotsHeader = response.headers.get('x-robots-tag') || ''
  const robotsMeta = htmlMeta.robots || ''
  const disallowedByRobots = pathIsDisallowedByRobotsRules(pagePath, robotsRules)
  const inSitemap = sitemapPaths.has(normalizePath(pagePath))
  const row = { path: pagePath, status: response.status, sitemap: inSitemap ? 'yes' : 'no', robots: 'indexable' }

  if (response.status !== 200) {
    failures.push(`${pagePath} returned ${response.status}; expected 200 without a redirect`)
    row.robots = 'bad-status'
  }

  if (/\b(?:noindex|none)\b/i.test(robotsHeader)) {
    failures.push(`${pagePath} has X-Robots-Tag noindex`)
    row.robots = 'header-noindex'
  }

  if (/\b(?:noindex|none)\b/i.test(robotsMeta)) {
    failures.push(`${pagePath} has meta robots noindex`)
    row.robots = 'meta-noindex'
  }

  if (disallowedByRobots) {
    failures.push(`${pagePath} is disallowed by robots.txt`)
    row.robots = 'robots-blocked'
  }

  if (sitemapRequired && !inSitemap) {
    failures.push(`${pagePath} is missing from sitemap.xml`)
  }

  if (!htmlMeta.title) failures.push(`${pagePath} is missing <title>`)
  if (!htmlMeta.description) failures.push(`${pagePath} is missing meta description`)
  if (!htmlMeta.canonical) failures.push(`${pagePath} is missing canonical link`)
  if (!htmlMeta.ogTitle) failures.push(`${pagePath} is missing og:title`)
  if (!htmlMeta.ogDescription) failures.push(`${pagePath} is missing og:description`)
  if (!response.headers.get('content-type')?.includes('text/html')) failures.push(`${pagePath} did not return HTML`)
  if (htmlMeta.canonicals.length !== 1) failures.push(`${pagePath} must have exactly one canonical link`)

  if (htmlMeta.canonical) {
    try {
      const canonicalUrl = new URL(decodeXmlEntity(htmlMeta.canonical))
      if (canonicalUrl.href !== `${expectedOrigin}${normalizePath(pagePath)}`) {
        failures.push(`${pagePath} canonical ${htmlMeta.canonical} must equal ${expectedOrigin}${normalizePath(pagePath)}`)
      }
    } catch {
      failures.push(`${pagePath} canonical must be an absolute HTTP(S) URL`)
    }
  }

  rows.push(row)
}

async function auditBlockedControl(pagePath, { sitemapPaths, robotsRules }) {
  const response = await fetchText(pagePath)
  const htmlMeta = parseHtmlMeta(response.body)
  const robotsHeader = response.headers.get('x-robots-tag') || ''
  const robotsMeta = htmlMeta.robots || ''
  const hasNoindex = /\b(?:noindex|none)\b/i.test(`${robotsHeader}, ${robotsMeta}`)
  const isBlocked = response.status < 500 && (
    [401, 403, 404, 410].includes(response.status)
    || hasNoindex
  )
  const inSitemap = sitemapPaths.has(normalizePath(pagePath))
  const row = { path: pagePath, status: response.status, sitemap: inSitemap ? 'yes' : 'no', robots: isBlocked ? 'blocked' : 'indexable' }

  if (getCrawlableNoindexRobots(pagePath)) {
    const disallowedByRobots = pathIsDisallowedByRobotsRules(pagePath, robotsRules)
    row.robots = disallowedByRobots ? 'robots-blocked' : hasNoindex ? 'noindex' : 'indexable'
    if (response.status !== 200) {
      row.robots = 'bad-status'
      failures.push(`${pagePath} returned ${response.status}; expected 200 for a crawlable noindex entry page`)
    }
    if (!hasNoindex) {
      failures.push(`${pagePath} has no effective noindex directive; public entry pages must stay out of search`)
    }
    if (disallowedByRobots) {
      failures.push(`${pagePath} is disallowed by robots.txt; crawlers must be able to read its noindex`)
    }
  } else if (!isBlocked) {
    failures.push(`${pagePath} has no effective noindex or unavailable status; robots.txt alone does not prevent indexing`)
  }
  if (pagePath.includes('__missing-') && ![404, 410].includes(response.status)) {
    failures.push(`${pagePath} must return 404 or 410 for missing content; got ${response.status}`)
  }

  if (inSitemap) {
    failures.push(`${pagePath} is blocked but still present in sitemap.xml`)
  }
  rows.push(row)
}

// A template the audit took out of the index stays live for its readers: it
// answers 200 with "noindex, follow" in both its X-Robots-Tag and its meta
// robots, stays crawlable so the noindex can be read, and is in no sitemap.
async function auditNoindexedPage(pagePath, { sitemapPaths, robotsRules }) {
  const response = await fetchText(pagePath)
  const htmlMeta = parseHtmlMeta(response.body)
  const inSitemap = sitemapPaths.has(normalizePath(pagePath))
  const row = { path: pagePath, status: response.status, sitemap: inSitemap ? 'yes' : 'no', robots: 'noindex' }

  if (response.status !== 200) {
    const kind = pagePath.startsWith('/templates/') ? 'template' : 'page'
    failures.push(`${pagePath} returned ${response.status}; a noindexed ${kind} stays live with 200`)
    row.robots = 'bad-status'
  }
  for (const [source, robots] of [['X-Robots-Tag', response.headers.get('x-robots-tag') || ''], ['meta robots', htmlMeta.robots]]) {
    if (!isNoindexFollow(robots)) {
      failures.push(`${pagePath} must send "noindex, follow" in its ${source}; got "${robots}"`)
      row.robots = 'not-noindex-follow'
    }
  }
  if (pathIsDisallowedByRobotsRules(pagePath, robotsRules)) {
    failures.push(`${pagePath} is disallowed by robots.txt; crawlers must be able to read its noindex`)
    row.robots = 'robots-blocked'
  }
  if (inSitemap) {
    failures.push(`${pagePath} is noindexed but still present in sitemap.xml`)
  }
  rows.push(row)
}

function isNoindexFollow(robots) {
  const directives = String(robots || '').toLowerCase().split(/[\s,]+/)
  return directives.includes('noindex') && !directives.includes('nofollow') && !directives.includes('none')
}

function parseHtmlMeta(html) {
  const title = stripHtmlTags(matchFirst(html, /<title[^>]*>([\s\S]*?)<\/title>/i))
  const metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi), (match) => match[0])
  const linkTags = Array.from(html.matchAll(/<link\b[^>]*>/gi), (match) => match[0])

  const description = findMetaContent(metaTags, 'name', 'description')
  const robots = metaTags.filter((tag) => ['robots', 'googlebot'].includes(getAttribute(tag, 'name').toLowerCase()))
    .map((tag) => getAttribute(tag, 'content')).join(', ')
  const ogTitle = findMetaContent(metaTags, 'property', 'og:title')
  const ogDescription = findMetaContent(metaTags, 'property', 'og:description')
  const canonicals = linkTags
    .filter((tag) => getAttribute(tag, 'rel').toLowerCase().split(/\s+/).includes('canonical'))
    .map((tag) => getAttribute(tag, 'href'))
  const canonical = canonicals[0] || ''

  return { title, description, robots, ogTitle, ogDescription, canonical, canonicals }
}

function matchFirst(value, regex) {
  const match = value.match(regex)
  return match ? match[1].trim() : ''
}

function stripHtmlTags(value) {
  return value.replace(/<[^>]*>/g, '').trim()
}

function findMetaContent(tags, attrName, attrValue) {
  const target = attrValue.toLowerCase()
  for (const tag of tags) {
    const value = getAttribute(tag, attrName)?.toLowerCase()
    if (value === target) return getAttribute(tag, 'content') || ''
  }
  return ''
}

function getAttribute(tag, attrName) {
  const pattern = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*["']([^"']*)["']`, 'i')
  return tag.match(pattern)?.[1] || ''
}

function isTemplateDetailPath(pagePath) {
  const normalizedPagePath = normalizePath(pagePath)
  if (!normalizedPagePath.startsWith('/templates/')) return false
  if (normalizedPagePath.startsWith('/templates/types/')) return false
  if (normalizedPagePath.startsWith('/templates/industries/')) return false
  if (normalizedPagePath === '/templates/my-templates') return false
  return normalizedPagePath.split('/').length === 3
}