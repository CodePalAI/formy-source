#!/usr/bin/env node
/**
 * Ad-hoc, read-only Search Console queries for growth-board agents.
 *
 * Zero dependencies (Node >= 20). Scope is `webmasters.readonly`: nothing here
 * can change Search Console. Use it to re-measure a ticket's pages and queries
 * before and after a change instead of trusting numbers written into the ticket.
 *
 *   node scripts/seo/gsc-query.mjs --last 21 --dims page --compare-prev
 *   node scripts/seo/gsc-query.mjs --last 28 --dims query,page --query-regex 'חתימה דיגיטלית' --limit 40
 *   node scripts/seo/gsc-query.mjs --start 2026-09-16 --end 2026-10-06 --dims date --page-contains /pricing
 *   node scripts/seo/gsc-query.mjs --inspect https://formy.co.il/features/digital-signature
 *
 * Options
 *   --last N            N-day window ending on the last date GSC has final data for
 *   --start/--end       explicit inclusive window (YYYY-MM-DD); --start alone ends on the last final date
 *   --compare-prev      add the equal-length window that ends the day before --start
 *   --dims a,b          query | page | date | device | country | searchAppearance (default: query)
 *   --query-regex RE    keep rows whose query matches RE (RE2 syntax, applied by Google)
 *   --page-contains S   keep rows whose page URL contains S
 *   --country CODE      three-letter country (e.g. isr); default: all countries
 *   --device D          DESKTOP | MOBILE | TABLET
 *   --type T            web (default) | image | video | news | discover | googleNews
 *   --state final|all   final (default) or include the fresh, still-changing days
 *   --limit N           rows to print (default 50; all rows are still fetched)
 *   --sort clicks|impressions|position (default impressions)
 *   --json              print JSON instead of a table
 *   --inspect URL       URL Inspection for one URL (classify on verdict, lastCrawlTime,
 *                       googleCanonical; coverageState is a display label, not stable)
 *
 * Caveats that have produced wrong conclusions before: only compare equal-length,
 * non-overlapping windows; dimension sums never equal property totals (anonymised
 * queries are withheld); the newest 2-3 days are incomplete; Israeli holidays move
 * B2B demand, so compare business days or say you did not.
 *
 * Credentials (first match wins, never inside a repository):
 *   $GSC_SA_KEY_JSON, $GSC_SA_KEY_FILE, ~/.config/formy/gsc-sa.json
 */
import { createSign } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const PROPERTY = process.env.GSC_PROPERTY || 'sc-domain:formy.co.il'
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'
const DAY_MS = 86_400_000

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else { out[key] = next; i++ }
  }
  return out
}

const shift = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const span = (start, end) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1

function insideGitCheckout(file) {
  const dir = path.dirname(realpathSync(file))
  return spawnSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' }).stdout.trim() === 'true'
}

function loadKey() {
  if (process.env.GSC_SA_KEY_JSON) return JSON.parse(process.env.GSC_SA_KEY_JSON)
  const file = process.env.GSC_SA_KEY_FILE || path.join(homedir(), '.config', 'formy', 'gsc-sa.json')
  if (!existsSync(file)) throw new Error(`No service-account key. Expected ${file} (or $GSC_SA_KEY_JSON / $GSC_SA_KEY_FILE).`)
  if (insideGitCheckout(file)) throw new Error(`Refusing a key inside a git checkout: ${file}`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

async function accessToken(key) {
  const now = Math.floor(Date.now() / 1000)
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: key.client_email, scope: SCOPE, aud: key.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key).toString('base64url')
  const res = await fetch(key.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  })
  if (!res.ok) throw new Error(`token exchange failed: ${res.status} ${(await res.text()).slice(0, 200)}`)
  return (await res.json()).access_token
}

async function post(url, token, body, attempt = 0) {
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return res.json()
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000))
    return post(url, token, body, attempt + 1)
  }
  throw new Error(`Search Console ${res.status}: ${(await res.text()).slice(0, 300)}`)
}

function filters(opts) {
  const list = []
  if (opts['query-regex']) list.push({ dimension: 'query', operator: 'includingRegex', expression: String(opts['query-regex']) })
  if (opts['page-contains']) list.push({ dimension: 'page', operator: 'contains', expression: String(opts['page-contains']) })
  if (opts.country) list.push({ dimension: 'country', operator: 'equals', expression: String(opts.country).toLowerCase() })
  if (opts.device) list.push({ dimension: 'device', operator: 'equals', expression: String(opts.device).toUpperCase() })
  return list.length ? [{ filters: list }] : undefined
}

async function query(token, opts, window, dims) {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(PROPERTY)}/searchAnalytics/query`
  const rows = []
  for (let startRow = 0; ; startRow += 25000) {
    const data = await post(url, token, {
      startDate: window.start, endDate: window.end, dimensions: dims, rowLimit: 25000, startRow,
      type: opts.type || 'web', dataState: opts.state === 'all' ? 'all' : 'final', dimensionFilterGroups: filters(opts),
    })
    const page = data.rows || []
    rows.push(...page)
    if (page.length < 25000 || rows.length >= 200000) break
  }
  return rows
}

async function lastFinalDate(token, opts) {
  const today = new Date().toISOString().slice(0, 10)
  // Ask about the whole property: a thin --country/--device slice would end the
  // window on that slice's last day with data, not the property's.
  const rows = await query(token, { type: opts.type }, { start: shift(today, -20), end: today }, ['date'])
  const dates = rows.map((r) => r.keys[0]).sort()
  if (!dates.length) throw new Error('No dated rows in the last 21 days.')
  return dates[dates.length - 1]
}

const pct = (value) => `${(value * 100).toFixed(2)}%`

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help || opts.h) { console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]); return }
  const token = await accessToken(loadKey())

  if (opts.inspect) {
    const data = await post('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', token, { inspectionUrl: String(opts.inspect), siteUrl: PROPERTY, languageCode: 'en' })
    const result = data.inspectionResult || {}
    const index = result.indexStatusResult || {}
    console.log(JSON.stringify({
      url: opts.inspect, verdict: index.verdict, coverageState_label: index.coverageState, lastCrawlTime: index.lastCrawlTime,
      googleCanonical: index.googleCanonical, userCanonical: index.userCanonical, robotsTxtState: index.robotsTxtState,
      indexingState: index.indexingState, pageFetchState: index.pageFetchState, crawledAs: index.crawledAs,
      richResults: result.richResultsResult?.detectedItems?.map((item) => item.richResultType) || [],
    }, null, 2))
    return
  }

  let window
  if (opts.start) {
    const end = opts.end ? String(opts.end) : await lastFinalDate(token, opts)
    window = { start: String(opts.start), end }
  } else {
    const days = Number(opts.last || 28)
    const end = opts.end ? String(opts.end) : await lastFinalDate(token, opts)
    window = { start: shift(end, -(days - 1)), end }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(window.start) || !/^\d{4}-\d{2}-\d{2}$/.test(window.end) || window.start > window.end) {
    throw new Error(`Invalid window ${window.start}..${window.end} (use YYYY-MM-DD, start <= end).`)
  }
  const length = span(window.start, window.end)
  const prev = opts['compare-prev'] ? { start: shift(window.start, -length), end: shift(window.start, -1) } : null
  const dims = String(opts.dims || 'query').split(',').map((d) => d.trim()).filter(Boolean)

  const current = await query(token, opts, window, dims)
  const previous = prev ? await query(token, opts, prev, dims) : []
  const prevByKey = new Map(previous.map((r) => [r.keys.join(' | '), r]))
  const sortKey = opts.sort || 'impressions'
  const rows = current.map((r) => {
    const key = r.keys.join(' | ')
    const p = prevByKey.get(key)
    return { key, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, prev: p ? { clicks: p.clicks, impressions: p.impressions, position: p.position } : null }
  }).sort((a, b) => (sortKey === 'position' ? a.position - b.position : b[sortKey] - a[sortKey]))
  const totals = (list) => ({ rows: list.length, clicks: list.reduce((s, r) => s + r.clicks, 0), impressions: list.reduce((s, r) => s + r.impressions, 0) })
  const summary = {
    property: PROPERTY, dims, type: opts.type || 'web', dataState: opts.state === 'all' ? 'all' : 'final',
    window, previousWindow: prev, filters: filters(opts)?.[0]?.filters || [], totals: totals(current), previousTotals: prev ? totals(previous) : null,
    note: 'Dimension sums are not property totals; anonymised queries are withheld.',
  }

  if (opts.json) { console.log(JSON.stringify({ summary, rows }, null, 2)); return }
  console.log(JSON.stringify(summary))
  const limit = Number(opts.limit || 50)
  console.log(['clicks', 'impr', 'ctr', 'pos', ...(prev ? ['prev_clicks', 'prev_impr', 'prev_pos'] : []), dims.join(' | ')].join('\t'))
  for (const r of rows.slice(0, limit)) {
    const cols = [r.clicks, r.impressions, pct(r.ctr), r.position.toFixed(1)]
    if (prev) cols.push(r.prev?.clicks ?? 0, r.prev?.impressions ?? 0, r.prev ? r.prev.position.toFixed(1) : '-')
    console.log([...cols, r.key].join('\t'))
  }
}

main().catch((error) => { console.error(error.message); process.exit(1) })
