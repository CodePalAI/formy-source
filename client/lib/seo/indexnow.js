// IndexNow (https://www.indexnow.org/documentation) tells search engines that a
// URL was added or changed, instead of waiting for them to re-read the sitemap.
// Bing is the engine that matters here: OpenAI names Microsoft as a ChatGPT
// search provider, Copilot answers from Bing's index, and a submission to any
// participating engine is shared with all of them. Google does not take part.
//
// Shared by the key-file middleware (server/middleware/indexnow-key.js) and the
// deploy-time submitter (scripts/seo/indexnow-submit.mjs). Nothing in this file
// touches the network. See docs/seo-indexability.md, "Bing and IndexNow".

import { normalizeIndexHost, normalizeOrigin } from './indexability-contract.js'

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'

// Protocol ceiling for one POST.
export const INDEXNOW_MAX_URLS_PER_REQUEST = 10000

// A baseline sitemap captured while an upstream source was failing loses those
// URLs, and every one of them would then look new. Below this share of the
// current sitemap the baseline is not trusted to say what was added.
export const BASELINE_MIN_SHARE = 0.5

// A deploy re-dates tens of URLs. Far more than that means a lastmod sweep, or
// the build lost its git-derived dates and stamped every URL with the build
// time; announcing it would tell the engines the whole site changed. Without an
// explicit --max-urls the submitter refuses more than this share of the sitemap.
export const DEFAULT_MAX_SHARE = 0.25
export const DEFAULT_MIN_URL_CAP = 50

export function defaultUrlCap(sitemapUrls) {
  return Math.max(DEFAULT_MIN_URL_CAP, Math.ceil(Number(sitemapUrls || 0) * DEFAULT_MAX_SHARE))
}

const TOKEN_PATTERN = /^[A-Za-z0-9-]{8,128}$/

// The protocol's key alphabet. Anything else counts as "not configured" rather
// than being served, so a stray quote or newline in an environment variable
// cannot publish a key file that every engine would reject.
export function normalizeIndexNowKey(value) {
  const key = String(value ?? '').trim()
  return TOKEN_PATTERN.test(key) ? key : ''
}

// Bing Webmaster Tools' meta-tag verification token (`msvalidate.01`). Bing
// shows the whole tag, so a pasted tag is accepted as well as its content.
export function normalizeBingSiteVerification(value) {
  const raw = String(value ?? '').trim()
  const token = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(raw)?.[1]?.trim() ?? raw
  return TOKEN_PATTERN.test(token) ? token : ''
}

export const indexNowKeyPath = (key) => `/${key}.txt`

// The key file proves ownership of the host it is served on, so it is served
// only on the deployment's own host. On a customer's custom domain it would
// claim a host Formy does not own.
export function shouldServeIndexNowKey({ host = '', appUrl = '', customDomain = false } = {}) {
  if (customDomain) return false
  const requestHost = normalizeIndexHost(host)
  return Boolean(requestHost) && requestHost === normalizeIndexHost(appUrl)
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeXmlText(value) {
  return String(value).trim().replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return XML_ENTITIES[entity.toLowerCase()] ?? match
    const code = entity[1].toLowerCase() === 'x'
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10)
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

function normalizeLastmod(value) {
  if (!value) return null
  const time = Date.parse(decodeXmlText(value))
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

const firstTagText = (body, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(body)?.[1]

// The <url> entries of a sitemap urlset. Image and alternate-language children
// use prefixed tags (<image:loc>, <xhtml:link>) that the bare <loc> match skips.
export function parseSitemapEntries(xml) {
  const entries = []
  for (const [, body] of String(xml ?? '').matchAll(/<url(?:\s[^>]*)?>([\s\S]*?)<\/url>/gi)) {
    const loc = firstTagText(body, 'loc')
    if (!loc?.trim()) continue
    entries.push({ loc: decodeXmlText(loc), lastmod: normalizeLastmod(firstTagText(body, 'lastmod')) })
  }
  return entries
}

export const isSitemapIndex = (xml) => /<sitemapindex[\s>]/i.test(String(xml ?? ''))

// @nuxtjs/sitemap still renders the sitemap when one of its sources fails, and
// reports the failure only as `errors=true` on the stylesheet URL. The dates
// such a sitemap carries are not the site's: the API source supplies the
// <lastmod> of templates that also exist locally, so losing it re-dates them
// without any content change. Neither side of a diff may come from one.
export function sitemapReportsFailedSource(xml) {
  const stylesheet = /<\?xml-stylesheet\b[\s\S]*?\?>/i.exec(String(xml ?? ''))?.[0] || ''
  return /[?&](?:amp;)?errors=true\b/i.test(stylesheet)
}

export function parseSitemapIndex(xml) {
  return [...String(xml ?? '').matchAll(/<sitemap(?:\s[^>]*)?>([\s\S]*?)<\/sitemap>/gi)]
    .map(([, body]) => firstTagText(body, 'loc'))
    .filter((loc) => loc?.trim())
    .map(decodeXmlText)
}

// What changed between two sitemap snapshots, keyed by <loc>. A <lastmod> that
// moved in either direction is a change (a revert is still new content). A URL
// that disappeared is `removed`: it is announced only once the live site shows
// it is gone from the index (assessRemovedPage below).
export function diffSitemapEntries(before = [], after = []) {
  const previous = new Map(before.map(({ loc, lastmod }) => [loc, lastmod ?? null]))
  const current = new Map(after.map(({ loc, lastmod }) => [loc, lastmod ?? null]))
  const added = []
  const updated = []
  for (const [loc, lastmod] of current) {
    if (!previous.has(loc)) added.push(loc)
    else if (previous.get(loc) !== lastmod) updated.push(loc)
  }
  return {
    added: added.sort(),
    updated: updated.sort(),
    removed: [...previous.keys()].filter((loc) => !current.has(loc)).sort(),
    unchanged: current.size - added.length - updated.length,
  }
}

export function entriesModifiedSince(entries = [], since) {
  const threshold = Date.parse(since)
  if (Number.isNaN(threshold)) throw new TypeError(`--since is not a date: ${since}`)
  return entries
    .filter(({ lastmod }) => lastmod && Date.parse(lastmod) >= threshold)
    .map(({ loc }) => loc)
    .sort()
}

// Only absolute URLs on the deployment's own origin, without a query string or
// fragment, are announced: that is the canonical form the sitemap publishes,
// and one URL on another host makes the engine reject the whole batch (422).
export function filterSubmittableUrls(urls = [], origin = '') {
  const base = normalizeOrigin(origin)
  const accepted = new Set()
  const rejected = []
  for (const value of urls) {
    let url
    try {
      url = new URL(value)
    } catch {
      rejected.push({ url: String(value), reason: 'not an absolute URL' })
      continue
    }
    if (!base || url.origin !== base) rejected.push({ url: url.href, reason: `not on ${base || 'the configured origin'}` })
    else if (url.search || url.hash) rejected.push({ url: url.href, reason: 'carries a query string or fragment' })
    else accepted.add(url.href)
  }
  return { urls: [...accepted].sort(), rejected }
}

export function selectChangedUrls({ before = [], after = [], origin = '' } = {}) {
  const diff = diffSitemapEntries(before, after)
  const warnings = []
  let candidates = [...diff.added, ...diff.updated]
  if (after.length && before.length < after.length * BASELINE_MIN_SHARE) {
    warnings.push(`The baseline sitemap has ${before.length} URLs against ${after.length} now, so it is not trusted to say what was added; only the ${diff.updated.length} re-dated URLs are announced.`)
    candidates = diff.updated
  }
  return { diff, warnings, ...filterSubmittableUrls(candidates, origin) }
}

export function buildIndexNowPayload({ origin, key, urlList }) {
  const base = new URL(normalizeOrigin(origin))
  return {
    host: base.hostname,
    key,
    keyLocation: `${base.origin}${indexNowKeyPath(key)}`,
    urlList,
  }
}

// Response codes from https://www.indexnow.org/documentation. 200 and 202 both
// mean the URLs were received; neither means they were crawled or indexed.
// 429 is not retried: the protocol reads repeated submissions as spam.
const RESPONSES = {
  200: { outcome: 'accepted', meaning: 'URLs submitted' },
  202: { outcome: 'accepted', meaning: 'URLs received; the engine is still validating the key' },
  400: { outcome: 'rejected', meaning: 'bad request (invalid format)' },
  403: { outcome: 'rejected', meaning: 'key not valid: the key file is missing or does not contain the key' },
  422: { outcome: 'rejected', meaning: 'a URL is not on the host, or the key does not match the protocol schema' },
  429: { outcome: 'deferred', meaning: 'too many requests (potential spam); not retried' },
}

export function describeIndexNowResponse(status) {
  if (RESPONSES[status]) return { status, ...RESPONSES[status] }
  if (!status || status >= 500) return { status: status || null, outcome: 'deferred', meaning: 'the engine or the network was unavailable' }
  return { status, outcome: 'rejected', meaning: `unexpected HTTP ${status}` }
}

function tagAttributes(tag) {
  const attributes = {}
  for (const [, name, , doubleQuoted, singleQuoted, bare] of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    attributes[name.toLowerCase()] = decodeXmlText(doubleQuoted ?? singleQuoted ?? bare ?? '')
  }
  return attributes
}

// The noindex a page gives Bing, in its X-Robots-Tag header or in a robots or
// bingbot meta tag, described; null when it gives none.
export function noindexDirective({ robotsHeader = '', html = '' } = {}) {
  if (/\bnoindex\b|\bnone\b/i.test(robotsHeader)) return `X-Robots-Tag: ${robotsHeader}`
  const head = String(html).split(/<\/head>/i)[0]
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const { name = '', content = '' } = tagAttributes(tag)
    if (['robots', 'bingbot'].includes(name.toLowerCase()) && /\bnoindex\b|\bnone\b/i.test(content)) {
      return `meta ${name.toLowerCase()}: ${content}`
    }
  }
  return null
}

// Re-checks, on the live page, what the sitemap promises before the URL is
// announced: a 200 without a redirect, no noindex for Bing in the header or the
// HTML, and a canonical that names the URL itself. Returns the reason to skip
// the URL, or null when it may be announced.
export function assessAnnouncedPage({ url, status, robotsHeader = '', html = '' }) {
  if (status !== 200) return `HTTP ${status}`
  const noindex = noindexDirective({ robotsHeader, html })
  if (noindex) return noindex
  const head = String(html).split(/<\/head>/i)[0]
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) {
    const { rel = '', href = '' } = tagAttributes(tag)
    if (!rel.toLowerCase().split(/\s+/).includes('canonical') || !href) continue
    let canonical
    try {
      canonical = new URL(href, url).href
    } catch {
      return `unparseable canonical ${href}`
    }
    if (canonical !== new URL(url).href) return `canonical points to ${canonical}`
  }
  return null
}

// A URL that left the sitemap (a removed page, or one set to noindex) is
// announced once the live site shows it is out of the index: it answers 404 or
// 410, redirects permanently (301 or 308) on its own host, or answers 200 with
// a noindex. A removed URL that still answers as an indexable page is reported
// and never announced. The re-check asks for the URL with a query string of its
// own, so no shared page cache answers it with a copy from before the deploy.
// See docs/seo-indexability.md, "Bing and IndexNow".
export const REMOVED_URL_RECHECK_PARAM = 'indexnow-recheck'

export function removedUrlRecheckUrl(url, token) {
  const target = new URL(url)
  target.searchParams.set(REMOVED_URL_RECHECK_PARAM, String(token))
  return target.href
}

export const REMOVED_STILL_INDEXABLE = 'removed, still indexable, not announced'

// { announce, reason } for a URL that left the sitemap, from the live answer
// to its re-check (redirects not followed).
export function assessRemovedPage({ url, status, location = '', robotsHeader = '', html = '' }) {
  if (status === 404 || status === 410) return { announce: true, reason: `HTTP ${status}` }
  if (status === 301 || status === 308) {
    let target
    try {
      target = new URL(location, url)
    } catch {
      return { announce: false, reason: `HTTP ${status} to an unparseable location` }
    }
    if (!location || target.origin !== new URL(url).origin) {
      return { announce: false, reason: `HTTP ${status} to ${location ? target.origin : 'no location'}` }
    }
    // Only the query or the fragment changed: the page did not move.
    if (target.pathname === new URL(url).pathname) {
      return { announce: false, reason: `HTTP ${status} to the same path` }
    }
    return { announce: true, reason: `HTTP ${status} to ${target.pathname}` }
  }
  if (status === 200) {
    const noindex = noindexDirective({ robotsHeader, html })
    return noindex ? { announce: true, reason: noindex } : { announce: false, reason: REMOVED_STILL_INDEXABLE }
  }
  return { announce: false, reason: status ? `HTTP ${status}` : 'no answer' }
}
