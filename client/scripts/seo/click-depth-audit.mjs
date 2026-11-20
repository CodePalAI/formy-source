#!/usr/bin/env node
// Click-depth audit: how many clicks from the home page each sitemap URL is,
// following only the crawlable <a href> links in the server-rendered HTML.
//
// A crawler finds a page through links. A URL that sits only in the sitemap,
// or many clicks deep, tends to stay "unknown to Google" or "discovered,
// currently not indexed". This walks the live HTML breadth-first from "/",
// the way a crawler does before it runs any JavaScript, and reports each
// sitemap URL's depth. internal-link-audit.mjs counts inbound links from the
// data files; this measures what a crawler can actually reach.
//
// Only sitemap URLs are expanded: a page outside the sitemap (/login, a form)
// is not a route to marketing content. Each row also counts the distinct
// sitemap pages that link to the URL (its inbound sources). Links with
// rel="nofollow" are skipped. A query string or fragment is dropped, so
// /templates?type=x counts as /templates and a ?ref= link as its canonical
// target.
//
// Usage:
//   node scripts/seo/click-depth-audit.mjs                       # audit https://formy.co.il
//   node scripts/seo/click-depth-audit.mjs --base http://localhost:3000
//   node scripts/seo/click-depth-audit.mjs --max-depth 3 --fail  # exit 1 when a URL is deeper or unreachable
//   node scripts/seo/click-depth-audit.mjs --min-inbound 3        # also list URLs linked from fewer sitemap pages
//   node scripts/seo/click-depth-audit.mjs --json out.json       # write the full report
//
// --base is where pages are fetched; --site is the public origin the HTML and
// the sitemap use (default https://formy.co.il). Links to --site are fetched
// from --base, so a local build can be audited against the production sitemap.

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : fallback
}
const flag = (name) => args.includes(`--${name}`)

const site = new URL(option('site', 'https://formy.co.il')).origin
const base = new URL(option('base', site)).origin
const maxDepth = Number(option('max-depth', 3))
const concurrency = Math.max(1, Number(option('concurrency', 4)))
const sitemapUrl = option('sitemap', `${base}/sitemap.xml`)
const jsonPath = option('json', null)
const userAgent = 'FormyClickDepthAudit/1.0'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchText(url, attempt = 1) {
  return fetch(url, { headers: { 'user-agent': userAgent, accept: 'text/html,application/xml;q=0.9' }, redirect: 'manual' })
    .then(async (response) => {
      if (response.status >= 500 && attempt < 4) {
        await sleep(500 * attempt)
        return fetchText(url, attempt + 1)
      }
      return { status: response.status, location: response.headers.get('location'), text: response.ok ? await response.text() : '' }
    })
    .catch(async (error) => {
      if (attempt < 4) {
        await sleep(500 * attempt)
        return fetchText(url, attempt + 1)
      }
      return { status: 0, location: null, text: '', error: String(error?.cause?.code || error?.message || error) }
    })
}

const toSitePath = (href, from) => {
  const raw = String(href || '').trim().replace(/&amp;/gi, '&')
  if (!raw || raw.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(raw)) return null
  if (!URL.canParse(raw, from)) return null
  const url = new URL(raw, from)
  if (url.origin !== site && url.origin !== base) return null
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

// Every <a> with an href, minus rel="nofollow" (a hint Google may ignore, but
// not a link to count on for discovery).
export function crawlableLinks(html, pageUrl) {
  const links = new Set()
  for (const match of String(html).matchAll(/<a\b([^>]*)>/gi)) {
    const attributes = match[1]
    const href = attributes.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
    if (!href) continue
    const rel = attributes.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    if (rel && /\bnofollow\b/i.test(rel[1] ?? rel[2])) continue
    const path = toSitePath(href[1] ?? href[2] ?? href[3], pageUrl)
    if (path) links.add(path)
  }
  return links
}

async function sitemapPaths(url, seen = new Set()) {
  if (seen.has(url)) return []
  seen.add(url)
  const { status, text } = await fetchText(url)
  if (status !== 200) throw new Error(`Sitemap ${url} answered ${status}`)
  const locations = [...text.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((match) => match[1].replace(/&amp;/g, '&'))
  if (/<sitemapindex\b/i.test(text)) {
    const nested = []
    for (const location of locations) {
      const child = new URL(location)
      nested.push(...await sitemapPaths(`${base}${child.pathname}${child.search}`, seen))
    }
    return nested
  }
  return locations.map((location) => toSitePath(location, site)).filter(Boolean)
}

async function main() {
  const inSitemap = new Set(await sitemapPaths(sitemapUrl))
  inSitemap.add('/')

  const depth = new Map([['/', 0]])
  const parent = new Map()
  const inbound = new Map()
  const failures = []
  let frontier = ['/']

  for (let level = 0; frontier.length; level += 1) {
    const next = []
    for (let start = 0; start < frontier.length; start += concurrency) {
      const batch = frontier.slice(start, start + concurrency)
      const pages = await Promise.all(batch.map((path) => fetchText(`${base}${encodeURI(path)}`).then((result) => ({ path, ...result }))))
      for (const page of pages) {
        if (page.status !== 200) {
          failures.push({ path: page.path, status: page.status, location: page.location, error: page.error })
          continue
        }
        for (const link of crawlableLinks(page.text, `${site}${page.path}`)) {
          if (!inSitemap.has(link)) continue
          if (link !== page.path) {
            if (!inbound.has(link)) inbound.set(link, new Set())
            inbound.get(link).add(page.path)
          }
          if (depth.has(link)) continue
          depth.set(link, level + 1)
          parent.set(link, page.path)
          next.push(link)
        }
      }
    }
    frontier = next
  }

  const rows = [...inSitemap].sort().map((path) => ({
    path,
    depth: depth.get(path) ?? null,
    via: parent.get(path) ?? null,
    inbound: inbound.get(path)?.size ?? 0,
  }))
  const histogram = {}
  for (const row of rows) histogram[row.depth ?? 'unreachable'] = (histogram[row.depth ?? 'unreachable'] ?? 0) + 1
  const tooDeep = rows.filter((row) => row.depth === null || row.depth > maxDepth)

  const minInbound = Number(option('min-inbound', 0))
  const underLinked = rows.filter((row) => row.path !== '/' && row.inbound < minInbound)
  const report = { site, base, sitemapUrls: inSitemap.size, maxDepth, histogram, tooDeep, minInbound, underLinked, failures, rows }
  if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`)

  console.log(`Click depth from / on ${base} (${inSitemap.size} sitemap URLs)`)
  for (const [key, count] of Object.entries(histogram)) console.log(`  depth ${key}: ${count}`)
  if (failures.length) console.log(`Fetch failures (${failures.length}):\n${failures.map((f) => `  ${f.path} ${f.status}${f.location ? ` -> ${f.location}` : ''}${f.error ? ` ${f.error}` : ''}`).join('\n')}`)
  if (tooDeep.length) {
    console.log(`Deeper than ${maxDepth} clicks or unreachable (${tooDeep.length}):`)
    for (const row of tooDeep) console.log(`  ${row.path}  ${row.depth === null ? 'unreachable' : `depth ${row.depth} via ${row.via}`}`)
  }
  if (underLinked.length) {
    console.log(`Linked from fewer than ${minInbound} sitemap pages (${underLinked.length}):`)
    for (const row of underLinked) console.log(`  ${row.path}  ${row.inbound}`)
  }
  if (flag('fail') && (tooDeep.length || underLinked.length || failures.length)) process.exitCode = 1
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
