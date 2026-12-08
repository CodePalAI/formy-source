#!/usr/bin/env node
// Internal-link audit for Formy marketing surfaces.
//
// Goal: keep the Hebrew SEO content graph healthy by catching two classes of
// problems before they ship:
//   1. Broken internal links — a marketing page links to a /features, /solutions,
//      /compare, /blog, /templates, /tools, /help, /guides, /developers, /videos,
//      /authors or /changelog URL that does not resolve to a real page.
//   2. Orphan pages — an indexable marketing page that no other marketing surface
//      links to (weak internal linking hurts crawl + ranking).
//
// It is intentionally dependency-free and reads the same data files that drive
// the live pages, so the audit stays in sync with what actually renders.
//
// Usage:
//   node scripts/seo/internal-link-audit.mjs           # human report, exits 1 on broken links
//   node scripts/seo/internal-link-audit.mjs --json     # machine-readable report
//   node scripts/seo/internal-link-audit.mjs --strict   # also exit 1 when orphans are found
//   node scripts/seo/internal-link-audit.mjs --min 3 --fail-under  # exit 1 on under-linked pages

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  pathIsIndexableMarketingRoute,
} from '../../lib/seo/indexability-contract.js'
import { canonicalMarketingLocation } from '../../lib/seo/internal-ref.js'
import { capabilityDirectoryLinks, resolveAvailability, resolveOwner } from '../../lib/seo/capability-directory.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { localTemplatePage } from '../../lib/templates/template-capability-index.js'
import { templateCapabilityChips } from '../../lib/templates/template-capability-chips.js'
import { integrationsDirectoryLinks } from '../../lib/integrations/directory.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { helpArticles } from '../../data/help/catalog.js'
import { HELP_CATEGORIES } from '../../data/help/categories.js'
import { AUTHOR_IDS, getAuthor } from '../../data/authors.js'
import { CHANGELOG_FEED_PATH, changelogMonths, monthPath, neighbourMonths, resolveEntryLinks } from '../../lib/changelog.js'
import { guides } from '../../data/guides/catalog.js'
import { developerDocs } from '../../data/developers/catalog.js'
// The catalog, not data/seo/how-to-videos.js: that module also imports the
// recorded timeline as JSON, which plain Node cannot load without a bundler.
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import { buildTemplateVideoGuides } from '../../lib/templates/template-video-guides.js'
import { OWNED_OFFICIAL_FORM_GUIDES, TEMPLATE_GUIDE_BYLINES } from '../../data/seo/template-guide-bylines.js'
import { ownTemplateHeContent, readTemplateContentFiles, readTemplateVideoFiles } from '../../lib/templates/template-content-files.mjs'
import { resolveInheritedProse } from '../../lib/templates/localized-template-prose.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const clientRoot = resolve(__dirname, '../..')

const read = (relPath) => {
  const full = resolve(clientRoot, relPath)
  return existsSync(full) ? readFileSync(full, 'utf8') : ''
}

const collectFiles = (directory, extension) => {
  if (!existsSync(directory)) return []

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(directory, entry.name)
    if (entry.isDirectory()) return collectFiles(fullPath, extension)
    return entry.name.endsWith(extension) ? [fullPath] : []
  })
}

const uniq = (arr) => [...new Set(arr)]
const stripTrailingSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p)
const normalize = (p) => stripTrailingSlash(String(p || '').split(/[?#]/)[0].trim())

// --- Build the set of routes that are known to resolve -----------------------


const featurePages = readdirSync(resolve(clientRoot, 'pages/features'))
  .filter((f) => f.endsWith('.vue') && f !== 'index.vue')
  .map((f) => `/features/${f.replace(/\.vue$/, '')}`)

const solutionRoutes = solutionPages.map((p) => `/solutions/${p.slug}`)
const compareRoutes = comparisonPages.map((p) => `/compare/${p.slug}`)
const blogRoutes = blogPosts.map((p) => `/blog/${p.slug}`)
// Help-center articles (data/help/catalog.js). Each is gated like the landing
// families: the hub, its sibling articles and its capability page link it.
const helpRoutes = helpArticles.map((article) => `/help/${article.slug}`)
// Workflow guides (plan item #29, data/guides/catalog.js). Each is gated like
// the landing families: the hub, its sibling guides and the capability,
// solution and blog pages of its process link it.
const guideRoutes = guides.map((guide) => `/guides/${guide.slug}`)
// Developer docs (plan item #32, data/developers/catalog.js). Each is gated like
// the landing families: the hub, its sibling pages and the capability pages
// whose technical side it documents link it.
const developerRoutes = developerDocs.map((doc) => `/developers/${doc.slug}`)
// How-to video watch pages (data/seo/how-to-videos.catalog.js). Linked from
// the /videos hub, the feature pages that embed the clip, the capability
// directory and the help articles that point at it. A watch page is the home
// of a clip that its feature page also plays, so like a changelog digest it is
// gated against being an orphan (VIDEO_MIN_INBOUND), and the report lists the
// ones below the landing threshold so they can be linked from where they help.
const videoRoutes = howToVideoCatalog.map((video) => `/videos/${video.slug}`)
const VIDEO_MIN_INBOUND = 1
// Author pages (data/authors.js). Each is reached from the bylines on the pages
// that author wrote, so the audit models those bylines below and gates the page
// on AUTHOR_MIN_INBOUND distinct sources.
const authorRoutes = AUTHOR_IDS.map((id) => getAuthor(id).path).sort()
const AUTHOR_MIN_INBOUND = 3
// The changelog (plan item #33): /changelog and one digest per month with
// entries (lib/changelog.js). The hub must keep CHANGELOG_MIN_INBOUND distinct
// sources besides its own digests; a digest must never be an orphan.
const changelogMonthList = changelogMonths()
const changelogMonthSlugs = new Set(changelogMonthList.map((month) => month.slug))
const changelogDigestRoutes = changelogMonthList.map((month) => monthPath(month.slug))
const changelogRoutes = ['/changelog', ...changelogDigestRoutes]
const CHANGELOG_MIN_INBOUND = 3
// The hubs the header menu (data/site-navigation.js), the footer and llms.txt
// send readers to (plan item #11). Each keeps HUB_MIN_INBOUND distinct inbound
// sources outside its own family (a help article linking /help is the hub's
// own page talking), so no hub hangs on the site-wide menu alone.
const HUB_ROUTES = ['/features', '/templates', '/integrations', '/solutions', '/compare', '/tools', '/blog', '/videos', '/help', '/guides', '/developers', '/changelog']
const HUB_MIN_INBOUND = 3
const toolRoutes = readdirSync(resolve(clientRoot, 'pages/tools'))
  .filter((f) => f.endsWith('.vue') && f !== 'index.vue')
  .map((f) => `/tools/${f.replace(/\.vue$/, '')}`)
  .sort()

const indexableToolRoutes = INDEXABLE_STATIC_MARKETING_PATHS.map(normalize)
  .filter((route) => route.startsWith('/tools/'))
  .sort()
const missingToolPages = indexableToolRoutes.filter((route) => !toolRoutes.includes(route))
const unindexedToolPages = toolRoutes.filter((route) => !indexableToolRoutes.includes(route))

// Highest-intent tools from the signature, payroll and business-document
// clusters. The /tools hub may count as one source; the HTML sitemap never does.
const PRIORITY_TOOL_SLUGS = [
  'signature-maker',
  'signature-verification',
  'tax-credit-points-calculator',
  'work-hours-calculator',
  'price-quote-generator',
]
const PRIORITY_TOOL_MIN_INBOUND = 3
const priorityToolRoutes = PRIORITY_TOOL_SLUGS.map((slug) => `/tools/${slug}`)

// Money templates — the highest-commercial-value template detail pages (the SEO
// "money" pages). The orphan / under-linked model below only gates landing
// families (features/solutions/compare/blog); generic /templates/* detail pages
// are deliberately NOT all gated because hundreds are thin, API-seeded forms.
// We curate the money set explicitly so the audit can guarantee each one keeps
// at least MONEY_TEMPLATE_MIN_INBOUND distinct inbound contextual links from
// high-authority surfaces (gov-forms hub, solutions, blogs, feature pages) —
// internal-link authority is the main lever that moves these pages in GSC.
const MONEY_TEMPLATE_SLUGS = [
  'form-101',
  'form-116',
  'form-119',
  'work-log-form-template',
  'employment-agreement-form-template',
  'rental-agreement-form-template',
]
const MONEY_TEMPLATE_MIN_INBOUND = 3
const moneyTemplateRoutes = MONEY_TEMPLATE_SLUGS.map((slug) => `/templates/${slug}`)

export function buildTemplateLinkGraph(catalogSources, fallbacks = {}) {
  // Match the localizer's entry-level precedence, not a deep merge of stale copy.
  const catalog = Object.assign({}, ...catalogSources)
  const slugs = new Set(Object.keys(catalog))
  const edges = []

  for (const [slug, entry] of Object.entries(catalog)) {
    const description = resolveInheritedProse(entry.description, fallbacks[slug]?.description)
      .replace(/<!--[\s\S]*?-->/g, '')
    const source = new URL(`/templates/${slug}`, 'https://formy.co.il')
    const anchors = description.matchAll(/<a\b[^>]*?\s+href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)

    for (const match of anchors) {
      const href = (match[1] ?? match[2]).trim().replace(/&amp;/gi, '&')
      if (href.startsWith('#')) continue
      if (!URL.canParse(href, source)) {
        throw new Error(`Invalid template link in ${slug}: ${href}`)
      }
      const destination = new URL(href, source)
      if (destination.origin !== source.origin) continue
      const to = normalize(destination.pathname)
      if (to === source.pathname) continue
      edges.push({ from: `pages/templates/[slug].vue#${slug}`, to })
    }
  }

  return { slugs, edges }
}

const templateContentFiles = readTemplateContentFiles()
const templateGraph = buildTemplateLinkGraph(
  [ownTemplateHeContent(templateContentFiles)],
  Object.fromEntries([...templateContentFiles]
    .filter(([, file]) => file.fallback)
    .map(([slug, file]) => [slug, file.fallback])),
)
const templateSlugs = templateGraph.slugs

const collectSlugKey = (relPath) => {
  const text = read(relPath)
  return new Set(uniq([...text.matchAll(/"slug"\s*:\s*"([a-z0-9_-]+)"/g)].map((m) => m[1])))
}
const typeSlugs = collectSlugKey('data/forms/templates/types.json')
const industrySlugs = collectSlugKey('data/forms/templates/industries.json')

// Integration detail pages resolve from the top-level keys of meta.he.js.
const integrationSlugs = new Set(
  uniq(
    [...read('data/integrations/meta.he.js').matchAll(/^\s*'([a-z0-9-]+)'\s*:\s*\{/gm)].map(
      (m) => m[1],
    ),
  ),
)

const staticPaths = new Set(INDEXABLE_STATIC_MARKETING_PATHS.map(normalize))
const indexableRouteNames = new Set([
  ...INDEXABLE_STATIC_MARKETING_PATHS.map((path) => (
    path === '/' ? 'index' : path.replace(/^\/+/, '').replaceAll('/', '-')
  )),
  'solutions-slug',
  'compare-slug',
  'blog-slug',
  'templates-slug',
  'templates-types-slug',
  'templates-industries-slug',
  'integrations-slug',
  'changelog-month',
])

// A path the canonical-marketing middleware permanently redirects. Linking one
// is not "broken" (it resolves after a hop) but it is the exact internal link
// that parks a URL in Google's "Page with redirect" bucket and burns crawl
// budget, so the audit treats it as a defect and names the canonical target.
export const redirectTarget = (link) => {
  const path = normalize(link)
  if (!path.startsWith('/')) return null
  const destination = canonicalMarketingLocation(`https://formy.co.il${path}`)
  return destination && normalize(destination) !== path ? normalize(destination) : null
}

// Resolve a single internal link to true/false (does the target exist?).
export const linkResolves = (link) => {
  const path = normalize(link)
  if (!path.startsWith('/')) return true // external / anchor / mailto handled by caller
  if (redirectTarget(path)) return false
  if (path === '/tools') return true
  if (path.startsWith('/tools/')) return toolRoutes.includes(path)
  if (staticPaths.has(path)) return true
  if (featurePages.includes(path) || path === '/features') return true
  if (solutionRoutes.includes(path)) return true
  if (path === '/compare' || compareRoutes.includes(path)) return true
  if (path === '/blog' || blogRoutes.includes(path)) return true
  if (path === '/integrations') return true
  if (path === '/help' || helpRoutes.includes(path)) return true
  if (path.startsWith('/help/')) return false
  if (path === '/guides' || guideRoutes.includes(path)) return true
  if (path.startsWith('/guides/')) return false
  if (path === '/developers' || developerRoutes.includes(path)) return true
  if (path.startsWith('/developers/')) return false
  if (path === '/videos' || videoRoutes.includes(path)) return true
  if (path.startsWith('/videos/')) return false
  // `/authors` is a namespace with no index page, like /templates/types.
  if (path.startsWith('/authors/')) return authorRoutes.includes(path)
  // The changelog hub, its RSS feed, and one digest per month with entries.
  if (path === '/changelog' || path === CHANGELOG_FEED_PATH) return true

  let m
  if ((m = path.match(/^\/integrations\/([a-z0-9-]+)$/))) return integrationSlugs.has(m[1])
  if ((m = path.match(/^\/changelog\/([^/]+)$/))) return changelogMonthSlugs.has(m[1])

  if (path === '/templates' || path === '/templates/israeli-government-forms') return true
  if ((m = path.match(/^\/templates\/types\/([a-z0-9_-]+)$/))) return typeSlugs.has(m[1])
  if ((m = path.match(/^\/templates\/industries\/([a-z0-9_-]+)$/))) return industrySlugs.has(m[1])
  // Board row 58: /templates/industries and /templates/types are category
  // NAMESPACES, not routes — there is no index.vue for either and both return
  // HTTP 404 in production. This audit used to whitelist /templates/industries
  // as valid, so a link to it would have been reported as healthy while it 404s.
  // Falling through to `return false` is the correct answer for both.
  if ((m = path.match(/^\/templates\/([a-z0-9-]+)$/))) return templateSlugs.has(m[1])

  // Unknown marketing namespace we don't model — treat as broken so it gets eyes.
  return false
}

// --- Collect internal links emitted by marketing surfaces --------------------


// Only audit links into namespaces we can authoritatively resolve.
const AUDITED_PREFIXES = [
  '/features',
  '/solutions',
  '/compare',
  '/blog',
  '/templates',
  '/tools',
  '/pricing',
  '/integrations',
  '/authors',
  '/help',
  '/changelog',
  '/guides',
  '/developers',
  '/videos',
  // Original data reports, published from data/reports/index.js only.
  '/reports',
]
const isAudited = (path) => AUDITED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))

const linkSources = [
  { label: 'data/seo/solution-pages.js', kind: 'data' },
  { label: 'data/seo/comparison-pages.js', kind: 'data' },
  { label: 'data/seo/blog-posts.js', kind: 'data' },
  // /features/repeatable-items renders its related links and template list
  // from its own data module.
  { label: 'data/seo/repeatable-items.js', kind: 'data' },
  // /features/calculated-fields renders its related links and template examples
  // from its own data module.
  { label: 'data/seo/calculated-fields.js', kind: 'data' },
  // /features/prefilled-links renders its related links and template lead
  // items from its own data module.
  { label: 'data/seo/prefilled-links.js', kind: 'data' },
  // /features/quote-acceptance renders its related links, template list and
  // comparison sources from its own data module.
  { label: 'data/seo/quote-acceptance.js', kind: 'data' },
  // /features/form-access-controls renders its related links and template
  // links from its own data module.
  { label: 'data/seo/form-access-controls.js', kind: 'data' },
  // /features/conversion-tracking renders its related links and template list
  // from its own data module.
  { label: 'data/seo/conversion-tracking.js', kind: 'data' },
  // /features/ai-form-assistant renders its related links and template
  // examples from its own data module.
  { label: 'data/seo/ai-form-assistant.js', kind: 'data' },
  // /features/responses-and-exports renders its related links, its tab table
  // and its example templates from its own data module.
  { label: 'data/seo/responses-and-exports.js', kind: 'data' },
  // /features/google-drive-integration renders its related links and the
  // template links of its folder examples from its own data module.
  { label: 'data/seo/google-drive-integration.js', kind: 'data' },
  // /features/barcode-scanner-field renders its related links, its template
  // list and its comparison sources from its own data module.
  { label: 'data/seo/barcode-scanner-field.js', kind: 'data' },
  // The site footer, on every public page (it replaced LandingFooter.vue,
  // which this list kept naming after the file was deleted).
  { label: 'components/global/SiteFooter.vue', kind: 'vue' },
  { label: 'components/global/Navbar.vue', kind: 'vue' },
  // The header menu both headers render, the home page's and the Navbar's
  // (plan item #11): its groups are a data module.
  { label: 'data/site-navigation.js', kind: 'data' },
  // Hub index pages list their children. Some use static `to:` arrays (caught by
  // regex below); the dynamic `v-for` hubs are modelled separately as hubEdges.
  { label: 'pages/features/index.vue', kind: 'vue' },
  // The /integrations directory: its static links (pricing, the capability
  // directory); its cards are modelled as hubEdges below.
  { label: 'pages/integrations/index.vue', kind: 'vue' },
  // Curated commercial hub: a genuine source, unlike the catch-all HTML sitemap.
  { label: 'pages/tools/index.vue', kind: 'vue' },
  // The Israeli gov-forms hub is a high-authority index page that funnels link
  // equity to the gov-form money templates (form-101/116/119/250/1345/5329). It
  // renders them via an inline `relatedTemplates` array of `to: '...'` literals,
  // so the link regex below captures them just like the features hub.
  { label: 'pages/templates/israeli-government-forms.vue', kind: 'vue' },
  // The homepage topic-hubs section (rendered on pages/index.vue — the site's
  // highest-authority page) deep-links the money clusters: the three pillar hubs
  // (signature · gov-forms · tools) plus a band of business-document money
  // templates (employment / rental / work-log / price-quote). Its links live in
  // static `to: '...'` arrays, so the regex captures them and credits those
  // money pages with the homepage as a real, regression-guarded inbound source.
  { label: 'components/landing/LandingTopicHubs.vue', kind: 'vue' },
  // Template detail pages expose contextual calculator/tool recommendations.
  { label: 'pages/templates/[slug].vue', kind: 'vue' },
  // The trust pages that explain who writes the content link the author page.
  { label: 'pages/editorial-policy.vue', kind: 'vue' },
  { label: 'pages/about.vue', kind: 'vue' },
  // The author page links the hubs of what its author writes (its table of
  // content types); its guide and post lists are template-literal links.
  { label: 'pages/authors/tomer-gal.vue', kind: 'vue' },
  // The workflow guides hub: its static links to the help center, the
  // capability directory and the solutions hub; its guide cards are hubEdges.
  { label: 'pages/guides/index.vue', kind: 'vue' },
  // The developer docs hub: its own text (data/developers/hub.js) is modelled
  // below with the pages; its page cards are hubEdges.
  { label: 'pages/developers/index.vue', kind: 'vue' },
]

// Feature pages cross-link each other via "related features" sections — genuine
// contextual links. Scan their bodies too (but NOT pages/sitemap.vue, which is a
// catch-all HTML sitemap that would mask every real orphan).
for (const file of readdirSync(resolve(clientRoot, 'pages/features'))) {
  if (file.endsWith('.vue') && file !== 'index.vue') {
    linkSources.push({ label: `pages/features/${file}`, kind: 'vue' })
  }
}

// Tool detail pages cross-link related calculators and utilities. Only rendered
// `to` links are extracted; canonical and breadcrumb `url` values do not count.
for (const file of readdirSync(resolve(clientRoot, 'pages/tools'))) {
  if (file.endsWith('.vue') && file !== 'index.vue') {
    linkSources.push({ label: `pages/tools/${file}`, kind: 'vue' })
  }
}

// Integration detail bodies (/integrations/*) are real marketing surfaces: each
// walks a visitor through connecting a form to Slack/Zapier/Discord/etc., and
// links out to the dashboard, templates and related integrations. They were
// absent from this list, so a dead `to="/forms"` (no such route — the dashboard
// is /home) shipped on the Slack and Zapier pages and 404'd for every logged-out
// reader on step 1. Scanning them closes that hole.
const integrationsDir = resolve(clientRoot, 'components/pages/integrations')
if (existsSync(integrationsDir)) {
  for (const file of readdirSync(integrationsDir)) {
    if (file.endsWith('.vue')) {
      linkSources.push({ label: `components/pages/integrations/${file}`, kind: 'vue' })
    }
  }
}

const edges = [...templateGraph.edges] // { from, to }

// Help articles render their links from their own body file (the `related`
// list and the [text](/path) links inside the text) and from their catalog
// entry (the capability page and the how-to video). Each article is its own
// source, as it is its own page.
const HELP_TEXT_LINK = /\]\((\/[^)\s]*)\)/g
for (const article of helpArticles) {
  const from = `pages/help/[slug].vue#${article.slug}`
  const body = read(`data/help/articles/${article.slug}.js`)
  const targets = [
    ...[...body.matchAll(/to:\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...body.matchAll(HELP_TEXT_LINK)].map((m) => m[1]),
    article.feature?.to,
    article.video ? `/videos/${article.video}` : null,
    '/help',
  ]
  for (const to of uniq(targets.filter(Boolean).map(normalize))) {
    if (to.startsWith('/')) edges.push({ from, to })
  }
}

// Workflow guides render their links from their own body file: the `related`
// list, the [text](/path) links inside the text, each stage's help article
// (`help: '...'`) and the template cards (`slug: '...'`, rendered as
// /templates/<slug>). Every guide also links its hub (breadcrumb and footer).
// Each guide is its own source, as it is its own page.
for (const guide of guides) {
  const from = `pages/guides/[slug].vue#${guide.slug}`
  const body = read(`data/guides/bodies/${guide.slug}.js`)
  const targets = [
    ...[...body.matchAll(/to:\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...body.matchAll(HELP_TEXT_LINK)].map((m) => m[1]),
    ...[...body.matchAll(/help:\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...body.matchAll(/slug:\s*'([^']+)'/g)].map((m) => `/templates/${m[1]}`),
    '/guides',
    '/pricing',
  ]
  for (const to of uniq(targets.filter(Boolean).map(normalize))) {
    if (to.startsWith('/')) edges.push({ from, to })
  }
}

// Developer docs render their links from their own page file: the [text](/path)
// links inside the text and the `related` list. Every page also links its hub
// (breadcrumb and footer). Each page is its own source, as it is its own page.
// The hub's own text lives in data/developers/hub.js.
for (const doc of developerDocs) {
  const from = `pages/developers/[slug].vue#${doc.slug}`
  const body = read(`data/developers/pages/${doc.slug}.js`)
  const targets = [
    ...[...body.matchAll(/to:\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...body.matchAll(HELP_TEXT_LINK)].map((m) => m[1]),
    '/developers',
  ]
  for (const to of uniq(targets.filter(Boolean).map(normalize))) {
    if (to.startsWith('/')) edges.push({ from, to })
  }
}
// How-to video watch pages render their `related` links and link the /videos
// hub (breadcrumb and footer). Each watch page is its own source, as it is its
// own page.
for (const video of howToVideoCatalog) {
  const from = `pages/videos/[slug].vue#${video.slug}`
  for (const to of uniq([...(video.related || []).map((link) => link.to), '/videos'].map(normalize))) {
    if (to.startsWith('/')) edges.push({ from, to })
  }
}

// A page that embeds a clip (<HowToVideoEmbed slug="...">) links the clip's
// watch page ("לעמוד הסרטון והתמליל המלא"). The slug attribute is all the
// regex below can see of that link, so it is read here.
export const HOW_TO_VIDEO_EMBED = /<HowToVideoEmbed\b[^>]*?\sslug="([^"]+)"/g
for (const fullPath of [...collectFiles(resolve(clientRoot, 'pages'), '.vue'), ...collectFiles(resolve(clientRoot, 'components'), '.vue')]) {
  const from = fullPath.slice(clientRoot.length + 1)
  for (const m of readFileSync(fullPath, 'utf8').matchAll(HOW_TO_VIDEO_EMBED)) edges.push({ from, to: `/videos/${m[1]}` })
}

// The template video guides the /videos hub lists by field, each linking its
// template page and its field's hub (components/pages/videos/TemplateVideoGuides.vue),
// built as the page builds them.
const templateVideoGuideGroups = buildTemplateVideoGuides(readTemplateVideoFiles(), { content: templateContentFiles }).groups

{
  const hubText = read('data/developers/hub.js')
  const targets = [
    ...[...hubText.matchAll(/to:\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...hubText.matchAll(HELP_TEXT_LINK)].map((m) => m[1]),
  ]
  for (const to of uniq(targets.filter(Boolean).map(normalize))) {
    if (to.startsWith('/')) edges.push({ from: 'pages/developers/index.vue', to })
  }
}

// Upgraded industry hubs (plan item #27) render a use-case guide from their own
// data file, data/seo/industry-hubs/<slug>.js, through
// lib/templates/industry-hub-guide.js: each workflow step's template cards
// (and their video anchors, the same page), each capability row's owner page
// and help article, the /features owner pages of what the named templates' own
// forms use (the "built in the forms" table), and the related links. Rows and
// chips resolve exactly as the guide resolves them, with the fallback plan
// matrix, and a row the guide hides as unavailable links nowhere. Each hub is
// its own source, as it is its own page.
const INDUSTRY_HUB_GUIDES_DIR = resolve(clientRoot, 'data/seo/industry-hubs')
export const industryHubGuideSlugs = existsSync(INDUSTRY_HUB_GUIDES_DIR)
  ? readdirSync(INDUSTRY_HUB_GUIDES_DIR).filter((file) => file.endsWith('.js')).map((file) => file.slice(0, -'.js'.length)).sort()
  : []
export const industryHubGuideEdges = []
for (const slug of industryHubGuideSlugs) {
  const { default: guide } = await import(pathToFileURL(resolve(INDUSTRY_HUB_GUIDES_DIR, `${slug}.js`)).href)
  const from = `pages/templates/industries/[slug].vue#${slug}`
  const templateSlugs = uniq((guide.workflow?.steps || []).flatMap((step) => (step.templates || []).map((ref) => ref.slug)))
  const capabilityLinks = (guide.capabilities?.items || []).flatMap((item) => {
    const row = CAPABILITY_ROWS.find((candidate) => candidate.id === item.row)
    if (!row || resolveAvailability(row, {}).status === 'unavailable') return []
    return [resolveOwner(row.owners)?.path, item.help]
  })
  const builtWithOwners = templateSlugs.flatMap((templateSlug) => {
    const structure = localTemplatePage(templateSlug, templateContentFiles.get(templateSlug))?.structure
    return structure ? templateCapabilityChips(structure).map((chip) => chip.owner?.path) : []
  })
  const targets = [
    ...templateSlugs.map((templateSlug) => `/templates/${templateSlug}`),
    ...capabilityLinks,
    ...builtWithOwners,
    ...(guide.related || []).map((link) => link.to),
  ]
  for (const to of uniq(targets.filter(Boolean).map(normalize))) {
    if (to.startsWith('/')) industryHubGuideEdges.push({ from, to })
  }
}
edges.push(...industryHubGuideEdges)

// Match every internal-link spelling we emit, in both data files and .vue files
// (template `to="..."` / `:to="'...'"` and script-block `to: '...'`).
const extractLinks = (text) => [
  ...text.matchAll(/to:\s*'([^']+)'/g),
  ...text.matchAll(/to:\s*"([^"]+)"/g),
  ...text.matchAll(/to="([^"]+)"/g),
  ...text.matchAll(/:to="'([^']+)'"/g),
]

for (const src of linkSources) {
  const text = read(src.label)
  if (!text) continue
  for (const m of extractLinks(text)) {
    const to = normalize(m[1])
    if (to.startsWith('/')) edges.push({ from: src.label, to })
  }
}

// Dynamic hub-index pages render a NuxtLink per child via `v-for` with a
// template-literal `:to`, so the regex above can't see them. Model the listing
// explicitly: each hub links to every one of its children (mirrors what renders).
const hubEdges = [
  ...blogRoutes.map((to) => ({ from: 'pages/blog/index.vue', to })),
  ...compareRoutes.map((to) => ({ from: 'pages/compare/index.vue', to })),
  // The /features capability directory links each capability to its first
  // live owner page, resolved from data/seo/capability-directory.js exactly as
  // the page resolves it.
  ...capabilityDirectoryLinks().map((to) => ({ from: 'pages/features/index.vue', to })),
  // The /integrations directory links each card's buyer page and setup guide,
  // the automation explainer and the "not available" pages, resolved from
  // data/integrations/directory.js exactly as the page resolves them.
  ...integrationsDirectoryLinks().map((to) => ({ from: 'pages/integrations/index.vue', to })),
  // The /help hub lists every article, and the setup guides of its sections.
  ...helpRoutes.map((to) => ({ from: 'pages/help/index.vue', to })),
  // The /guides hub lists every workflow guide.
  ...guideRoutes.map((to) => ({ from: 'pages/guides/index.vue', to })),
  // The /developers hub lists every developer doc.
  ...developerRoutes.map((to) => ({ from: 'pages/developers/index.vue', to })),
  // The /videos hub lists every how-to clip, then every template video guide
  // under its field's hub link.
  ...videoRoutes.map((to) => ({ from: 'pages/videos/index.vue', to })),
  ...uniq(templateVideoGuideGroups.flatMap((group) => [group.hub.path, ...group.guides.map((guide) => guide.path)]))
    .map((to) => ({ from: 'pages/videos/index.vue', to: normalize(to) })),
  ...HELP_CATEGORIES.flatMap((category) => (category.guides || []).map((slug) => ({ from: 'pages/help/index.vue', to: `/integrations/${slug}` }))),
  // /changelog lists every monthly digest, and its "latest" cards link each
  // entry's page. Each digest links its entries' pages (resolved exactly as the
  // page resolves them: the entry's own links, or its /features row's owner),
  // the hub, and the months before and after it.
  ...changelogDigestRoutes.map((to) => ({ from: 'pages/changelog/index.vue', to })),
  ...changelogMonthList.flatMap((month) => {
    const from = `pages/changelog/[month].vue#${month.slug}`
    const { newer, older } = neighbourMonths(month.slug)
    return [
      ...month.entries.flatMap((entry) => resolveEntryLinks(entry).map((link) => ({ from, to: normalize(link.to) }))),
      { from, to: '/changelog' },
      ...[newer, older].filter(Boolean).map((neighbour) => ({ from, to: monthPath(neighbour.slug) })),
    ]
  }),
]
edges.push(...hubEdges)

// On-page "related solutions" / "related comparisons" sections render a sibling
// ring via a template-literal `:to` the regex can't see. Model the same ring
// each detail page emits (pages/solutions/[slug].vue and pages/compare/[slug].vue:
// the next N siblings in catalog order, wrapping) so the graph reflects reality.
const ringEdges = (pages, prefix, count) =>
  pages.flatMap((p, idx) =>
    Array.from({ length: count }, (_, k) => ({
      from: `pages${prefix}/[slug].vue#${p.slug}`,
      to: `${prefix}/${pages[(idx + k + 1) % pages.length].slug}`,
    })),
  )
edges.push(...ringEdges(solutionPages, '/solutions', 4))
edges.push(...ringEdges(comparisonPages, '/compare', 3))

// Bylines render the author link through `:to="author.path"`, which the regex
// cannot see. Model what renders: every blog post (by its `author` id), every
// comparison, every template guide in data/seo/template-guide-bylines.js (the
// owned guides to an official form included), every integration guide, and the
// blog hub's authorship line link the author page.
const bylineEdges = [
  ...blogPosts.flatMap((post) => {
    const author = getAuthor(post.author)
    return author ? [{ from: `pages/blog/[slug].vue#${post.slug}`, to: author.path }] : []
  }),
  ...comparisonPages.map((page) => ({ from: `pages/compare/[slug].vue#${page.slug}`, to: getAuthor('tomer-gal').path })),
  // A guide renders only while its template is not Formy-owned
  // (lib/templates/legacy-template-package.js).
  ...TEMPLATE_GUIDE_BYLINES
    .filter((guide) => templateContentFiles.get(guide.slug)?.origin !== 'formy')
    .map((guide) => ({ from: `pages/templates/[slug].vue#${guide.slug}`, to: getAuthor('tomer-gal').path })),
  // An owned guide to an official form takes the byline from its own list.
  ...OWNED_OFFICIAL_FORM_GUIDES
    .filter((guide) => templateContentFiles.get(guide.slug)?.origin === 'formy')
    .map((guide) => ({ from: `pages/templates/[slug].vue#${guide.slug}`, to: getAuthor('tomer-gal').path })),
  ...[...integrationSlugs].map((slug) => ({ from: `pages/integrations/[slug].vue#${slug}`, to: getAuthor('tomer-gal').path })),
  ...helpArticles
    .filter((article) => article.byline !== false)
    .map((article) => ({ from: `pages/help/[slug].vue#${article.slug}`, to: getAuthor(article.provenance.author).path })),
  { from: 'pages/help/index.vue', to: getAuthor('tomer-gal').path },
  // The workflow guides hub and every guide carry the same byline.
  ...guides.map((guide) => ({ from: `pages/guides/[slug].vue#${guide.slug}`, to: getAuthor(guide.provenance.author).path })),
  { from: 'pages/guides/index.vue', to: getAuthor('tomer-gal').path },
  // The developer docs hub and every page carry the same byline.
  ...developerDocs.map((doc) => ({ from: `pages/developers/[slug].vue#${doc.slug}`, to: getAuthor(doc.provenance.author).path })),
  { from: 'pages/developers/index.vue', to: getAuthor('tomer-gal').path },
  { from: 'pages/blog/index.vue', to: getAuthor('tomer-gal').path },
  // The changelog hub and every monthly digest carry the same byline.
  { from: 'pages/changelog/index.vue', to: getAuthor('tomer-gal').path },
  ...changelogMonthList.map((month) => ({ from: `pages/changelog/[month].vue#${month.slug}`, to: getAuthor('tomer-gal').path })),
]
edges.push(...bylineEdges)

// Rich-text bodies (template descriptions, blog article HTML, category prose)
// emit plain `<a href="/...">` links that the `to:` spellings above cannot see.
// Two of them shipped dead (/solutions/lead-generation, /solutions/appointment-
// scheduling) and one pointed at a template that does not exist, all reported
// healthy by this audit. They are collected into a separate list so they gate
// broken links without inflating the inbound counts the orphan model depends on
// — a catalog body is not the kind of curated source that should retire an
// orphan.
const BODY_LINK_SOURCES = [
  ...[...templateContentFiles.keys()].map((slug) => `data/templates/content/${slug}.json`),
  'data/seo/blog-posts.js',
  'data/seo/solution-pages.js',
  'data/seo/comparison-pages.js',
  'data/forms/templates/types.json',
  'data/forms/templates/industries.json',
]

// `href="/x"` in a .vue/.js body, and `href=\"/x\"` once embedded in a JSON or
// JS string literal.
export const extractBodyLinks = (text) => uniq([
  ...[...text.matchAll(/href=\\?"(\/[^"\\]+)\\?"/g)].map((m) => m[1]),
  ...[...text.matchAll(/href='(\/[^']+)'/g)].map((m) => m[1]),
])

// A template content file's "fallback" is the record a fresh database seeds
// from, kept equal to the row production holds (the API's content-refresh
// tests pin that). The page shows the file's "he" copy over it, so a fallback
// field that "he" replaces never renders, and its links are not the page's.
export const renderedBodyText = (label, text) => {
  if (!label.startsWith('data/templates/content/')) return text
  const file = JSON.parse(text)
  if (!file.fallback || !file.he) return text
  const fallback = Object.fromEntries(Object.entries(file.fallback).filter(([key]) => file.he[key] === undefined))
  return JSON.stringify({ ...file, fallback })
}

const bodyEdges = BODY_LINK_SOURCES.flatMap((label) =>
  extractBodyLinks(renderedBodyText(label, read(label))).map((to) => ({ from: label, to: normalize(to) })),
)

// The Hebrew hub content renders its `templateLinks` and `guideLinks` as
// NuxtLinks on the industry hubs (pages/templates/industries/[slug].vue). They
// are spelled `to: '...'`, which the body scan cannot see, and the file was in
// neither list, so a hub link to a redirected template page shipped through
// this audit. Like the bodies, it gates broken links without inbound credit.
export const HUB_CONTENT_LINK_SOURCES = ['data/forms/templates/meta.he.js']

export const extractHubContentLinks = (text) => uniq(
  [...extractLinks(text).map((m) => m[1]), ...extractBodyLinks(text)]
    .map((to) => normalize(to))
    .filter((to) => to.startsWith('/')),
)

const hubContentEdges = HUB_CONTENT_LINK_SOURCES.flatMap((label) =>
  extractHubContentLinks(read(label)).map((to) => ({ from: label, to })),
)


// --- Report broken links -----------------------------------------------------


export const findBrokenLinks = (candidateEdges) =>
  uniq(
    candidateEdges.flatMap((edge) => {
      const to = normalize(edge.to)
      return isAudited(to) && !linkResolves(to) ? [`${to}\t(from ${edge.from})`] : []
    }),
  ).sort()

const brokenLinks = findBrokenLinks([...edges, ...bodyEdges, ...hubContentEdges])

// --- Report crawlable tracking variants --------------------------------------


const lineHasRefQuery = (line) => {
  return /\bquery\s*:\s*\{[^}\n]*\bref\s*:/.test(line)
    || /\bquery\s*:.*(?:\$?route|route)\.query\.ref/.test(line)
}

const targetFromRefQueryLine = (lines, index) => {
  const line = lines[index]
  const context = lines.slice(Math.max(0, index - 5), index + 1).join('\n')
  const routeNames = [...context.matchAll(/\bname\s*:\s*['"]([^'"]+)['"]/g)]
  const routeName = routeNames.at(-1)?.[1]
  if (routeName && indexableRouteNames.has(routeName)) return `route:${routeName}`

  const literalPaths = [...context.matchAll(/\bpath\s*:\s*['"]([^'"]+)['"]/g)]
  const literalPath = literalPaths.at(-1)?.[1]
  if (literalPath && pathIsIndexableMarketingRoute(literalPath)) return literalPath

  // A dynamic path cannot be proven safe statically. The common `base` helpers
  // build auth/app CTAs and are intentionally allowed; other dynamic targets on
  // marketing pages must use history state instead of a crawlable query.
  const dynamicPath = line.match(/\bpath\s*:\s*([^,}]+),\s*query\s*:/)?.[1]?.trim()
  const isLiteralPath = /^(['"])[^'"]*\1$/.test(dynamicPath || '')
  if (dynamicPath && !isLiteralPath && !/^base(?:\.to)?$/.test(dynamicPath)) return `dynamic:${dynamicPath}`

  return null
}

export const findCrawlableRefLinks = (sources) => {
  const offenders = []

  for (const source of sources) {
    const lines = source.text.split('\n')
    lines.forEach((line, index) => {
      if (!lineHasRefQuery(line)) return
      const target = targetFromRefQueryLine(lines, index)
      if (target) offenders.push(`${source.label}:${index + 1}\t(${target})`)
    })

    for (const match of source.text.matchAll(/['"`](\/[^'"`\s]*[?&]ref=[^'"`\s]*)['"`]/g)) {
      const raw = match[1]
      const path = normalize(raw)
      if (pathIsIndexableMarketingRoute(path)) {
        const line = source.text.slice(0, match.index).split('\n').length
        offenders.push(`${source.label}:${line}\t(${raw})`)
      }
    }
  }

  return uniq(offenders).sort()
}

const crawlableRefSources = [
  ...collectFiles(resolve(clientRoot, 'pages'), '.vue'),
  ...collectFiles(resolve(clientRoot, 'components'), '.vue'),
].map((fullPath) => ({
  label: fullPath.slice(clientRoot.length + 1),
  text: readFileSync(fullPath, 'utf8'),
}))
const crawlableRefLinks = findCrawlableRefLinks(crawlableRefSources)

// --- Report orphan pages -----------------------------------------------------

const landingRoutes = uniq([...featurePages, ...solutionRoutes, ...compareRoutes, ...blogRoutes, ...helpRoutes, ...guideRoutes, ...developerRoutes]).sort()
const orphanCandidates = uniq([...landingRoutes, ...toolRoutes]).sort()

// --- Report under-linked pages ----------------------------------------------
// Beyond "has ≥1 inbound link", count DISTINCT inbound sources per page. Pages
// below the threshold receive little internal authority and tend to stall in
// GSC "crawled – currently not indexed" / low-position states.
const inboundSources = new Map() // route -> Set(from)
// Track inbound sources for the gated landing families, curated money templates
// and priority tools so inboundCountFor() answers for every enforced group.
for (const route of [...orphanCandidates, ...moneyTemplateRoutes, ...priorityToolRoutes, ...authorRoutes, ...changelogRoutes, ...HUB_ROUTES, ...videoRoutes]) {
  if (!inboundSources.has(route)) inboundSources.set(route, new Set())
}
for (const e of edges) {
  const toolSourceMatch = e.from.match(/^pages\/tools\/([a-z0-9-]+)\.vue$/)
  const sourceRoute = toolSourceMatch ? `/tools/${toolSourceMatch[1]}` : null
  if (inboundSources.has(e.to) && sourceRoute !== e.to) inboundSources.get(e.to).add(e.from)
}
const inboundCountFor = (route) => inboundSources.get(route)?.size ?? 0
const inboundSourcesFor = (route) => [...(inboundSources.get(route) ?? [])].sort()
const orphans = orphanCandidates.filter((route) => inboundCountFor(route) === 0)
const toolOrphans = toolRoutes.filter((route) => inboundCountFor(route) === 0)

export const buildUnderLinked = (min) =>
  landingRoutes
    .map((route) => ({ route, inbound: inboundCountFor(route) }))
    .filter((r) => r.inbound > 0 && r.inbound < min)
    .sort((a, b) => a.inbound - b.inbound || a.route.localeCompare(b.route))

// Money-template authority gate. Each curated money template must receive at
// least `min` distinct inbound contextual sources. Unlike buildUnderLinked
// (which excludes 0-inbound orphans — reported separately), this INCLUDES 0 so a
// fully-orphaned money template is also caught here.
export const buildUnderLinkedMoneyTemplates = (min = MONEY_TEMPLATE_MIN_INBOUND) =>
  moneyTemplateRoutes
    .map((route) => ({ route, inbound: inboundCountFor(route) }))
    .filter((r) => r.inbound < min)
    .sort((a, b) => a.inbound - b.inbound || a.route.localeCompare(b.route))

export const buildUnderLinkedPriorityTools = (min = PRIORITY_TOOL_MIN_INBOUND) =>
  priorityToolRoutes
    .map((route) => ({ route, inbound: inboundCountFor(route) }))
    .filter((r) => r.inbound < min)
    .sort((a, b) => a.inbound - b.inbound || a.route.localeCompare(b.route))

// Every author page keeps at least `min` distinct inbound sources: the bylines
// and trust pages that name the author (Google: bylines should lead to more
// information about the author).
export const buildUnderLinkedAuthorPages = (min = AUTHOR_MIN_INBOUND) =>
  authorRoutes
    .map((route) => ({ route, inbound: inboundCountFor(route) }))
    .filter((r) => r.inbound < min)
    .sort((a, b) => a.inbound - b.inbound || a.route.localeCompare(b.route))

// The changelog hub keeps at least `min` distinct inbound sources outside its
// own digests (the pages that tell readers where product news is), and no
// digest is an orphan. Both count 0, unlike buildUnderLinked.
const isChangelogDigestSource = (from) => from.startsWith('pages/changelog/')
export const buildUnderLinkedChangelogPages = (min = CHANGELOG_MIN_INBOUND) => [
  ...(() => {
    const inbound = inboundSourcesFor('/changelog').filter((from) => !isChangelogDigestSource(from)).length
    return inbound < min ? [{ route: '/changelog', inbound }] : []
  })(),
  ...changelogDigestRoutes
    .map((route) => ({ route, inbound: inboundCountFor(route) }))
    .filter((r) => r.inbound < 1),
]

// Video watch pages below `min` distinct inbound sources, weakest first. With
// the default (VIDEO_MIN_INBOUND) that is the orphans, which fail the audit;
// the report also lists the ones below the landing threshold.
export const buildUnderLinkedVideoPages = (min = VIDEO_MIN_INBOUND) =>
  videoRoutes
    .map((route) => ({ route, inbound: inboundCountFor(route) }))
    .filter((r) => r.inbound < min)
    .sort((a, b) => a.inbound - b.inbound || a.route.localeCompare(b.route))

// Every hub keeps at least `min` distinct inbound sources from outside its own
// family: the header menu, the footer and the pages that send readers there.
const isOwnFamilySource = (hub, from) => from.startsWith(`pages${hub}/`)
export const hubInboundSources = (hub) => inboundSourcesFor(hub).filter((from) => !isOwnFamilySource(hub, from))
export const buildUnderLinkedHubs = (min = HUB_MIN_INBOUND) =>
  HUB_ROUTES
    .map((route) => ({ route, inbound: hubInboundSources(route).length }))
    .filter((r) => r.inbound < min)
    .sort((a, b) => a.inbound - b.inbound || a.route.localeCompare(b.route))

// Guard against typos / renamed slugs in the curated money set: every money
// route must resolve to a real template detail page.
const unknownMoneyTemplates = moneyTemplateRoutes.filter((route) => !linkResolves(route)).sort()
const unknownPriorityTools = priorityToolRoutes.filter((route) => !linkResolves(route)).sort()
const toolInboundSources = toolRoutes.map((route) => ({
  route,
  sources: inboundSourcesFor(route),
}))

export const auditResult = {
  featurePages,
  solutionRoutes,
  compareRoutes,
  blogRoutes,
  helpRoutes,
  guideRoutes,
  developerRoutes,
  toolRoutes,
  missingToolPages,
  unindexedToolPages,
  orphanCandidates,
  orphans,
  toolOrphans,
  brokenLinks,
  crawlableRefLinks,
  inboundCountFor,
  toolInboundSources,
  moneyTemplateRoutes,
  unknownMoneyTemplates,
  underLinkedMoneyTemplates: buildUnderLinkedMoneyTemplates(),
  priorityToolRoutes,
  unknownPriorityTools,
  underLinkedPriorityTools: buildUnderLinkedPriorityTools(),
  authorRoutes,
  underLinkedAuthorPages: buildUnderLinkedAuthorPages(),
  changelogRoutes,
  underLinkedChangelogPages: buildUnderLinkedChangelogPages(),
  videoRoutes,
  underLinkedVideoPages: buildUnderLinkedVideoPages(),
  hubRoutes: HUB_ROUTES,
  underLinkedHubs: buildUnderLinkedHubs(),
}

// --- Output ------------------------------------------------------------------


function main() {
  const args = new Set(process.argv.slice(2))
  const asJson = args.has('--json')
  const strict = args.has('--strict')
  const failUnder = args.has('--fail-under')
  const minArgIdx = process.argv.indexOf('--min')
  const min = minArgIdx >= 0 ? Number.parseInt(process.argv[minArgIdx + 1] ?? '3', 10) : 3
  const underLinked = buildUnderLinked(min)
  const underLinkedMoney = buildUnderLinkedMoneyTemplates(MONEY_TEMPLATE_MIN_INBOUND)
  const underLinkedPriorityTools = buildUnderLinkedPriorityTools(PRIORITY_TOOL_MIN_INBOUND)

  const summary = {
    pagesKnown: {
      features: featurePages.length,
      solutions: solutionRoutes.length,
      comparisons: compareRoutes.length,
      blog: blogRoutes.length,
      help: helpRoutes.length,
      guides: guideRoutes.length,
      developers: developerRoutes.length,
      videos: videoRoutes.length,
      tools: toolRoutes.length,
      authors: authorRoutes.length,
      templateSlugs: templateSlugs.size,
      typeSlugs: typeSlugs.size,
      industrySlugs: industrySlugs.size,
    },
    internalLinksScanned: edges.length,
    minInbound: min,
    brokenLinks,
    crawlableRefLinks,
    orphans,
    underLinked,
    moneyTemplates: {
      min: MONEY_TEMPLATE_MIN_INBOUND,
      unknown: unknownMoneyTemplates,
      underLinked: underLinkedMoney,
    },
    authors: {
      min: AUTHOR_MIN_INBOUND,
      routes: authorRoutes,
      underLinked: buildUnderLinkedAuthorPages(AUTHOR_MIN_INBOUND),
    },
    changelog: {
      min: CHANGELOG_MIN_INBOUND,
      routes: changelogRoutes,
      inbound: Object.fromEntries(changelogRoutes.map((route) => [route, inboundCountFor(route)])),
      underLinked: buildUnderLinkedChangelogPages(CHANGELOG_MIN_INBOUND),
    },
    hubs: {
      min: HUB_MIN_INBOUND,
      inbound: Object.fromEntries(HUB_ROUTES.map((route) => [route, hubInboundSources(route).length])),
      underLinked: buildUnderLinkedHubs(HUB_MIN_INBOUND),
    },
    videos: {
      min: VIDEO_MIN_INBOUND,
      inbound: Object.fromEntries(videoRoutes.map((route) => [route, inboundCountFor(route)])),
      orphans: buildUnderLinkedVideoPages(VIDEO_MIN_INBOUND),
      belowLandingThreshold: buildUnderLinkedVideoPages(min),
    },
    tools: {
      missingPages: missingToolPages,
      unindexedPages: unindexedToolPages,
      orphans: toolOrphans,
      inboundSources: toolInboundSources,
      priority: {
        min: PRIORITY_TOOL_MIN_INBOUND,
        unknown: unknownPriorityTools,
        underLinked: underLinkedPriorityTools,
      },
    },
  }

  if (asJson) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
  } else {
    console.log('Internal-link audit — Formy marketing surfaces')
    console.log('================================================')
    console.log(
      `Known pages: ${featurePages.length} features, ${solutionRoutes.length} solutions, ` +
        `${compareRoutes.length} comparisons, ${blogRoutes.length} blog posts, ${helpRoutes.length} help articles, ` +
        `${guideRoutes.length} workflow guides, ${developerRoutes.length} developer docs, ` +
        `${videoRoutes.length} how-to videos, ${toolRoutes.length} tools`,
    )
    console.log(`Internal links scanned: ${edges.length}`)
    console.log('')
    if (brokenLinks.length === 0) {
      console.log('✓ No broken internal links.')
    } else {
      console.log(`✗ ${brokenLinks.length} broken internal link(s):`)
      for (const line of brokenLinks) console.log(`   ${line}`)
    }
    console.log('')
    if (crawlableRefLinks.length === 0) {
      console.log('✓ No indexable internal links emit ref query variants.')
    } else {
      console.log(`✗ ${crawlableRefLinks.length} crawlable ref link(s):`)
      for (const line of crawlableRefLinks) console.log(`   ${line}`)
    }
    console.log('')
    if (orphans.length === 0) {
      console.log('✓ No orphan marketing pages (every page has ≥1 inbound internal link).')
    } else {
      console.log(`⚠ ${orphans.length} orphan page(s) with no inbound internal link:`)
      for (const route of orphans) console.log(`   ${route}`)
    }
    console.log('')
    if (underLinked.length === 0) {
      console.log(`✓ No under-linked pages (every page has ≥${min} distinct inbound sources).`)
    } else {
      console.log(`⚠ ${underLinked.length} under-linked page(s) with < ${min} distinct inbound sources:`)
      for (const r of underLinked) console.log(`   ${r.route}  (${r.inbound})`)
    }
    console.log('')
    if (unknownMoneyTemplates.length > 0) {
      console.log(`✗ ${unknownMoneyTemplates.length} money template(s) do not resolve to a real page:`)
      for (const route of unknownMoneyTemplates) console.log(`   ${route}`)
    } else if (underLinkedMoney.length === 0) {
      console.log(
        `✓ Every money template has ≥${MONEY_TEMPLATE_MIN_INBOUND} distinct inbound contextual sources.`,
      )
    } else {
      console.log(
        `✗ ${underLinkedMoney.length} money template(s) below ${MONEY_TEMPLATE_MIN_INBOUND} distinct inbound sources:`,
      )
      for (const r of underLinkedMoney) console.log(`   ${r.route}  (${r.inbound})`)
    }
    console.log('')
    const underLinkedAuthors = buildUnderLinkedAuthorPages(AUTHOR_MIN_INBOUND)
    if (underLinkedAuthors.length === 0) {
      console.log(`✓ Every author page has ≥${AUTHOR_MIN_INBOUND} distinct inbound sources (bylines and trust pages).`)
    } else {
      console.log(`✗ ${underLinkedAuthors.length} author page(s) below ${AUTHOR_MIN_INBOUND} distinct inbound sources:`)
      for (const r of underLinkedAuthors) console.log(`   ${r.route}  (${r.inbound})`)
    }
    console.log('')
    const underLinkedChangelog = buildUnderLinkedChangelogPages(CHANGELOG_MIN_INBOUND)
    if (underLinkedChangelog.length === 0) {
      console.log(`✓ /changelog has ≥${CHANGELOG_MIN_INBOUND} distinct inbound sources besides its digests, and every monthly digest is linked.`)
    } else {
      console.log(`✗ ${underLinkedChangelog.length} changelog page(s) under-linked (/changelog needs ${CHANGELOG_MIN_INBOUND} sources besides its digests; a digest needs one):`)
      for (const r of underLinkedChangelog) console.log(`   ${r.route}  (${r.inbound})`)
    }
    console.log('')
    const underLinkedHubs = buildUnderLinkedHubs(HUB_MIN_INBOUND)
    if (underLinkedHubs.length === 0) {
      console.log(`✓ Every hub has ≥${HUB_MIN_INBOUND} distinct inbound sources outside its own pages.`)
    } else {
      console.log(`✗ ${underLinkedHubs.length} hub(s) below ${HUB_MIN_INBOUND} distinct inbound sources outside their own pages:`)
      for (const r of underLinkedHubs) console.log(`   ${r.route}  (${r.inbound})`)
    }
    console.log('')
    const orphanVideos = buildUnderLinkedVideoPages(VIDEO_MIN_INBOUND)
    if (orphanVideos.length > 0) {
      console.log(`✗ ${orphanVideos.length} how-to video watch page(s) with no inbound link:`)
      for (const r of orphanVideos) console.log(`   ${r.route}`)
    } else {
      console.log('✓ Every how-to video watch page is linked.')
      const weakVideos = buildUnderLinkedVideoPages(min)
      if (weakVideos.length > 0) {
        console.log(`  ℹ ${weakVideos.length} of them have < ${min} distinct inbound sources (not gated; link them where they help):`)
        for (const r of weakVideos) console.log(`   ${r.route}  (${r.inbound})`)
      }
    }
    console.log('')
    if (missingToolPages.length > 0 || unindexedToolPages.length > 0) {
      console.log('✗ Tool route files and the indexability contract are out of sync:')
      for (const route of missingToolPages) console.log(`   Missing page: ${route}`)
      for (const route of unindexedToolPages) console.log(`   Not indexable: ${route}`)
    } else if (unknownPriorityTools.length > 0) {
      console.log(`✗ ${unknownPriorityTools.length} priority tool(s) do not resolve to a real page:`)
      for (const route of unknownPriorityTools) console.log(`   ${route}`)
    } else if (underLinkedPriorityTools.length === 0) {
      console.log(`✓ Every priority tool has ≥${PRIORITY_TOOL_MIN_INBOUND} distinct inbound contextual sources.`)
    } else {
      console.log(
        `✗ ${underLinkedPriorityTools.length} priority tool(s) below ${PRIORITY_TOOL_MIN_INBOUND} distinct inbound sources:`,
      )
      for (const r of underLinkedPriorityTools) console.log(`   ${r.route}  (${r.inbound})`)
    }
  }

  const failed =
    brokenLinks.length > 0 ||
    crawlableRefLinks.length > 0 ||
    missingToolPages.length > 0 ||
    unindexedToolPages.length > 0 ||
    unknownMoneyTemplates.length > 0 ||
    underLinkedMoney.length > 0 ||
    buildUnderLinkedAuthorPages(AUTHOR_MIN_INBOUND).length > 0 ||
    buildUnderLinkedChangelogPages(CHANGELOG_MIN_INBOUND).length > 0 ||
    buildUnderLinkedHubs(HUB_MIN_INBOUND).length > 0 ||
    buildUnderLinkedVideoPages(VIDEO_MIN_INBOUND).length > 0 ||
    unknownPriorityTools.length > 0 ||
    underLinkedPriorityTools.length > 0 ||
    (strict && orphans.length > 0) ||
    (failUnder && underLinked.length > 0)
  process.exit(failed ? 1 : 0)
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invokedDirectly) main()
