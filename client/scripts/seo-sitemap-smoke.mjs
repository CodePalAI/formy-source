#!/usr/bin/env node
/**
 * Formy SEO sitemap smoke test.
 *
 * Crawls the sitemap of a given origin (default $NUXT_PUBLIC_APP_URL or
 * https://formy.co.il) and asserts, for every URL it advertises:
 *   - the URL returns HTTP 200 (no 30x or 4xx)
 *   - no `X-Robots-Tag` header containing "noindex"
 *   - no `<meta name="robots" content="...noindex...">` in the HTML
 *   - every page but a respondent form (/forms/*) declares its document
 *     language: `<html lang="he-IL" dir="rtl">`, or `<html lang="en" dir="ltr">`
 *     for the English developer docs (/developers and /developers/*) and the
 *     English landing page (/hebrew-form-builder)
 *   - the rendered HTML carries exactly one `<h1>` element
 *   - a `<title>` and `<meta name="description">` are present
 *   - no bidi mark (LRM, RLM, embedding, override or isolate) in any ld+json
 *     block, or in the description, og:description and twitter:description tags
 *   - the description is at most 160 characters
 *   - on a Hebrew page, no two Latin runs in the title or description are
 *     joined only by punctuation, spaces or "|" (lib/seo/joined-latin-runs.js)
 *   - the canonical link points back to the same URL (path + query)
 *   - every image its sitemap entry lists (`<image:loc>`) is the src of an
 *     `<img>` with an alt text in the HTML: the sitemap lists only the images
 *     a page shows (scripts/seo/sitemap-images-ssr-check.mjs counts them the same way)
 *   - `/sitemap` links to every marketing URL advertised in `/sitemap.xml`
 *
 * Designed to fail the deploy when prod regresses on any of those, so a
 * future change can never silently take Formy out of Google's index again.
 *
 * Usage:
 *   node client/scripts/seo-sitemap-smoke.mjs --origin https://formy.co.il \
 *     --concurrency 6 --max-urls 80
 *
 * Safe local census with production canonicals: --origin is the expected
 * canonical origin; --fetch-origin is the only network destination, including
 * nested sitemaps and every page advertised by production-valued <loc> tags.
 *   node client/scripts/seo-sitemap-smoke.mjs --origin https://formy.co.il \
 *     --fetch-origin http://127.0.0.1:35435 --request-host formy.co.il \
 *     --concurrency 1 --request-delay 1500 --max-urls 5000
 *
 * Exit codes: 0 = all checks pass; 1 = at least one URL failed.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { argv, env } from 'node:process'
import { createAuditFetch } from './seo/audit-transport.mjs'
import { imagesNotShown, parseImages } from './seo/sitemap-images-ssr-check.mjs'
import { solutionPages } from '../data/seo/solution-pages.js'
import { indexableComparePages } from '../data/seo/comparison-pages.js'
import { blogPosts } from '../data/seo/blog-posts.js'
import { DEVELOPERS_PATH } from '../data/developers/catalog.js'
import { stripBidiMarks } from '../lib/bidi.js'
import { HEAD_DESCRIPTION_KEYS } from '../lib/seo/head-bidi.js'
import { auditDescription } from '../lib/seo/serp-appearance.js'
import { JOINED_RUN_ALLOWLIST, joinedLatinRuns } from '../lib/seo/joined-latin-runs.js'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  PUBLISHED_INTEGRATION_PATHS,
  isNoindexedMarketingPath,
  isPrunedTemplateIndustrySlug,
  isPrunedTemplateTypeSlug,
  normalizeOrigin,
  normalizePath,
  pathIsIndexableMarketingRoute,
  pathIsInSitemapExclude,
} from '../lib/seo/indexability-contract.js'

// Formy's one English landing page (pages/hebrew-form-builder.vue).
const ENGLISH_LANDING_PATH = '/hebrew-form-builder'

const isMain = argv[1] && resolve(argv[1]) === fileURLToPath(import.meta.url)
const args = parseArgs(isMain ? argv.slice(2) : [])
const ORIGIN = normalizeOrigin(
  args.origin || env.SEO_SMOKE_ORIGIN || env.NUXT_PUBLIC_APP_URL || 'https://formy.co.il'
)
const CONCURRENCY = clampInt(args.concurrency, 6, 1, 32)
const MAX_URLS = clampInt(args['max-urls'] || env.SEO_SMOKE_MAX_URLS, 80, 1, 5000)
const TIMEOUT_MS = clampInt(args.timeout, 20000, 1000, 120000)
const FETCH_ORIGIN = normalizeOrigin(args['fetch-origin'] || env.SEO_SMOKE_FETCH_ORIGIN || ORIGIN)
const REQUEST_HOST = args['request-host'] || env.SEO_SMOKE_REQUEST_HOST || ''
const REQUEST_DELAY_MS = args['request-delay'] || env.SEO_SMOKE_DELAY_MS || 0
const auditFetch = createAuditFetch({
  expectedOrigin: ORIGIN, fetchOrigin: FETCH_ORIGIN, requestHost: REQUEST_HOST, delayMs: REQUEST_DELAY_MS,
})
// Allowlist of paths intentionally excluded from the smoke (e.g., known
// host redirects, gated surfaces). Comma-separated.
const SKIP_PATHS = new Set(
  String(args.skip || env.SEO_SMOKE_SKIP || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
)

const templateTypes = JSON.parse(readFileSync(new URL('../data/forms/templates/types.json', import.meta.url), 'utf8'))
const templateIndustries = JSON.parse(readFileSync(new URL('../data/forms/templates/industries.json', import.meta.url), 'utf8'))
const requiredPaths = [
  ...INDEXABLE_STATIC_MARKETING_PATHS,
  ...PUBLISHED_INTEGRATION_PATHS,
  ...solutionPages.map((page) => `/solutions/${page.slug}`).filter((path) => !isNoindexedMarketingPath(path)),
  ...indexableComparePages.map((page) => `/compare/${page.slug}`),
  ...blogPosts.map((post) => `/blog/${post.slug}`).filter((path) => !isNoindexedMarketingPath(path)),
  ...Object.values(templateTypes).filter((type) => !isPrunedTemplateTypeSlug(type.slug)).map((type) => `/templates/types/${type.slug}`),
  ...Object.values(templateIndustries).filter((industry) => !isPrunedTemplateIndustrySlug(industry.slug)).map((industry) => `/templates/industries/${industry.slug}`),
]

export async function runSitemapSmoke() {
  console.log(`[seo-smoke] origin=${ORIGIN} fetch-origin=${FETCH_ORIGIN} request-host=${REQUEST_HOST || '(default)'} concurrency=${CONCURRENCY} max-urls=${MAX_URLS}`)
  const sitemapImages = new Map()
  const allUrls = await collectSitemapUrls(`${ORIGIN}/sitemap.xml`, 0, new Set(), new Set(), sitemapImages)
  if (allUrls.length === 0) fail(`Sitemap at ${ORIGIN}/sitemap.xml contained no <loc> entries`)

  assertContractUrlsAdvertised(allUrls)

  await checkHtmlSitemapMarketingLinks(allUrls)

  const pickedUrls = pickRepresentativeUrls(allUrls, MAX_URLS).filter((u) => {
    try {
      const path = new URL(u).pathname
      return !SKIP_PATHS.has(path)
    } catch {
      return true
    }
  })

  console.log(`[seo-smoke] sitemap had ${allUrls.length} URLs, checking ${pickedUrls.length}`)

  const failures = []
  let inFlight = 0
  let cursor = 0

  await new Promise((resolve) => {
    const next = () => {
      if (cursor >= pickedUrls.length && inFlight === 0) return resolve()
      while (inFlight < CONCURRENCY && cursor < pickedUrls.length) {
        const url = pickedUrls[cursor++]
        inFlight++
        checkUrl(url, sitemapImages.get(url))
          .then((errs) => {
            if (errs.length) failures.push({ url, errors: errs })
          })
          .catch((err) => failures.push({ url, errors: [`uncaught: ${err.message}`] }))
          .finally(() => {
            inFlight--
            next()
          })
      }
    }
    next()
  })

  if (failures.length === 0) {
    console.log(`[seo-smoke] OK — ${pickedUrls.length} URLs passed all checks`)
  } else {
    console.log(`\n[seo-smoke] FAILED — ${failures.length} URL(s) regressed:`)
    for (const { url, errors } of failures) {
      console.log(`  - ${url}`)
      for (const err of errors) console.log(`      • ${err}`)
    }
  }
  return { failures, checked: pickedUrls.length }
}

// ---------- helpers ----------

// The smoke could only ever check URLs the sitemap advertised, so it passed
// while production served a sitemap that had silently dropped all eight
// /integrations/{slug} URLs (measured 2026-07-30: 504 <loc> instead of 512,
// all eight pages live and indexed). A sitemap that shrinks is itself the
// regression, so assert the committed contract is advertised before checking
// the URLs that are.
function assertContractUrlsAdvertised(urls) {
  const advertised = new Set(urls.map((url) => safePathname(url)).filter(Boolean))
  const missing = requiredPaths.filter((urlPath) => !advertised.has(urlPath))

  if (missing.length > 0) {
    console.log(`[seo-smoke] sitemap is missing ${missing.length}/${requiredPaths.length} contract-required URL(s):`)
    for (const urlPath of missing.slice(0, 20)) console.log(`  - ${urlPath}`)
    if (missing.length > 20) console.log(`  ... ${missing.length - 20} more`)
    fail(`Sitemap is missing contract-required URLs: ${missing.slice(0, 20).join(', ')}`)
  }

  console.log(`[seo-smoke] sitemap advertises all ${requiredPaths.length} contract-required URLs`)
}

export async function checkUrl(url, sitemapImages = []) {
  const errors = []
  // Transient origin 5xx (Nuxt cold start, ALB target draining during a
  // rolling deploy, Cloudflare/Fastly hop hiccup) should not fail the
  // SEO gate — Google retries too. Retry up to 2 extra times with
  // small backoff before declaring a real regression.
  let res = null
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetchWithTimeout(url, { redirect: 'manual' })
    if (res && res.status < 500) break
    if (attempt < 2) await sleep(400 * (attempt + 1))
  }
  if (!res) return [`network error / timeout`]

  if (res.status !== 200) {
    errors.push(`expected status 200, got ${res.status}${res.headers.get('location') ? ` -> ${res.headers.get('location')}` : ''}`)
  }

  const robotsHeader = res.headers.get('x-robots-tag') || ''
  if (/\b(?:noindex|none)\b/i.test(robotsHeader)) {
    errors.push(`X-Robots-Tag contains noindex: "${robotsHeader}"`)
  }

  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('text/html')) {
    errors.push(`expected an HTML page, got "${ct || 'missing Content-Type'}"`)
    return errors
  }

  const html = await res.text().catch(() => '')
  if (!html) {
    errors.push('empty HTML body')
    return errors
  }

  const metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi), (match) => match[0])
  if (metaTags.some((tag) => ['robots', 'googlebot'].includes(getTagAttribute(tag, 'name').toLowerCase())
    && /\b(?:noindex|none)\b/i.test(getTagAttribute(tag, 'content')))) {
    errors.push('HTML robots/googlebot meta contains noindex or none')
  }

  const reqUrl = new URL(url)
  errors.push(...checkHtmlLinkSemantics(html, url, reqUrl.pathname))

  const expectedLanguage = expectedDocumentLanguage(reqUrl.pathname)
  if (expectedLanguage) {
    const htmlTag = (html.match(/<html\b[^>]*>/i) || [''])[0]
    const lang = getTagAttribute(htmlTag, 'lang')
    const dir = getTagAttribute(htmlTag, 'dir')

    if (!documentLangMatches(lang, expectedLanguage.lang)) {
      errors.push(`expected <html lang="${expectedLanguage.lang}">, got "${lang || 'missing'}"`)
    }

    if (dir.toLowerCase() !== expectedLanguage.dir) {
      errors.push(`expected <html dir="${expectedLanguage.dir}">, got "${dir || 'missing'}"`)
    }
  }

  const h1Count = (html.match(/<h1\b/gi) || []).length
  if (h1Count === 0) errors.push('no <h1> in HTML')
  else if (h1Count > 1) errors.push(`expected exactly one <h1>, found ${h1Count}`)

  if (!/<title\b[^>]*>[^<]/i.test(html)) errors.push('missing or empty <title>')

  if (!metaTags.some((tag) => getTagAttribute(tag, 'name').toLowerCase() === 'description' && getTagAttribute(tag, 'content').trim())) {
    errors.push('missing <meta name="description"> with content')
  }

  errors.push(...checkHeadBidiMarks(html, metaTags))
  errors.push(...checkDescriptionLength(metaTags))
  errors.push(...checkJoinedLatinRuns(reqUrl.pathname, html, metaTags))
  errors.push(...checkSitemapImages(html, url, sitemapImages))

  const canonicals = Array.from(html.matchAll(/<link\b[^>]*>/gi), (match) => match[0])
    .filter((tag) => getTagAttribute(tag, 'rel').toLowerCase().split(/\s+/).includes('canonical'))
    .map((tag) => decodeXmlEntity(getTagAttribute(tag, 'href')))
  if (canonicals.length !== 1) errors.push(`expected exactly one canonical link, found ${canonicals.length}`)
  const canonical = canonicals[0]
  if (!canonical) {
    errors.push('missing <link rel="canonical">')
  } else {
    let canonicalUrl
    try {
      canonicalUrl = new URL(canonical)
    } catch {
      errors.push(`invalid canonical URL: ${canonical}`)
    }
    if (canonicalUrl) {
      if (canonicalUrl.href !== reqUrl.href) {
        errors.push(`canonical mismatch: requested ${reqUrl.href}, canonical ${canonicalUrl.href}`)
      }
    }
  }

  return errors
}

// No bidi mark in the head text a machine reads: any ld+json block, and the description, og:description and
// twitter:description tags (the coordinator's rulings of 20 Nov 2026; client/plugins/seo-head-bidi-strip.js strips
// them as the head resolves). A mark written as an entity (&rlm;, &#x200F;) counts too.
const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]|&(?:lrm|rlm);|&#(?:x0*(?:200[ef]|202[a-e]|206[6-9])|0*(?:820[67]|823[4-8]|829[4-7]));/i

export function checkHeadBidiMarks(html, metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi), (match) => match[0])) {
  const errors = []
  for (const tag of metaTags) {
    const key = (getQuotedAttribute(tag, 'name') || getQuotedAttribute(tag, 'property')).toLowerCase()
    if (HEAD_DESCRIPTION_KEYS.includes(key) && BIDI_MARKS.test(getQuotedAttribute(tag, 'content'))) {
      errors.push(`bidi mark in <meta ${key}>`)
    }
  }
  const blocks = Array.from(
    html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    (match) => match[1],
  )
  const marked = blocks.filter((block) => BIDI_MARKS.test(block)).length
  if (marked) errors.push(`bidi mark in ${marked} of ${blocks.length} ld+json block(s)`)
  return errors
}

// A description over 160 characters loses its tail in the desktop snippet (lib/seo/serp-appearance.js). It is counted
// as a reader gets it: entities decoded, bidi marks left out (the coordinator, 20 Nov 2026, 18:47 item 4).
export function checkDescriptionLength(metaTags) {
  const tag = metaTags.find((candidate) => getQuotedAttribute(candidate, 'name').toLowerCase() === 'description')
  if (!tag) return []
  const text = stripBidiMarks(decodeHtmlText(getQuotedAttribute(tag, 'content')))
  return auditDescription(text).filter((problem) => problem !== 'empty description').map((problem) => `meta ${problem}`)
}

// No two Latin runs joined only by punctuation, spaces or "|" in a Hebrew page's title or description: read right to
// left they swap places (lib/seo/joined-latin-runs.js; the coordinator, 20 Nov 2026, 19:36 item 4). Shapes A, C and D
// fail everywhere; a comma list (B) fails unless JOINED_RUN_ALLOWLIST keeps that page's field, with its reason. The
// English developer docs lay out left to right and are not checked.
const JOINED_RUN_FIELDS = ['title', 'description', 'og:title', 'og:description', 'twitter:title', 'twitter:description']

export function checkJoinedLatinRuns(pathname, html, metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi), (match) => match[0])) {
  if (expectedDocumentLanguage(pathname)?.dir !== 'rtl') return []
  const texts = new Map()
  const title = /<title\b[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]
  if (title) texts.set('title', decodeHtmlText(title))
  for (const tag of metaTags) {
    const key = (getQuotedAttribute(tag, 'name') || getQuotedAttribute(tag, 'property')).toLowerCase()
    if (JOINED_RUN_FIELDS.includes(key) && !texts.has(key)) texts.set(key, decodeHtmlText(getQuotedAttribute(tag, 'content')))
  }
  const allowed = JOINED_RUN_ALLOWLIST[normalizePath(pathname)] || {}
  const errors = []
  const seen = new Set()
  for (const [field, text] of texts) {
    if (seen.has(text)) continue
    seen.add(text)
    for (const hit of joinedLatinRuns(text)) {
      if (hit.shape === 'B' && allowed[field.replace(/^(?:og|twitter):/, '')]) continue
      errors.push(`joined Latin run in <${field}> (shape ${hit.shape}): "${hit.match}"`)
    }
  }
  return errors
}

// Every image a URL's sitemap entry lists is one its page shows: the src of an <img> with an alt text, counted as
// scripts/seo/sitemap-images-ssr-check.mjs counts it (docs/seo/images/README.md, "Image sitemap"). A listed image the
// page hides, such as a template's phone figure while the page renders another form, is one Google is promised and
// does not find.
export function checkSitemapImages(html, url, listed = []) {
  const missing = imagesNotShown(new Set(listed), parseImages(html, url))
  if (!missing.length) return []
  return [`sitemap lists ${missing.length} image(s) the page does not show: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', ...' : ''}${templateFormEditNote(url, missing)}`]
}

// The known cause when what a template page does not show is its own figures: its form was edited in the API. The
// page hides the figures that picture the old form at once, and the sitemap lists them until the server has read the
// API again and built it again (docs/seo/images/README.md, "Image sitemap"). So a nightly failure from a real edit says so.
function templateFormEditNote(url, missing) {
  const slug = /^\/templates\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(safePathname(url) || '')?.[1]
  if (!slug) return ''
  const ownFigure = (src) => {
    try {
      const path = new URL(src).pathname
      return path.includes(`/img/figures/templates/${slug}-`) && !/-hero-\d+\.[0-9a-f]{12}\.(?:avif|webp)$/.test(path)
    } catch {
      return false
    }
  }
  return missing.every(ownFigure)
    ? ' (known cause on a template page: its form was edited in the API; the page hides these figures at once, and the sitemap lists them until the server has read the API again and built the sitemap again)'
    : ''
}

function decodeHtmlText(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, '\u00A0').replace(/&lrm;/g, '\u200E').replace(/&rlm;/g, '\u200F')
    .replace(/&amp;/g, '&')
}

// An attribute's whole value, in double or single quotes; a quote of the other kind may sit inside it.
function getQuotedAttribute(tag, attrName) {
  const match = tag.match(new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
  return match ? (match[1] ?? match[2] ?? '') : ''
}

function checkHtmlLinkSemantics(html, baseUrl, pathname) {
  if (isRespondentFormPath(pathname)) return []

  const errors = []
  const dummyHrefCount = (html.match(/<a\b[^>]*href=["']\s*#?\s*["'][^>]*>/gi) || []).length
  if (dummyHrefCount > 0) {
    errors.push(`found ${dummyHrefCount} dummy <a href="#"> or empty href link(s)`)
  }

  const emptyOverlayLinkCount = countEmptyOverlayInternalLinks(html, baseUrl)
  if (emptyOverlayLinkCount > 0) {
    errors.push(`found ${emptyOverlayLinkCount} empty overlay-style internal link(s)`)
  }

  return errors
}

function countEmptyOverlayInternalLinks(html, baseUrl) {
  let count = 0
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi
  let match

  while ((match = re.exec(html)) !== null) {
    const attrs = match[1] || ''
    const body = match[2] || ''
    const href = (attrs.match(/\bhref=["']([^"']*)["']/i) || [])[1]
    if (!href || !safePathname(href, baseUrl)) continue

    const bodyText = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    if (bodyText) continue
    if (!/\babsolute\b/i.test(`${attrs} ${body}`) || !/\binset-0\b/i.test(`${attrs} ${body}`)) continue

    count++
  }

  return count
}

// The <html lang dir> a page has to declare, or null for none. A respondent
// form (/forms/*) takes its own form's language. The developer docs are
// English by design (data/developers/catalog.js, plan item #32), and so is
// Formy's one English landing page (decision log
// 2026-11-26-llms-entity-and-english-page). Every other page is Hebrew.
export function expectedDocumentLanguage(pathname) {
  if (isRespondentFormPath(pathname)) return null
  if (pathname === DEVELOPERS_PATH || pathname.startsWith(`${DEVELOPERS_PATH}/`)) return { lang: 'en', dir: 'ltr' }
  if (pathname === ENGLISH_LANDING_PATH) return { lang: 'en', dir: 'ltr' }
  return { lang: 'he-IL', dir: 'rtl' }
}

function isRespondentFormPath(pathname) {
  return pathname.startsWith('/forms/')
}

// The exact tag or its bare language: he-IL accepts "he-IL" and "he", en only "en".
function documentLangMatches(lang, expected) {
  const actual = lang.toLowerCase()
  const wanted = expected.toLowerCase()
  return actual === wanted || actual === wanted.split('-')[0]
}

function getTagAttribute(tag, attrName) {
  const match = tag.match(new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*["']([^"']*)["']`, 'i'))
  return match?.[1] || ''
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithTimeout(url, init = {}) {
  try {
    return await auditFetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'FormySEOSmoke/1.0' } })
  } catch {
    return null
  }
}

async function fetchText(url) {
  const res = await fetchWithTimeout(url, { redirect: 'manual' })
  if (!res || res.status !== 200) return null
  return res.text().catch(() => null)
}

function extractSitemapLocs(xml) {
  const locs = []
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi
  let m
  while ((m = re.exec(xml)) !== null) {
    locs.push(decodeXmlEntity(m[1]))
  }
  return locs
}

function decodeXmlEntity(value) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
}

// The URLs a sitemap advertises, through any nesting of indexes. `images` gets the images each URL's entry lists
// (<image:loc>), for checkSitemapImages.
async function collectSitemapUrls(url, depth = 0, seen = new Set(), advertised = new Set(), images = new Map()) {
  if (depth > 2 || seen.has(url)) fail(`Sitemap nesting limit or cycle at ${url}`)
  seen.add(url)
  const xml = await fetchText(url)
  if (!xml) fail(`Could not fetch sitemap at ${url}`)

  const parseLocation = (loc) => {
    let parsed
    try {
      parsed = new URL(loc)
    } catch {
      fail(`Invalid absolute sitemap URL: ${loc}`)
    }
    if (parsed.origin !== ORIGIN || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== normalizePath(parsed.pathname)) {
      fail(`Noncanonical sitemap URL: ${loc}`)
    }
    return parsed
  }

  if (/<sitemapindex[\s>]/i.test(xml)) {
    const urls = []
    for (const loc of extractSitemapLocs(xml)) {
      const nested = parseLocation(loc)
      urls.push(...await collectSitemapUrls(nested.href, depth + 1, seen, advertised, images))
    }
    return urls
  }

  const entries = Array.from(xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi), (match) => match[1])
  if (!/<urlset[\s>]/i.test(xml) || !entries.length) fail(`Not a populated XML sitemap: ${url}`)
  return entries.map((entry) => {
    const locs = extractSitemapLocs(entry)
    if (locs.length !== 1) fail(`Sitemap entry must contain exactly one loc in ${url}`)
    const parsed = parseLocation(locs[0])
    if (advertised.has(parsed.href)) fail(`Duplicate sitemap URL: ${parsed.href}`)
    advertised.add(parsed.href)
    if (pathIsInSitemapExclude(parsed.pathname)) fail(`Excluded URL advertised in sitemap: ${parsed.pathname}`)
    const lastmod = (entry.match(/<lastmod>\s*([^<]+)\s*<\/lastmod>/i) || [])[1]
    const modifiedAt = Date.parse(lastmod)
    if (!lastmod || !Number.isFinite(modifiedAt) || modifiedAt > Date.now() + 300000) {
      fail(`Missing, invalid, or future sitemap lastmod: ${parsed.pathname}`)
    }
    const listed = Array.from(entry.matchAll(/<image:loc>\s*([^<\s]+)\s*<\/image:loc>/gi), (match) => decodeXmlEntity(match[1]))
    if (listed.length) images.set(parsed.href, listed)
    return parsed.href
  })
}

async function checkHtmlSitemapMarketingLinks(allUrls) {
  const expectedPaths = allUrls
    .map((url) => safePathname(url))
    .filter(isHtmlSitemapMarketingPath)

  if (expectedPaths.length === 0) return

  const htmlSitemapUrl = `${ORIGIN}/sitemap`
  const html = await fetchText(htmlSitemapUrl)
  if (!html) fail(`Could not fetch HTML sitemap at ${htmlSitemapUrl}`)

  const linkedPaths = extractHtmlHrefs(html, htmlSitemapUrl)
  const missing = expectedPaths.filter((urlPath) => !linkedPaths.has(urlPath))

  if (missing.length > 0) {
    console.log(`[seo-smoke] HTML sitemap is missing ${missing.length}/${expectedPaths.length} marketing link(s):`)
    for (const urlPath of missing.slice(0, 20)) console.log(`  - ${urlPath}`)
    if (missing.length > 20) console.log(`  ... ${missing.length - 20} more`)
    fail(`HTML sitemap is missing marketing links: ${missing.slice(0, 20).join(', ')}`)
  }

  console.log(`[seo-smoke] HTML sitemap links all ${expectedPaths.length} marketing URLs`)
}

function isHtmlSitemapMarketingPath(urlPath) {
  return Boolean(urlPath) && pathIsIndexableMarketingRoute(urlPath)
}

function extractHtmlHrefs(html, baseUrl) {
  const linkedPaths = new Set()
  const re = /<a\b[^>]*href=["']([^"']+)["']/gi
  let match

  while ((match = re.exec(html)) !== null) {
    const urlPath = safePathname(match[1], baseUrl)
    if (urlPath) linkedPaths.add(urlPath)
  }

  return linkedPaths
}

function safePathname(value, baseUrl = ORIGIN) {
  try {
    const parsed = new URL(value, baseUrl)
    if (parsed.origin !== ORIGIN) return null
    return parsed.pathname.replace(/\/+$/, '') || '/'
  } catch {
    return null
  }
}

function pickRepresentativeUrls(urls, max) {
  // Always include marketing surfaces (root, /pricing, /templates, etc.) +
  // a deterministic pseudo-random sample of the rest so the smoke catches
  // template-detail regressions without crawling the entire sitemap every
  // deploy.
  const priorityPrefixes = [
    '/', '/features', '/features/ai-form-builder', '/pricing', '/templates', '/sitemap',
    '/integrations', '/privacy-policy', '/terms-conditions',
    '/open-source', '/refund-policy', '/accessibility-statement', '/security-policy',
    '/editorial-policy', '/authors/tomer-gal',
  ]
  const priority = []
  const rest = []
  for (const u of urls) {
    let p = '/'
    try {
      p = new URL(u).pathname
    } catch {
      // Malformed entry from sitemap; fall back to '/' bucket.
    }
    if (priorityPrefixes.includes(p)) priority.push(u)
    else rest.push(u)
  }
  // Stable shuffle: hash-based deterministic order so the same prod
  // sitemap always picks the same sample, making failures reproducible.
  rest.sort((a, b) => hash(a) - hash(b))
  const remaining = Math.max(0, max - priority.length)
  return [...priority, ...rest.slice(0, remaining)]
}

function hash(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return h
}

function parseArgs(argvList) {
  const out = {}
  for (let i = 0; i < argvList.length; i++) {
    const a = argvList[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argvList[i + 1]
    if (!next || next.startsWith('--')) {
      out[key] = true
    } else {
      out[key] = next
      i++
    }
  }
  return out
}

function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(value, 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function fail(msg) {
  throw new Error(`[seo-smoke] ${msg}`)
}

if (isMain) {
  await runSitemapSmoke().then((result) => {
    if (result.failures.length) process.exitCode = 1
  }).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
