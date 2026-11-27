#!/usr/bin/env node
/**
 * Launch scorecard (SEO + GEO plan item #43): every page the plan created or
 * upgraded, measured from the day it shipped, so that day 90 ends in a
 * decision a person makes (improve, merge, noindex or keep) instead of a page
 * nobody looks at again.
 *
 * Per page it reports:
 *   - whether Google had indexed it by day 14 (URL Inspection, the index
 *     monitor's cache, or its first Search impression);
 *   - Search impressions, clicks and position in the 28 days before it
 *     shipped and the 28 days to day 30, 60 and 90 (Search Console);
 *   - signups whose first visit landed on it, and signups from its CTAs,
 *     from an aggregate production read (infra/prod-readonly);
 *   - AI answers: how often the monthly answer-share readings cite it and
 *     name Formy for its prompts (SEO #07), and its impressions in Google's AI
 *     features (the Search Console export #07 keeps).
 *
 * Which pages: every page brief in docs/seo/briefs (a batch brief through its
 * `urls:` list) and the few pages in docs/seo/launch-scorecard/registry.json.
 * When a page shipped: `shipped:` in its brief if someone recorded it;
 * otherwise the first successful production deploy whose commit contains the
 * brief (GitHub's deploy-prod runs); otherwise the date of the commit that
 * brought the brief to main. A page whose brief is not on main yet has not
 * shipped. So a page that ships later joins the scorecard on its own.
 *
 * It is a report, not a gate. It never fails: every problem, its own errors
 * included, goes into the report and the exit code is always 0. Nothing
 * here noindexes, merges or changes a page.
 *
 * How to run it and read it: docs/seo/launch-scorecard/README.md.
 *
 *   cd client
 *   npm run seo:scorecard                                  # Markdown to stdout
 *   npm run seo:scorecard -- --write                       # docs/seo/launch-scorecard/<today>.md and .json
 *   npm run seo:scorecard -- --signups <prod-readonly result.json> --write
 *   npm run seo:scorecard -- --offline                     # no network: no Search Console, deploys or flags
 *   node scripts/seo/launch-scorecard.mjs --out "$GITHUB_STEP_SUMMARY" --json-out scorecard.json
 *
 * Options: --today YYYY-MM-DD, --json, --out FILE, --json-out FILE, --write,
 * --main-ref REF (default origin/main), --offline, --no-gsc, --no-deploys,
 * --deploys-file FILE, --inspect-budget N (default 40), --signups FILE,
 * --previous FILE, --monitor-cache FILE.
 *
 * Search Console is read through scripts/seo/gsc-query.mjs and its read-only
 * key ($GSC_SA_KEY_JSON, $GSC_SA_KEY_FILE or ~/.config/formy/gsc-sa.json);
 * the key is never read or printed here. It imports only the repository's own
 * modules, so it runs in CI without `npm ci`.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLIENT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const REPO_ROOT = resolve(CLIENT_ROOT, '..')

export const SCHEMA = 'formy-launch-scorecard/v1'
export const PATHS = Object.freeze({
  briefs: 'docs/seo/briefs',
  scorecards: 'docs/seo/launch-scorecard',
  registry: 'docs/seo/launch-scorecard/registry.json',
  geo: 'docs/seo/growth-2026-10/geo',
  aiSurfaces: 'docs/seo/ai-surfaces',
  gscQuery: 'scripts/seo/gsc-query.mjs',
  monitorCache: 'client/data/seo/index-monitor/cache.json',
})
export const WINDOW_DAYS = 28
export const MILESTONES = Object.freeze([14, 30, 60, 90])
export const SEARCH_WINDOWS = Object.freeze(['baseline', 'd30', 'd60', 'd90'])
export const DECISIONS = Object.freeze(['keep', 'improve', 'merge', 'noindex'])
const TIME_ZONE = 'Asia/Jerusalem'
const DAY_MS = 86_400_000
const FLAGS_URL = 'https://formy.co.il/api/content/feature-flags'
const DEPLOY_WORKFLOW = 'deploy-prod.yml'
const DEFAULT_REPOSITORY = 'CodePalAI/formy'
const INSPECT_FROM_DAY = 7
// GitHub's filtered workflow-run lists stop at 1,000 runs; main sees about a
// dozen deploy runs a day, so a deploy is looked up three weeks at a time.
const GITHUB_FILTERED_LIST_LIMIT = 1000
const DEPLOY_STEP_DAYS = 21
const DEPLOY_MAX_STEPS = 12
// An assistant's web index needs time to find a new page; a reading taken in
// the first week after a launch is not "after".
const GEO_SETTLE_DAYS = 7

// ---------------------------------------------------------------- dates

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

/** The calendar day of an instant in Israel, where the pages ship. */
export const localDate = (instant, timeZone = TIME_ZONE) => new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(instant))

const minDate = (a, b) => (a < b ? a : b)

// ---------------------------------------------------------------- the registry

/** One canonical spelling per page: a path, no trailing slash, no query or fragment. */
export function normalisePath(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  let path = value.trim()
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname
    } catch {
      return null
    }
  }
  path = path.split('#')[0].split('?')[0]
  try {
    path = decodeURIComponent(path)
  } catch { /* keep it encoded */ }
  if (!path.startsWith('/')) return null
  path = path.replace(/\/{2,}/g, '/')
  return path.length > 1 ? path.replace(/\/+$/, '') : '/'
}

/**
 * A family row stands for every page under its prefix, summed:
 * `/templates/*` is each page one segment below `/templates/` (the template
 * pages, not their `/templates/types/*` hubs), `/templates/**` every page at
 * any depth. Any other row is one page.
 */
export const familyPrefix = (url) => {
  if (typeof url !== 'string') return null
  const match = /^(.*\/)\*{1,2}$/.exec(url)
  return match ? match[1] : null
}

export const covers = (url, path) => {
  const prefix = familyPrefix(url)
  if (!prefix) return path === url
  if (typeof path !== 'string' || !path.startsWith(prefix) || path.length === prefix.length) return false
  return url.endsWith('/**') || !path.slice(prefix.length).includes('/')
}

function unquote(value) {
  const text = value.trim()
  if (text.length >= 2 && (text[0] === '"' || text[0] === "'") && text.at(-1) === text[0]) return text.slice(1, -1)
  return text
}

/** A front-matter value: "quoted" (may hold a #), [a, b] lists, null, or text before a ` # comment`. */
export function parseFrontMatterValue(raw) {
  const text = String(raw ?? '').trim()
  if (text[0] === '"' || text[0] === "'") {
    const end = text.indexOf(text[0], 1)
    return end > 0 ? text.slice(1, end) : text.slice(1)
  }
  if (text[0] === '[') {
    const end = text.indexOf(']')
    const inner = end > 0 ? text.slice(1, end) : text.slice(1)
    return inner.split(',').map(unquote).filter(Boolean)
  }
  const value = text.replace(/(^|\s)#.*$/, '').trim()
  return value === '' || value === 'null' || value === '~' ? null : value
}

/** The front matter between the first two `---` lines, or null when there is none. */
export function parseFrontMatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text ?? ''))
  if (!match) return null
  const fields = {}
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([A-Za-z_][\w-]*):(.*)$/.exec(line)
    if (field) fields[field[1]] = parseFrontMatterValue(field[2])
  }
  return fields
}

/** `day90: improve 2027-01-20` → the decision and its date. */
export function parseDay90(value) {
  if (value === null || value === undefined || value === '') return null
  const text = Array.isArray(value) ? value.join(' ') : String(value)
  const decision = new RegExp(`^(${DECISIONS.join('|')})\\b`, 'i').exec(text.trim())?.[1]?.toLowerCase() ?? null
  const date = /\d{4}-\d{2}-\d{2}/.exec(text)?.[0] ?? null
  return { decision, date: isDate(date) ? date : null, text }
}

const listOf = (value) => (Array.isArray(value) ? value : (typeof value === 'string' && value ? [value] : []))

function registryEntry(url, fields, { source, file, marker }) {
  return {
    url,
    family: Boolean(familyPrefix(url)),
    planItem: fields.plan_item ?? null,
    change: fields.change ?? null,
    pageType: fields.page_type ?? null,
    source,
    brief: file,
    marker,
    shipped: isDate(fields.shipped) ? fields.shipped : null,
    refs: listOf(fields.refs).map((ref) => String(ref).toLowerCase().replaceAll('-', '_')),
    day90: parseDay90(fields.day90),
  }
}

function walkMarkdown(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walkMarkdown(path) : (name.endsWith('.md') ? [path] : [])
  })
}

/**
 * Every page a brief declares. A page brief names one `url`; a batch brief
 * (`_batch-*`) counts only when it lists the pages it created or upgraded in
 * `urls:` (corrections across a family are not launches), where `/family/*`
 * is one row for the whole family. The brief file is the page's launch
 * marker: it ships in the same commit as the page.
 */
export function readBriefRegistry(dir = join(REPO_ROOT, PATHS.briefs), root = REPO_ROOT) {
  const entries = []
  const problems = []
  for (const path of walkMarkdown(dir)) {
    if (/(^|\/)README\.md$/.test(path)) continue
    const file = relative(root, path)
    const fields = parseFrontMatter(readFileSync(path, 'utf8'))
    if (/(^|\/)_batch-/.test(file)) {
      for (const url of listOf(fields?.urls)) {
        const page = normalisePath(url)
        if (page) entries.push(registryEntry(page, fields, { source: 'batch-brief', file, marker: file }))
        else problems.push(`${file}: \`${url}\` in urls is not a path`)
      }
      continue
    }
    if (!fields) {
      problems.push(`${file}: no front matter`)
      continue
    }
    const page = normalisePath(fields.url)
    if (page) entries.push(registryEntry(page, fields, { source: 'brief', file, marker: file }))
    else problems.push(`${file}: no url in the front matter`)
  }
  return { entries, problems }
}

/** Pages with no brief of their own: docs/seo/launch-scorecard/registry.json. */
export function readSupplement(file = join(REPO_ROOT, PATHS.registry), root = REPO_ROOT) {
  if (!existsSync(file)) return { entries: [], problems: [] }
  const rel = relative(root, file)
  let doc
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    return { entries: [], problems: [`${rel}: ${error.message}`] }
  }
  const entries = []
  const problems = []
  for (const page of Array.isArray(doc?.pages) ? doc.pages : []) {
    const url = normalisePath(page?.url)
    if (!url) {
      problems.push(`${rel}: an entry without a valid url`)
      continue
    }
    if (!page.marker && !isDate(page.shipped)) problems.push(`${rel}: ${url} has neither a marker file nor a shipped date, so it can't be dated`)
    entries.push(registryEntry(url, page, { source: 'registry', file: page.brief || null, marker: page.marker || null }))
  }
  return { entries, problems }
}

const SOURCE_RANK = { brief: 0, 'batch-brief': 1, registry: 2 }

/** One entry per URL: a page brief wins over a batch listing, which wins over registry.json. */
export function buildRegistry(entries) {
  const byUrl = new Map()
  const problems = []
  for (const entry of entries) {
    const existing = byUrl.get(entry.url)
    if (!existing) {
      byUrl.set(entry.url, entry)
      continue
    }
    const [kept, dropped] = SOURCE_RANK[entry.source] < SOURCE_RANK[existing.source] ? [entry, existing] : [existing, entry]
    byUrl.set(entry.url, kept)
    problems.push(`${entry.url} is declared twice (${kept.brief || 'registry.json'} is used, ${dropped.brief || 'registry.json'} is not)`)
  }
  return { pages: [...byUrl.values()].sort((a, b) => a.url.localeCompare(b.url)), problems }
}

// ---------------------------------------------------------------- when each page shipped

/** `git log --format=%x1e%H%x1f%cI --name-only` output → each file's earliest adding commit. */
export function parseAdditions(log) {
  const additions = new Map()
  // git log lists the newest commit first, so the last block naming a file is its first addition.
  for (const block of String(log ?? '').split('\x1e')) {
    const [header, ...files] = block.split('\n')
    const [sha, committedAt] = (header || '').split('\x1f')
    if (!sha || !committedAt) continue
    for (const file of files.map((name) => name.trim()).filter(Boolean)) additions.set(file, { sha: sha.trim(), committedAt: committedAt.trim() })
  }
  return additions
}

export function readAdditions({ git, mainRef, paths }) {
  if (!paths.length) return { additions: new Map(), error: null }
  const result = git(['log', mainRef, '--no-renames', '--diff-filter=A', '--name-only', '--format=%x1e%H%x1f%cI', '--', ...paths])
  if (result.status !== 0) return { additions: new Map(), error: `git log ${mainRef} failed: ${String(result.stderr || '').trim().slice(0, 200)}` }
  return { additions: parseAdditions(result.stdout), error: null }
}

/** `gh api --jq` lines → successful deploys, oldest first. */
export function parseDeployRuns(text) {
  const runs = []
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue
    let run
    try {
      run = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof run?.sha === 'string' && typeof run?.completedAt === 'string' && !Number.isNaN(Date.parse(run.completedAt))) runs.push({ sha: run.sha, completedAt: run.completedAt })
  }
  return runs.sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt))
}

/**
 * Successful production deploys of main created between `since` and `until`
 * (inclusive days), from GitHub. GitHub returns at most 1,000 runs for a
 * filtered list, so callers ask for short ranges, and a full page count is
 * reported as `truncated`. Outside GitHub Actions the agent environment's
 * GH_TOKEN names an account without access to the repository (AGENTS.md),
 * so the keyring credential is used.
 */
export function fetchDeployRuns({ since, until, repository = process.env.GITHUB_REPOSITORY || DEFAULT_REPOSITORY, spawn = spawnSync, env = process.env }) {
  const childEnv = { ...env }
  if (env.GITHUB_ACTIONS !== 'true') {
    delete childEnv.GH_TOKEN
    delete childEnv.GITHUB_TOKEN
  }
  const result = spawn('gh', [
    'api', '-X', 'GET', `repos/${repository}/actions/workflows/${DEPLOY_WORKFLOW}/runs`,
    '-f', 'branch=main', '-f', 'status=success', '-f', 'per_page=100', '-f', `created=${since}..${until}`,
    '--paginate', '--jq', '.workflow_runs[] | {sha: .head_sha, completedAt: .updated_at}',
  ], { encoding: 'utf8', env: childEnv, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 })
  if (result.error) return { runs: null, truncated: false, error: `gh: ${result.error.message}` }
  if (result.status !== 0) return { runs: null, truncated: false, error: `gh api: ${String(result.stderr || '').trim().slice(0, 200)}` }
  const runs = parseDeployRuns(result.stdout)
  return { runs, truncated: runs.length >= GITHUB_FILTERED_LIST_LIMIT, error: null }
}

/** The first deploy (oldest first) whose commit contains `sha`, never one that finished before the commit existed. */
export function firstDeployContaining(sha, runs, isAncestor, notBefore = null) {
  const floor = notBefore ? Date.parse(notBefore) : -Infinity
  for (const run of runs) {
    if (Date.parse(run.completedAt) < floor) continue
    if (run.sha === sha || isAncestor(sha, run.sha)) return run
  }
  return null
}

/**
 * Finds the deploy that shipped a commit, a short range of days at a time
 * from the day before the commit, so no request reaches GitHub's 1,000-run
 * cap. `deployed`, `not-deployed` (no deploy contains it yet) or `unknown`
 * (GitHub could not say), with the reason.
 */
export function findDeploy(added, { fetchRuns, isAncestor, today, stepDays = DEPLOY_STEP_DAYS, maxSteps = DEPLOY_MAX_STEPS }) {
  let since = addDays(added.committedAt.slice(0, 10), -1)
  for (let step = 0; step < maxSteps && since <= today; step += 1) {
    const until = minDate(addDays(since, stepDays - 1), today)
    const { runs, truncated, error } = fetchRuns({ since, until })
    if (!runs) return { status: 'unknown', error }
    if (truncated) return { status: 'unknown', error: `more than ${GITHUB_FILTERED_LIST_LIMIT} deploy runs between ${since} and ${until}` }
    const run = firstDeployContaining(added.sha, runs, isAncestor, added.committedAt)
    if (run) return { status: 'deployed', date: localDate(run.completedAt) }
    since = addDays(until, 1)
  }
  return since > today ? { status: 'not-deployed' } : { status: 'unknown', error: `no deploy found within ${maxSteps * stepDays} days of the commit` }
}

/** A lookup over a fixed list of deploys (--deploys-file). */
export function deployLookupFromRuns(runs, isAncestor) {
  return (added) => {
    const run = firstDeployContaining(added.sha, runs, isAncestor, added.committedAt)
    return run ? { status: 'deployed', date: localDate(run.completedAt) } : { status: 'not-deployed' }
  }
}

/**
 * When a page shipped: a `shipped:` date someone recorded; else the first
 * production deploy containing its marker's first commit on main; else, when
 * deploys can't be read, that commit's date.
 */
export function resolveShip(entry, { additions, deployFor = () => ({ status: 'unknown' }), isAncestor = () => false, liveVersion = null }) {
  if (entry.shipped) return { shipped: true, date: entry.shipped, source: 'recorded', commit: null, note: null }
  if (!entry.marker) return { shipped: false, date: null, source: null, commit: null, note: 'no launch marker or shipped date' }
  const added = additions.get(entry.marker)
  if (!added) return { shipped: false, date: null, source: null, commit: null, note: 'not on main yet' }
  const commit = added.sha.slice(0, 12)
  const deploy = deployFor(added)
  if (deploy.status === 'deployed') return { shipped: true, date: deploy.date, source: 'deploy', commit, note: null }
  if (deploy.status === 'not-deployed') return { shipped: false, date: null, source: null, commit, note: 'on main, not deployed to production yet' }
  if (liveVersion && !isAncestor(added.sha, liveVersion) && !liveVersion.startsWith(added.sha)) {
    return { shipped: false, date: null, source: null, commit, note: 'on main, not live in production yet' }
  }
  return { shipped: true, date: localDate(added.committedAt), source: 'commit', commit, note: null }
}

// ---------------------------------------------------------------- milestones and windows

export const milestonesFor = (shipDate) => Object.fromEntries(MILESTONES.map((day) => [`d${day}`, addDays(shipDate, day)]))

/** Equal 28-day windows: the 28 days before the ship date, and the 28 days to day 30, 60 and 90. */
export function windowsFor(shipDate) {
  const window = (endDay) => ({ start: addDays(shipDate, endDay - WINDOW_DAYS + 1), end: addDays(shipDate, endDay) })
  return { baseline: window(-1), d30: window(30), d60: window(60), d90: window(90) }
}

/** From the day after the ship date to day 90 or the last day with data, whichever comes first. */
export function sinceShipWindow(shipDate, lastDate) {
  if (!lastDate) return null
  const start = addDays(shipDate, 1)
  const end = minDate(lastDate, addDays(shipDate, 90))
  return start <= end ? { start, end } : null
}

export function nextMilestone(shipDate, today) {
  for (const day of MILESTONES) {
    const date = addDays(shipDate, day)
    if (date >= today) return { milestone: `d${day}`, date, inDays: daysBetween(today, date) }
  }
  return null
}

// ---------------------------------------------------------------- Search Console

const round = (value, digits) => Number(value.toFixed(digits))

/** gsc-query `--json` rows → per page: impressions, clicks, impression-weighted position, first day with impressions. */
export function aggregateSearchRows(rows, dims) {
  const pageAt = dims.indexOf('page')
  const dateAt = dims.indexOf('date')
  const pages = new Map()
  for (const row of rows || []) {
    const keys = String(row.key ?? '').split(' | ')
    // Jump links come back as page#fragment rows; they belong to the page.
    const path = normalisePath(keys[pageAt])
    if (!path) continue
    const page = pages.get(path) || { impressions: 0, clicks: 0, weighted: 0, firstImpression: null }
    const impressions = Number(row.impressions) || 0
    page.impressions += impressions
    page.clicks += Number(row.clicks) || 0
    page.weighted += (Number(row.position) || 0) * impressions
    const day = keys[dateAt]
    if (dateAt >= 0 && impressions > 0 && (!page.firstImpression || day < page.firstImpression)) page.firstImpression = day
    pages.set(path, page)
  }
  return pages
}

export function searchMetric(aggregate, window, measuredOn) {
  const impressions = aggregate?.impressions ?? 0
  const clicks = aggregate?.clicks ?? 0
  return {
    ...window,
    measured: true,
    measuredOn,
    impressions,
    clicks,
    ctr: impressions ? round(clicks / impressions, 4) : 0,
    position: impressions ? round(aggregate.weighted / impressions, 1) : null,
  }
}

/** A row's share of the per-page aggregates: its page, or the sum of every page in its family. */
export function aggregateFor(pages, url) {
  if (!familyPrefix(url)) return pages.get(url)
  let total = null
  for (const [path, page] of pages) {
    if (!covers(url, path)) continue
    total ||= { impressions: 0, clicks: 0, weighted: 0, firstImpression: null }
    total.impressions += page.impressions
    total.clicks += page.clicks
    total.weighted += page.weighted
    if (page.firstImpression && (!total.firstImpression || page.firstImpression < total.firstImpression)) total.firstImpression = page.firstImpression
  }
  return total
}

export function hasGscKey(env = process.env, home = homedir()) {
  if (env.GSC_SA_KEY_JSON) return true
  const file = env.GSC_SA_KEY_FILE || join(home, '.config', 'formy', 'gsc-sa.json')
  return existsSync(file)
}

/** scripts/seo/gsc-query.mjs with `--json`: the repository's read-only Search Console client. */
export function gscQueryRunner(script = join(REPO_ROOT, PATHS.gscQuery), spawn = spawnSync) {
  return (args) => {
    const result = spawn(process.execPath, [script, ...args, '--json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 300_000 })
    if (result.error || result.status !== 0) {
      throw new Error(`gsc-query ${args.join(' ')}: ${String(result.stderr || result.error?.message || '').trim().slice(0, 300)}`)
    }
    return JSON.parse(result.stdout)
  }
}

const sameWindow = (a, b) => Boolean(a && b && a.start === b.start && a.end === b.end)

/**
 * Fills each shipped page's Search windows. Each distinct window is one
 * Search Console request for the whole property; a closed window measured
 * by an earlier scorecard is final data and is not asked again.
 */
export function collectSearch(pages, { query, lastFinal, today }) {
  const requests = new Map()
  const want = (window, dims) => {
    const key = `${window.start}..${window.end}|${dims.join(',')}`
    if (!requests.has(key)) requests.set(key, { window, dims, result: null, error: null })
    return key
  }
  const plan = []
  for (const page of pages) {
    if (!page.ship.shipped) continue
    for (const label of SEARCH_WINDOWS) {
      const window = page.windows[label]
      if (page.search[label]?.measured || window.end > lastFinal) continue
      plan.push({ page, label, key: want(window, ['page']) })
    }
    const since = sinceShipWindow(page.ship.date, lastFinal)
    if (since && !(page.search.sinceShip?.measured && sameWindow(page.search.sinceShip, since))) {
      plan.push({ page, label: 'sinceShip', key: want(since, ['date', 'page']) })
    }
  }
  for (const request of requests.values()) {
    try {
      const json = query(['--start', request.window.start, '--end', request.window.end, '--dims', request.dims.join(',')])
      request.result = aggregateSearchRows(json.rows, request.dims)
    } catch (error) {
      request.error = error.message
    }
  }
  const errors = new Set()
  for (const { page, label, key } of plan) {
    const request = requests.get(key)
    if (request.error) {
      errors.add(request.error)
      continue
    }
    const aggregate = aggregateFor(request.result, page.url)
    page.search[label] = searchMetric(aggregate, request.window, today)
    if (label === 'sinceShip' && aggregate?.firstImpression && !page.family) page.index.firstImpression = aggregate.firstImpression
  }
  return { requests: requests.size, errors: [...errors] }
}

// ---------------------------------------------------------------- indexing

/**
 * Whether Google had the page indexed by day 14. The earliest evidence is
 * an inspection that found it indexed or its first Search impression. A page
 * first seen indexed after day 14 counts as no, though it may have been
 * indexed earlier unobserved; one never seen indexed is no only once a check
 * on or after day 14 says so.
 */
export function judgeDay14({ shipDate, today, index }) {
  const day14 = addDays(shipDate, 14)
  const evidence = [index.firstImpression, index.firstIndexedCheck].filter(Boolean).sort()[0] ?? null
  if (evidence) return { byDay14: evidence <= day14, indexedOn: evidence }
  if (today < day14) return { byDay14: null, indexedOn: null }
  if (index.latest && index.latest.on >= day14 && !index.latest.indexed) return { byDay14: false, indexedOn: null }
  return { byDay14: null, indexedOn: null }
}

export function addIndexCheck(index, check) {
  if (!check?.on) return index
  if (!index.latest || check.on >= index.latest.on) index.latest = check
  if (check.indexed && (!index.firstIndexedCheck || check.on < index.firstIndexedCheck)) index.firstIndexedCheck = check.on
  return index
}

export function needsInspection(page, today) {
  if (!page.ship.shipped || page.family || page.indexable === false) return false
  if (daysBetween(page.ship.date, today) < INSPECT_FROM_DAY) return false
  if (page.index.firstIndexedCheck || page.index.firstImpression) return false
  return !page.index.latest || page.index.latest.on < today
}

/** The index monitor's cache (client/data/seo/index-monitor/cache.json), read for checks made after a page shipped. */
export function monitorChecks(cache, page) {
  const record = cache?.[page.url]
  if (!record?.checkedAt || !page.ship.shipped) return null
  const on = localDate(record.checkedAt)
  if (on < page.ship.date) return null
  return { on, state: record.state ?? null, indexed: Boolean(record.indexed), lastCrawl: record.lastCrawlTime ?? null, source: 'index monitor' }
}

// ---------------------------------------------------------------- AI answers (SEO #07)

/** The monthly answer-share readings, YYYY-MM-DD.json, grouped by month: one reading may span two runs. */
export function geoMonths(dir) {
  if (!existsSync(dir)) return []
  const months = new Map()
  for (const name of readdirSync(dir).filter((file) => /^\d{4}-\d{2}-\d{2}\.json$/.test(file)).sort()) {
    const date = name.slice(0, 10)
    const month = months.get(date.slice(0, 7)) || { month: date.slice(0, 7), dates: [], files: [] }
    month.dates.push(date)
    month.files.push(join(dir, name))
    months.set(month.month, month)
  }
  return [...months.values()]
}

const GRADES = new Set(['correct', 'partial', 'wrong', 'no-answer'])

/**
 * One month of readings → per page: the answers citing it, and the answers
 * to the prompts it should answer (prompts.json `page`). Unbranded prompts
 * (core, capability) count answers naming Formy; knowledge prompts name
 * Formy themselves, so only their hand grades count.
 */
export function summariseGeoRuns(runs, promptPages) {
  const ok = runs.filter((run) => run?.ok)
  const cited = new Map()
  // The pages each answer cites, so that a family row counts an answer citing
  // three of its pages once.
  const citing = []
  const targeted = new Map()
  for (const run of ok) {
    const formy = run.extract?.formy || {}
    const paths = new Set((formy.cited_urls || []).map(normalisePath).filter(Boolean))
    if (paths.size) citing.push(paths)
    for (const path of paths) cited.set(path, (cited.get(path) ?? 0) + 1)
    const page = promptPages.get(run.prompt_id)
    if (!page) continue
    const stats = targeted.get(page) || { prompts: new Set(), answers: 0, cited: 0, unbranded: 0, named: 0, graded: 0, correct: 0 }
    stats.prompts.add(run.prompt_id)
    stats.answers += 1
    if (formy.cited) stats.cited += 1
    if ((run.panel || 'core') === 'knowledge') {
      if (GRADES.has(run.grade)) {
        stats.graded += 1
        if (run.grade === 'correct') stats.correct += 1
      }
    } else {
      stats.unbranded += 1
      if (formy.mentioned) stats.named += 1
    }
    targeted.set(page, stats)
  }
  return { answers: ok.length, cited, citing, targeted }
}

const sumCovered = (map, url) => [...map].reduce((total, [path, count]) => total + (covers(url, path) ? count : 0), 0)

function targetedFor(targeted, url) {
  if (!familyPrefix(url)) return targeted.get(url) ?? null
  let merged = null
  for (const [path, stats] of targeted) {
    if (!covers(url, path)) continue
    merged ||= { prompts: new Set(), answers: 0, cited: 0, unbranded: 0, named: 0, graded: 0, correct: 0 }
    for (const id of stats.prompts) merged.prompts.add(id)
    for (const key of ['answers', 'cited', 'unbranded', 'named', 'graded', 'correct']) merged[key] += stats[key]
  }
  return merged
}

export function geoForPage(url, months, shipDate, summarise) {
  const view = (month) => {
    if (!month) return null
    const summary = summarise(month)
    const target = targetedFor(summary.targeted, url)
    return {
      month: month.month,
      dates: month.dates,
      answers: summary.answers,
      cited: summary.citing.filter((paths) => [...paths].some((path) => covers(url, path))).length,
      prompts: target ? [...target.prompts].sort() : [],
      promptAnswers: target?.answers ?? 0,
      promptCited: target?.cited ?? 0,
      unbranded: target?.unbranded ?? 0,
      named: target?.named ?? 0,
      graded: target?.graded ?? 0,
      correct: target?.correct ?? 0,
    }
  }
  if (!shipDate) return { before: view(months.at(-1)), after: null }
  // Readings taken before an assistant could have found the new page (the
  // settle days) are its baseline; the first month after them is "after".
  const settled = addDays(shipDate, GEO_SETTLE_DAYS)
  const before = months.filter((month) => month.dates.at(-1) < settled).at(-1)
  const after = months.filter((month) => month.dates[0] >= settled).at(-1)
  return { before: view(before), after: view(after) }
}

/** Google AI-feature impressions per page, from #07's Search Console exports (docs/seo/ai-surfaces/<date>/gsc-ai-28d). */
export function aiFeatureSnapshots(dir, readExport) {
  if (!existsSync(dir)) return []
  const snapshots = []
  for (const name of readdirSync(dir).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry)).sort()) {
    const exportDir = join(dir, name, 'gsc-ai-28d')
    if (!existsSync(join(exportDir, 'Chart.csv'))) continue
    try {
      const exported = readExport(exportDir)
      const pages = new Map()
      for (const row of exported.pages) {
        const path = normalisePath(row.url)
        if (path) pages.set(path, (pages.get(path) ?? 0) + row.impressions)
      }
      snapshots.push({ snapshot: name, window: { start: exported.window.start, end: exported.window.end }, pages })
    } catch { /* an unreadable export is skipped */ }
  }
  return snapshots
}

export function aiFeaturesForPage(url, snapshots, shipDate) {
  const view = (snapshot) => (snapshot ? { snapshot: snapshot.snapshot, window: snapshot.window, impressions: sumCovered(snapshot.pages, url) } : null)
  if (!shipDate) return { before: view(snapshots.at(-1)), after: null }
  return {
    before: view(snapshots.filter((snapshot) => snapshot.window.end < shipDate).at(-1)),
    after: view(snapshots.filter((snapshot) => snapshot.window.start > shipDate).at(-1)),
  }
}

// ---------------------------------------------------------------- signups (infra/prod-readonly)

/** A prod-readonly result.json of infra/prod-readonly/snippets/launch-signups.php. */
export function readSignups(doc) {
  const section = doc?.signups
  if (!section || section.error) return { error: section?.error ? `${section.error}: ${section.message ?? ''}`.trim() : 'no signups section in the file' }
  const window = doc.window || {}
  if (!isDate(window.from) || !isDate(window.to)) return { error: 'the file has no window' }
  return {
    error: null,
    from: window.from,
    // Signups are counted up to the run; the run day itself is incomplete.
    to: addDays(window.to, -1),
    asOf: doc.meta?.now ?? window.to,
    landing: section.by_landing_path || {},
    refs: section.by_signup_ref || {},
  }
}

/** The CTA ref family of a page by the site's convention: /features/calculated-fields → features_calculated_fields. */
export function refPrefix(url) {
  if (url === '/') return 'home'
  return url.replace(/^\/+/, '').replace(/[/-]+/g, '_').toLowerCase()
}

/**
 * Which page a signup ref belongs to: a page's declared `refs` first, then
 * the longest `<family>_<slug>` prefix among all marketing pages, so
 * `features_calculated_fields_final` is the calculated-fields page and
 * `features_hero_pricing` is the /features hub.
 */
export function refOwners(refs, { declared = new Map(), prefixes = new Map() }) {
  const owners = new Map()
  const matches = (ref, prefix) => ref === prefix || ref.startsWith(`${prefix}_`)
  for (const ref of refs) {
    let owner = null
    let best = -1
    for (const [prefix, url] of declared) {
      if (matches(ref, prefix) && prefix.length > best) {
        owner = url
        best = prefix.length
      }
    }
    if (!owner) {
      for (const [prefix, url] of prefixes) {
        if (matches(ref, prefix) && prefix.length > best) {
          owner = url
          best = prefix.length
        }
      }
    }
    if (owner) owners.set(ref, owner)
  }
  return owners
}

const sumDays = (byDay, window) => Object.entries(byDay || {})
  .filter(([day]) => day >= window.start && day <= window.end)
  .reduce((total, [, count]) => total + (Number(count) || 0), 0)

/**
 * A row's signups per window. A family row counts every landing path under
 * its prefix, and the refs of its family (`templates_*` for `/templates/*`).
 */
export function signupsForPage(page, signups, owners) {
  const prefix = familyPrefix(page.url)
  const refs = prefix
    ? Object.keys(signups.refs).filter((ref) => ref.startsWith(`${refPrefix(prefix.slice(0, -1))}_`)).sort()
    : [...owners].filter(([, url]) => url === page.url).map(([ref]) => ref).sort()
  const landingPaths = prefix ? Object.keys(signups.landing).filter((path) => covers(page.url, path)) : [page.url]
  const count = (window) => {
    if (!window || window.start < signups.from || window.end > signups.to) return null
    return {
      ...window,
      landing: landingPaths.reduce((total, path) => total + sumDays(signups.landing[path], window), 0),
      cta: refs.reduce((total, ref) => total + sumDays(signups.refs[ref], window), 0),
    }
  }
  const out = { asOf: signups.asOf, refs }
  for (const label of SEARCH_WINDOWS) out[label] = page.windows[label].end <= signups.to ? count(page.windows[label]) : null
  out.sinceShip = count(sinceShipWindow(page.ship.date, signups.to))
  return out
}

// ---------------------------------------------------------------- the signal

const fmt = (value) => (typeof value === 'number' ? value.toLocaleString('en-US') : '—')

/**
 * A plain-language reading of where the page stands, for the person who
 * decides. It never decides: improve, merge, noindex or keep is a person's
 * call under the day-90 rule (docs/seo/content-freshness-cadence.md).
 */
export function signalFor(page, today) {
  if (!page.ship.shipped) return { code: 'not-shipped', text: page.ship.note || 'not shipped' }
  if (page.day90?.decision) return { code: 'decided', text: `Day-90 decision: ${page.day90.decision}${page.day90.date ? ` (${page.day90.date})` : ''}.` }
  const age = daysBetween(page.ship.date, today)
  const { d14, d90 } = page.milestones
  if (page.indexable === false) return { code: 'not-indexable', text: 'Not in the sitemap any more. If it was merged or noindexed, record that as its day-90 decision.' }
  const notIndexed = page.index.byDay14 === false && !page.index.indexedOn
  const window = page.search.d90?.measured ? page.search.d90 : (page.search.d60?.measured ? page.search.d60 : (page.search.d30?.measured ? page.search.d30 : null))
  const signups = page.signups?.sinceShip ? page.signups.sinceShip.landing + page.signups.sinceShip.cta : 0
  const aiCited = page.ai?.answers?.after?.cited ?? 0
  let reading = null
  if (window) {
    const label = window === page.search.d90 ? 'day 90' : (window === page.search.d60 ? 'day 60' : 'day 30')
    if (!window.impressions) reading = `No Search impressions in the 28 days to ${label}`
    else if (!window.clicks) reading = `${fmt(window.impressions)} impressions but no clicks in the 28 days to ${label} (position ${window.position})`
    else if (window.position >= 8 && window.position <= 25) reading = `Striking distance: position ${window.position}, ${fmt(window.clicks)} clicks in the 28 days to ${label}`
    else reading = `${fmt(window.clicks)} clicks from ${fmt(window.impressions)} impressions in the 28 days to ${label} (position ${window.position})`
    const before = page.search.baseline
    if (page.change !== 'new' && before?.measured) reading += ` (before: ${fmt(before.impressions)} impressions, ${fmt(before.clicks)} clicks)`
    if (signups) reading += `; ${signups} signups since it shipped`
    if (aiCited) reading += `; cited in ${aiCited} AI answers`
    reading += '.'
  }
  if (age >= 90) return { code: 'decide', text: `Day 90 was ${d90}: record keep, improve, merge or noindex in the brief.${reading ? ` ${reading}` : ''}` }
  if (page.family) {
    // A family has no single URL to inspect: it is read from its Search numbers.
    return reading ? { code: 'measuring', text: reading } : { code: 'early', text: `Shipped ${age} days ago. First Search numbers for the family on ${page.milestones.d30}.` }
  }
  if (notIndexed) return { code: 'not-indexed', text: `Not indexed at the day-14 check (${page.index.latest?.state ?? 'unknown state'}). Check its internal links and canonical, and what it adds that its owner page doesn't.` }
  if (age < 14) return { code: 'early', text: `Shipped ${age} days ago. Indexing check on ${d14}.` }
  if (page.index.byDay14 === null && !page.index.indexedOn) return { code: 'unchecked', text: 'Indexing not confirmed yet: run the scorecard with the Search Console key.' }
  if (reading) return { code: 'measuring', text: reading }
  return { code: 'indexed', text: `Indexed${page.index.indexedOn ? ` (first seen ${page.index.indexedOn})` : ''}. First Search numbers on ${page.milestones.d30}.` }
}

// ---------------------------------------------------------------- previous scorecard

/** The newest scorecard dated on or before `today`, for numbers this run can't measure. */
export function latestScorecard(dir, today) {
  if (!existsSync(dir)) return null
  const names = readdirSync(dir).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name) && name.slice(0, 10) <= today).sort()
  return names.length ? join(dir, names.at(-1)) : null
}

/** Carries forward closed Search windows, index checks and signups measured by an earlier run for the same ship date. */
export function carryForward(page, previous) {
  if (!previous || !page.ship.shipped || previous.ship?.date !== page.ship.date) return page
  for (const label of SEARCH_WINDOWS) {
    if (!page.search[label]?.measured && previous.search?.[label]?.measured && sameWindow(previous.search[label], page.windows[label])) page.search[label] = previous.search[label]
  }
  if (!page.search.sinceShip?.measured && previous.search?.sinceShip?.measured) page.search.sinceShip = previous.search.sinceShip
  if (previous.index?.latest) addIndexCheck(page.index, previous.index.latest)
  if (previous.index?.firstIndexedCheck && (!page.index.firstIndexedCheck || previous.index.firstIndexedCheck < page.index.firstIndexedCheck)) page.index.firstIndexedCheck = previous.index.firstIndexedCheck
  if (previous.index?.firstImpression && (!page.index.firstImpression || previous.index.firstImpression < page.index.firstImpression)) page.index.firstImpression = previous.index.firstImpression
  if (!page.signups && previous.signups) page.signups = previous.signups
  return page
}

// ---------------------------------------------------------------- rendering

const code = (value) => `\`${value}\``
const cell = (value) => String(value ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')

function searchCell(metric, window) {
  if (metric?.measured) return `${fmt(metric.impressions)} / ${fmt(metric.clicks)} / ${metric.position ?? '—'}`
  return window ? `due ${window.end}` : '—'
}

function day14Cell(page, today) {
  if (page.family) return `n/a (${page.familyPages ?? '?'} pages)`
  const { byDay14, indexedOn, latest } = page.index
  if (byDay14 === true) return `yes (${indexedOn})`
  if (byDay14 === false && indexedOn) return `no, first seen ${indexedOn}`
  if (byDay14 === false) return `no (${latest?.state ?? 'not indexed'}, ${latest?.on ?? '?'})`
  return page.milestones.d14 > today ? `check ${page.milestones.d14}` : 'not checked'
}

function signupCell(window) {
  return window ? `${window.landing} / ${window.cta}` : '—'
}

function geoCell(answers) {
  const describe = (view) => {
    if (!view) return null
    const parts = [`cited ${view.cited}/${view.answers}`]
    if (view.unbranded) parts.push(`named ${view.named}/${view.unbranded}`)
    if (view.graded) parts.push(`correct ${view.correct}/${view.graded}`)
    return `${view.month}: ${parts.join(', ')}`
  }
  const before = describe(answers?.before)
  const after = describe(answers?.after)
  if (!before && !after) return '—'
  return `${before ?? '—'} → ${after ?? 'next reading'}`
}

function aiFeatureCell(features) {
  const before = features?.before
  const after = features?.after
  if (!before && !after) return '—'
  const show = (view) => `${fmt(view.impressions)} (${view.window.end})`
  return [before ? show(before) : '—', after ? show(after) : 'next export'].join(' → ')
}

export function renderMarkdown(report) {
  const lines = []
  const push = (...items) => lines.push(...items)
  const shipped = report.pages.filter((page) => page.ship.shipped)
  const waiting = report.pages.filter((page) => !page.ship.shipped)
  const sources = report.sources

  push(`# Launch scorecard — ${report.today}`, '')
  push('Every page the SEO + GEO plan created or upgraded, measured from the day it shipped. A report, not a gate: at day 90 a person decides keep, improve, merge or noindex ([the day-90 rule](../content-freshness-cadence.md#day-90-rule-for-launched-pages)). How to read it: [README](README.md).', '')
  push(`- Pages: **${report.pages.length}** (${shipped.length} shipped, ${waiting.length} not yet). Ship dates from ${sources.ship.method}.`)
  push(`- Search Console: ${sources.gsc.available ? `final data to ${sources.gsc.lastFinal}, ${sources.gsc.requests} requests` : `not read (${sources.gsc.reason})`}${sources.gsc.errors?.length ? `; errors: ${sources.gsc.errors.map(cell).join('; ')}` : ''}.`)
  push(`- URL Inspection: ${sources.inspection.spent} checks this run (budget ${sources.inspection.budget})${sources.inspection.reason ? `; ${sources.inspection.reason}` : ''}.`)
  push(`- Signups: ${sources.signups.available ? `prod-readonly read of ${sources.signups.asOf}, counted to ${sources.signups.to}` : `not read this run (${sources.signups.reason})`}.`)
  push(`- AI answers: answer-share readings ${sources.geo.months.length ? sources.geo.months.join(', ') : 'none'}; Google AI-feature exports ${sources.aiFeatures.snapshots.length ? sources.aiFeatures.snapshots.join(', ') : 'none'}.`)
  if (sources.previous && !sources.previous.endsWith(`${report.today}.json`)) push(`- Carried forward from ${code(sources.previous)} where this run could not measure.`)
  push('')

  push('## Needs a look', '')
  if (!report.attention.length) push('Nothing this week.', '')
  else {
    for (const item of report.attention) push(`- ${code(item.url)}: ${item.text}`)
    push('')
  }

  push('## Where each page stands', '')
  if (!shipped.length) push('No page has shipped yet.', '')
  else {
    push('| Page | Plan item | Change | Shipped | Day | Indexed by day 14 | Next | Reading |', '| --- | --- | --- | --- | ---: | --- | --- | --- |')
    for (const page of shipped) {
      const next = page.next ? `${page.next.milestone.replace('d', 'day ')} ${page.next.date}` : 'past day 90'
      push(`| ${code(page.url)} | ${cell(page.planItem)} | ${cell(page.change)} | ${page.ship.date} (${page.ship.source}) | ${page.age} | ${cell(day14Cell(page, report.today))} | ${next} | ${cell(page.signal.text)} |`)
    }
    push('')

    push('## Search (Google, web, all countries)', '')
    push('Each cell: impressions / clicks / average position for 28 days. "Before" is the 28 days before the page shipped; a new page had no URL then.', '')
    push('| Page | Before | To day 30 | To day 60 | To day 90 | Since shipped |', '| --- | --- | --- | --- | --- | --- |')
    for (const page of shipped) {
      const since = page.search.sinceShip?.measured ? `${searchCell(page.search.sinceShip)} (to ${page.search.sinceShip.end})` : '—'
      push(`| ${code(page.url)} | ${searchCell(page.search.baseline, page.windows.baseline)} | ${searchCell(page.search.d30, page.windows.d30)} | ${searchCell(page.search.d60, page.windows.d60)} | ${searchCell(page.search.d90, page.windows.d90)} | ${since} |`)
    }
    push('')

    push('## Signups and AI answers', '')
    push('Signups: first visit landed on the page / signed up from its CTA ref, per 28 days. AI answers: answers that cite the page out of all answers in the month\'s readings; for the prompts the page should answer, answers naming Formy and knowledge answers graded correct. Google AI features: the page\'s impressions in AI Overviews and AI Mode in a 28-day export.', '')
    push('| Page | Signups before | To day 30 | To day 60 | To day 90 | AI answers (before → after) | Google AI features (before → after) |', '| --- | --- | --- | --- | --- | --- | --- |')
    for (const page of shipped) {
      const s = page.signups
      push(`| ${code(page.url)} | ${signupCell(s?.baseline)} | ${signupCell(s?.d30)} | ${signupCell(s?.d60)} | ${signupCell(s?.d90)} | ${cell(geoCell(page.ai.answers))} | ${cell(aiFeatureCell(page.ai.features))} |`)
    }
    push('')
  }

  push('## Not shipped yet', '')
  if (!waiting.length) push('None.', '')
  else {
    for (const page of waiting) push(`- ${code(page.url)} (${page.planItem ?? 'no plan item'}, ${page.change ?? 'change not stated'}): ${page.ship.note}${page.brief ? `. Brief: ${code(page.brief)}` : ''}`)
    push('')
  }

  if (report.problems.length) {
    push('## Registry problems', '')
    for (const problem of report.problems) push(`- ${cell(problem)}`)
    push('')
  }
  return lines.join('\n')
}

// ---------------------------------------------------------------- main

export function parseScorecardArgs(argv = []) {
  const options = {
    json: false, out: null, jsonOut: null, write: false, today: null, mainRef: 'origin/main', offline: false,
    gsc: true, deploys: true, deploysFile: null, inspectBudget: 40, signups: null, previous: null, monitorCache: null,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => argv[++index]
    if (arg === '--json') options.json = true
    else if (arg === '--out') options.out = next()
    else if (arg === '--json-out') options.jsonOut = next()
    else if (arg === '--write') options.write = true
    else if (arg === '--today') options.today = next()
    else if (arg === '--main-ref') options.mainRef = next()
    else if (arg === '--offline') options.offline = true
    else if (arg === '--no-gsc') options.gsc = false
    else if (arg === '--no-deploys') options.deploys = false
    else if (arg === '--deploys-file') options.deploysFile = next()
    else if (arg === '--inspect-budget') options.inspectBudget = Math.max(0, Number(next()) || 0)
    else if (arg === '--signups') options.signups = next()
    else if (arg === '--previous') options.previous = next()
    else if (arg === '--monitor-cache') options.monitorCache = next()
  }
  return options
}

const readJsonFile = (file) => JSON.parse(readFileSync(file, 'utf8'))

const gitRunner = (cwd = REPO_ROOT) => (args) => spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

async function readLiveVersion() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(FLAGS_URL, { signal: controller.signal, headers: { accept: 'application/json' } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const flags = await response.json()
    return typeof flags.version === 'string' ? flags.version : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** How the ship dates in this run were found, in a sentence for the report. */
export function describeShipMethod(stats, { offline = false } = {}) {
  if (!stats.method) return `the commit that brought each brief to main (deploys not read${offline ? ': --offline' : ''})`
  const counts = `${stats.looked} commit${stats.looked === 1 ? '' : 's'} looked up, ${stats.reused} reused from the previous scorecard`
  const errors = stats.errors.size ? `; where GitHub couldn't say, the commit's date (${[...stats.errors].join('; ')})` : ''
  return `${stats.method}: ${counts}${errors}`
}

/** The provenance drift report's own JSON (SEO #02, `npm run seo:provenance -- --json`): which pages are indexable, and their records. */
async function readProvenance(today) {
  try {
    const { main } = await import('./provenance-drift-report.mjs')
    const { output } = await main(['--json', '--offline', '--today', today], { stdout: { write: () => true } })
    const json = JSON.parse(output)
    if (json.error) return { pages: null, error: json.error.split('\n')[0] }
    return { pages: json.pages, error: null }
  } catch (error) {
    return { pages: null, error: error.message }
  }
}

/**
 * Builds the scorecard. Every source is optional: a missing key, file or
 * network leaves its columns empty and says why in `sources`.
 */
export async function buildScorecard(input = {}, deps = {}) {
  const options = { ...parseScorecardArgs([]), ...input }
  const today = isDate(options.today) ? options.today : localDate(Date.now())
  const git = deps.git ?? gitRunner()
  const problems = []

  // 1. The registry.
  const briefs = deps.briefs ?? readBriefRegistry()
  const supplement = deps.supplement ?? readSupplement()
  const registry = buildRegistry([...briefs.entries, ...supplement.entries])
  problems.push(...briefs.problems, ...supplement.problems, ...registry.problems)

  // 2. When each page shipped.
  const previousFile = options.previous ?? latestScorecard(join(REPO_ROOT, PATHS.scorecards), today)
  let previous = null
  if (previousFile && existsSync(previousFile)) {
    try {
      previous = readJsonFile(previousFile)
    } catch (error) {
      problems.push(`previous scorecard ${previousFile}: ${error.message}`)
    }
  }
  const previousByUrl = new Map((previous?.pages || []).map((page) => [page.url, page]))

  let mainRef = options.mainRef
  if (git(['rev-parse', '--verify', '--quiet', `${mainRef}^{commit}`]).status !== 0) {
    problems.push(`${mainRef} is not a commit here, so no page counts as shipped unless its brief records \`shipped:\` (fetch it, or pass --main-ref)`)
    mainRef = null
  }
  const markers = [...new Set(registry.pages.map((page) => page.marker).filter(Boolean))]
  const { additions, error: additionsError } = mainRef ? readAdditions({ git, mainRef, paths: markers }) : { additions: new Map(), error: null }
  if (additionsError) problems.push(additionsError)
  const ancestry = new Map()
  const isAncestor = (ancestor, descendant) => {
    const key = `${ancestor}..${descendant}`
    if (!ancestry.has(key)) ancestry.set(key, git(['merge-base', '--is-ancestor', ancestor, descendant]).status === 0)
    return ancestry.get(key)
  }

  // A deploy date found once doesn't change: reuse it for the same commit.
  const knownDeploys = new Map()
  for (const page of previous?.pages || []) {
    if (page.ship?.source === 'deploy' && page.ship.commit && isDate(page.ship.date)) knownDeploys.set(page.ship.commit, page.ship.date)
  }
  const shipStats = { reused: 0, looked: 0, errors: new Set(), method: null }
  let lookup = null
  if (options.deploysFile) {
    try {
      lookup = deployLookupFromRuns(parseDeployRuns(readFileSync(options.deploysFile, 'utf8')), isAncestor)
      shipStats.method = `production deploys (${options.deploysFile})`
    } catch (error) {
      problems.push(`--deploys-file: ${error.message}`)
    }
  } else if (options.deploys && !options.offline) {
    const fetchRuns = deps.fetchDeployRuns ?? fetchDeployRuns
    lookup = (added) => findDeploy(added, { fetchRuns, isAncestor, today })
    shipStats.method = 'production deploys (deploy-prod runs of main)'
  }
  const deployCache = new Map()
  const deployFor = (added) => {
    if (!deployCache.has(added.sha)) {
      const known = knownDeploys.get(added.sha.slice(0, 12))
      let result = { status: 'unknown', error: null }
      if (known) {
        result = { status: 'deployed', date: known }
        shipStats.reused += 1
      } else if (lookup) {
        result = lookup(added)
        shipStats.looked += 1
        if (result.status === 'unknown' && result.error) shipStats.errors.add(result.error)
      }
      deployCache.set(added.sha, result)
    }
    return deployCache.get(added.sha)
  }
  // Only needed when a deploy couldn't be read: a commit on main that production doesn't run yet hasn't shipped.
  for (const entry of registry.pages) {
    if (!entry.shipped && additions.has(entry.marker)) deployFor(additions.get(entry.marker))
  }
  const needVersion = !options.offline && [...deployCache.values()].some((result) => result.status === 'unknown')
  const fetchedVersion = needVersion ? await (deps.readLiveVersion ?? readLiveVersion)() : null
  // A version this clone doesn't have can't be compared, so it is ignored rather than read as "not live".
  const liveVersion = fetchedVersion && git(['cat-file', '-e', `${fetchedVersion}^{commit}`]).status === 0 ? fetchedVersion : null

  // 3. The pages, with what the repository knows about them.
  const provenance = deps.provenance ?? await readProvenance(today)
  if (provenance.error) problems.push(`provenance report: ${provenance.error}`)
  const provenanceByUrl = new Map((provenance.pages || []).map((page) => [page.url, page]))

  const pages = registry.pages.map((entry) => {
    const ship = resolveShip(entry, { additions, deployFor, isAncestor, liveVersion })
    const record = provenanceByUrl.get(entry.url)
    const familyPages = entry.family && provenance.pages ? provenance.pages.filter((candidate) => covers(entry.url, candidate.url)).length : null
    const page = {
      ...entry,
      ship,
      indexable: provenance.pages ? (entry.family ? familyPages > 0 : Boolean(record)) : null,
      ...(entry.family ? { familyPages } : {}),
      provenance: record ? { family: record.family, capabilities: record.capabilities, lastVerified: record.lastVerified } : null,
      age: ship.shipped ? daysBetween(ship.date, today) : null,
      milestones: ship.shipped ? milestonesFor(ship.date) : null,
      next: ship.shipped ? nextMilestone(ship.date, today) : null,
      windows: ship.shipped ? windowsFor(ship.date) : null,
      index: { latest: null, firstIndexedCheck: null, firstImpression: null, byDay14: null, indexedOn: null },
      search: {},
      signups: null,
      ai: { answers: null, features: null },
    }
    return carryForward(page, previousByUrl.get(entry.url))
  })
  const shipped = pages.filter((page) => page.ship.shipped)

  // 4. Search Console: Search windows, then URL Inspection where indexing is unknown.
  const gsc = { available: false, reason: null, lastFinal: null, requests: 0, errors: [] }
  const inspection = { spent: 0, budget: options.inspectBudget, reason: null }
  const query = deps.gscQuery ?? gscQueryRunner()
  if (!shipped.length) gsc.reason = 'no page has shipped'
  else if (options.offline || !options.gsc) gsc.reason = options.offline ? '--offline' : '--no-gsc'
  else if (!(deps.hasGscKey ?? hasGscKey)()) gsc.reason = `no Search Console key here${previous ? '; Search numbers come from the previous scorecard' : ''}`
  else {
    try {
      gsc.lastFinal = query(['--last', '1', '--dims', 'date']).summary.window.end
      gsc.available = true
    } catch (error) {
      gsc.reason = error.message
    }
  }
  if (gsc.available) {
    const collected = collectSearch(shipped, { query, lastFinal: gsc.lastFinal, today })
    gsc.requests = collected.requests
    gsc.errors = collected.errors
  }
  let monitorCache = null
  const monitorFile = options.monitorCache ?? join(REPO_ROOT, PATHS.monitorCache)
  if (existsSync(monitorFile)) {
    try {
      monitorCache = readJsonFile(monitorFile)
    } catch { /* an unreadable cache is ignored */ }
  }
  for (const page of shipped) addIndexCheck(page.index, monitorChecks(monitorCache, page))
  if (!gsc.available) inspection.reason = 'needs the Search Console key'
  else {
    const { classifyIndexStatus } = deps.classifyIndexStatus ? { classifyIndexStatus: deps.classifyIndexStatus } : await import('./gsc-index-monitor.mjs')
    for (const page of shipped.filter((candidate) => needsInspection(candidate, today))) {
      if (inspection.spent >= inspection.budget) {
        inspection.reason = 'budget reached; the rest are checked next run'
        break
      }
      try {
        const url = `https://formy.co.il${page.url}`
        const result = query(['--inspect', url])
        inspection.spent += 1
        const status = classifyIndexStatus(result, { url })
        addIndexCheck(page.index, { on: today, state: status.state, indexed: status.indexed, lastCrawl: result.lastCrawlTime ?? null, source: 'URL Inspection' })
      } catch (error) {
        inspection.reason = `inspection failed: ${error.message.slice(0, 160)}`
        break
      }
    }
  }
  for (const page of shipped) Object.assign(page.index, judgeDay14({ shipDate: page.ship.date, today, index: page.index }))

  // 5. AI answers and Google AI features (SEO #07's readings and exports).
  const prompts = deps.geoPrompts ?? (() => {
    const file = join(REPO_ROOT, PATHS.geo, 'prompts.json')
    return existsSync(file) ? readJsonFile(file).prompts || [] : []
  })()
  const promptPages = new Map(prompts.filter((prompt) => prompt.page).map((prompt) => [prompt.id, normalisePath(prompt.page)]))
  const months = deps.geoMonths ?? geoMonths(join(REPO_ROOT, PATHS.geo))
  const summaries = new Map()
  const summarise = deps.summariseMonth ?? ((month) => {
    if (!summaries.has(month.month)) {
      const runs = month.files.flatMap((file) => {
        try {
          return readJsonFile(file).runs || []
        } catch {
          return []
        }
      })
      summaries.set(month.month, summariseGeoRuns(runs, promptPages))
    }
    return summaries.get(month.month)
  })
  let snapshots = deps.aiFeatureSnapshots ?? null
  if (!snapshots) {
    try {
      const { readGenAiExport } = await import('../../../scripts/seo/ai-surfaces-snapshot.mjs')
      snapshots = aiFeatureSnapshots(join(REPO_ROOT, PATHS.aiSurfaces), readGenAiExport)
    } catch (error) {
      problems.push(`AI-feature exports: ${error.message}`)
      snapshots = []
    }
  }
  for (const page of pages) {
    const shipDate = page.ship.shipped ? page.ship.date : null
    page.ai = { answers: geoForPage(page.url, months, shipDate, summarise), features: aiFeaturesForPage(page.url, snapshots, shipDate) }
  }

  // 6. Signups.
  const signupsSource = { available: false, reason: 'pass --signups <result.json> from infra/prod-readonly/snippets/launch-signups.php', asOf: null, to: null }
  if (options.signups) {
    let signups
    try {
      signups = readSignups(readJsonFile(options.signups))
    } catch (error) {
      signups = { error: error.message }
    }
    if (signups.error) signupsSource.reason = signups.error
    else {
      Object.assign(signupsSource, { available: true, reason: null, asOf: signups.asOf, to: signups.to })
      const declared = new Map(registry.pages.flatMap((page) => page.refs.map((ref) => [ref, page.url])))
      const prefixes = new Map([...new Set([...(provenance.pages || []).map((page) => page.url), ...registry.pages.map((page) => page.url)])].map((url) => [refPrefix(url), url]))
      const owners = refOwners(Object.keys(signups.refs), { declared, prefixes })
      for (const page of shipped) page.signups = signupsForPage(page, signups, owners)
    }
  }

  // 7. The signal, and what needs a look.
  const attention = []
  for (const page of pages) {
    page.signal = signalFor(page, today)
    if (['decide', 'not-indexed', 'not-indexable'].includes(page.signal.code)) attention.push({ url: page.url, code: page.signal.code, text: page.signal.text })
    if (page.next && page.next.inDays <= 7) attention.push({ url: page.url, code: 'milestone', text: `${page.next.milestone.replace('d', 'day ')} is ${page.next.inDays === 0 ? 'today' : `on ${page.next.date}`}.` })
  }

  return {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    today,
    sources: {
      ship: {
        method: describeShipMethod(shipStats, options),
        mainRef: mainRef ?? options.mainRef,
        liveVersion,
        deploys: { lookedUp: shipStats.looked, reused: shipStats.reused, errors: [...shipStats.errors] },
      },
      gsc,
      inspection,
      signups: signupsSource,
      geo: { months: months.map((month) => month.month) },
      aiFeatures: { snapshots: snapshots.map((snapshot) => snapshot.snapshot) },
      provenance: { pages: provenance.pages?.length ?? null, error: provenance.error },
      previous: previousFile && previous ? relative(REPO_ROOT, previousFile) : null,
    },
    attention,
    problems,
    pages,
  }
}

/**
 * Builds the scorecard and writes it. Resolves to `{ exitCode: 0, output }`
 * whatever happened: an error becomes the report's text.
 */
export async function main(argv = process.argv.slice(2), { stdout = process.stdout, deps = {} } = {}) {
  const options = parseScorecardArgs(argv)
  let markdown
  let json
  let report = null
  try {
    report = await buildScorecard(options, deps)
    json = `${JSON.stringify(report, null, 2)}\n`
    markdown = `${renderMarkdown(report)}\n`
  } catch (error) {
    const message = `The launch scorecard could not run: ${error?.stack || error}`
    json = `${JSON.stringify({ schema: SCHEMA, generatedAt: new Date().toISOString(), error: message }, null, 2)}\n`
    markdown = `# Launch scorecard\n\n${message}\n`
  }
  const output = options.json ? json : markdown

  stdout.write(output)
  const writeTo = (path, text) => {
    try {
      mkdirSync(dirname(path), { recursive: true })
      // The step summary collects every step's output, so it is appended to.
      writeFileSync(path, text, { flag: path === process.env.GITHUB_STEP_SUMMARY ? 'a' : 'w' })
    } catch (error) {
      stdout.write(`\nCould not write ${path}: ${error.message}\n`)
    }
  }
  if (options.out) writeTo(options.out, markdown)
  if (options.jsonOut) writeTo(options.jsonOut, json)
  if (options.write && report) {
    const base = join(REPO_ROOT, PATHS.scorecards, report.today)
    writeTo(`${base}.json`, json)
    writeTo(`${base}.md`, markdown)
  }
  return { exitCode: 0, output }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .catch((error) => process.stdout.write(`The launch scorecard could not run: ${error?.stack || error}\n`))
    .finally(() => {
      process.exitCode = 0
    })
}
