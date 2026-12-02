#!/usr/bin/env node
/**
 * Formy GSC baseline snapshot
 * ---------------------------
 * Produces a dated, reproducible snapshot of the organic-search metrics the
 * SEO consolidation programme intends to move, so later work can be *measured*
 * instead of asserted.
 *
 * Why this exists: the numbers we had been quoting lived in prose (board notes,
 * decision logs). Prose numbers cannot be re-derived, because the definitions
 * behind them - cluster membership, cannibalisation threshold, index-bloat
 * denominator, country/device/search-type filters - were never written down.
 * Two people measuring "the signature cluster" got different answers. Every
 * metric below is therefore computed from artefacts that are committed to this
 * repo (`client/data/seo/keyword-map.json`) over an explicit frozen date
 * window. A live rerun may contain revised data; this legacy collector does not
 * retain the request/response provenance provided by seo:gsc:pull.
 *
 * Usage:
 *   npm run seo:baseline                      # re-derive the frozen baseline window
 *   npm run seo:baseline -- --write           # write docs/seo/baseline-<end>.json
 *   npm run seo:baseline -- --start 2026-08-01 --end 2026-10-27 --write
 *   npm run seo:baseline -- --compare ../docs/seo/baseline-2026-07-27.json
 *                                             # diff a fresh pull against the baseline
 *   npm run seo:baseline -- --json            # snapshot to stdout
 *
 * Credentials: a Google service account with Search Console read access. The
 * key file is NEVER committed and never printed. Point at it with
 * GSC_SA_KEY_FILE, or leave it at the default ~/.config/formy/gsc-sa.json.
 *
 * Search Console is a read-only source here; this script never writes to it.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { createSign } from 'node:crypto'

// ---------------------------------------------------------------------------
// The frozen baseline. Do not "refresh" these dates: the whole point is that
// the pre-consolidation state stays comparable. Take a NEW dated snapshot
// instead (--start/--end/--write) and diff it against this one (--compare).
//
// Start date is not arbitrary: 2026-05-01 is the first day the property has
// any Search Console data at all, so no earlier window exists.
// End date is 2026-07-27, the last day with settled data at capture time
// (Search Console lags ~2-3 days).
// ---------------------------------------------------------------------------
const BASELINE = { start: '2026-05-01', end: '2026-07-27' }
const PROPERTY = 'sc-domain:formy.co.il'
const ORIGIN = 'https://formy.co.il'
const SITEMAP_URL = `${ORIGIN}/sitemap.xml`
const COUNTRY = 'isr'
const SEARCH_TYPE = 'web'
// Queries containing the brand. Brand demand grows with ads and word of mouth,
// not with consolidation work, so it is reported separately and must never be
// counted as evidence that a structural SEO change worked.
const BRAND_RE = /formy|פורמי/i

const argv = process.argv.slice(2)
const args = new Set(argv)
const flag = (name, fallback = null) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback
}

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..')
const keywordMapFile = path.join(repoRoot, 'client', 'data', 'seo', 'keyword-map.json')

const start = flag('--start', BASELINE.start)
const end = flag('--end', BASELINE.end)
const comparePath = flag('--compare')
const outPath = flag('--out', path.join(repoRoot, 'docs', 'seo', `baseline-${end}.json`))

// --- auth ------------------------------------------------------------------

const keyFile = process.env.GSC_SA_KEY_FILE || path.join(os.homedir(), '.config', 'formy', 'gsc-sa.json')
let cachedToken = null

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')

async function accessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() / 1000 + 60) return cachedToken.value
  if (!fs.existsSync(keyFile)) {
    throw new Error(`Search Console service-account key not found at ${keyFile}. Set GSC_SA_KEY_FILE. Never commit this file.`)
  }
  const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'))
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: key.token_uri,
    exp: now + 3600,
    iat: now,
  })}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')
  const res = await fetch(key.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  })
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status}`)
  const body = await res.json()
  if (!body.access_token) throw new Error('Token exchange returned no access_token')
  cachedToken = { value: body.access_token, expiresAt: now + 3500 }
  return cachedToken.value
}

const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(PROPERTY)}/searchAnalytics/query`

async function searchAnalytics(body) {
  const token = await accessToken()
  const rows = []
  let startRow = 0
  for (;;) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: start, endDate: end, type: SEARCH_TYPE, rowLimit: 25000, startRow, ...body }),
    })
    if (!res.ok) throw new Error(`Search Console ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const page = await res.json()
    const batch = page.rows ?? []
    rows.push(...batch)
    if (batch.length < 25000) break
    startRow += batch.length
    if (startRow > 100000) break
  }
  return rows
}

const israelOnly = { dimensionFilterGroups: [{ filters: [{ dimension: 'country', operator: 'equals', expression: COUNTRY }] }] }

// --- helpers ---------------------------------------------------------------

const round = (n, d = 2) => Number.isFinite(n) ? Number(n.toFixed(d)) : 0
const normalisePath = (url) => {
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '') || '/'
  } catch {
    return url
  }
}
const normaliseTarget = (target) => String(target).replace(/\/+$/, '') || '/'

function summarise(rows) {
  let clicks = 0
  let impressions = 0
  let weightedPosition = 0
  for (const row of rows) {
    clicks += row.clicks
    impressions += row.impressions
    weightedPosition += row.position * row.impressions
  }
  return {
    clicks,
    impressions,
    ctr: impressions ? round((clicks / impressions) * 100) : 0,
    position: impressions ? round(weightedPosition / impressions, 1) : 0,
  }
}

const addDays = (iso, n) => new Date(`${iso}T00:00:00Z`).getTime() + n * 864e5
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10)
const dayCount = (a, b) => Math.round((addDays(b, 0) - addDays(a, 0)) / 864e5) + 1

// --- collect ---------------------------------------------------------------

async function collect() {
  const [totals, totalsAllCountries, devices, daily, pages, queries, queryPages] = await Promise.all([
    searchAnalytics({ ...israelOnly }),
    searchAnalytics({}),
    searchAnalytics({ dimensions: ['device'], ...israelOnly }),
    searchAnalytics({ dimensions: ['date'], ...israelOnly }),
    searchAnalytics({ dimensions: ['page'], ...israelOnly }),
    searchAnalytics({ dimensions: ['query'], ...israelOnly }),
    searchAnalytics({ dimensions: ['query', 'page'], ...israelOnly }),
  ])

  const keywordMap = JSON.parse(fs.readFileSync(keywordMapFile, 'utf8'))

  // Cluster membership is whatever the committed keyword map says it is: a
  // cluster owns its primaryTarget plus every distinct target its keywords
  // point at. That definition lives in git, so the number is re-derivable.
  const clusterPaths = new Map()
  for (const cluster of keywordMap.clusters) {
    const owned = new Set([normaliseTarget(cluster.primaryTarget)])
    for (const keyword of cluster.keywords ?? []) owned.add(normaliseTarget(keyword.target))
    clusterPaths.set(cluster.id, owned)
  }
  // A URL claimed by two clusters is a keyword-map defect, not a metric. Record
  // it rather than silently assigning the traffic to whichever cluster sorts first.
  const overlaps = []
  const claimedBy = new Map()
  for (const [id, owned] of clusterPaths) {
    for (const p of owned) {
      if (claimedBy.has(p)) overlaps.push({ path: p, clusters: [claimedBy.get(p), id].sort() })
      else claimedBy.set(p, id)
    }
  }

  const pageRows = pages.map((row) => ({ path: normalisePath(row.keys[0]), ...row }))
  const pageByPath = new Map()
  for (const row of pageRows) {
    const prev = pageByPath.get(row.path)
    if (prev) {
      prev.clicks += row.clicks
      prev.impressions += row.impressions
      prev.weighted += row.position * row.impressions
    } else {
      pageByPath.set(row.path, { clicks: row.clicks, impressions: row.impressions, weighted: row.position * row.impressions })
    }
  }

  const clusters = [...clusterPaths.entries()]
    .map(([id, owned]) => {
      const cluster = keywordMap.clusters.find((c) => c.id === id)
      const rows = [...pageByPath.entries()]
        .filter(([p]) => owned.has(p))
        .map(([, v]) => ({ clicks: v.clicks, impressions: v.impressions, position: v.impressions ? v.weighted / v.impressions : 0 }))
      return {
        id,
        label: cluster.label,
        primaryTarget: normaliseTarget(cluster.primaryTarget),
        ownedPaths: [...owned].sort(),
        pagesWithImpressions: rows.length,
        ...summarise(rows),
      }
    })
    .sort((a, b) => b.impressions - a.impressions || a.id.localeCompare(b.id))

  // Cannibalisation, defined against intent rather than an arbitrary
  // "3+ pages" cut-off: the keyword map assigns every mapped keyword exactly
  // one target page, so any impression that keyword earns on a *different*
  // Formy URL is leaked. That is precisely what consolidation is meant to fix.
  const hitsByQuery = new Map()
  for (const row of queryPages) {
    const [query, url] = row.keys
    if (!hitsByQuery.has(query)) hitsByQuery.set(query, [])
    hitsByQuery.get(query).push({ path: normalisePath(url), impressions: row.impressions, clicks: row.clicks, position: round(row.position, 1) })
  }

  const leaks = []
  let mappedImpressions = 0
  let leakedImpressions = 0
  let mappedWithData = 0
  let mappedSplit = 0
  // Keywords not marked live (status planned or backlog), most often a page
  // registered in the keyword map before it is built. Such a keyword has no
  // page of its own to land on yet, so its impressions count as leaked in the
  // headline rate. That keeps the headline comparable with earlier snapshots;
  // the notLiveKeywords block below reports them separately so registering an
  // owner early is not mistaken for a regression.
  let notLiveWithData = 0
  let notLiveImpressions = 0
  let notLiveLeaked = 0
  const seenKeywords = new Set()
  for (const cluster of keywordMap.clusters) {
    for (const keyword of cluster.keywords ?? []) {
      if (seenKeywords.has(keyword.keyword)) continue
      seenKeywords.add(keyword.keyword)
      const hits = hitsByQuery.get(keyword.keyword)
      if (!hits) continue
      const target = normaliseTarget(keyword.target)
      const total = hits.reduce((sum, hit) => sum + hit.impressions, 0)
      const intended = hits.filter((hit) => hit.path === target).reduce((sum, hit) => sum + hit.impressions, 0)
      mappedWithData += 1
      mappedImpressions += total
      leakedImpressions += total - intended
      if (hits.length > 1) mappedSplit += 1
      if ((keyword.status ?? 'live') !== 'live') {
        notLiveWithData += 1
        notLiveImpressions += total
        notLiveLeaked += total - intended
      }
      leaks.push({
        query: keyword.keyword,
        cluster: cluster.id,
        target,
        status: keyword.status ?? 'live',
        pagesServing: hits.length,
        impressions: total,
        intendedImpressions: intended,
        leakedImpressions: total - intended,
        targetIsRanking: intended > 0,
        servedBy: hits.sort((a, b) => b.impressions - a.impressions || a.path.localeCompare(b.path)).slice(0, 5),
      })
    }
  }
  leaks.sort((a, b) => b.leakedImpressions - a.leakedImpressions || a.query.localeCompare(b.query))

  // Generic "how many pages share a query" view, kept so the older 3+-pages
  // framing stays checkable alongside the intent-based one.
  const sharedQueries = [...hitsByQuery.values()]
  const shared = (min) => {
    const hit = sharedQueries.filter((hits) => hits.length >= min)
    return { queries: hit.length, impressions: hit.reduce((sum, hits) => sum + hits.reduce((s, h) => s + h.impressions, 0), 0) }
  }

  // Index coverage: the sitemap is the set of URLs we are actively asking
  // Google to index, so it is the honest denominator for "index bloat". It is
  // generated dynamically (partly from the Notion-backed integrations content),
  // so it is not stable between fetches - always read these figures next to
  // sitemapFetchedAt and sitemapUrls, never as an absolute.
  let sitemapPaths = []
  let sitemapError = null
  const sitemapFetchedAt = new Date().toISOString()
  try {
    const res = await fetch(SITEMAP_URL, { headers: { 'User-Agent': 'formy-seo-baseline' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const xml = await res.text()
    sitemapPaths = [...new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => normalisePath(m[1].trim())))].sort()
  } catch (error) {
    sitemapError = String(error.message ?? error)
  }
  const zeroImpression = sitemapPaths.filter((p) => !pageByPath.has(p))
  const withClicks = sitemapPaths.filter((p) => (pageByPath.get(p)?.clicks ?? 0) > 0)
  const earningNotInSitemap = [...pageByPath.keys()].filter((p) => !sitemapPaths.includes(p)).sort()
  const section = (list) => Object.fromEntries(
    Object.entries(list.reduce((acc, p) => {
      const key = `/${p.split('/')[1] ?? ''}`
      acc[key] = (acc[key] ?? 0) + 1
      return acc
    }, {})).sort((a, b) => b[1] - a[1]),
  )

  // Trend. formy.co.il is a young property still ramping, so a flat
  // before/after comparison would credit consolidation work with growth that
  // was already happening. Capture the trajectory, not just the level.
  const dailyRows = daily
    .map((row) => ({ date: row.keys[0], clicks: row.clicks, impressions: row.impressions, position: round(row.position, 1) }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const blockFor = (from, to) => {
    const slice = daily.filter((row) => row.keys[0] >= from && row.keys[0] <= to)
    return { window: `${from}..${to}`, days: slice.length, ...summarise(slice) }
  }
  const blocks = []
  for (let i = 0; i < 3; i += 1) {
    const to = isoDay(addDays(end, -28 * i))
    const from = isoDay(addDays(end, -28 * i - 27))
    if (from < start && blocks.length) break
    blocks.push(blockFor(from < start ? start : from, to))
  }

  const brandRows = queries.filter((row) => BRAND_RE.test(row.keys[0]))
  const nonBrandRows = queries.filter((row) => !BRAND_RE.test(row.keys[0]))
  const queryImpressions = queries.reduce((sum, row) => sum + row.impressions, 0)

  return {
    generatedAt: new Date().toISOString(),
    generator: 'client/scripts/seo/gsc-baseline.mjs',
    reproduce: `npm run seo:baseline -- --start ${start} --end ${end}`,
    property: PROPERTY,
    window: { start, end, days: dayCount(start, end) },
    filters: { country: COUNTRY, searchType: SEARCH_TYPE, note: 'Israel + web only. 95% of demand is Israeli; mixing countries or search types makes windows incomparable.' },
    definitions: {
      cluster: 'A cluster owns its primaryTarget plus every distinct keyword target in client/data/seo/keyword-map.json. Impressions/clicks are summed over Search Console page-dimension rows for those paths.',
      intentLeak: 'For every keyword in the keyword map that has Search Console data, impressions earned on a Formy URL other than its assigned target. leakRate = leaked / impressions on mapped keywords.',
      sharedQueries: 'Queries whose impressions are split across N or more Formy URLs, with no impression threshold.',
      indexBloat: 'Legacy zeroImpression fields count sitemap URLs with no matching returned Israel/web page row. They do not establish zero traffic or deindexation. The sitemap is the sampled URL set.',
      brand: `Queries matching ${BRAND_RE} are reported separately; brand growth is not evidence that a structural SEO change worked.`,
      position: 'Impression-weighted average position, not the arithmetic mean of row positions.',
      extractionProvenance: 'Unavailable in this legacy collector: exact requests, raw response bytes, response aggregation and pagination termination are not retained. Use seo:gsc:pull for the versioned extraction contract.',
    },
    caveats: [
      'Property totals and returned dimensional sums are distinct. Google documents possible data limitations and different aggregation semantics; a numerical gap does not establish its cause or a Formy defect. Equal sums do not prove completeness. Compare like-for-like scopes and never substitute returned row sums for property totals.',
      'Missing page rows are unavailable observations, not proof of zero traffic or deindexation. Search clicks are not onsite sessions or customers; do not call signups divided by GSC clicks a conversion rate. Positive completed billing records alone do not prove captured cash.',
      'The property has no data before 2026-05-01, so no earlier comparison window exists.',
      'The property is still ramping. Judge later work against the trend blocks below, not against the absolute level.',
      'Sitemap contents change between snapshots and the sitemap is generated dynamically, so index-coverage figures are only meaningful next to indexCoverage.sitemapFetchedAt and indexCoverage.sitemapUrls.',
    ],
    totals: { ...summarise(totals), scope: 'Israel + web' },
    totalsAllCountries: { ...summarise(totalsAllCountries), scope: 'all countries + web' },
    devices: devices
      .map((row) => ({ device: row.keys[0], ...summarise([row]) }))
      .sort((a, b) => b.impressions - a.impressions),
    brandSplit: {
      note: 'Returned query rows only; not the property total or a complete account of brand/non-brand demand.',
      brand: { queries: brandRows.length, ...summarise(brandRows) },
      nonBrand: { queries: nonBrandRows.length, ...summarise(nonBrandRows) },
    },
    trend: { blocks, daily: dailyRows },
    clusters,
    cannibalisation: {
      mappedKeywords: seenKeywords.size,
      mappedKeywordsWithData: mappedWithData,
      mappedKeywordsServedByMoreThanOnePage: mappedSplit,
      impressionsOnMappedKeywords: mappedImpressions,
      leakedImpressions,
      leakRatePct: mappedImpressions ? round((leakedImpressions / mappedImpressions) * 100) : 0,
      notLiveKeywords: {
        keywordsWithData: notLiveWithData,
        impressions: notLiveImpressions,
        leakedImpressions: notLiveLeaked,
        leakRateLiveKeywordsOnlyPct: mappedImpressions - notLiveImpressions
          ? round(((leakedImpressions - notLiveLeaked) / (mappedImpressions - notLiveImpressions)) * 100)
          : 0,
      },
      // How much of real demand the leak rate above actually speaks for. The
      // metric can only see keywords the map knows about, so a high coverage
      // figure is what makes the leak rate trustworthy. Read them together.
      demandCoverage: {
        queryDimensionImpressions: queryImpressions,
        queriesWithData: queries.length,
        unmappedQueriesWithData: queries.length - mappedWithData,
        coverageOfQueryImpressionsPct: queryImpressions ? round((mappedImpressions / queryImpressions) * 100) : 0,
      },
      sharedQueries: { twoOrMorePages: shared(2), threeOrMorePages: shared(3) },
      keywordMapOverlaps: overlaps.sort((a, b) => a.path.localeCompare(b.path)),
      topLeaks: leaks.slice(0, 50),
    },
    indexCoverage: {
      sitemapUrl: SITEMAP_URL,
      sitemapFetchedAt,
      sitemapError,
      sitemapUrls: sitemapPaths.length,
      withImpressions: sitemapPaths.length - zeroImpression.length,
      withClicks: withClicks.length,
      zeroImpressionUrls: zeroImpression.length,
      zeroImpressionBySection: section(zeroImpression),
      zeroImpressionPaths: zeroImpression,
      earningImpressionsButNotInSitemap: earningNotInSitemap,
    },
    pages: [...pageByPath.entries()]
      .map(([p, v]) => ({
        path: p,
        clicks: v.clicks,
        impressions: v.impressions,
        ctr: v.impressions ? round((v.clicks / v.impressions) * 100) : 0,
        position: v.impressions ? round(v.weighted / v.impressions, 1) : 0,
        inSitemap: sitemapPaths.includes(p),
      }))
      .sort((a, b) => b.impressions - a.impressions || a.path.localeCompare(b.path)),
  }
}

// --- compare ---------------------------------------------------------------

const delta = (now, before) => {
  const d = round(now - before, 2)
  const pct = before ? round((d / before) * 100, 1) : null
  return { before, now, delta: d, deltaPct: pct }
}

function report(snapshot, baseline) {
  const lines = []
  const p = (s) => lines.push(s)
  p(`Formy GSC baseline — ${snapshot.window.start}..${snapshot.window.end} (${snapshot.window.days}d, Israel/web)`)
  p(`property ${snapshot.property}`)
  p('')
  p(`totals            ${snapshot.totals.impressions} impressions · ${snapshot.totals.clicks} clicks · CTR ${snapshot.totals.ctr}% · pos ${snapshot.totals.position}`)
  for (const d of snapshot.devices) p(`  ${d.device.padEnd(8)}      ${d.impressions} impressions · ${d.clicks} clicks · CTR ${d.ctr}% · pos ${d.position}`)
  p(`brand split       brand ${snapshot.brandSplit.brand.clicks} clicks / non-brand ${snapshot.brandSplit.nonBrand.clicks} clicks (query dimension)`)
  p('')
  p('trend (28d blocks, newest first)')
  for (const b of snapshot.trend.blocks) p(`  ${b.window}  ${String(b.impressions).padStart(6)} impressions · ${String(b.clicks).padStart(4)} clicks · pos ${b.position}`)
  p('')
  p(`intent leak       ${snapshot.cannibalisation.leakRatePct}% of impressions on mapped keywords land on the wrong Formy page`)
  p(`                  ${snapshot.cannibalisation.leakedImpressions} leaked of ${snapshot.cannibalisation.impressionsOnMappedKeywords}, ${snapshot.cannibalisation.mappedKeywordsServedByMoreThanOnePage} of ${snapshot.cannibalisation.mappedKeywordsWithData} mapped keywords served by >1 page`)
  const notLive = snapshot.cannibalisation.notLiveKeywords
  if (notLive?.keywordsWithData) {
    p(`not-live keywords ${notLive.keywordsWithData} mapped keywords marked planned or backlog carry ${notLive.impressions} impressions, counted as leaked; live keywords only: ${notLive.leakRateLiveKeywordsOnlyPct}%`)
  }
  p(`demand coverage   the keyword map speaks for ${snapshot.cannibalisation.demandCoverage.coverageOfQueryImpressionsPct}% of query-dimension impressions; ${snapshot.cannibalisation.demandCoverage.unmappedQueriesWithData} queries with data are unmapped`)
  p(`returned coverage ${snapshot.indexCoverage.zeroImpressionUrls} of ${snapshot.indexCoverage.sitemapUrls} sitemap URLs have no matching returned page row; ${snapshot.indexCoverage.withClicks} have a returned click`)
  p('                  Missing rows are not zero traffic or deindexation; legacy extraction provenance is unavailable.')
  p('')
  p('top clusters by impressions')
  for (const c of snapshot.clusters.slice(0, 10)) {
    p(`  ${String(c.impressions).padStart(6)} impressions ${String(c.clicks).padStart(4)} clicks pos ${String(c.position).padStart(5)} ${String(c.pagesWithImpressions).padStart(3)} pages  ${c.id}`)
  }

  if (!baseline) return lines.join('\n')

  p('')
  p(`=== vs baseline ${baseline.window.start}..${baseline.window.end} ===`)
  const sameLength = snapshot.window.days === baseline.window.days
  if (!sameLength) {
    p(`  !! window lengths differ (${baseline.window.days}d baseline vs ${snapshot.window.days}d now).`)
    p('  !! Volume metrics are shown PER DAY so they stay comparable. Prefer an')
    p('  !! equal-length window before drawing conclusions about volume.')
  }
  const perDay = (value, days) => sameLength ? value : round(value / days, 1)
  const show = (label, d) => p(`  ${label.padEnd(22)} ${String(d.before).padStart(8)} -> ${String(d.now).padStart(8)}  ${d.delta > 0 ? '+' : ''}${d.delta}${d.deltaPct === null ? '' : ` (${d.deltaPct > 0 ? '+' : ''}${d.deltaPct}%)`}`)
  const showVolume = (label, now, before) => show(
    sameLength ? label : `${label}/day`,
    delta(perDay(now, snapshot.window.days), perDay(before, baseline.window.days)),
  )
  showVolume('impressions', snapshot.totals.impressions, baseline.totals.impressions)
  showVolume('clicks', snapshot.totals.clicks, baseline.totals.clicks)
  show('CTR %', delta(snapshot.totals.ctr, baseline.totals.ctr))
  show('avg position', delta(snapshot.totals.position, baseline.totals.position))
  showVolume('non-brand clicks', snapshot.brandSplit.nonBrand.clicks, baseline.brandSplit.nonBrand.clicks)
  show('intent leak %', delta(snapshot.cannibalisation.leakRatePct, baseline.cannibalisation.leakRatePct))
  if (baseline.cannibalisation.demandCoverage) {
    show('demand cover %', delta(
      snapshot.cannibalisation.demandCoverage.coverageOfQueryImpressionsPct,
      baseline.cannibalisation.demandCoverage.coverageOfQueryImpressionsPct,
    ))
  }
  show('URLs without rows', delta(snapshot.indexCoverage.zeroImpressionUrls, baseline.indexCoverage.zeroImpressionUrls))
  p('')
  p('  cluster movement (impressions / weighted position)')
  const before = new Map(baseline.clusters.map((c) => [c.id, c]))
  for (const c of snapshot.clusters.slice(0, 12)) {
    const b = before.get(c.id)
    if (!b) continue
    p(`    ${c.id.padEnd(32)} ${String(perDay(b.impressions, baseline.window.days)).padStart(7)} -> ${String(perDay(c.impressions, snapshot.window.days)).padStart(7)}${sameLength ? '' : '/day'}   pos ${String(b.position).padStart(5)} -> ${String(c.position).padStart(5)}`)
  }
  p('')
  p('  Position is the honest headline: impressions and clicks on this property')
  p('  are still ramping, so read them against trend.blocks, not in isolation.')
  return lines.join('\n')
}

// --- main ------------------------------------------------------------------

// Resolve --compare before spending a minute on API calls. The path may be
// relative to the cwd or to the repo root, so the same invocation works from
// client/ and from the repo root.
let baseline = null
if (comparePath) {
  const candidates = [path.resolve(comparePath), path.resolve(repoRoot, comparePath)]
  const found = candidates.find((candidate) => fs.existsSync(candidate))
  if (!found) {
    process.stderr.write(`--compare file not found. Tried:\n  ${candidates.join('\n  ')}\n`)
    process.exit(1)
  }
  baseline = JSON.parse(fs.readFileSync(found, 'utf8'))
}

const snapshot = await collect()

if (args.has('--json')) {
  process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`)
} else {
  process.stdout.write(`${report(snapshot, baseline)}\n`)
}

if (args.has('--write')) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`)
  process.stdout.write(`\nwrote ${path.relative(repoRoot, outPath)}\n`)
}
