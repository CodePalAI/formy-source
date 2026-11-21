#!/usr/bin/env node
/**
 * Weekly GSC pull — fetches Search Console performance data straight from the
 * Search Analytics API into the dated dump layout the existing opportunity loop
 * already auto-discovers.
 *
 * Why this exists
 * ---------------
 * The loop (`npm run seo:gsc:loop`) and the triage engine
 * (`npm run seo:gsc:opportunities`) are only as trustworthy as the CSVs a human
 * remembered to export. In practice the manual step produces dumps at irregular
 * intervals and with *unlabelled, inconsistent windows* — and the loop's ΔImpr
 * baseline is simply "the newest folder with a different date prefix". When a
 * 90-day dump sits next to a 28-day dump the loop happily subtracts one from the
 * other and reports the difference as a rising-impressions trend. That number is
 * a window-length artefact, not a trend, and it flows on into the task board via
 * `plan_task.py triage`.
 *
 * This script removes the human from the window arithmetic:
 *   - Current windows are exact and inclusive: 7d / 28d / 90d ending on the last
 *     date GSC actually has data for. The previous 28d (and opt-in previous 7d)
 *     ends the day before its equal-length current window starts.
 *   - Opt-in daily observations use the same filters and capture contract for
 *     every window; absent dates are never filled with zeroes.
 *   - The current and previous 28d windows are written as two sibling dated
 *     dumps, so the loop's auto-discovered ΔImpr is a real 28d-vs-28d delta.
 *   - Every dump carries a `manifest.json` recording the exact window, filters,
 *     row counts and API totals, so a report can always be traced back.
 *   - CSVs are byte-compatible with the Search Console UI export
 *     (`Top queries,Clicks,Impressions,CTR,Position`, CTR as `0.26%`), so both
 *     downstream scripts keep working unchanged and API dumps can be swapped
 *     with manual exports.
 *
 * Credentials
 * -----------
 * A Google service account with read access to the property. The key NEVER
 * lives in the repo; it is read from (first match wins):
 *   1. $GSC_SA_KEY_JSON   — the key JSON itself (for CI secrets)
 *   2. $GSC_SA_KEY_FILE   — path to the key file
 *   3. ~/.config/formy/gsc-sa.json
 * The script refuses to run if the key path resolves inside the repository.
 *
 * Usage
 *   cd client
 *   npm run seo:gsc:pull                          # pull every window, write dumps
 *   npm run seo:gsc:pull -- --dry-run             # show the windows, fetch nothing
 *   npm run seo:gsc:pull -- --end-date 2026-07-27 # pin the window end
 *   npm run seo:gsc:pull -- --include-daily --include-previous7
 *   npm run seo:gsc:pull -- --json                # machine-readable summary
 *   npm run seo:gsc:pull -- --out-dir data/seo/gsc --force
 */

import { createHash, createSign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(clientRoot, '..')

export const DEFAULTS = {
  property: 'sc-domain:formy.co.il',
  country: 'isr',
  searchType: 'web',
  dataState: 'final',
  outDir: 'data/seo/gsc',
  keyFile: path.join(homedir(), '.config', 'formy', 'gsc-sa.json'),
  // The loop reads the 28d dump; the other windows ride along in the same folder
  // under explicit names so `findCsv`'s shortest-name rule still picks Queries.csv.
  windows: [7, 28, 90],
  baseWindow: 28,
}

const API_ROOT = 'https://www.googleapis.com/webmasters/v3/sites'
const PAGE_SIZE = 25000
const MAX_ROWS = 200000

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

function parseArgs(argv) {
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

// ---------------------------------------------------------------------------
// dates & windows
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function validDate(value) {
  return DATE_RE.test(String(value)) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
}

export function shiftDate(isoDate, days) {
  if (!validDate(isoDate) || !Number.isInteger(days)) throw new Error(`Invalid date shift: ${isoDate}, ${days}`)
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * Search Console date ranges are inclusive on BOTH ends, so an N-day window
 * ending on `endDate` starts N-1 days earlier. Getting this wrong is how the
 * "28d" and "prev 28d" windows end up overlapping by a day and double-counting.
 */
export function resolveWindows(endDate, { windows = DEFAULTS.windows, baseWindow = DEFAULTS.baseWindow, includePrevious7 = false } = {}) {
  if (!validDate(endDate)) throw new Error(`Invalid end date: ${endDate}`)
  if (![baseWindow, ...windows].every((days) => Number.isInteger(days) && days > 0)) throw new Error('Window lengths must be positive integers.')
  const out = windows.map((days) => ({
    label: `${days}d`,
    days,
    startDate: shiftDate(endDate, -(days - 1)),
    endDate,
  }))
  for (const days of new Set([baseWindow, ...(includePrevious7 ? [7] : [])])) {
    const prevEnd = shiftDate(endDate, -days)
    out.push({
      label: `${days}d-prev`,
      days,
      startDate: shiftDate(prevEnd, -(days - 1)),
      endDate: prevEnd,
    })
  }
  return out
}

export const dumpFolderName = (endDate, days) => `${endDate}-${days}d`

/**
 * File names per window inside the current dump folder. `Queries.csv` /
 * `Pages.csv` are reserved for the base (28d) window because the loop's
 * `findCsv` picks the SHORTEST matching name — the extra windows must therefore
 * always sort longer than the canonical pair.
 */
export function fileNamesFor(label, baseWindow = DEFAULTS.baseWindow) {
  if (label === `${baseWindow}d`) return { query: 'Queries.csv', page: 'Pages.csv' }
  if (label === `${baseWindow}d-prev`) return { query: `${baseWindow}d-queries-prev.csv`, page: `${baseWindow}d-pages-prev.csv` }
  return { query: `${label}-queries.csv`, page: `${label}-pages.csv` }
}

// ---------------------------------------------------------------------------
// CSV rendering (byte-compatible with the Search Console UI export)
// ---------------------------------------------------------------------------

/** GSC renders at most 2 decimals and trims trailing zeros: 17.06, 9.9, 32, 0. */
export function formatNumber(value) {
  if (!Number.isFinite(value)) return '0'
  return String(Math.round(value * 100) / 100)
}

export const formatCtr = (ctr) => `${formatNumber((Number(ctr) || 0) * 100)}%`

function csvCell(value) {
  const s = String(value ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Deterministic order: clicks desc, impressions desc, key asc — same as the UI export. */
export function sortRows(rows) {
  return [...rows].sort((a, b) =>
    b.clicks - a.clicks || b.impressions - a.impressions || String(a.key).localeCompare(String(b.key)))
}

export function toGscCsv(rows, kind) {
  const header = kind === 'page' ? 'Top pages' : 'Top queries'
  const lines = [`${header},Clicks,Impressions,CTR,Position`]
  for (const r of sortRows(rows)) {
    lines.push([
      csvCell(r.key),
      formatNumber(r.clicks),
      formatNumber(r.impressions),
      r.impressions ? formatCtr(r.clicks / r.impressions) : '',
      formatNumber(r.position),
    ].join(','))
  }
  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// credentials  (never printed, never written into the repo)
// ---------------------------------------------------------------------------

function resolveKey(argKeyFile) {
  if (process.env.GSC_SA_KEY_JSON) {
    return { key: JSON.parse(process.env.GSC_SA_KEY_JSON), source: 'env:GSC_SA_KEY_JSON' }
  }
  const keyPath = path.resolve(String(argKeyFile || process.env.GSC_SA_KEY_FILE || DEFAULTS.keyFile))
  const rel = path.relative(repoRoot, keyPath)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error(
      `Refusing to read the service-account key from inside the repository (${rel}). ` +
      'Move it to ~/.config/formy/gsc-sa.json and never commit it.',
    )
  }
  if (!existsSync(keyPath)) {
    throw new Error(
      `Service-account key not found at ${keyPath}. Set $GSC_SA_KEY_FILE or $GSC_SA_KEY_JSON, ` +
      'or place the key at ~/.config/formy/gsc-sa.json. See docs/seo-gsc-opportunity-loop.md.',
    )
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
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) {
    throw new Error(`Token exchange failed (HTTP ${res.status}). Check the service account has access to the property.`)
  }
  return body.access_token
}

// ---------------------------------------------------------------------------
// Search Analytics
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

function normaliseRows(data, dimensions) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid Search Analytics response.')
  const rows = data.rows === undefined ? [] : data.rows
  if (!Array.isArray(rows)) throw new Error('Invalid Search Analytics rows.')
  if (!dimensions.length && rows.length > 1) throw new Error('Expected at most one aggregate row.')
  return rows.map((r) => {
    if (!r || !['clicks', 'impressions', 'ctr', 'position'].every((key) => Number.isFinite(r[key]) && r[key] >= 0) || r.ctr > 1) {
      throw new Error('Missing or invalid Search Analytics metric; refusing to substitute zero.')
    }
    const keys = r.keys ?? []
    if (!Array.isArray(keys) || keys.length !== dimensions.length || !keys.every((key) => typeof key === 'string')) {
      throw new Error('Search Analytics keys do not match the requested dimensions.')
    }
    return { keys, key: keys[0] ?? '', clicks: r.clicks, impressions: r.impressions, ctr: r.impressions ? r.clicks / r.impressions : 0, position: r.position }
  })
}

export function makeClient({ token, property, fetchImpl = fetch, recordResponse, wait = sleep, pageSize = PAGE_SIZE, maxRows = MAX_ROWS }) {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > PAGE_SIZE || !Number.isInteger(maxRows) || maxRows < 1) {
    throw new Error('Invalid Search Analytics pagination bounds.')
  }
  const url = `${API_ROOT}/${encodeURIComponent(property)}/searchAnalytics/query`

  async function post(body, attempts, attempt = 0) {
    const requestJson = JSON.stringify(body)
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: requestJson,
    })
    const responseBytes = Buffer.from(await res.arrayBuffer())
    const record = recordResponse
      ? recordResponse({ requestJson, responseBytes, status: res.status, property, requestUrl: url })
      : { request: body, property, requestUrl: url, requestSha256: hash(requestJson), responseSha256: hash(responseBytes), status: res.status }
    attempts.push(record)
    if (res.ok) return JSON.parse(responseBytes.toString('utf8'))
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await wait(2 ** attempt * 1000)
      return post(body, attempts, attempt + 1)
    }
    throw new Error(`Search Analytics HTTP ${res.status}; no successful dataset produced.`)
  }

  return async function fetchRows(body) {
    const rows = []
    const requests = []
    const seen = new Set()
    const dimensions = body.dimensions ?? []
    const rowLimit = body.rowLimit ?? pageSize
    if (!Array.isArray(dimensions) || !Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > PAGE_SIZE ||
        (body.startRow !== undefined && body.startRow !== 0)) throw new Error('Invalid Search Analytics request pagination.')
    let startRow = 0
    let stopReason
    for (;;) {
      const effectiveLimit = Math.min(rowLimit, maxRows - rows.length)
      const data = await post({ ...body, rowLimit: effectiveLimit, startRow }, requests)
      const aggregation = data.responseAggregationType ?? null
      if (aggregation !== null && !['byProperty', 'byPage', 'auto', 'byNewsShowcasePanel'].includes(aggregation)) {
        throw new Error('Invalid responseAggregationType.')
      }
      if (aggregation && body.aggregationType && body.aggregationType !== 'auto' && aggregation !== body.aggregationType) {
        throw new Error('Search Analytics aggregation differs from the requested aggregation.')
      }
      const previous = requests.filter((request) => request.responseAggregationType).map((request) => request.responseAggregationType)
      if (aggregation && previous.some((value) => value !== aggregation)) throw new Error('Aggregation changed between response pages.')
      Object.assign(requests[requests.length - 1], { responseAggregationType: aggregation, metadata: data.metadata ?? null })
      const batch = normaliseRows(data, dimensions)
      requests[requests.length - 1].returnedRows = batch.length
      if (batch.length > effectiveLimit) throw new Error('Search Analytics returned more than the requested row limit.')
      for (const row of batch) {
        const key = JSON.stringify(row.keys)
        if (seen.has(key)) throw new Error('Duplicate dimension tuple across Search Analytics pages.')
        seen.add(key)
        rows.push(row)
      }
      if (!dimensions.length) { stopReason = 'aggregate_response'; break }
      if (!batch.length) { stopReason = 'empty_page'; break }
      if (batch.length < effectiveLimit) { stopReason = 'short_page'; break }
      if (rows.length >= maxRows) { stopReason = 'client_row_cap'; break }
      startRow += batch.length
    }
    const successful = requests.filter((request) => request.status >= 200 && request.status < 300)
    return {
      rows,
      requests,
      responseAggregationType: successful.every((request) => request.responseAggregationType) ? successful[0]?.responseAggregationType ?? null : null,
      pagination: { stopReason, retrievedRows: rows.length, clientRowCap: maxRows, completeness: 'not_established' },
    }
  }
}

function filterGroups({ country }) {
  if (!country) return undefined
  return [{ filters: [{ dimension: 'country', operator: 'equals', expression: country }] }]
}

/**
 * Latest date the property actually has data for. GSC lags 2-3 days and the lag
 * is not constant, so we ask instead of assuming — a dump labelled with a date
 * that has no data is exactly the kind of silent inaccuracy this script exists
 * to remove.
 */
export async function findDataEndDate(fetchRows, opts) {
  const result = await fetchRows({
    startDate: shiftDate(opts.today, -20),
    endDate: opts.today,
    dimensions: ['date'],
    type: opts.searchType,
    dataState: opts.dataState,
    dimensionFilterGroups: filterGroups(opts),
    aggregationType: aggregationFor([], opts.searchType),
  })
  const dates = result.rows.map((r) => r.key).filter(validDate).sort()
  if (!dates.length) throw new Error('Search Console returned no dated rows in the last 21 days — cannot date this pull.')
  return dates[dates.length - 1]
}

function aggregationFor(dimensions, searchType) {
  return dimensions.includes('page') || ['discover', 'googleNews'].includes(searchType) ? 'byPage' : 'byProperty'
}

export async function pullWindow(fetchRows, window, opts) {
  const base = {
    startDate: window.startDate,
    endDate: window.endDate,
    type: opts.searchType,
    dataState: opts.dataState,
    dimensionFilterGroups: filterGroups(opts),
  }
  const request = (dimensions) => fetchRows({
    ...base, dimensions, aggregationType: aggregationFor(dimensions, opts.searchType),
    ...(!dimensions.length ? { rowLimit: 1 } : {}),
  })
  const queries = await request(['query'])
  const pages = await request(['page'])
  const totals = await request([])
  const queryPages = opts.includeQueryPages ? await request(['query', 'page']) : null
  const daily = opts.includeDaily ? await request(['date']) : null
  if (daily?.rows.some((row) => !validDate(row.key) || row.key < window.startDate || row.key > window.endDate)) {
    throw new Error('Search Analytics daily date is invalid or outside the requested window.')
  }
  return {
    window, queries: queries.rows, pages: pages.rows, totals: totals.rows[0] ?? null,
    queryPages: queryPages?.rows ?? null,
    ...(daily ? { daily: daily.rows } : {}),
    extraction: { queries, pages, totals, queryPages, ...(daily ? { daily } : {}) },
  }
}

// ---------------------------------------------------------------------------
// dump writing
// ---------------------------------------------------------------------------

const summarise = (rows) => ({
  rows: rows.length,
  clicks: rows.reduce((s, r) => s + r.clicks, 0),
  impressions: rows.reduce((s, r) => s + r.impressions, 0),
  ctr: rows.reduce((s, r) => s + r.impressions, 0)
    ? rows.reduce((s, r) => s + r.clicks, 0) / rows.reduce((s, r) => s + r.impressions, 0) : null,
  availability: rows.length ? 'available' : 'no_rows_returned',
})

const CAVEATS = [
  'Aggregate totals and returned dimensional sums are separate measurements. Google documents possible ' +
  'data limitations and different page/property aggregation, but a discrepancy does not establish its cause. ' +
  'Neither exhausted pagination nor equal sums proves complete data. Missing rows are not zero traffic or deindexation.',
  'Search clicks are not onsite sessions, signups or customers. Do not label production signups divided by GSC clicks ' +
  'a conversion rate. Positive completed billing records alone do not prove captured cash or retained revenue.',
  'The 28d-prev dump is the window immediately before the 28d window (no overlap), written as its ' +
  'own dated folder so seo:gsc:loop auto-discovers a real 28d-vs-28d ΔImpressions baseline.',
]

export function describeExtraction(pull) {
  const metrics = {
    queries: pull.queries, pages: pull.pages, totals: pull.totals ? [pull.totals] : [], queryPages: pull.queryPages,
    ...(Array.isArray(pull.daily) ? { daily: pull.daily } : {}),
  }
  const datasets = Object.fromEntries(Object.entries(metrics).map(([name, rows]) => {
    const result = pull.extraction?.[name]
    return [name, {
      availability: Array.isArray(rows) ? (rows.length ? 'available' : 'no_rows_returned') : 'not_requested',
      provenance: result ? 'captured' : 'unavailable',
      responseAggregationType: result?.responseAggregationType ?? null,
      requests: result?.requests ?? [],
      pagination: result?.pagination ?? null,
    }]
  }))
  const comparisons = Object.fromEntries(['queries', 'pages', 'queryPages', ...(metrics.daily ? ['daily'] : [])].map((name) => {
    const available = pull.totals && metrics[name]?.length
    const sum = available ? summarise(metrics[name]) : null
    const clickDifference = sum ? pull.totals.clicks - sum.clicks : null
    const impressionDifference = sum ? pull.totals.impressions - sum.impressions : null
    return [name, {
      status: !sum ? 'unavailable' : clickDifference || impressionDifference ? 'observed_difference' : 'equal_returned_sums',
      aggregateMinusReturnedClicks: clickDifference,
      aggregateMinusReturnedImpressions: impressionDifference,
      causeStatus: 'unestablished',
      sameAggregation: datasets.totals.responseAggregationType && datasets[name].responseAggregationType
        ? datasets.totals.responseAggregationType === datasets[name].responseAggregationType : null,
    }]
  }))
  return { datasets, comparisons }
}

/**
 * Builds the on-disk plan: the current dump (all windows) plus the previous 28d
 * window as its own sibling dump. Pure — takes pulled rows, returns file
 * contents — so the layout can be asserted in tests without touching the API.
 */
export function buildDumps(pulls, opts) {
  const baseLabel = `${opts.baseWindow}d`
  const base = pulls.find((p) => p.window.label === baseLabel)
  const prev = pulls.find((p) => p.window.label === `${baseLabel}-prev`)
  if (!base) throw new Error(`No ${baseLabel} window was pulled — the loop needs it.`)

  const meta = {
    schemaVersion: 2,
    generator: 'client/scripts/seo-gsc-pull.mjs',
    generatedAt: opts.now,
    property: opts.property,
    searchType: opts.searchType,
    dataState: opts.dataState,
    country: opts.country || null,
    dateSemantics: 'Inclusive dates in America/Los_Angeles; not UTC or Israel midnight.',
    ctrUnit: 'fraction',
    captureDirectory: opts.captureDirectory ?? null,
    caveats: CAVEATS,
  }

  const currentDir = dumpFolderName(base.window.endDate, opts.baseWindow)
  const files = {}
  const windows = {}
  for (const pull of pulls) {
    const names = fileNamesFor(pull.window.label, opts.baseWindow)
    files[names.query] = toGscCsv(pull.queries, 'query')
    files[names.page] = toGscCsv(pull.pages, 'page')
    if (Array.isArray(pull.queryPages)) {
      names.queryPages = `${pull.window.label}-query-page-rows.json`
      files[names.queryPages] = `${JSON.stringify(pull.queryPages, null, 2)}\n`
    }
    if (Array.isArray(pull.daily)) {
      names.daily = `${pull.window.label}-daily-rows.json`
      files[names.daily] = `${JSON.stringify(pull.daily, null, 2)}\n`
    }
    windows[pull.window.label] = {
      ...pull.window,
      files: names,
      queries: summarise(pull.queries),
      pages: summarise(pull.pages),
      queryPages: Array.isArray(pull.queryPages) ? summarise(pull.queryPages) : null,
      ...(Array.isArray(pull.daily) ? { daily: summarise(pull.daily) } : {}),
      extraction: describeExtraction(pull),
      totals: pull.totals
        ? { clicks: pull.totals.clicks, impressions: pull.totals.impressions, ctr: pull.totals.impressions ? pull.totals.clicks / pull.totals.impressions : null, position: pull.totals.position }
        : null,
    }
  }
  files['manifest.json'] = `${JSON.stringify({ ...meta, dump: currentDir, windows }, null, 2)}\n`

  const dumps = [{ dir: currentDir, role: 'current', files }]

  if (prev) {
    // Same rows, standalone dump: this is what makes the loop's auto-discovered
    // ΔImpressions a 28d-vs-28d comparison instead of whatever folder is nearby.
    const prevDir = dumpFolderName(prev.window.endDate, opts.baseWindow)
    const prevNames = fileNamesFor(baseLabel, opts.baseWindow)
    const pairedFiles = {}
    if (Array.isArray(prev.queryPages)) {
      prevNames.queryPages = `${baseLabel}-query-page-rows.json`
      pairedFiles[prevNames.queryPages] = `${JSON.stringify(prev.queryPages, null, 2)}\n`
    }
    if (Array.isArray(prev.daily)) {
      prevNames.daily = `${baseLabel}-daily-rows.json`
      pairedFiles[prevNames.daily] = `${JSON.stringify(prev.daily, null, 2)}\n`
    }
    dumps.push({
      dir: prevDir,
      role: 'previous',
      files: {
        [prevNames.query]: toGscCsv(prev.queries, 'query'),
        [prevNames.page]: toGscCsv(prev.pages, 'page'),
        ...pairedFiles,
        'manifest.json': `${JSON.stringify({
          ...meta,
          dump: prevDir,
          note: `Previous ${opts.baseWindow}d window, written by the ${currentDir} pull as the ΔImpressions baseline.`,
          windows: {
            [baseLabel]: { ...windows[`${baseLabel}-prev`], label: baseLabel, files: prevNames },
          },
        }, null, 2)}\n`,
      },
    })
  }

  return dumps
}

/** Raw Search Console rows must never be committed; make sure the target is ignored. */
function assertOutDirIgnored(outDir, { allow }) {
  if (allow) return
  const relative = path.relative(repoRoot, outDir)
  if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return
  // Trailing slash: directory-only ignore rules (`data/seo/gsc/`) do not match
  // when git cannot tell the path is a directory, which is the case on a first
  // run before the folder exists.
  const res = spawnSync('git', ['check-ignore', '-q', `${outDir.replace(/\/+$/, '')}/`], { cwd: repoRoot })
  if (res.status !== 0) {
    throw new Error(
      `${outDir} is not gitignored. Raw Search Console exports must stay out of the repo. ` +
      'Point --out-dir at an ignored path or a private path outside the repository.',
    )
  }
}

export function createCaptureRun(outDir, opts, pinnedEndDate = null) {
  assertOutDirIgnored(outDir, { allow: false })
  if (existsSync(outDir)) assertOutDirIgnored(realpathSync(outDir), { allow: false })
  const root = path.join(outDir, 'captures')
  if (existsSync(root)) assertOutDirIgnored(realpathSync(root), { allow: false })
  mkdirSync(root, { recursive: true, mode: 0o700 })
  assertOutDirIgnored(realpathSync(root), { allow: false })
  const directory = realpathSync(mkdtempSync(path.join(root, 'run-')))
  const manifest = {
    schemaVersion: 1,
    state: 'started',
    options: opts,
    pinnedEndDate,
    responseByteDefinition: 'Exact body bytes delivered by fetch after HTTP decompression, not compressed network bytes.',
    records: [],
  }
  const save = () => writeFileSync(path.join(directory, 'capture.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 })
  save()
  return {
    directory,
    recordResponse({ requestJson, responseBytes, status, property, requestUrl }) {
      const id = String(manifest.records.length + 1).padStart(4, '0')
      const requestFile = `${id}.request.json`
      const responseFile = `${id}.response.json`
      writeFileSync(path.join(directory, requestFile), requestJson, { flag: 'wx', mode: 0o600 })
      writeFileSync(path.join(directory, responseFile), responseBytes, { flag: 'wx', mode: 0o600 })
      const record = {
        request: JSON.parse(requestJson),
        property,
        requestUrl,
        requestFile,
        responseFile,
        requestSha256: hash(requestJson),
        responseSha256: hash(responseBytes),
        status,
        fetchedAt: new Date().toISOString(),
      }
      manifest.records.push(record)
      save()
      return record
    },
    finish(state) {
      manifest.state = state
      save()
    },
  }
}

function validateOptions(opts) {
  if (typeof opts.property !== 'string' || !opts.property.trim()) throw new Error('A Search Console property is required.')
  if (opts.country !== null && !/^[a-z]{3}$/.test(opts.country)) throw new Error('Country must be a three-letter code, or use --no-country.')
  if (!['web', 'image', 'video', 'news', 'discover', 'googleNews'].includes(opts.searchType)) throw new Error('Unsupported search type.')
  if (!['final', 'all'].includes(opts.dataState)) throw new Error('Data state must be final or all; this is not an hourly exporter.')
  if (!validDate(opts.today)) throw new Error('Invalid discovery date.')
  if (opts.baseWindow !== DEFAULTS.baseWindow || typeof opts.includeQueryPages !== 'boolean') throw new Error('Invalid capture options.')
  if (['includeDaily', 'includePrevious7'].some((option) => opts[option] !== undefined && typeof opts[option] !== 'boolean')) {
    throw new Error('Invalid optional capture options.')
  }
}

async function collectWindows(fetchRows, opts, pinnedEndDate, log = () => {}) {
  const endDate = pinnedEndDate ?? await findDataEndDate(fetchRows, opts)
  const windows = resolveWindows(endDate, opts)
  const pulls = []
  for (const window of windows) {
    log(`  pulling ${window.label.padEnd(9)} ${window.startDate} .. ${window.endDate}`)
    pulls.push(await pullWindow(fetchRows, window, opts))
  }
  return { endDate, pulls }
}

export async function replayCapture(directory) {
  const root = realpathSync(directory)
  const capture = JSON.parse(readFileSync(path.join(root, 'capture.json'), 'utf8'))
  if (capture.schemaVersion !== 1 || capture.state !== 'completed' || !Array.isArray(capture.records)) {
    throw new Error('Replay requires a completed version-1 capture; partial/legacy captures cannot be upgraded by inference.')
  }
  const opts = { ...capture.options, captureDirectory: root }
  validateOptions(opts)
  if (capture.pinnedEndDate !== null && !validDate(capture.pinnedEndDate)) throw new Error('Invalid captured end date.')
  const readVerified = (record, kind) => {
    const name = record[`${kind}File`]
    if (typeof name !== 'string' || !new RegExp(`^\\d{4,}\\.${kind}\\.json$`).test(name)) throw new Error('Invalid capture file reference.')
    const file = realpathSync(path.join(root, name))
    if (path.dirname(file) !== root) throw new Error('Capture file escapes the capture directory.')
    const bytes = readFileSync(file)
    if (hash(bytes) !== record[`${kind}Sha256`]) throw new Error(`Capture ${kind} hash mismatch.`)
    return bytes
  }
  const verified = capture.records.map((record) => {
    const requestJson = readVerified(record, 'request').toString('utf8')
    if (JSON.stringify(JSON.parse(requestJson)) !== JSON.stringify(record.request)) throw new Error('Captured request metadata differs from its bytes.')
    if (!Number.isInteger(record.status) || record.status < 200 || record.status > 599) throw new Error('Invalid captured HTTP status.')
    return { record, requestJson, responseBytes: readVerified(record, 'response') }
  })
  let index = 0
  let current
  const fetchRows = makeClient({
    property: opts.property,
    token: '',
    wait: () => Promise.resolve(),
    fetchImpl: async (url, request) => {
      current = verified[index++]
      const expectedUrl = `${API_ROOT}/${encodeURIComponent(opts.property)}/searchAnalytics/query`
      if (!current || url !== expectedUrl || current.record.property !== opts.property ||
          current.record.requestUrl !== expectedUrl || request.body !== current.requestJson) throw new Error('Replay request scope/order differs from the captured request.')
      return new Response(current.responseBytes, { status: current.record.status })
    },
    recordResponse: () => {
      const record = { ...current.record }
      delete record.responseAggregationType
      delete record.metadata
      delete record.returnedRows
      return record
    },
  })
  const collected = await collectWindows(fetchRows, opts, capture.pinnedEndDate)
  if (index !== verified.length) throw new Error('Capture contains unconsumed requests.')
  return { ...collected, opts }
}

export function windowSummary(pull) {
  return {
    ...pull.window,
    queries: summarise(pull.queries),
    pages: summarise(pull.pages),
    queryPages: Array.isArray(pull.queryPages) ? summarise(pull.queryPages) : null,
    ...(Array.isArray(pull.daily) ? { daily: summarise(pull.daily) } : {}),
    totals: pull.totals ? {
      clicks: pull.totals.clicks,
      impressions: pull.totals.impressions,
      ctr: pull.totals.impressions ? pull.totals.clicks / pull.totals.impressions : null,
    } : null,
    extraction: describeExtraction(pull),
  }
}

export function renderWindowSummary(summary) {
  const lines = [`${summary.label} ${summary.startDate}..${summary.endDate} (inclusive PT dates)`]
  for (const name of ['totals', 'queries', 'pages', 'queryPages', ...(summary.extraction.datasets.daily ? ['daily'] : [])]) {
    const dataset = summary.extraction.datasets[name]
    const metrics = summary[name]
    const label = name === 'totals' ? 'aggregate totals' : `returned ${name}`
    const numbers = dataset.availability === 'available'
      ? `${metrics.clicks} clicks / ${metrics.impressions} impressions; CTR ${metrics.ctr === null ? 'unavailable' : formatCtr(metrics.ctr)}`
      : `unavailable (${dataset.availability})`
    lines.push(`  ${label} [${dataset.responseAggregationType ?? 'aggregation unavailable'}]: ${numbers}`)
    if (dataset.provenance === 'unavailable' && dataset.availability !== 'not_requested') lines.push('    Warning: request/response provenance unavailable.')
    if (dataset.provenance === 'captured' && !dataset.responseAggregationType) lines.push('    Warning: response aggregation unavailable.')
    if (dataset.pagination?.stopReason === 'client_row_cap') lines.push('    Warning: client row cap reached; extraction stopped.')
  }
  for (const [name, comparison] of Object.entries(summary.extraction.comparisons)) {
    if (comparison.status === 'observed_difference') {
      lines.push(`  Warning: aggregate minus returned ${name}: ${comparison.aggregateMinusReturnedClicks} clicks / ${comparison.aggregateMinusReturnedImpressions} impressions; cause unestablished; same aggregation: ${comparison.sameAggregation ?? 'unknown'}.`)
    }
  }
  lines.push('  Returned rows are not proof of complete data; missing rows are not zero traffic.')
  return lines.join('\n')
}

function writeDumps(dumps, outDirAbs, { force }) {
  const written = []
  for (const dump of dumps) {
    const dirAbs = path.join(outDirAbs, dump.dir)
    // A previous window may already exist from an earlier pull; that dump is the
    // same window of the same property, so leave the original in place.
    if (dump.role === 'previous' && existsSync(dirAbs) && !force) {
      written.push({ dir: dump.dir, role: dump.role, skipped: 'exists' })
      continue
    }
    mkdirSync(dirAbs, { recursive: true })
    for (const [name, contents] of Object.entries(dump.files)) {
      writeFileSync(path.join(dirAbs, name), contents, 'utf8')
    }
    written.push({ dir: dump.dir, role: dump.role, files: Object.keys(dump.files) })
  }
  return written
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

export async function run(argv) {
  const args = parseArgs(argv)
  const asJson = Boolean(args.json)
  const log = (msg) => { if (!asJson) console.error(msg) }

  if (args.replay) {
    if (typeof args.replay !== 'string' || Object.keys(args).some((key) => !['replay', 'json'].includes(key))) {
      throw new Error('--replay accepts a capture directory and optional --json only; recorded scopes cannot be overridden.')
    }
    const { pulls, opts, endDate } = await replayCapture(path.resolve(args.replay))
    const summary = {
      ok: true, replay: true, property: opts.property, country: opts.country,
      searchType: opts.searchType, dataState: opts.dataState, dataEndDate: endDate,
      captureDirectory: opts.captureDirectory, ctrUnit: 'fraction', caveats: CAVEATS,
      windows: pulls.map(windowSummary),
    }
    if (asJson) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    else {
      summary.windows.forEach((window) => log(renderWindowSummary(window)))
      CAVEATS.forEach(log)
    }
    return 0
  }

  const opts = {
    property: String(args.property || process.env.GSC_SITE_URL || DEFAULTS.property),
    country: args['no-country'] ? null : String(args.country || DEFAULTS.country).toLowerCase(),
    searchType: String(args.type || DEFAULTS.searchType),
    dataState: String(args['data-state'] || DEFAULTS.dataState),
    baseWindow: DEFAULTS.baseWindow,
    now: new Date().toISOString(),
    today: new Date().toISOString().slice(0, 10),
    includeQueryPages: Boolean(args['include-query-pages']),
    ...(args['include-daily'] ? { includeDaily: true } : {}),
    ...(args['include-previous7'] ? { includePrevious7: true } : {}),
  }
  validateOptions(opts)
  if (args['end-date'] !== undefined && !validDate(args['end-date'])) throw new Error(`Invalid end date: ${args['end-date']}`)
  const pinnedEndDate = args['end-date'] ?? null

  const outDirArg = String(args['out-dir'] || DEFAULTS.outDir)
  const outDirAbs = path.isAbsolute(outDirArg) ? outDirArg : path.resolve(clientRoot, outDirArg)
  assertOutDirIgnored(outDirAbs, { allow: Boolean(args['allow-tracked-out']) })

  if (args['dry-run']) {
    const endDate = pinnedEndDate ?? shiftDate(opts.today, -3)
    const windows = resolveWindows(endDate, opts)
    const plan = {
      ok: true,
      dryRun: true,
      note: pinnedEndDate
        ? 'end date pinned by --end-date'
        : 'end date estimated (today - 3d); a real run asks Search Console for the last date with data',
      property: opts.property,
      country: opts.country,
      searchType: opts.searchType,
      dataState: opts.dataState,
      includeQueryPages: opts.includeQueryPages,
      ...(opts.includeDaily ? { includeDaily: true } : {}),
      ...(opts.includePrevious7 ? { includePrevious7: true } : {}),
      outDir: outDirAbs,
      windows,
    }
    if (asJson) process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`)
    else {
      log(`Dry run — would pull ${opts.property} into ${outDirAbs}`)
      windows.forEach((w) => log(`  ${w.label.padEnd(9)} ${w.startDate} .. ${w.endDate}  (${w.days}d)`))
    }
    return 0
  }

  assertOutDirIgnored(outDirAbs, { allow: false })
  const { key, source } = resolveKey(args['key-file'])
  log(`Key: ${source} (outside the repo)`)
  const token = await getAccessToken(key)
  const capture = createCaptureRun(outDirAbs, opts, pinnedEndDate)
  opts.captureDirectory = capture.directory
  const fetchRows = makeClient({ token, property: opts.property, recordResponse: capture.recordResponse })
  let collected
  try {
    collected = await collectWindows(fetchRows, opts, pinnedEndDate, log)
    capture.finish('completed')
  } catch (error) {
    capture.finish('failed')
    throw error
  }
  const { endDate, pulls } = collected

  const dumps = buildDumps(pulls, opts)
  const written = writeDumps(dumps, outDirAbs, { force: Boolean(args.force) })

  const current = dumps[0].dir
  const previous = dumps[1]?.dir || null
  const summary = {
    ok: true,
    property: opts.property,
    country: opts.country,
    searchType: opts.searchType,
    dataState: opts.dataState,
    dataEndDate: endDate,
    captureDirectory: capture.directory,
    ctrUnit: 'fraction',
    caveats: CAVEATS,
    outDir: outDirAbs,
    dumps: written,
    windows: pulls.map(windowSummary),
    loopCommand: previous
      ? `npm run seo:gsc:loop -- --latest ${current} --prev ${previous}`
      : 'npm run seo:gsc:loop',
  }

  if (asJson) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    return 0
  }

  written.forEach((w) => log(
    w.skipped
      ? `  kept ${w.dir} (${w.role} window already on disk; --force to overwrite)`
      : `  wrote ${w.dir}/ (${w.files.length} files)`,
  ))
  summary.windows.forEach((window) => log(renderWindowSummary(window)))
  CAVEATS.forEach(log)
  log('')
  log('Next: run the loop against exactly these two windows (auto-discovery also works,')
  log('but this pins the ΔImpressions baseline to the previous 28d window):')
  log(`  ${summary.loopCommand}`)
  return 0
}

const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  run(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => { console.error(`seo:gsc:pull failed — ${err.message}`); process.exit(1) })
}
