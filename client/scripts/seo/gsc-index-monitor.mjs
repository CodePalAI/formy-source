#!/usr/bin/env node
/**
 * Formy index-coverage monitor (Search Console URL Inspection API)
 * ----------------------------------------------------------------
 * Samples a prioritised set of URLs, asks Search Console what Google actually
 * did with each one, and diffs the answer against a committed snapshot so a
 * page that stops being indexed - or was never crawled in the first place - is
 * reported on a schedule instead of being noticed by accident.
 *
 * Why it classifies the way it does (this is the whole point of the file)
 * ----------------------------------------------------------------------
 * The obvious implementation reports `coverageState`, the human-readable string
 * the Search Console UI shows. Measured on 2026-07-30 against this property,
 * that string is NOT deterministic for the URLs this monitor exists to catch.
 * `/features/conditional-logic`, inspected five times inside 35 seconds:
 *
 *   languageCode=he  "נסרק אך לא נכלל באינדקס"        (crawled, not indexed)
 *   languageCode=en  "Discovered - currently not indexed"
 *   languageCode=he  "כתובת האתר לא ידועה ל-Google"    (unknown to Google)
 *   languageCode=en  "URL is unknown to Google"
 *   (default)        "URL is unknown to Google"
 *
 * Three different states for one unchanged URL, and the Hebrew rendering does
 * not even agree with the English one taken seconds earlier. Reproduced on
 * `/features/embed-forms`. Across every one of those calls the structural
 * fields never moved: `verdict: NEUTRAL`, no `lastCrawlTime`, no
 * `googleCanonical`. Indexed URLs (`/compare/google-forms`,
 * `/templates/form-101`) were stable on all fields including the string.
 *
 * So this monitor classifies on the documented structural fields only, and
 * treats `coverageState` as a display label it records but never compares.
 * Google's own schema is explicit about the two that matter:
 *   lastCrawlTime   "Absent if the URL was never crawled successfully."
 *   googleCanonical "If the page was not indexed, this field is absent."
 * A monitor that alerted on the string would produce false alarms and false
 * all-clears on exactly the never-crawled pages it is supposed to find.
 *
 * Two further traps this encodes, both hit while validating the first run:
 *   - The API returns INDEX STATUS, not a live test. `/tools/stamp-maker`
 *     reports BLOCKED_BY_META_TAG as of a 2026-06-29 crawl while the live page
 *     serves no noindex at all: accurate about Google, stale about the site.
 *     Every problem is therefore reported with the date it was observed.
 *   - A URL that does not exist inspects identically to a live page Googlebot
 *     never fetched. `/templates/industries` was a keyword-map primaryTarget
 *     that 404s, and it reported "unknown to Google" for that reason alone.
 *     Records carry `inSitemap` and the advice says so, because two of the
 *     three URLs in this row's own evidence were 404s misread as an
 *     indexation defect. That target was remapped to the live `/templates` hub
 *     (board row 58) and `test/unit/seo-keyword-map-targets.test.ts` now fails
 *     CI when any primaryTarget stops resolving to a real route, so this tool
 *     no longer has to be the thing that discovers a phantom URL.
 *   - A block is only a defect when it CONTRADICTS the site's own declarations.
 *     `/home` is disallowed in robots.txt and absent from the sitemap: the block
 *     is working, and alerting on it every week would be pure noise. Such URLs
 *     are printed under "blocked as intended" and excluded from the problem
 *     count. The same logic applies to a canonical we declared ourselves and
 *     Google honoured (CONSOLIDATED) versus one Google overrode
 *     (DUPLICATE_ALT_CANONICAL). When sitemap membership is unknown, the block
 *     is reported rather than excused - the tool never assumes intent.
 *
 * Quota (https://developers.google.com/webmaster-tools/limits)
 * -----------------------------------------------------------
 * URL inspection is capped **per site** at 2,000 QPD and 600 QPM, and that
 * quota is shared with every other consumer of this property. One inspection
 * measured ~6.5s, so the practical constraint is the day cap, not throughput.
 * This script therefore:
 *   - samples (default 150 URLs/run) instead of walking all ~500 sitemap URLs,
 *   - caches every result and skips URLs re-inspected within --max-age-days, so
 *     a repeated run in the same week costs almost nothing,
 *   - keeps a per-UTC-day ledger and refuses to spend past --daily-budget
 *     (default 400 = 20% of the site's 2,000 QPD), leaving the rest for humans,
 *   - throttles to --concurrency with a minimum request interval, and backs off
 *     on 429/5xx, aborting the run cleanly rather than hammering the quota.
 *
 * Sampling is deliberate, prioritised and deterministic:
 *   1. commercial - every `primaryTarget` in client/data/seo/keyword-map.json,
 *      except clusters still marked `planned` (their page is not built yet).
 *      These are the pages the business has declared it wants to rank.
 *   2. traffic    - the highest-impression URLs from the committed baseline
 *      (docs/seo/baseline-2026-07-27.json), or a fresh Pages.csv from
 *      `npm run seo:gsc:pull` via --pages-csv. Losing one of these is the most
 *      expensive failure available.
 *   3. watchlist  - anything the previous run found not indexed, re-checked
 *      every run until it recovers.
 *   4. rotating   - the rest of the URL universe, round-robin from a persisted
 *      cursor, so the long tail is covered over successive runs without ever
 *      paying for it all at once.
 *
 * The universe is built from committed artefacts first because the live sitemap
 * is not stable: it served 512 URLs at the 2026-07-27 baseline capture and 504
 * on 2026-07-30, with the eight /integrations/* detail pages missing (all still
 * HTTP 200). A monitor whose sample silently changes with that drift cannot be
 * diffed across runs, so the sitemap is additive input and a reported signal,
 * never the source of truth.
 *
 * Credentials: a Google service account with Search Console read access. The
 * key is never committed and never printed; resolved from $GSC_SA_KEY_JSON,
 * $GSC_SA_KEY_FILE, then ~/.config/formy/gsc-sa.json (same as seo:gsc:pull).
 *
 * Usage
 *   cd client
 *   npm run seo:index:monitor                      # sample, report, diff
 *   npm run seo:index:monitor -- --dry-run         # show the sample, spend 0 quota
 *   npm run seo:index:monitor -- --json            # machine-readable report
 *   npm run seo:index:monitor -- --budget 40 --tier commercial
 *   npm run seo:index:monitor -- --write-snapshot  # freeze docs/seo/index-coverage-<date>.json
 *   npm run seo:index:monitor -- --fail-on priority
 */

import { createSign } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { loadGscCsv } from '../seo-gsc-opportunities.mjs'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const repoRoot = path.resolve(clientRoot, '..')

export const DEFAULTS = {
  property: 'sc-domain:formy.co.il',
  origin: 'https://formy.co.il',
  sitemapUrl: 'https://formy.co.il/sitemap.xml',
  keywordMap: 'data/seo/keyword-map.json',
  baseline: 'docs/seo/baseline-2026-07-27.json',
  stateDir: 'data/seo/index-monitor',
  snapshotDir: 'docs/seo',
  keyFile: path.join(homedir(), '.config', 'formy', 'gsc-sa.json'),
  // Per-run and per-UTC-day caps. Google allows 2,000 inspections/day per site,
  // shared with every other consumer; 400 keeps 80% of it for everyone else.
  budget: 150,
  dailyBudget: 400,
  // 600 QPM per site. concurrency 4 at the measured ~6.5s/call is ~37 QPM; the
  // interval floor keeps us under ~240 QPM even if the API suddenly gets fast.
  concurrency: 4,
  minIntervalMs: 250,
  maxAgeDays: 6,
  trafficTop: 25,
  rotate: 40,
  failOn: 'regression',
}

const INSPECT_URL = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect'
const TIERS = ['commercial', 'traffic', 'watchlist', 'rotating']
const FAIL_MODES = ['none', 'regression', 'priority', 'any']
const PRIORITY_TIERS = new Set(['commercial', 'traffic', 'watchlist'])

/** pageFetchState values that mean Google could not retrieve the page. */
const FETCH_ERROR_STATES = new Set([
  'SOFT_404', 'NOT_FOUND', 'ACCESS_DENIED', 'SERVER_ERROR', 'REDIRECT_ERROR',
  'ACCESS_FORBIDDEN', 'BLOCKED_4XX', 'INTERNAL_CRAWL_ERROR', 'INVALID_URL',
])

/** States where the site itself asked Google to stay away. */
const BLOCKED_STATES = new Set(['BLOCKED_ROBOTS', 'BLOCKED_NOINDEX'])

/**
 * Bumped whenever classification changes meaning. Cached records carry it, and
 * a mismatch invalidates the cache entry: otherwise a logic fix would silently
 * report the old verdict for every URL still inside the freshness window.
 */
export const CLASSIFIER_VERSION = 2

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

export function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else { out[key] = next; i++ }
  }
  return out
}

const num = (value, fallback) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

/**
 * One canonical spelling per page so the cache, the snapshot and the diff all
 * key on the same string. Trailing slashes are dropped (the site canonicalises
 * without them), the origin is stripped, and the query/fragment go with it.
 */
export function normalisePath(value, origin = DEFAULTS.origin) {
  let s = String(value || '').trim()
  if (!s) return null
  if (s.startsWith(origin)) s = s.slice(origin.length)
  else if (/^https?:\/\//i.test(s)) return null
  s = s.split('#')[0].split('?')[0]
  if (!s.startsWith('/')) s = `/${s}`
  s = s.replace(/\/{2,}/g, '/')
  if (s.length > 1) s = s.replace(/\/+$/, '')
  return s || '/'
}

export const toUrl = (p, origin = DEFAULTS.origin) => `${origin}${p === '/' ? '/' : p}`

export function parseSitemapUrls(xml, origin = DEFAULTS.origin) {
  const out = []
  const seen = new Set()
  for (const m of String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const p = normalisePath(m[1], origin)
    if (p && !seen.has(p)) { seen.add(p); out.push(p) }
  }
  return out
}

// ---------------------------------------------------------------------------
// classification  (structural fields only - see the header)
// ---------------------------------------------------------------------------

/**
 * Turns an indexStatusResult into a stable state.
 *
 * Deliberately ignores `coverageState`: measured non-deterministic across
 * repeated calls for never-crawled URLs, and localised by `languageCode`.
 * Order matters - a blocked or unfetchable page is reported by its cause, not
 * by the downstream fact that it also has no crawl date.
 */
export function classifyIndexStatus(result, { url = null } = {}) {
  const r = result || {}
  const verdict = r.verdict || 'VERDICT_UNSPECIFIED'
  const crawled = Boolean(r.lastCrawlTime)
  const googleCanonical = r.googleCanonical ? normalisePath(r.googleCanonical) : null
  const userCanonical = r.userCanonical ? normalisePath(r.userCanonical) : null
  const self = url ? normalisePath(url) : null
  const canonicalElsewhere = Boolean(googleCanonical && self && googleCanonical !== self)
  // We asked for the consolidation ourselves (301 or rel=canonical) and Google
  // agreed - that is a working consolidation, not an indexation defect.
  const declaredElsewhere = Boolean(canonicalElsewhere && userCanonical && userCanonical === googleCanonical)

  const base = { verdict, crawled, canonicalElsewhere, googleCanonical }

  if (r.indexingState === 'BLOCKED_BY_META_TAG' || r.indexingState === 'BLOCKED_BY_HTTP_HEADER') {
    return { ...base, state: 'BLOCKED_NOINDEX', indexed: false, problem: true, detail: r.indexingState }
  }
  if (r.robotsTxtState === 'DISALLOWED' || r.indexingState === 'BLOCKED_BY_ROBOTS_TXT' || r.pageFetchState === 'BLOCKED_ROBOTS_TXT') {
    return { ...base, state: 'BLOCKED_ROBOTS', indexed: false, problem: true, detail: r.robotsTxtState || r.pageFetchState }
  }
  if (FETCH_ERROR_STATES.has(r.pageFetchState)) {
    return { ...base, state: 'FETCH_ERROR', indexed: false, problem: true, detail: r.pageFetchState }
  }
  if (verdict === 'PASS') {
    if (!canonicalElsewhere) return { ...base, state: 'INDEXED', indexed: true, problem: false, detail: null }
    return declaredElsewhere
      ? { ...base, state: 'CONSOLIDATED', indexed: true, problem: false, detail: `consolidated into ${googleCanonical} as declared` }
      : { ...base, state: 'INDEXED_ALT_CANONICAL', indexed: true, problem: true, detail: `Google canonical: ${googleCanonical}` }
  }
  if (canonicalElsewhere) {
    // The site asked for this (redirect or rel=canonical) and Google agreed:
    // an intended consolidation, not a defect. Only report it when Google
    // overrode a canonical we did not declare.
    return declaredElsewhere
      ? { ...base, state: 'CONSOLIDATED', indexed: false, problem: false, detail: `consolidated into ${googleCanonical} as declared` }
      : { ...base, state: 'DUPLICATE_ALT_CANONICAL', indexed: false, problem: true, detail: `Google canonical: ${googleCanonical}` }
  }
  if (!crawled) {
    return { ...base, state: 'NEVER_CRAWLED', indexed: false, problem: true, detail: 'no lastCrawlTime' }
  }
  return { ...base, state: 'CRAWLED_NOT_INDEXED', indexed: false, problem: true, detail: `last crawl ${r.lastCrawlTime}` }
}

/** The subset that is safe to persist and diff. `coverageState` rides along labelled. */
export function toRecord(inspection, { path: p, tier, impressions = 0, inSitemap = null, checkedAt }) {
  const status = inspection?.inspectionResult?.indexStatusResult ?? {}
  const cls = classifyIndexStatus(status, { url: toUrl(p) })
  // The site states what it wants indexed in two places: the sitemap lists it,
  // or the keyword map targets it. A block that agrees with both is the block
  // doing its job, not a defect - only a conflict between the two is a defect.
  // Sitemap membership must be positively known: `null` means we could not
  // read the sitemap, and an unknown intent is reported rather than excused.
  const intentionalBlock = BLOCKED_STATES.has(cls.state)
    && inSitemap === false
    && tier !== 'commercial'
  return {
    path: p,
    tier,
    impressions,
    inSitemap,
    checkedAt,
    classifier: CLASSIFIER_VERSION,
    state: cls.state,
    indexed: cls.indexed,
    problem: cls.problem && !intentionalBlock,
    intentionalBlock,
    detail: cls.detail,
    verdict: cls.verdict,
    lastCrawlTime: status.lastCrawlTime ?? null,
    googleCanonical: status.googleCanonical ?? null,
    userCanonical: status.userCanonical ?? null,
    robotsTxtState: status.robotsTxtState ?? null,
    indexingState: status.indexingState ?? null,
    pageFetchState: status.pageFetchState ?? null,
    crawledAs: status.crawledAs ?? null,
    referringUrls: (status.referringUrls ?? []).length,
    knownInSitemapByGoogle: Array.isArray(status.sitemap) && status.sitemap.length > 0,
    // Display only. Never compared: see the header for the measured wobble.
    coverageStateLabel: status.coverageState ?? null,
  }
}

/**
 * A never-crawled verdict on a URL that is not in the sitemap is usually a dead
 * route, not a crawl-budget problem: inspecting a 404 also returns "URL is
 * unknown to Google". Two of this row's three evidence URLs were exactly that.
 *
 * Everything else is reported *as of Google's last crawl*, which is what the
 * index-status API returns - it is not a live fetch. A page fixed after that
 * date still reports the old state until Google re-crawls, so the advice says
 * when the observation was made.
 */
export function adviseRecord(record) {
  const asOf = record.lastCrawlTime ? ` As of Google's last crawl on ${String(record.lastCrawlTime).slice(0, 10)} (not a live check) — if this was fixed since, wait for a re-crawl.` : ''
  if (record.intentionalBlock) {
    const how = record.state === 'BLOCKED_ROBOTS' ? 'robots.txt disallows it' : 'it serves noindex'
    const residual = record.impressions
      ? ` It still drew ${record.impressions} impressions in the baseline window - confirm the replacement URL is capturing them.`
      : ''
    return `Excluded on purpose: ${how} and the sitemap does not list it.${residual}`
  }
  if (!record.problem) return null
  if (record.state === 'NEVER_CRAWLED' && record.inSitemap === false) {
    return 'Not in the sitemap. Confirm the route exists and returns 200 - a 404 also inspects as "unknown to Google" - then add it to the sitemap.'
  }
  switch (record.state) {
    case 'NEVER_CRAWLED': return 'Googlebot has never fetched this URL. Check internal links and lastmod freshness; request indexing if it is commercial.'
    case 'CRAWLED_NOT_INDEXED': return `Fetched and rejected. Usually thin, duplicate or low-demand content - compare against the cluster target.${asOf}`
    case 'DUPLICATE_ALT_CANONICAL': return `Google chose a different canonical than this page declares. A defect if this is the cluster target.${asOf}`
    case 'INDEXED_ALT_CANONICAL': return `Indexed, but under a canonical this page did not declare.${asOf}`
    case 'BLOCKED_NOINDEX': return `noindex is being served on a URL the site wants indexed (${describeIntent(record)}).${asOf}`
    case 'BLOCKED_ROBOTS': return `robots.txt disallows a URL the site wants indexed (${describeIntent(record)}).${asOf}`
    case 'FETCH_ERROR': return `Google could not fetch the page. Check the origin response for this URL.${asOf}`
    default: return 'Unindexed for an unrecognised reason - open the Search Console inspection for this URL.'
  }
}

/** Why we believe a blocked URL was meant to be indexable. Never guesses. */
function describeIntent(record) {
  if (record.inSitemap === true) return 'listed in the sitemap'
  if (record.tier === 'commercial') return 'a keyword-map target'
  return 'sitemap membership unknown, so the block cannot be confirmed as deliberate'
}

// ---------------------------------------------------------------------------
// the URL universe and the sample
// ---------------------------------------------------------------------------

/**
 * Builds the ranked universe from committed artefacts, plus the live sitemap if
 * one was fetched. Deterministic for a given set of inputs: same artefacts in,
 * same order out, so two runs sample comparably.
 */
export function buildUniverse({ keywordMap, baseline, sitemapPaths = [], pageImpressions = null, trafficTop = DEFAULTS.trafficTop }) {
  const inSitemap = new Set(sitemapPaths)
  const entries = new Map()

  const add = (rawPath, tier, reason) => {
    const p = normalisePath(rawPath)
    if (!p) return
    const existing = entries.get(p)
    if (existing) {
      if (TIERS.indexOf(tier) < TIERS.indexOf(existing.tier)) { existing.tier = tier; existing.reason = reason }
      return
    }
    entries.set(p, { path: p, tier, reason, impressions: 0, inSitemap: inSitemap.size ? inSitemap.has(p) : null })
  }

  // A `planned` cluster registers an intent owner whose page is not built yet
  // (docs/seo/intent-registry-2026-10.md). Inspecting it would spend quota on a
  // 404 and report it as "unknown to Google"; once the page ships the cluster
  // is promoted to live and joins the commercial tier.
  const liveClusters = (keywordMap?.clusters ?? []).filter((cluster) => cluster.status !== 'planned')

  for (const cluster of liveClusters) {
    if (cluster.primaryTarget) add(cluster.primaryTarget, 'commercial', `keyword-map primaryTarget (${cluster.id})`)
  }

  // Impressions: a fresh Pages.csv when given, otherwise the frozen baseline.
  const impressions = new Map()
  if (pageImpressions) {
    for (const [rawPath, value] of pageImpressions) {
      const p = normalisePath(rawPath)
      if (p) impressions.set(p, Math.max(impressions.get(p) ?? 0, value))
    }
  } else {
    for (const page of baseline?.pages ?? []) {
      const p = normalisePath(page.path)
      if (p) impressions.set(p, Math.max(impressions.get(p) ?? 0, page.impressions ?? 0))
    }
  }
  const ranked = [...impressions.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  ranked.slice(0, trafficTop).forEach(([p]) => add(p, 'traffic', 'top impressions'))

  for (const cluster of liveClusters) {
    for (const kw of cluster.keywords ?? []) {
      // A planned or backlog keyword may name a page that is not built yet, even
      // inside a live cluster (e.g. a guide still unpublished), so only live
      // keywords put their target in the universe.
      if (kw.target && (kw.status ?? 'live') === 'live') add(kw.target, 'rotating', `keyword-map target (${cluster.id})`)
    }
  }
  for (const p of baseline?.indexCoverage?.zeroImpressionPaths ?? []) add(p, 'rotating', 'zero impressions in baseline window')
  for (const page of baseline?.pages ?? []) add(page.path, 'rotating', 'earned impressions in baseline window')
  for (const p of sitemapPaths) add(p, 'rotating', 'in sitemap')

  for (const entry of entries.values()) entry.impressions = impressions.get(entry.path) ?? 0

  return [...entries.values()].sort((a, b) =>
    TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier)
    || b.impressions - a.impressions
    || a.path.localeCompare(b.path))
}

const ageDays = (checkedAt, now) => (new Date(now) - new Date(checkedAt)) / 86400000

/**
 * Picks what to actually spend quota on.
 *
 * Priority tiers first, then the long tail round-robin from a persisted cursor
 * so successive runs cover the whole universe. Anything inspected inside
 * maxAgeDays is skipped (that is what makes a re-run nearly free) EXCEPT known
 * problems, which are re-checked every run - a page that recovers should show
 * up in the next report, not in six days.
 */
export function selectSample({
  universe,
  cache = {},
  cursor = 0,
  now,
  budget = DEFAULTS.budget,
  dailyRemaining = Infinity,
  maxAgeDays = DEFAULTS.maxAgeDays,
  rotate = DEFAULTS.rotate,
  tiers = null,
  refresh = false,
}) {
  const allowTier = (tier) => !tiers || tiers.includes(tier)
  const cap = Math.max(0, Math.min(budget, dailyRemaining))

  const isFresh = (entry) => {
    if (refresh) return false
    const cached = cache[entry.path]
    if (!cached?.checkedAt) return false
    if (cached.classifier !== CLASSIFIER_VERSION) return false
    if (cached.problem) return false
    return ageDays(cached.checkedAt, now) < maxAgeDays
  }

  const selected = []
  const skippedFresh = []
  const take = (entry, tier) => {
    if (selected.length >= cap) return false
    selected.push({ ...entry, tier })
    return true
  }

  const priority = universe.filter((e) => PRIORITY_TIERS.has(e.tier) && allowTier(e.tier))
  for (const entry of priority) {
    if (isFresh(entry)) { skippedFresh.push(entry.path); continue }
    if (!take(entry, entry.tier)) break
  }

  // Known problems anywhere in the universe stay on the watchlist until fixed.
  const watchlist = universe.filter((e) => !PRIORITY_TIERS.has(e.tier) && cache[e.path]?.problem)
  if (allowTier('watchlist')) {
    for (const entry of watchlist) {
      if (selected.some((s) => s.path === entry.path)) continue
      if (!take(entry, 'watchlist')) break
    }
  }

  const tail = universe.filter((e) => e.tier === 'rotating' && !cache[e.path]?.problem)
  let nextCursor = tail.length ? ((cursor % tail.length) + tail.length) % tail.length : 0
  if (allowTier('rotating') && tail.length) {
    let rotated = 0
    let scanned = 0
    while (rotated < rotate && scanned < tail.length && selected.length < cap) {
      const entry = tail[nextCursor]
      nextCursor = (nextCursor + 1) % tail.length
      scanned++
      if (selected.some((s) => s.path === entry.path)) continue
      if (isFresh(entry)) { skippedFresh.push(entry.path); continue }
      if (take(entry, 'rotating')) rotated++
    }
  }

  return {
    selected,
    skippedFresh,
    cursor: nextCursor,
    cap,
    truncated: selected.length >= cap,
  }
}

// ---------------------------------------------------------------------------
// diffing
// ---------------------------------------------------------------------------

/**
 * Compares this run against the previous snapshot. Only structural state is
 * compared; a URL that was not in the previous snapshot cannot regress, but a
 * priority URL that is a problem on its first sighting is still reported as a
 * new problem so it does not hide behind "no baseline".
 */
export function diffSnapshots(previous, records) {
  const before = new Map((previous?.urls ?? []).map((u) => [u.path, u]))
  const regressions = []
  const recoveries = []
  const newProblems = []
  const changed = []

  for (const rec of records) {
    const prev = before.get(rec.path)
    if (!prev) {
      if (rec.problem) newProblems.push({ path: rec.path, tier: rec.tier, state: rec.state, impressions: rec.impressions })
      continue
    }
    if (prev.state !== rec.state) {
      changed.push({ path: rec.path, tier: rec.tier, from: prev.state, to: rec.state })
    }
    if (prev.indexed && !rec.indexed) {
      regressions.push({ path: rec.path, tier: rec.tier, from: prev.state, to: rec.state, impressions: rec.impressions })
    } else if (!prev.indexed && rec.indexed) {
      recoveries.push({ path: rec.path, tier: rec.tier, from: prev.state, to: rec.state })
    }
  }
  return { regressions, recoveries, newProblems, changed }
}

export function summarise(records) {
  const byState = {}
  const byTier = {}
  for (const rec of records) {
    byState[rec.state] = (byState[rec.state] ?? 0) + 1
    const tier = byTier[rec.tier] ?? (byTier[rec.tier] = { checked: 0, indexed: 0, problems: 0 })
    tier.checked++
    if (rec.indexed) tier.indexed++
    if (rec.problem) tier.problems++
  }
  const indexed = records.filter((r) => r.indexed).length
  return {
    checked: records.length,
    indexed,
    notIndexed: records.length - indexed,
    indexedPct: records.length ? Math.round((indexed / records.length) * 1000) / 10 : 0,
    problems: records.filter((r) => r.problem).length,
    intentionalBlocks: records.filter((r) => r.intentionalBlock).length,
    byState,
    byTier,
  }
}

export function shouldFail(mode, { diff, records }) {
  if (mode === 'none') return false
  if (mode === 'any') return records.some((r) => r.problem)
  if (mode === 'priority') return records.some((r) => r.problem && PRIORITY_TIERS.has(r.tier))
  return diff.regressions.length > 0 || diff.newProblems.some((p) => PRIORITY_TIERS.has(p.tier))
}

// ---------------------------------------------------------------------------
// throttling
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Bounded concurrency with a floor on the interval between request starts.
 * Both halves matter: concurrency caps how hard we lean on the API, the
 * interval caps QPM if latency ever collapses.
 */
export function createLimiter({ concurrency = DEFAULTS.concurrency, minIntervalMs = DEFAULTS.minIntervalMs, sleepFn = sleep, nowFn = Date.now } = {}) {
  let active = 0
  let lastStart = -Infinity
  const queue = []

  const pump = () => {
    while (active < concurrency && queue.length) {
      const job = queue.shift()
      active++
      const wait = Math.max(0, lastStart + minIntervalMs - nowFn())
      lastStart = nowFn() + wait
      const started = wait > 0 ? sleepFn(wait).then(job.task) : Promise.resolve().then(job.task)
      started.then(job.resolve, job.reject).finally(() => { active--; pump() })
    }
  }

  return (task) => new Promise((resolve, reject) => { queue.push({ task, resolve, reject }); pump() })
}

// ---------------------------------------------------------------------------
// credentials & API
// ---------------------------------------------------------------------------

function resolveKey(argKeyFile) {
  if (process.env.GSC_SA_KEY_JSON) return { key: JSON.parse(process.env.GSC_SA_KEY_JSON), source: 'env:GSC_SA_KEY_JSON' }
  const keyPath = path.resolve(String(argKeyFile || process.env.GSC_SA_KEY_FILE || DEFAULTS.keyFile))
  const rel = path.relative(repoRoot, keyPath)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error(`Refusing to read the service-account key from inside the repository (${rel}). Keep it at ~/.config/formy/gsc-sa.json and never commit it.`)
  }
  if (!existsSync(keyPath)) {
    throw new Error(`Service-account key not found at ${keyPath}. Set $GSC_SA_KEY_FILE or $GSC_SA_KEY_JSON. See docs/seo-gsc-opportunity-loop.md.`)
  }
  return { key: JSON.parse(readFileSync(keyPath, 'utf8')), source: keyPath }
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')

async function getAccessToken(key) {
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
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) throw new Error(`Token exchange failed (HTTP ${res.status}). Check the service account has access to the property.`)
  return body.access_token
}

class QuotaExhausted extends Error {}

/**
 * One inspection. `languageCode: 'en'` only pins the language of the display
 * label; nothing is classified from it. 429 means we are eating quota another
 * consumer needs, so it is retried twice and then aborts the whole run.
 */
export async function inspectPath({ fetchImpl = fetch, token, property, path: p, origin = DEFAULTS.origin, sleepFn = sleep, maxAttempts = 3 }) {
  const body = JSON.stringify({ inspectionUrl: toUrl(p, origin), siteUrl: property, languageCode: 'en' })
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await fetchImpl(INSPECT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body,
    })
    if (res.ok) return res.json()
    const text = (await res.text()).slice(0, 300)
    if (res.status === 429 || res.status >= 500) {
      if (attempt === maxAttempts - 1) {
        throw new QuotaExhausted(`URL Inspection ${res.status} after ${maxAttempts} attempts: ${text}`)
      }
      const retryAfter = Number(res.headers?.get?.('retry-after')) || 0
      await sleepFn(Math.max(retryAfter * 1000, 2 ** attempt * 2000))
      continue
    }
    throw new Error(`URL Inspection ${res.status} for ${p}: ${text}`)
  }
  throw new QuotaExhausted('URL Inspection retries exhausted')
}

// ---------------------------------------------------------------------------
// state (gitignored: cache, rotation cursor, daily ledger)
// ---------------------------------------------------------------------------

const readJson = (file, fallback = null) => {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback }
}

const writeJson = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export function ledgerRemaining(state, day, dailyBudget) {
  const spent = state?.ledger?.[day] ?? 0
  return Math.max(0, dailyBudget - spent)
}

/** Keep the ledger from growing forever; 30 days is plenty to debug a run. */
export function pruneLedger(ledger = {}, day, keepDays = 30) {
  const cutoff = new Date(`${day}T00:00:00Z`)
  cutoff.setUTCDate(cutoff.getUTCDate() - keepDays)
  const cut = cutoff.toISOString().slice(0, 10)
  return Object.fromEntries(Object.entries(ledger).filter(([d]) => d >= cut))
}

// ---------------------------------------------------------------------------
// report rendering
// ---------------------------------------------------------------------------

export function formatReport(report) {
  const lines = []
  const s = report.summary
  lines.push(`Index coverage — ${report.property} — ${report.generatedAt.slice(0, 10)}`)
  lines.push(`  checked ${s.checked}  indexed ${s.indexed} (${s.indexedPct}%)  problems ${s.problems}`)
  lines.push(`  quota: ${report.quota.spent} inspections this run, ${report.quota.dayRemainingAfter} of ${report.quota.dailyBudget} left in today's self-imposed budget (Google allows 2000/day per site)`)
  if (report.quota.skippedFresh) lines.push(`  skipped ${report.quota.skippedFresh} URLs inspected within ${report.quota.maxAgeDays}d (cache)`)
  lines.push('')
  for (const [state, count] of Object.entries(s.byState).sort((a, b) => b[1] - a[1])) {
    lines.push(`  ${String(count).padStart(4)}  ${state}`)
  }
  const problems = report.urls.filter((u) => u.problem)
    .sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || b.impressions - a.impressions || a.path.localeCompare(b.path))
  if (problems.length) {
    lines.push('')
    lines.push(`Not indexed (${problems.length}):`)
    for (const p of problems.slice(0, 40)) {
      lines.push(`  [${p.tier}] ${p.path}  ${p.state}${p.impressions ? `  (${p.impressions} impressions)` : ''}`)
      if (p.advice) lines.push(`      ${p.advice}`)
    }
    if (problems.length > 40) lines.push(`  … ${problems.length - 40} more (use --json)`)
  }
  // Shown, but never counted as problems and never a failure: the site asked
  // for these to stay out and Google complied.
  const excluded = report.urls.filter((u) => u.intentionalBlock)
    .sort((a, b) => b.impressions - a.impressions || a.path.localeCompare(b.path))
  if (excluded.length) {
    lines.push('')
    lines.push(`Blocked as intended (${excluded.length}, not counted as problems):`)
    for (const p of excluded.slice(0, 20)) {
      lines.push(`  [${p.tier}] ${p.path}  ${p.state}${p.impressions ? `  (${p.impressions} impressions)` : ''}`)
      if (p.advice) lines.push(`      ${p.advice}`)
    }
    if (excluded.length > 20) lines.push(`  … ${excluded.length - 20} more (use --json)`)
  }
  const d = report.diff
  if (d) {
    lines.push('')
    lines.push(`vs ${report.comparedTo ?? 'no previous snapshot'}: ${d.regressions.length} regressions, ${d.recoveries.length} recoveries, ${d.newProblems.length} new problems`)
    d.regressions.forEach((r) => lines.push(`  REGRESSION [${r.tier}] ${r.path}: ${r.from} -> ${r.to}`))
    d.recoveries.forEach((r) => lines.push(`  recovered   [${r.tier}] ${r.path}: ${r.from} -> ${r.to}`))
    d.newProblems.filter((p) => PRIORITY_TIERS.has(p.tier)).forEach((p) => lines.push(`  NEW PROBLEM [${p.tier}] ${p.path}: ${p.state}`))
  }
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function fetchSitemap(url, log) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'formy-seo-index-monitor' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return parseSitemapUrls(await res.text())
  } catch (err) {
    log(`  sitemap unavailable (${err.message}) — continuing from committed artefacts only`)
    return []
  }
}

function loadPageImpressions(pagesCsvPath) {
  if (!pagesCsvPath) return null
  const abs = path.isAbsolute(pagesCsvPath) ? pagesCsvPath : path.resolve(clientRoot, pagesCsvPath)
  if (!existsSync(abs)) throw new Error(`--pages-csv not found: ${abs}`)
  // Reuse the loop's loader so a Pages.csv written by `npm run seo:gsc:pull`
  // (or exported by hand from the UI, in either language) parses identically.
  return loadGscCsv(abs).map((r) => [r.term, r.impressions])
}

export async function run(argv, { fetchImpl = fetch, now = new Date() } = {}) {
  const args = parseArgs(argv)
  const asJson = Boolean(args.json)
  const log = (msg) => { if (!asJson) console.error(msg) }

  const property = String(args.property || process.env.GSC_SITE_URL || DEFAULTS.property)
  const stateDir = path.resolve(clientRoot, String(args['state-dir'] || DEFAULTS.stateDir))
  const cacheFile = path.join(stateDir, 'cache.json')
  const stateFile = path.join(stateDir, 'state.json')
  const day = now.toISOString().slice(0, 10)

  const failOn = String(args['fail-on'] || DEFAULTS.failOn)
  if (!FAIL_MODES.includes(failOn)) throw new Error(`--fail-on must be one of ${FAIL_MODES.join(', ')}`)
  const tiers = args.tier ? String(args.tier).split(',').map((t) => t.trim()).filter(Boolean) : null
  if (tiers?.some((t) => !TIERS.includes(t))) throw new Error(`--tier must be one of ${TIERS.join(', ')}`)

  const keywordMap = readJson(path.resolve(clientRoot, String(args['keyword-map'] || DEFAULTS.keywordMap)))
  if (!keywordMap) throw new Error('keyword-map.json could not be read — it defines the commercial tier.')
  const baselinePath = path.resolve(repoRoot, String(args.baseline || DEFAULTS.baseline))
  const baseline = readJson(baselinePath)
  if (!baseline) log(`  baseline ${baselinePath} not readable — traffic tier will be empty`)

  const sitemapPaths = args['no-sitemap'] ? [] : await fetchSitemap(String(args.sitemap || DEFAULTS.sitemapUrl), log)
  const universe = buildUniverse({
    keywordMap,
    baseline,
    sitemapPaths,
    pageImpressions: loadPageImpressions(args['pages-csv']),
    trafficTop: num(args['traffic-top'], DEFAULTS.trafficTop),
  })

  const cache = readJson(cacheFile, {}) ?? {}
  const state = readJson(stateFile, {}) ?? {}
  const dailyBudget = num(args['daily-budget'], DEFAULTS.dailyBudget)
  const dailyRemaining = ledgerRemaining(state, day, dailyBudget)

  const sample = selectSample({
    universe,
    cache,
    cursor: num(state.cursor, 0),
    now,
    budget: num(args.budget, DEFAULTS.budget),
    dailyRemaining,
    maxAgeDays: num(args['max-age-days'], DEFAULTS.maxAgeDays),
    rotate: num(args.rotate, DEFAULTS.rotate),
    tiers,
    refresh: Boolean(args.refresh),
  })

  const previousSnapshotPath = args.compare
    ? path.resolve(repoRoot, String(args.compare))
    : latestSnapshot(path.resolve(repoRoot, DEFAULTS.snapshotDir))
  const previous = previousSnapshotPath ? readJson(previousSnapshotPath) : null

  if (args['dry-run']) {
    const plan = {
      ok: true,
      dryRun: true,
      property,
      universe: universe.length,
      sitemapUrls: sitemapPaths.length,
      dailyBudget,
      dailyRemaining,
      wouldInspect: sample.selected.length,
      skippedFresh: sample.skippedFresh.length,
      comparedTo: previousSnapshotPath ? path.relative(repoRoot, previousSnapshotPath) : null,
      sample: sample.selected.map((s) => ({ path: s.path, tier: s.tier, impressions: s.impressions })),
    }
    if (asJson) process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`)
    else {
      log(`Dry run — universe ${universe.length} URLs, would inspect ${sample.selected.length} (0 quota spent)`)
      const byTier = {}
      sample.selected.forEach((s) => { byTier[s.tier] = (byTier[s.tier] ?? 0) + 1 })
      Object.entries(byTier).forEach(([t, n]) => log(`  ${String(n).padStart(4)}  ${t}`))
      log(`  cache would spare ${sample.skippedFresh.length} inspections`)
    }
    return 0
  }

  if (!sample.selected.length) {
    log(dailyRemaining === 0
      ? `Daily budget of ${dailyBudget} inspections already spent today (${day}). Nothing inspected.`
      : 'Nothing to inspect: every sampled URL is within --max-age-days. Use --refresh to force.')
    if (asJson) {
      process.stdout.write(`${JSON.stringify({
        ok: true, property, universeSize: universe.length, inspected: 0,
        dailyBudget, dailyRemaining, skippedFresh: sample.skippedFresh.length,
      }, null, 2)}\n`)
    }
    return 0
  }

  const { key, source } = resolveKey(args['key-file'])
  log(`Key: ${source} (outside the repo)`)
  const token = await getAccessToken(key)
  const limit = createLimiter({
    concurrency: num(args.concurrency, DEFAULTS.concurrency),
    minIntervalMs: num(args['min-interval-ms'], DEFAULTS.minIntervalMs),
  })

  log(`Inspecting ${sample.selected.length} URLs (universe ${universe.length}, budget ${sample.cap}, ${dailyRemaining} left today)`)
  const records = []
  let aborted = null
  let done = 0
  await Promise.all(sample.selected.map((entry) => limit(async () => {
    if (aborted) return
    try {
      const inspection = await inspectPath({ fetchImpl, token, property, path: entry.path })
      records.push(toRecord(inspection, {
        path: entry.path,
        tier: entry.tier,
        impressions: entry.impressions,
        inSitemap: entry.inSitemap,
        checkedAt: new Date().toISOString(),
      }))
      done++
      if (!asJson && done % 25 === 0) log(`  ${done}/${sample.selected.length}`)
    } catch (err) {
      if (err instanceof QuotaExhausted) { aborted = err.message; return }
      throw err
    }
  })))
  if (aborted) log(`  ABORTED after ${records.length} inspections — ${aborted}`)

  records.forEach((r) => { r.advice = adviseRecord(r) })
  records.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || b.impressions - a.impressions || a.path.localeCompare(b.path))

  // Carry unchecked URLs from the previous snapshot so the diff is not confused
  // by a URL simply not being in this run's sample.
  const diff = diffSnapshots(previous, records)

  const report = {
    generator: 'client/scripts/seo/gsc-index-monitor.mjs',
    generatedAt: now.toISOString(),
    property,
    origin: DEFAULTS.origin,
    method: 'Search Console URL Inspection API (index status, not live test)',
    classification: 'Structural fields only (verdict, lastCrawlTime, googleCanonical, userCanonical, robotsTxtState, indexingState, pageFetchState). coverageState is recorded as a display label and never compared: it is non-deterministic across repeated calls for never-crawled URLs and is localised by languageCode.',
    caveats: [
      'This is the INDEX STATUS of each URL, i.e. what Google recorded at its last crawl. It is not a live fetch, so a page fixed after lastCrawlTime still reports the old state until Google re-crawls. Always read a problem together with its lastCrawlTime.',
      'A URL that does not exist inspects as "URL is unknown to Google" exactly like a live page Googlebot has never fetched. Records carry inSitemap so the two can be told apart; confirm the route returns 200 before treating it as a crawl-budget problem.',
      'coverageState is a display label only. Measured 2026-07-30: one unchanged URL returned three different coverage states across five calls in 35 seconds, and the string is localised by languageCode. Never alert on it.',
      'This run samples; a URL absent from urls[] was not checked, it is not "fine". Coverage of the long tail accumulates across runs via the rotation cursor.',
      'intentionalBlock=true means a noindex/robots block agrees with the site\'s own declarations (absent from the sitemap, not a keyword-map target), so it is reported but not counted as a problem. If the sitemap could not be read, inSitemap is null and the block is reported as a problem instead of being excused.',
    ],
    universeSize: universe.length,
    sitemapUrls: sitemapPaths.length,
    comparedTo: previousSnapshotPath ? path.relative(repoRoot, previousSnapshotPath) : null,
    aborted,
    quota: {
      perSiteDailyLimit: 2000,
      perSiteMinuteLimit: 600,
      dailyBudget,
      spent: records.length,
      dayRemainingAfter: Math.max(0, dailyRemaining - records.length),
      skippedFresh: sample.skippedFresh.length,
      maxAgeDays: num(args['max-age-days'], DEFAULTS.maxAgeDays),
      concurrency: num(args.concurrency, DEFAULTS.concurrency),
    },
    summary: summarise(records),
    diff,
    urls: records,
  }

  // Persist cache, cursor and the day's spend even on a partial run.
  const nextCache = { ...cache }
  for (const rec of records) nextCache[rec.path] = rec
  writeJson(cacheFile, nextCache)
  writeJson(stateFile, {
    cursor: sample.cursor,
    lastRunAt: report.generatedAt,
    ledger: { ...pruneLedger(state.ledger ?? {}, day), [day]: (state.ledger?.[day] ?? 0) + records.length },
  })
  writeJson(path.join(stateDir, 'snapshots', `${day}.json`), report)

  if (args['write-snapshot']) {
    const out = path.resolve(repoRoot, String(args.out || path.join(DEFAULTS.snapshotDir, `index-coverage-${day}.json`)))
    writeJson(out, report)
    log(`  wrote ${path.relative(repoRoot, out)}`)
  }

  if (asJson) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  else log(`\n${formatReport(report)}`)

  if (aborted) return 1
  return shouldFail(failOn, { diff, records }) ? 1 : 0
}

/** Newest committed index-coverage snapshot, so a run always has something to diff against. */
export function latestSnapshot(dir, listDir = defaultList) {
  const names = listDir(dir)
    .filter((f) => /^index-coverage-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
  return names.length ? path.join(dir, names[names.length - 1]) : null
}

function defaultList(dir) {
  try { return readdirSync(dir) } catch { return [] }
}

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  run(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => { console.error(`seo:index:monitor failed — ${err.message}`); process.exit(1) })
}
