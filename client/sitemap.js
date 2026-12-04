import { readdirSync, readFileSync } from 'node:fs'
import templateIndustries from './data/forms/templates/industries.json'
import templateTypes from './data/forms/templates/types.json'
import { solutionPages } from './data/seo/solution-pages.js'
import { indexableComparePages } from './data/seo/comparison-pages.js'
import { blogPosts } from './data/seo/blog-posts.js'
import { howToVideos } from './data/seo/how-to-videos.js'
import { helpArticles } from './data/help/catalog.js'
import { CHANGELOG_MONTHS } from './data/changelog/index.js'
import { publishedCustomerStories } from './data/customers/index.js'
import { customerStoryPath } from './lib/customers/customer-story.js'
import { guides } from './data/guides/catalog.js'
import { developerDocs } from './data/developers/catalog.js'
import { publishedReports } from './data/reports/index.js'
import { REPORTS_PATH, reportPath } from './lib/reports/signing-report.js'
import { pathIsInSitemapExclude, PUBLISHED_INTEGRATION_SITEMAP_ENTRIES, SITEMAP_EXCLUDE_PATTERNS, STATIC_MARKETING_SITEMAP_ENTRIES } from './lib/seo/indexability-contract.js'
import { SITEMAP_LASTMOD_FLOOR, SITEMAP_VIDEO_SOURCE, howToVideoSitemapSource, templateVideoSitemapSource } from './lib/seo/video-sitemap.js'
import { SITEMAP_ORIGIN_IMAGES } from './lib/seo/image-sitemap.js'
import { readTemplatePageOverride, readTemplateVideo } from './lib/templates/template-page-validation.js'
import { ownTemplateHeContent, readTemplateContentFiles, templateContentEntry } from './lib/templates/template-content-files.mjs'
import { isFormyOwned } from './lib/templates/formy-owned.js'
import { templateDescriptionImages } from './lib/templates/template-description-images.js'
import { israelMidnightIso } from './lib/video/media-time.js'

// Unknown modification dates must stay unknown, not become the build time.
const STATIC_LASTMOD = null

// Read the git-derived map written during the build and shipped in the image.
// If it is unavailable, omit unknown dates instead of dating every URL from
// the container's filesystem timestamps.
function loadGeneratedLastmodMap() {
  try {
    const raw = readFileSync(new URL('./data/seo/lastmod.generated.json', import.meta.url), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const GENERATED_LASTMOD = loadGeneratedLastmodMap()

const GENERATED_PAGE_LASTMOD = GENERATED_LASTMOD?.pages && typeof GENERATED_LASTMOD.pages === 'object'
  ? GENERATED_LASTMOD.pages
  : {}

// An absent per-URL date is unknown. A different page's family date or a
// checkout/build mtime is not evidence that this page's content changed.
function staticMarketingPageLastmod(path) {
  return normalizeLastmod(GENERATED_PAGE_LASTMOD[path])
}

const GENERATED_ENTRY_LASTMOD = GENERATED_LASTMOD?.entries && typeof GENERATED_LASTMOD.entries === 'object'
  ? GENERATED_LASTMOD.entries
  : {}

function entryLastmod(path) {
  return normalizeLastmod(GENERATED_ENTRY_LASTMOD[path])
}

// Newest of the author-declared date and the date the entry's own data last
// changed in git. Never older than either input, so no URL's lastmod regresses.
function newestLastmod(...values) {
  let newest = null
  for (const value of values) {
    if (!value) continue
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) continue
    const iso = parsed.toISOString()
    if (!newest || iso > newest) newest = iso
  }
  return newest
}

// Per-post freshness: the newest of the author-declared updatedAt/publishedAt
// and the commit where that post's own entry last changed. Measured on this
// repo 2026-07-31, 46 of 55 posts had been edited after their declared
// updatedAt — several rewritten the same day the sitemap still advertised them
// as two months stale — so the declared date alone systematically under-reports
// freshness. Taking the newer of the two never moves a date backwards.
function blogPostLastmod(slug, rawDate) {
  const authored = newestLastmod(rawDate)
  const fromGit = GENERATED_ENTRY_LASTMOD[`/blog/${slug}`]
  return newestLastmod(authored, fromGit)
}

// The optional per-template files (client/data/templates/README.md): a
// tutorial video and a page override, each named by its template's slug.
// Each is validated exactly as the page validates it, so a file the page
// ignores puts no video and no date into the sitemap either.
function readTemplatePageFiles(directory, read) {
  const dir = new URL(`./data/templates/${directory}/`, import.meta.url)
  let fileNames
  try {
    fileNames = readdirSync(dir).filter((fileName) => fileName.endsWith('.json')).sort()
  } catch {
    return new Map()
  }
  const files = new Map()
  for (const fileName of fileNames) {
    const slug = fileName.slice(0, -'.json'.length)
    try {
      const value = read(JSON.parse(readFileSync(new URL(fileName, dir), 'utf8')), { slug })
      if (value) files.set(slug, value)
      else console.warn(`[sitemap] ignoring invalid data/templates/${directory}/${fileName}`)
    } catch (error) {
      console.warn(`[sitemap] ignoring unreadable data/templates/${directory}/${fileName}:`, error?.message || String(error))
    }
  }
  return files
}

const TEMPLATE_PAGE_FILES = {
  videos: readTemplatePageFiles('videos', readTemplateVideo),
  overrides: readTemplatePageFiles('pages', readTemplatePageOverride),
}

// A template page changes when its catalog entry or one of its own files
// changes in git (both in the generated entry date), and an editor's review
// (`last_reviewed` in its page override) dates it as well, as does an owned
// template's `revamped_at` (`owned`: its content file). The newest wins, so a
// review never moves the date backwards. That date is also the entry's
// floor: the API source lists the same URL dated by its catalog row alone,
// and its entry wins the merge, so without the floor an edit to the
// template's own files would be masked by an older row date. Every template
// listed here has a content file of its own, so every dated entry carries
// one. Its tutorial rides along as a <video:video> source that
// server/plugins/sitemap-videos.js resolves at run time. The images the
// template shows inside its description (`content`: its templateContentEntry)
// ride along the same way, for server/plugins/sitemap-images.js.
export function buildLocalTemplateDetailSitemapEntry(slug, { videos, overrides, owned = null, content = null } = TEMPLATE_PAGE_FILES) {
  const video = videos.get(slug)
  const images = content ? templateDescriptionImages(slug, content, overrides.get(slug)) : []
  const lastReviewed = overrides.get(slug)?.last_reviewed
  const revampedAt = isFormyOwned(owned) ? owned.revamped_at : null
  const entry = buildTemplateDetailSitemapEntry(
    slug,
    newestLastmod(
      entryLastmod(`/templates/${slug}`),
      lastReviewed ? israelMidnightIso(lastReviewed) : null,
      revampedAt ? israelMidnightIso(revampedAt) : null,
    ),
  )
  return {
    ...entry,
    ...(entry.lastmod ? { [SITEMAP_LASTMOD_FLOOR]: entry.lastmod } : {}),
    ...(video ? { [SITEMAP_VIDEO_SOURCE]: templateVideoSitemapSource(video) } : {}),
    ...(images.length ? { [SITEMAP_ORIGIN_IMAGES]: images } : {}),
  }
}
function normalizeSlug(value) {
  if (value === null || value === undefined) return null
  const normalized = String(value).trim().replace(/^\/+|\/+$/g, '')
  return normalized || null
}

function normalizeLastmod(value, fallback = STATIC_LASTMOD) {
  if (!value) return fallback
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString()
}

function dedupeUrls(urls) {
  const seen = new Set()
  return urls.filter((entry) => {
    if (!entry || typeof entry.url !== 'string') return false
    if (seen.has(entry.url)) return false
    seen.add(entry.url)
    return true
  })
}

export default {
  exclude: SITEMAP_EXCLUDE_PATTERNS,
  // Every registered page is classified by the contract tests. Automatic
  // discovery must not publish a new utility route or invent its lastmod.
  excludeAppSources: true,
  // API configuration is injected at runtime in ECS, after this file is built.
  sources: ['/__sitemap__/api-urls'],
  cacheMaxAgeSeconds: 60 * 60 * 2, // 2 hours
  // Unknown dates remain absent; the module must not replace them with the
  // production container's build time.
  autoLastmod: false,
  defaults: {
    changefreq: 'weekly',
    priority: 0.7,
  },
  xslColumns: [
    { label: 'URL', width: '50%' },
    { label: 'Last Modified', select: 'sitemap:lastmod', width: '25%' },
    { label: 'Priority', select: 'sitemap:priority', width: '12.5%' },
    { label: 'Change Frequency', select: 'sitemap:changefreq', width: '12.5%' }
  ],
  urls: async () => {
    const urls = [
      ...getStaticMarketingUrls(),
      ...getLocalTemplateDetailUrls(),
      ...getTemplateIndustriesUrls(),
      ...getTemplateTypesUrls(),
      ...getIntegrationsUrls(),
    ]

    return dedupeUrls(urls).filter((entry) => !pathIsInSitemapExclude(entry.url))
  }
}

function getStaticMarketingUrls () {
  return [
    ...STATIC_MARKETING_SITEMAP_ENTRIES.map((entry) => ({
      ...entry,
      lastmod: staticMarketingPageLastmod(entry.url),
    })),
    ...solutionPages.map((page) => ({
      url: `/solutions/${page.slug}`,
      changefreq: 'monthly',
      priority: 0.9,
      lastmod: entryLastmod(`/solutions/${page.slug}`),
    })),
    ...indexableComparePages.map((page) => ({
      url: `/compare/${page.slug}`,
      changefreq: 'monthly',
      priority: 0.85,
      lastmod: entryLastmod(`/compare/${page.slug}`),
    })),
    ...blogPosts.map((post) => ({
      url: `/blog/${post.slug}`,
      changefreq: 'monthly',
      priority: 0.8,
      lastmod: blogPostLastmod(post.slug, post.updatedAt || post.publishedAt),
    })),
    ...getHowToVideoUrls(),
    ...getHelpArticleUrls(),
    ...getCustomerStoryUrls(),
    ...getChangelogDigestUrls(),
    ...getGuideUrls(),
    ...getDeveloperDocUrls(),
    ...getReportUrls(),
  ]
}

// Original data reports (plan item #39), one URL per published production
// dataset (client/data/reports/index.js; none yet). Dated like a changelog
// digest: the newer of the day it was published and the last commit to its
// own entry.
// The /reports index joins them once there is a report to list, dated by the
// newest of its reports.
export function getReportUrls (reports = publishedReports()) {
  const entries = reports.map((report) => ({
    url: reportPath(report.dataset.slug),
    changefreq: 'yearly',
    priority: 0.6,
    lastmod: newestLastmod(
      israelMidnightIso(report.modifiedAt ?? report.publishedAt),
      entryLastmod(reportPath(report.dataset.slug)),
    ),
  }))
  if (!entries.length) return entries
  return [
    { url: REPORTS_PATH, changefreq: 'monthly', priority: 0.5, lastmod: newestLastmod(...entries.map((entry) => entry.lastmod)) },
    ...entries,
  ]
}

// The developer docs (plan item #32), one URL per catalog entry, each dated by
// its own catalog entry and its own page file (scripts/generate-sitemap-lastmod.mjs).
export function getDeveloperDocUrls () {
  return developerDocs.map((doc) => ({
    url: `/developers/${doc.slug}`,
    changefreq: 'monthly',
    priority: 0.6,
    lastmod: entryLastmod(`/developers/${doc.slug}`),
  }))
}

// The workflow guides (plan item #29), one URL per catalog entry, each dated by
// its own catalog entry and its own body file (scripts/generate-sitemap-lastmod.mjs).
export function getGuideUrls () {
  return guides.map((guide) => ({
    url: `/guides/${guide.slug}`,
    changefreq: 'monthly',
    priority: 0.75,
    lastmod: entryLastmod(`/guides/${guide.slug}`),
  }))
}

// The help-center articles, one URL per catalog entry, each dated by its own
// catalog entry and its own body file (scripts/generate-sitemap-lastmod.mjs).
export function getHelpArticleUrls () {
  return helpArticles.map((article) => ({
    url: `/help/${article.slug}`,
    changefreq: 'monthly',
    priority: 0.7,
    lastmod: entryLastmod(`/help/${article.slug}`),
  }))
}

// One digest per month with entries (/changelog/<yyyy-mm>, plan item #33),
// dated by the newer of its declared `updatedAt` (midnight in Israel) and the
// last commit that changed its own month file, so a digest that gains an entry
// is re-dated and its siblings are not.
export function getChangelogDigestUrls (months = CHANGELOG_MONTHS) {
  return months
    .filter((month) => Array.isArray(month?.entries) && month.entries.length > 0)
    .map((month) => ({
      url: `/changelog/${month.slug}`,
      changefreq: 'monthly',
      priority: 0.5,
      lastmod: newestLastmod(
        month.updatedAt ? israelMidnightIso(month.updatedAt) : null,
        entryLastmod(`/changelog/${month.slug}`),
      ),
    }))
}

// Customer stories (plan item #40), one URL per story a real business approved
// in writing (client/data/customers/index.js; none yet). Dated like a changelog
// digest: the newer of the story's own date (updatedAt, else publishedAt) and
// the last commit to its entry.
export function getCustomerStoryUrls (stories = publishedCustomerStories()) {
  return stories.map((story) => ({
    url: customerStoryPath(story.slug),
    changefreq: 'yearly',
    priority: 0.6,
    lastmod: newestLastmod(
      israelMidnightIso(story.updatedAt || story.publishedAt),
      entryLastmod(customerStoryPath(story.slug)),
    ),
  }))
}

function getTemplateTypesUrls () {
  return Object.values(templateTypes).map((feature) => {
    return {
      url: `/templates/types/${feature.slug}`,
      changefreq: 'monthly',
      priority: 0.8,
      lastmod: entryLastmod(`/templates/types/${feature.slug}`),
    }
  }).filter((entry) => !pathIsInSitemapExclude(entry.url))
}

// One watch page per how-to video, with its <video:video> entry. The entry is
// attached here as a source and resolved by server/plugins/sitemap-videos.js:
// @nuxtjs/sitemap leaves `video:thumbnail_loc` relative, which is invalid, and
// the site origin and the asset CDN are only known at run time.
export function getHowToVideoUrls () {
  return howToVideos.map((video) => ({
    url: `/videos/${video.slug}`,
    changefreq: 'monthly',
    priority: 0.75,
    lastmod: entryLastmod(`/videos/${video.slug}`),
    [SITEMAP_VIDEO_SOURCE]: howToVideoSitemapSource(video),
  }))
}

// Every template with Hebrew content of its own (data/templates/content/),
// except an owned template its file unlists.
function getLocalTemplateDetailUrls () {
  const files = readTemplateContentFiles()
  const ownedFile = slug => (isFormyOwned(files.get(slug)) ? files.get(slug) : null)
  const slugs = Object.keys(ownTemplateHeContent(files))
    .filter((slug) => ownedFile(slug)?.template.publicly_listed !== false)

  return Array.from(new Set(slugs.map(normalizeSlug).filter(Boolean)))
    .map((slug) => buildLocalTemplateDetailSitemapEntry(slug, {
      ...TEMPLATE_PAGE_FILES,
      owned: ownedFile(slug),
      content: templateContentEntry(files, slug),
    }))
    .filter((entry) => !pathIsInSitemapExclude(entry.url))
}

export function buildTemplateDetailSitemapEntry (slug, lastmod = entryLastmod(`/templates/${slug}`)) {
  const isHighPriorityGovernmentForm = slug === 'form-101'
    || slug === 'form-116'
    || slug === 'form-119'
    || slug === 'form-135'
    || slug === 'form-250'
    || slug === 'form-501'
    || slug === 'form-1345'
    || slug === 'form-1346'
    || slug === 'form-5329'
    || slug === 'form-6101'

  return {
    url: `/templates/${slug}`,
    changefreq: isHighPriorityGovernmentForm ? 'weekly' : 'monthly',
    priority: isHighPriorityGovernmentForm ? 0.9 : 0.8,
    lastmod,
  }
}

function getTemplateIndustriesUrls () {
  return Object.values(templateIndustries).map((feature) => {
    return {
      url: `/templates/industries/${feature.slug}`,
      changefreq: 'monthly',
      priority: 0.8,
      lastmod: entryLastmod(`/templates/industries/${feature.slug}`),
    }
  })
}

// The published integration guides, straight from the committed contract.
// Every guide is bundled with the app, so this list is the whole family: a
// guide is added or retired by a reviewed edit to PUBLISHED_INTEGRATION_SLUGS,
// never by an HTTP call.
function getIntegrationsUrls () {
  return PUBLISHED_INTEGRATION_SITEMAP_ENTRIES
    .filter((entry) => !pathIsInSitemapExclude(entry.url))
    .map((entry) => ({
      ...entry,
      lastmod: entryLastmod(entry.url),
    }))
}
