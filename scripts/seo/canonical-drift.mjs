#!/usr/bin/env node
/**
 * Formy canonical-drift + cannibalization detector
 * -----------------------------------------------
 * Answers one question that nothing else in the repo measures: for every
 * keyword we declare in client/data/seo/keyword-map.json, is the page we
 * declared as its target actually the page Google ranks best?
 *
 * Background (GEN-FRESHNESS, 2026-08-15). The organic board kept producing rows
 * about "decaying commercial pages". Pulling two 28-day GSC windows showed the
 * decay was mostly an illusion — /templates/form-101 was seasonal (positions
 * flat or improving) and /features/digital-signature was specialising, shedding
 * "create a signature" queries to /tools/signature-maker, which absorbed them
 * and converts far better. What was real is structural:
 *
 *   - 80.3% of impressions landed on queries where Formy fields more than one
 *     URL. One query ("חתימה דיגיטלית בנייד") was split across 11 URLs, 464
 *     impressions, zero clicks.
 *   - 151 of the 380 declared keywords with GSC data (39.7%) drifted: the best
 *     ranking Formy URL was not the declared target. The winner was almost
 *     always a /blog guide outranking the commercial page it should feed.
 *
 * Drift is not automatically a bug. Sometimes the map is aspirational on
 * purpose: the stamp-maker cluster sent transactional intent to
 * /tools/stamp-maker for months while /blog/digital-stamp-guide outranked it,
 * until the tool merged into the guide on 2026-11-05. Treat the output as a
 * worklist, not a set of errors, and read the cluster `note` before "fixing"
 * anything.
 *
 * No credentials live in this repo, so the script takes an export rather than
 * calling the API. Give it a query x page report.
 *
 * Usage:
 *   node scripts/seo/canonical-drift.mjs --input report.csv
 *   node scripts/seo/canonical-drift.mjs --input report.tsv --json
 *   node scripts/seo/canonical-drift.mjs --input report.txt --min-impressions 40
 *
 * Accepted input formats (auto-detected):
 *   1. CSV/TSV with a header row containing query, page, impressions, clicks
 *      and position columns (this is what the GSC UI exports).
 *   2. The fixed-width form "<query> | <url>   impr= N clicks= N ctr= N% pos= N".
 *
 * Exit code is always 0 — this is a diagnostic, not a gate.
 */

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const KEYWORD_MAP = path.join(ROOT, 'client/data/seo/keyword-map.json')
const ORIGIN = 'https://formy.co.il'

const argv = process.argv.slice(2)
const flag = (name, fallback = null) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}
const has = name => argv.includes(name)

const inputPath = flag('--input')
const asJson = has('--json')
const minImpressions = Number(flag('--min-impressions', '40'))
const limit = Number(flag('--limit', '25'))

if (!inputPath) {
  console.error('Missing --input <file>. See the header of this file for accepted formats.')
  process.exit(0)
}

/** Strip the origin, drop the query string/hash, and normalise the trailing slash. */
const normalisePath = url => {
  if (!url) return ''
  let value = String(url).trim().replace(ORIGIN, '')
  value = value.split('#')[0].split('?')[0]
  if (value.length > 1) value = value.replace(/\/+$/, '')
  return value || '/'
}

const splitDelimited = (line, delimiter) => {
  // Minimal CSV reader: enough for GSC exports, which quote fields containing
  // the delimiter but never contain escaped quotes inside a quoted field.
  const out = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { field += '"'; i += 1 } else quoted = !quoted
    } else if (char === delimiter && !quoted) {
      out.push(field); field = ''
    } else field += char
  }
  out.push(field)
  return out.map(value => value.trim())
}

const parseRows = raw => {
  const lines = raw.split(/\r?\n/).filter(line => line.trim())
  if (!lines.length) return []

  // Format 2: "<query> | <url>   impr= N clicks= N ctr= N% pos= N"
  const fixedWidth = /^(.*?)\s\|\s(https?:\/\/\S+)\s+impr=\s*(\d+)\s+clicks=\s*(\d+)\s+ctr=\s*[\d.]+%\s+pos=\s*([\d.]+)/
  if (fixedWidth.test(lines[0]) || lines.some(line => fixedWidth.test(line))) {
    return lines.flatMap(line => {
      const m = line.match(fixedWidth)
      if (!m) return []
      return [{ query: m[1].trim(), page: normalisePath(m[2]), impressions: +m[3], clicks: +m[4], position: +m[5] }]
    })
  }

  // Format 1: delimited with a header row.
  const delimiter = lines[0].includes('\t') ? '\t' : ','
  const header = splitDelimited(lines[0], delimiter).map(h => h.toLowerCase())
  const find = (...names) => header.findIndex(h => names.some(n => h.includes(n)))
  const qi = find('query', 'search term', 'שאילתה')
  const pi = find('page', 'landing', 'url', 'address', 'דף')
  const ii = find('impression', 'חשיפ')
  const ci = find('click', 'קליק')
  const posi = find('position', 'מיקום')
  if (qi < 0 || pi < 0) {
    console.error('Could not find query and page columns in the header:', header.join(', '))
    process.exit(0)
  }
  return lines.slice(1).flatMap(line => {
    const cells = splitDelimited(line, delimiter)
    if (cells.length <= Math.max(qi, pi)) return []
    const num = idx => {
      if (idx < 0) return 0
      const value = Number(String(cells[idx] ?? '').replace(/[^\d.-]/g, ''))
      return Number.isFinite(value) ? value : 0
    }
    return [{
      query: cells[qi],
      page: normalisePath(cells[pi]),
      impressions: num(ii),
      clicks: num(ci),
      position: num(posi),
    }]
  }).filter(row => row.query && row.page)
}

const rows = parseRows(fs.readFileSync(inputPath, 'utf8'))
if (!rows.length) {
  console.error('No usable rows parsed from', inputPath)
  process.exit(0)
}

const byQuery = new Map()
for (const row of rows) {
  if (!byQuery.has(row.query)) byQuery.set(row.query, [])
  byQuery.get(row.query).push(row)
}

const totalImpressions = rows.reduce((sum, row) => sum + row.impressions, 0)
const multiUrl = [...byQuery.entries()].filter(([, group]) => group.length > 1)
const multiUrlImpressions = multiUrl.reduce((sum, [, group]) => sum + group.reduce((s, r) => s + r.impressions, 0), 0)

const splitZeroClick = multiUrl
  .map(([query, group]) => ({
    query,
    impressions: group.reduce((s, r) => s + r.impressions, 0),
    clicks: group.reduce((s, r) => s + r.clicks, 0),
    urls: group.slice().sort((a, b) => b.impressions - a.impressions),
  }))
  .filter(entry => entry.impressions >= minImpressions && entry.clicks === 0)
  .sort((a, b) => b.impressions - a.impressions)

const map = JSON.parse(fs.readFileSync(KEYWORD_MAP, 'utf8'))
const drift = []
let measured = 0
let aligned = 0
for (const cluster of map.clusters ?? []) {
  for (const keyword of cluster.keywords ?? []) {
    if (keyword.status && keyword.status !== 'live') continue
    const group = byQuery.get(keyword.keyword)
    if (!group) continue
    measured += 1
    const declared = normalisePath(keyword.target || cluster.primaryTarget)
    const ranked = group.slice().sort((a, b) => a.position - b.position)
    const winner = ranked[0]
    if (normalisePath(winner.page) === declared) { aligned += 1; continue }
    drift.push({
      keyword: keyword.keyword,
      cluster: cluster.id,
      declared,
      declaredRow: group.find(row => normalisePath(row.page) === declared) ?? null,
      winner,
      impressions: group.reduce((s, r) => s + r.impressions, 0),
      clicks: group.reduce((s, r) => s + r.clicks, 0),
      urlCount: group.length,
    })
  }
}
drift.sort((a, b) => b.impressions - a.impressions)

const summary = {
  input: inputPath,
  rows: rows.length,
  queries: byQuery.size,
  totalImpressions,
  multiUrlQueries: multiUrl.length,
  multiUrlImpressionShare: totalImpressions ? +(multiUrlImpressions / totalImpressions * 100).toFixed(1) : 0,
  splitZeroClickQueries: splitZeroClick.length,
  declaredKeywordsMeasured: measured,
  canonicalAligned: aligned,
  canonicalDrifted: drift.length,
  driftRate: measured ? +(drift.length / measured * 100).toFixed(1) : 0,
  neverRanking: drift.filter(d => !d.declaredRow).length,
}

if (asJson) {
  console.log(JSON.stringify({ summary, drift, splitZeroClick }, null, 2))
  process.exit(0)
}

const pad = (value, width) => String(value).padEnd(width)
console.log('Formy canonical drift + cannibalization')
console.log('='.repeat(72))
console.log(`input                        ${summary.input}`)
console.log(`rows / queries               ${summary.rows} / ${summary.queries}`)
console.log(`queries served by >1 URL     ${summary.multiUrlQueries} (${summary.multiUrlImpressionShare}% of impressions)`)
console.log(`split queries, zero clicks   ${summary.splitZeroClickQueries} (>= ${minImpressions} impressions)`)
console.log(`declared keywords measured   ${summary.declaredKeywordsMeasured}`)
console.log(`canonical target wins        ${summary.canonicalAligned}`)
console.log(`canonical target drifted     ${summary.canonicalDrifted} (${summary.driftRate}%)`)
console.log(`  ...of which never rank     ${summary.neverRanking}`)

console.log(`\nWorst canonical drift (top ${limit} by impressions)`)
console.log('-'.repeat(72))
for (const entry of drift.slice(0, limit)) {
  const declared = entry.declaredRow
    ? `position ${entry.declaredRow.position} (${entry.declaredRow.impressions} impressions)`
    : 'NOT RANKING AT ALL'
  console.log(`\n${entry.keyword}  [${entry.impressions} impressions, ${entry.clicks} clicks, ${entry.urlCount} URLs]`)
  console.log(`  cluster   ${entry.cluster}`)
  console.log(`  declared  ${pad(entry.declared, 46)} ${declared}`)
  console.log(`  actual    ${pad(entry.winner.page, 46)} position ${entry.winner.position} (${entry.winner.impressions} impressions)`)
}

console.log(`\nMost diluted queries (split across URLs, zero clicks, top ${limit})`)
console.log('-'.repeat(72))
for (const entry of splitZeroClick.slice(0, limit)) {
  console.log(`\n${entry.query}  [${entry.impressions} impressions, ${entry.urls.length} URLs]`)
  for (const row of entry.urls) {
    console.log(`  ${String(row.impressions).padStart(6)}  position ${pad(row.position, 7)} ${row.page}`)
  }
}
