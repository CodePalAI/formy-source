/**
 * @fileoverview Every indexable marketing URL with its page-provenance record
 * (SEO + GEO plan item #2), from the same sources the sitemap reads
 * (client/sitemap.js). Node only: it reads template files from disk.
 *
 * Where each family's record comes from:
 *
 *   static pages and /integrations/* guides
 *                   data/seo/page-provenance.js (`STATIC_PAGE_PROVENANCE`);
 *                   legal and navigation pages are exempt
 *                   (`PROVENANCE_EXEMPT_PATHS`)
 *   /features       the capability directory it renders: its rows' manifest
 *                   ids, `CAPABILITY_DIRECTORY_VERIFIED_AT` and
 *                   `CAPABILITY_DIRECTORY_AUTHOR`
 *   /blog/*, /solutions/*, /compare/*, /videos/*, /help/*, /guides/*, /developers/*
 *                   the catalog entry's `provenance` (/help/*: data/help/catalog.js;
 *                   /guides/*: data/guides/catalog.js; /developers/*:
 *                   data/developers/catalog.js)
 *   /templates/*    a family rule: 'templates' plus what the template's own
 *                   form uses (lib/templates/template-capabilities.js, which
 *                   the page also shows as its "built with" chips), never
 *                   checked (`lastVerified: null`): the chips are read from
 *                   the form at render time, and nobody has checked the
 *                   templates' prose. A template page whose own claims were
 *                   checked has its record in
 *                   data/seo/template-page-provenance.js (/templates/form-101,
 *                   SEO #30), with the form's capabilities added to it
 *   /templates/types/*, /templates/industries/*
 *                   a family rule: 'templates', never checked; an industry
 *                   hub with a use-case guide (plan item #27) has its own
 *                   record in data/seo/industry-hub-provenance.js
 *   /changelog, /changelog/<yyyy-mm>
 *                   data/seo/changelog-provenance.js (spread into
 *                   `STATIC_PAGE_PROVENANCE`): the capability ids its entries
 *                   name, and the day each month was checked
 *   /customers/*    the story's own `provenance` (data/customers/index.js,
 *                   published stories only; none yet, plan item #40)
 *
 * A URL with no record is listed with `record: null`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { capabilities as manifest } from '../../data/capabilities.js'
import { TOMER_GAL } from '../../data/authors.js'
import { CHANGELOG_MONTHS } from '../../data/changelog/index.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import {
  CAPABILITY_DIRECTORY_AUTHOR,
  CAPABILITY_DIRECTORY_VERIFIED_AT,
  CAPABILITY_ROWS,
} from '../../data/seo/capability-directory.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import { helpArticles } from '../../data/help/catalog.js'
import { guides } from '../../data/guides/catalog.js'
import { publishedReports } from '../../data/reports/index.js'
import { developerDocs } from '../../data/developers/catalog.js'
import { publishedCustomerStories } from '../../data/customers/index.js'
import { CODE_CAPABILITIES, PROVENANCE_EXEMPT_PATHS, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { INDUSTRY_HUB_PROVENANCE } from '../../data/seo/industry-hub-provenance.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { TEMPLATE_PAGE_PROVENANCE } from '../../data/seo/template-page-provenance.js'
import {
  PUBLISHED_INTEGRATION_PATHS,
  STATIC_MARKETING_SITEMAP_ENTRIES,
  pathIsInSitemapExclude,
} from '../../lib/seo/indexability-contract.js'
import { capabilityIndex } from '../../lib/seo/page-provenance.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { templateCapabilities } from '../../lib/templates/template-capabilities.js'
import { ownTemplateHeContent, readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

const CLIENT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const REPO_ROOT = resolve(CLIENT_ROOT, '..')
const BRIEFS_DIR = join(REPO_ROOT, 'docs/seo/briefs')

const familyRule = (capabilities) => ({
  capabilities,
  lastVerified: null,
  author: TOMER_GAL.id,
  approvedBy: STANDING_APPROVAL.approval,
})

/**
 * The record of /features, read from the capability directory it renders:
 * every row, by its manifest id, or by its own id when the manifest has none.
 */
export function capabilityDirectoryProvenance(rows = CAPABILITY_ROWS) {
  return {
    capabilities: [...new Set(rows.map((row) => row.manifest || row.id))],
    lastVerified: CAPABILITY_DIRECTORY_VERIFIED_AT,
    author: CAPABILITY_DIRECTORY_AUTHOR.id,
    approvedBy: STANDING_APPROVAL.approval,
  }
}

const readJson = (path) => JSON.parse(readFileSync(join(CLIENT_ROOT, path), 'utf8'))

/**
 * The form a template page shows, as far as this repository knows it: an owned
 * template's own definition; otherwise the local record (`fallback`) with the
 * Hebrew overlay (`he.structure`) over it. The overlay's blocks replace the
 * record's only when they carry their types, as lib/templates/template-localization.js
 * merges them; an overlay without types leaves the blocks to the API.
 */
function effectiveStructure(file, ownedFile) {
  if (ownedFile) return file.template.structure
  const base = file.fallback?.structure || {}
  const overlay = file.he?.structure || {}
  const overlayTyped = Array.isArray(overlay.properties) && overlay.properties.some((property) => typeof property?.type === 'string')
  return { ...base, ...overlay, properties: overlayTyped ? overlay.properties : base.properties }
}

function templatePages() {
  const files = readTemplateContentFiles()
  const owned = (slug) => (isFormyOwned(files.get(slug)) ? files.get(slug) : null)
  const slugs = Object.keys(ownTemplateHeContent(files))
    .filter((slug) => owned(slug)?.template.publicly_listed !== false)
    .filter((slug) => !pathIsInSitemapExclude(`/templates/${slug}`))

  return slugs.map((slug) => {
    const file = files.get(slug)
    const derived = templateCapabilities(effectiveStructure(file, owned(slug)))
    const url = `/templates/${slug}`
    const formCapabilities = ['templates', ...(derived || []).filter((id) => id !== 'templates')]
    const checked = TEMPLATE_PAGE_PROVENANCE[url]
    return {
      url,
      family: 'templates',
      origin: checked ? 'template-record' : 'template-rule',
      source: checked ? 'client/data/seo/template-page-provenance.js' : `client/data/templates/content/${slug}.json`,
      definition: derived ? 'local' : 'api',
      record: checked
        ? { ...checked, capabilities: [...new Set([...formCapabilities, ...checked.capabilities])] }
        : familyRule(formCapabilities),
    }
  })
}

function templateHubPages() {
  const hubs = [
    ['types', readJson('data/forms/templates/types.json')],
    ['industries', readJson('data/forms/templates/industries.json')],
  ]
  return hubs.flatMap(([group, taxonomy]) => Object.values(taxonomy)
    .map((entry) => `/templates/${group}/${entry.slug}`)
    .filter((url) => !pathIsInSitemapExclude(url))
    .map((url) => (Object.hasOwn(INDUSTRY_HUB_PROVENANCE, url)
      ? {
          url,
          family: 'template-hubs',
          origin: 'industry-hub-guide',
          source: 'client/data/seo/industry-hub-provenance.js',
          record: INDUSTRY_HUB_PROVENANCE[url],
        }
      : {
          url,
          family: 'template-hubs',
          origin: 'template-hub-rule',
          source: `client/data/forms/templates/${group}.json`,
          record: familyRule(['templates']),
        })))
}

// Feature pages, tools and the changelog are families of their own; every
// other static page (the home page, pricing, about, the hubs of the catalog
// families) is a hub.
const staticFamily = (url) => {
  const segment = url.split('/')[1]
  return segment === 'features' || segment === 'tools' || segment === 'changelog' ? segment : 'hubs'
}

/**
 * The monthly changelog digests (/changelog/<yyyy-mm>, plan item #33): one per
 * month with entries, the same list the sitemap and the pages read. Their
 * records are spread into `STATIC_PAGE_PROVENANCE` from
 * data/seo/changelog-provenance.js, which the digest page reads for its note.
 */
function changelogDigestPages() {
  return CHANGELOG_MONTHS
    .filter((month) => month.entries?.length)
    .map((month) => `/changelog/${month.slug}`)
    .filter((url) => !pathIsInSitemapExclude(url))
    .map((url) => ({
      url,
      family: 'changelog',
      origin: 'static-map',
      source: 'client/data/seo/changelog-provenance.js',
      record: STATIC_PAGE_PROVENANCE[url] ?? null,
    }))
}

const catalogPages = (family, prefix, entries, source) => entries.map((entry) => ({
  url: `${prefix}${entry.slug}`,
  family,
  origin: 'catalog',
  source,
  record: entry.provenance ?? null,
}))

/**
 * Every indexable marketing URL: `{ url, family, origin, source, record }`,
 * plus `exempt` for the pages provenance does not cover.
 */
export function collectMarketingPages() {
  const staticPages = STATIC_MARKETING_SITEMAP_ENTRIES.map(({ url }) => {
    if (Object.prototype.hasOwnProperty.call(PROVENANCE_EXEMPT_PATHS, url)) {
      return { url, family: 'exempt', origin: 'exempt', exempt: PROVENANCE_EXEMPT_PATHS[url], record: null }
    }
    if (url === '/features') {
      return {
        url,
        family: 'features',
        origin: 'capability-directory',
        source: 'client/data/seo/capability-directory.js',
        record: capabilityDirectoryProvenance(),
      }
    }
    return {
      url,
      family: staticFamily(url),
      origin: 'static-map',
      source: 'client/data/seo/page-provenance.js',
      record: STATIC_PAGE_PROVENANCE[url] ?? null,
    }
  })

  const integrationGuides = PUBLISHED_INTEGRATION_PATHS.map((url) => ({
    url,
    family: 'integrations',
    origin: 'static-map',
    // Spread into STATIC_PAGE_PROVENANCE from their own light module, which the
    // guide page reads for its provenance note (plan item #6).
    source: 'client/data/seo/integration-guide-provenance.js',
    record: STATIC_PAGE_PROVENANCE[url] ?? null,
  }))

  return [
    ...staticPages,
    ...integrationGuides,
    ...changelogDigestPages(),
    ...catalogPages('solutions', '/solutions/', solutionPages, 'client/data/seo/solution-pages.js'),
    ...catalogPages('compare', '/compare/', comparisonPages, 'client/data/seo/comparison-pages.js'),
    ...catalogPages('blog', '/blog/', blogPosts, 'client/data/seo/blog-posts.js'),
    ...catalogPages('videos', '/videos/', howToVideoCatalog, 'client/data/seo/how-to-videos.catalog.js'),
    ...catalogPages('help', '/help/', helpArticles, 'client/data/help/catalog.js'),
    ...catalogPages('guides', '/guides/', guides, 'client/data/guides/catalog.js'),
    ...catalogPages('developers', '/developers/', developerDocs, 'client/data/developers/catalog.js'),
    ...catalogPages('customers', '/customers/', publishedCustomerStories(), 'client/data/customers/index.js'),
    // Original data reports: none until the first is published (docs/reports/README.md).
    ...catalogPages('reports', '/reports/', publishedReports().map((report) => ({ slug: report.dataset.slug, provenance: report.provenance })), 'client/data/reports/index.js'),
    ...templatePages(),
    ...templateHubPages(),
  ]
}

/**
 * Upkeep the drift report points out, as sentences: records kept for URLs that
 * are no longer indexable, exemptions for pages that are gone, and
 * CODE_CAPABILITIES entries whose gates or evidence no longer hold.
 */
export function provenanceHousekeeping(pages = collectMarketingPages()) {
  const urls = new Set(pages.map((page) => page.url))
  const notes = []
  for (const url of Object.keys(STATIC_PAGE_PROVENANCE)) {
    if (!urls.has(url)) notes.push(`STATIC_PAGE_PROVENANCE has a record for ${url}, which is not an indexable marketing URL: delete it, or register the page`)
    else if (Object.prototype.hasOwnProperty.call(PROVENANCE_EXEMPT_PATHS, url)) notes.push(`${url} is both exempt and recorded: keep one`)
  }
  for (const url of Object.keys(PROVENANCE_EXEMPT_PATHS)) {
    if (!urls.has(url)) notes.push(`PROVENANCE_EXEMPT_PATHS lists ${url}, which is not an indexable marketing URL: delete the exemption`)
  }
  const ids = new Set()
  for (const capability of CODE_CAPABILITIES) {
    if (ids.has(capability.id)) notes.push(`CODE_CAPABILITIES names ${capability.id} twice`)
    ids.add(capability.id)
    for (const gate of capability.gates || []) {
      const kinds = ['feature', 'limit', 'deployment'].filter((key) => typeof gate[key] === 'string')
      if (kinds.length !== 1) notes.push(`CODE_CAPABILITIES ${capability.id} has a gate that is not exactly one feature, limit or deployment`)
    }
    for (const path of capability.evidence || []) {
      if (!existsSync(join(REPO_ROOT, path))) notes.push(`CODE_CAPABILITIES ${capability.id}: its evidence ${path} no longer exists; check whether the capability still ships`)
    }
  }
  return notes
}

/** The id index the report resolves capability ids against. */
export const currentCapabilityIndex = () => capabilityIndex({
  manifest,
  directoryRows: CAPABILITY_ROWS,
  codeCapabilities: CODE_CAPABILITIES,
})

function walk(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : (name.endsWith('.md') ? [path] : [])
  })
}

/**
 * The provenance a page brief states in its front matter (the template in
 * docs/seo/page-brief-and-definition-of-done.md), keyed by URL. Batch briefs
 * (`_batch-*`) describe a family, not a page, and are skipped.
 */
export function readBriefFrontMatter(dir = BRIEFS_DIR) {
  const briefs = new Map()
  for (const path of walk(dir)) {
    if (/\/_batch-|\/README\.md$/.test(path)) continue
    const text = readFileSync(path, 'utf8')
    const match = /^---\n([\s\S]*?)\n---/.exec(text)
    if (!match) continue
    const fields = {}
    for (const line of match[1].split('\n')) {
      const field = /^(url|capabilities|lastVerified):\s*(.*?)\s*(?:#.*)?$/.exec(line)
      if (!field) continue
      const [, key, raw] = field
      if (key === 'capabilities') {
        const list = /^\[(.*)\]$/.exec(raw)
        fields.capabilities = list ? list[1].split(',').map((id) => id.trim()).filter(Boolean) : null
      } else if (key === 'lastVerified') {
        fields.lastVerified = raw === 'null' || raw === '' ? null : raw
      } else {
        fields.url = raw
      }
    }
    if (fields.url) briefs.set(fields.url, { ...fields, path: relative(REPO_ROOT, path) })
  }
  return briefs
}
