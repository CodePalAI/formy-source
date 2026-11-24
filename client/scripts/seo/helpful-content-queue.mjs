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
// With --sitemap it first lists every URL in the live sitemap that has no
// record yet: a page that shipped without its rating (brief §17).
// Read-only: it prints, and the reviewer updates verdicts.json.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { YMYL_PAGES } from '../../data/seo/ymyl-sources.js'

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
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ unrated, queue }, null, 2)}\n`)
  }
  else {
    if (options.sitemap) {
      process.stdout.write(`In the sitemap without a rating: ${unrated.length}\n`)
      for (const path of unrated) process.stdout.write(`- ${path}: rate it (brief §17) and add its record\n`)
    }
    process.stdout.write(`Helpful content review, ${options.today}: ${queue.length} pages\n`)
    for (const item of queue) {
      const owner = item.lane ? `, lane ${item.lane}, owner ${item.owner}` : ''
      process.stdout.write(`- ${item.path} (${item.verdict}${owner}): ${item.reason}\n`)
    }
  }
}
