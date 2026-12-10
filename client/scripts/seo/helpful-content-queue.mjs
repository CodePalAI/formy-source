#!/usr/bin/env node
// Lists the pages the weekly helpful content review should rate next
// (docs/seo/audits/2026-11-helpful-content/README.md#the-weekly-review).
//
//   node client/scripts/seo/helpful-content-queue.mjs [--count 10] [--today YYYY-MM-DD] [--json]
//     [--sitemap https://formy.co.il/sitemap.xml]
//
// Order: verdicts a fix batch marked done but nobody re-rated since; the top
// pages by clicks and every YMYL page not rated in the last quarter; YMYL
// pages whose source check is more than a year old; then the oldest ratings.
// Apart from that list, never cut by --count: the comparisons whose rival
// facts were read 76 or more days ago, two weeks before the 90-day limit the
// /compare hub promises (docs/seo/content-freshness-cadence.md, "Comparison
// pages"), each with the day its facts must be read again or leave. The blog
// posts that state another product's facts are listed the same way, counted
// from their oldest fact in the vendor-facts registry, each item naming the
// read it counts from.
// With --sitemap it first lists every URL in the live sitemap that has no
// record yet: a page that shipped without its rating (brief §17).
// Read-only: it prints, and the reviewer updates verdicts.json.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { YMYL_PAGES } from '../../data/seo/ymyl-sources.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { BLOG_VENDOR_FACTS } from '../../test/support/blog-vendor-facts.js'

const here = dirname(fileURLToPath(import.meta.url))
const auditPath = resolve(here, '../../../docs/seo/audits/2026-11-helpful-content/verdicts.json')

const DAY = 24 * 60 * 60 * 1000
const TOP_PAGES = 20

const parseArgs = (argv) => {
  const options = { count: 10, today: new Date().toISOString().slice(0, 10), json: false, sitemap: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--count') options.count = Number(argv[++index])
    else if (arg === '--today') options.today = argv[++index]
    else if (arg === '--json') options.json = true
    else if (arg === '--sitemap') options.sitemap = argv[++index]
    else throw new Error(`Unknown argument: ${arg}`)
  }
  if (!Number.isInteger(options.count) || options.count < 1) throw new Error('--count must be a positive integer')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.today)) throw new Error('--today must be YYYY-MM-DD')
  return options
}

const daysBetween = (from, to) => Math.floor((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / DAY)

// A retired or merged page whose redirect or 410 is live has nothing left to rate.
const gone = page => (page.verdict === 'retire' || page.verdict === 'merge') && page.status === 'done'

// The read each item's 90 days count from.
export const COMPARE_PAGE_READ = 'rival facts, full check (verifiedOnIso)'
export const BLOG_POST_READ = 'oldest vendor fact (test/support/blog-vendor-facts.js)'

// The day each comparison's rival facts were read: its full check (verifiedOnIso).
// A partial re-read (rereadOnIso) is newer, so the full check is the oldest read.
export const comparisonReadDates = pages => Object.fromEntries(
  pages.filter(page => page.verifiedOnIso)
    .map(page => [`/compare/${page.slug}`, { readOn: page.verifiedOnIso, from: COMPARE_PAGE_READ }]),
)

// The day each blog post's oldest fact about another product was read, from the
// registry test/unit/blog-vendor-facts.test.ts holds the posts to. A post that
// only names products, with no fact, has nothing to age.
export const blogVendorReadDates = registry => Object.fromEntries(
  Object.entries(registry)
    .map(([slug, entry]) => [`/blog/${slug}`, (entry.facts ?? []).map(fact => fact.readOn).sort()[0]])
    .filter(([, readOn]) => readOn)
    .map(([path, readOn]) => [path, { readOn, from: BLOG_POST_READ }]),
)

// Due for a re-read: from day 76 after the read, with the day 90 deadline.
export const COMPARISON_LIMIT_DAYS = 90
export const COMPARISON_NOTICE_DAYS = 76
export const dueComparisons = (reads, today) => Object.entries(reads)
  .filter(([, { readOn }]) => daysBetween(readOn, today) >= COMPARISON_NOTICE_DAYS)
  .map(([path, { readOn, from }]) => ({
    path,
    readOn,
    from,
    deadline: new Date(Date.parse(`${readOn}T00:00:00Z`) + COMPARISON_LIMIT_DAYS * DAY).toISOString().slice(0, 10),
  }))
  .sort((a, b) => a.readOn.localeCompare(b.readOn) || a.path.localeCompare(b.path))

export function reviewQueue(allPages, ymylPages, { count, today }) {
  const shipped = allPages.filter(page => page.status === 'done' && page.doneOn && page.ratedOn < page.doneOn)
  const pages = allPages.filter(page => !gone(page))
  const byClicks = [...pages]
    .sort((a, b) => (b.gsc?.clicks90 ?? 0) - (a.gsc?.clicks90 ?? 0))
    .slice(0, TOP_PAGES)
    .map(page => page.path)
  const top = new Set(byClicks)
  const picked = new Map()
  const pick = (page, reason) => {
    if (picked.size < count && !picked.has(page.path)) {
      picked.set(page.path, {
        path: page.path,
        reason,
        ratedOn: page.ratedOn,
        verdict: page.verdict,
        ...(page.lane ? { owner: page.owner, lane: page.lane } : {}),
      })
    }
  }

  for (const page of shipped) pick(page, `fix shipped ${page.doneOn}; re-rate on production`)
  for (const page of [...pages].sort((a, b) => a.ratedOn.localeCompare(b.ratedOn))) {
    const stale = daysBetween(page.ratedOn, today) >= 90
    if (stale && top.has(page.path)) pick(page, 'top page by clicks, not rated this quarter')
    else if (stale && page.ymyl) pick(page, 'YMYL page, not rated this quarter')
  }
  for (const page of pages) {
    const checkedOn = ymylPages[page.path]?.checkedOn
    if (checkedOn && daysBetween(checkedOn, today) >= 365) pick(page, `YMYL sources last compared ${checkedOn}`)
  }
  for (const page of [...pages].sort((a, b) => a.ratedOn.localeCompare(b.ratedOn))) {
    pick(page, `oldest rating (${page.ratedOn})`)
  }
  return [...picked.values()]
}

// The <loc> paths of a sitemap or sitemap index body.
export const sitemapLocs = xml => [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(match => match[1])

// Sitemap URLs on the audited host without a record in verdicts.json.
export function unratedPaths(urls, pages) {
  const rated = new Set(pages.map(page => page.path))
  const paths = urls
    .map(url => new URL(url))
    .filter(url => url.hostname === 'formy.co.il')
    .map(url => (url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname))
  return [...new Set(paths)].filter(path => !rated.has(path)).sort()
}

const readSitemap = async (url, depth = 0) => {
  const response = await fetch(url, { headers: { 'user-agent': 'formy-helpful-content-queue' } })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const body = await response.text()
  const locs = sitemapLocs(body)
  if (!/<sitemapindex[\s>]/.test(body) || depth > 1) return locs
  const nested = await Promise.all(locs.map(loc => readSitemap(loc, depth + 1)))
  return nested.flat()
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const options = parseArgs(process.argv.slice(2))
  const audit = JSON.parse(readFileSync(auditPath, 'utf8'))
  const unrated = options.sitemap ? unratedPaths(await readSitemap(options.sitemap), audit.pages) : []
  const queue = reviewQueue(audit.pages, YMYL_PAGES, options)
  const comparisons = dueComparisons({ ...comparisonReadDates(comparisonPages), ...blogVendorReadDates(BLOG_VENDOR_FACTS) }, options.today)
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ unrated, comparisons, queue }, null, 2)}\n`)
  }
  else {
    if (options.sitemap) {
      process.stdout.write(`In the sitemap without a rating: ${unrated.length}\n`)
      for (const path of unrated) process.stdout.write(`- ${path}: rate it (brief §17) and add its record\n`)
    }
    process.stdout.write(`Comparisons due for a re-read: ${comparisons.length}\n`)
    for (const item of comparisons) process.stdout.write(`- ${item.path}: ${item.from}, read ${item.readOn}; read them again or take them off the page by ${item.deadline}\n`)
    process.stdout.write(`Helpful content review, ${options.today}: ${queue.length} pages\n`)
    for (const item of queue) {
      const owner = item.lane ? `, lane ${item.lane}, owner ${item.owner}` : ''
      process.stdout.write(`- ${item.path} (${item.verdict}${owner}): ${item.reason}\n`)
    }
  }
}
