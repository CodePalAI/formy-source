#!/usr/bin/env node
/**
 * Weekly "striking-distance" opportunity loop — the operational, one-command
 * wrapper around the GSC triage engine (scripts/seo-gsc-opportunities.mjs).
 *
 * Why this exists
 * ---------------
 * The triage engine is powerful but requires hand-typing four long CSV paths
 * every week and assumes a file-naming convention that does not match the
 * folders we actually save GSC exports into. That friction means the loop does
 * not get run. This wrapper removes the friction so the loop can actually be
 * run every week:
 *
 *   1. Auto-discovers the latest (and previous) GSC dump folder under
 *      `data/seo/gsc/` and the Queries/Pages CSVs inside them — it tolerates
 *      both the raw GSC export names (`Queries.csv`, `Pages.csv`) and the
 *      documented `*-queries.csv` / `*-pages.csv` names.
 *   2. Emits a focused **striking-distance** report: the highest-ROI zone where
 *      small ranking/CTR gains unlock real clicks — Hebrew queries already in
 *      the [pos-min, pos-max] band (default 8-25) with >= min-impressions
 *      (default 20) and a CTR below max-ctr (default 1%).
 *   3. Routes every flagged query to a concrete content / CTR action, reusing
 *      the engine's intent → canonical-page mapping so each row already points
 *      at the page that should be edited.
 *   4. Also surfaces page-level CTR under-performers (rank already earned, CTR
 *      well below what the position should earn) — the other half of the
 *      "route to content/CTR tasks" ask.
 *
 * It writes a Markdown report into the dump folder (`striking-distance.md`) and
 * prints a short summary to stdout. It NEVER fails the build — it is a research
 * aid, not a gate. Confirmed actions are still promoted by a human into
 * `docs/seo/decision-log/<yyyy-mm-dd>.md` before any code change.
 *
 * Usage
 *   cd client
 *   npm run seo:gsc:loop                         # auto-discover latest dump, write report
 *   node scripts/seo-opportunity-loop.mjs --json # machine-readable JSON to stdout
 *   node scripts/seo-opportunity-loop.mjs --gsc-dir data/seo/gsc --pos-max 25 --max-ctr 0.01
 *   node scripts/seo-opportunity-loop.mjs --latest 2026-06-01-28d --prev 2026-05-31
 *   node scripts/seo-opportunity-loop.mjs --out ../docs/seo/decision-log/2026-06-17.striking.md
 */

import { readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  loadGscCsv,
  isHebrew,
  expectedCtr,
  inferIntent,
} from './seo-gsc-opportunities.mjs'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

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

function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

// ---------------------------------------------------------------------------
// GSC dump discovery
// ---------------------------------------------------------------------------

const QUERIES_NAME = /(^queries\.csv$|-queries\.csv$|queries.*\.csv$)/i
const PAGES_NAME = /(^pages\.csv$|-pages\.csv$|pages.*\.csv$)/i
const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/

const isDir = (p) => { try { return statSync(p).isDirectory() } catch { return false } }

function findCsv(dirAbs, matcher) {
  if (!isDir(dirAbs)) return null
  const hit = readdirSync(dirAbs)
    .filter((f) => f.toLowerCase().endsWith('.csv') && matcher.test(f))
    // Prefer the shortest, most "canonical" name (Queries.csv over 28d-queries-prev.csv).
    .sort((a, b) => a.length - b.length)[0]
  return hit ? path.join(dirAbs, hit) : null
}

/**
 * Returns dump folders under gscDir that contain a Queries CSV, newest first.
 * Sort is by date prefix then by full name so `2026-06-01-28d` ranks above
 * `2026-06-01` (wider window first) and both above older dates.
 */
function discoverDumps(gscDirAbs) {
  if (!isDir(gscDirAbs)) return []
  return readdirSync(gscDirAbs)
    .map((name) => ({ name, abs: path.join(gscDirAbs, name) }))
    .filter((d) => isDir(d.abs) && findCsv(d.abs, QUERIES_NAME))
    .sort((a, b) => b.name.localeCompare(a.name))
}

function datePrefix(name) {
  const m = DATE_PREFIX.exec(name)
  return m ? m[1] : name
}

// ---------------------------------------------------------------------------
// striking-distance scoring
// ---------------------------------------------------------------------------

/** Position-based content/CTR action for a striking-distance query. */
function queryAction(position) {
  if (position <= 12) return 'ctr:title-meta-rewrite'
  if (position <= 18) return 'ctr-or-content:title-meta-or-internal-link-boost'
  return 'content:h1-body-faq-or-depth'
}

function buildStrikingQueries(rows, prevByTerm, opts) {
  return rows
    .filter((r) => isHebrew(r.term))
    .filter((r) => r.impressions >= opts.minImpr)
    .filter((r) => r.position >= opts.posMin && r.position <= opts.posMax)
    .filter((r) => r.ctr < opts.maxCtr)
    .map((r) => {
      const intent = inferIntent(r.term) || null
      const prev = prevByTerm.get(r.term) || null
      return {
        term: r.term,
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: r.ctr,
        position: r.position,
        deltaImpressions: prev ? r.impressions - prev.impressions : null,
        action: queryAction(r.position),
        intent: intent?.intent || null,
        canonical: intent?.canonical || null,
      }
    })
    // Most impressions wasted at the best position first.
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position)
    .slice(0, opts.top)
}

function buildPageUnderperformers(rows, prevByTerm, opts) {
  return rows
    .filter((r) => r.impressions >= opts.minImpr)
    .filter((r) => r.position >= opts.posMin && r.position <= opts.posMax)
    .map((r) => {
      const ectr = expectedCtr(r.position)
      const gap = ectr - r.ctr
      const gapRel = ectr > 0 ? gap / ectr : 0
      const prev = prevByTerm.get(r.term) || null
      return {
        page: pagePath(r.term),
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: r.ctr,
        expectedCtr: ectr,
        gapRel,
        position: r.position,
        deltaImpressions: prev ? r.impressions - prev.impressions : null,
        action: r.position <= 20 ? 'ctr:title-meta-rewrite' : 'content:h1-body-faq-or-depth',
      }
    })
    .filter((r) => r.gapRel >= opts.minGapRel)
    .sort((a, b) => b.impressions * b.gapRel - a.impressions * a.gapRel)
    .slice(0, opts.top)
}

function pagePath(termOrUrl) {
  const s = String(termOrUrl || '').trim()
  if (!s) return ''
  try { return new URL(s).pathname.replace(/\/+$/, '') || '/' } catch {
    return s.startsWith('/') ? (s.replace(/\/+$/, '') || '/') : `/${s.replace(/\/+$/, '')}`
  }
}

// ---------------------------------------------------------------------------
// render
// ---------------------------------------------------------------------------

const fmtInt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—')
const fmtSigned = (n) => (Number.isFinite(n) ? (n >= 0 ? `+${fmtInt(n)}` : fmtInt(n)) : '—')
const fmtFloat = (n) => (Number.isFinite(n) ? n.toFixed(1) : '—')
const fmtPct = (n) => (Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : '—')
const escapeCell = (v) => String(v || '').replace(/\|/g, '\\|').replace(/\n/g, ' ')

function renderReport({ queries, pages, meta }) {
  const today = new Date().toISOString().slice(0, 10)
  const lines = []
  lines.push(`# GSC Striking-Distance Loop — ${today}`)
  lines.push('')
  lines.push('Generated by `client/scripts/seo-opportunity-loop.mjs` (`npm run seo:gsc:loop`).')
  lines.push('Striking distance = the highest-ROI zone: pages already ranking on the edge of page 1-2')
  lines.push('where a small ranking or CTR gain unlocks real clicks. Promote confirmed actions into')
  lines.push('`docs/seo/decision-log/<yyyy-mm-dd>.md` before any code change.')
  lines.push('')
  lines.push('**Inputs**')
  lines.push('')
  lines.push(`- Latest dump: \`${meta.latest}\``)
  lines.push(`- Previous dump (Δ baseline): ${meta.prev ? `\`${meta.prev}\`` : '_none — Δ unavailable_'}`)
  lines.push(`- Filters: Hebrew queries, impressions ≥ ${meta.minImpr}, position ∈ [${meta.posMin}, ${meta.posMax}], CTR < ${(meta.maxCtr * 100).toFixed(2)}%`)
  lines.push('')

  lines.push('## Query striking-distance (route to content / CTR tasks)')
  lines.push('')
  if (queries.length) {
    lines.push('| # | Query | Impr. | ΔImpr. | Clicks | CTR | Pos. | Action | Canonical page |')
    lines.push('|---|---|---:|---:|---:|---:|---:|---|---|')
    queries.forEach((r, i) => {
      lines.push([
        '', String(i + 1), escapeCell(r.term), fmtInt(r.impressions),
        r.deltaImpressions === null ? '—' : fmtSigned(r.deltaImpressions),
        fmtInt(r.clicks), fmtPct(r.ctr), fmtFloat(r.position), r.action,
        r.canonical ? escapeCell(r.canonical) : '_unmapped — decide owner_', '',
      ].join(' | '))
    })
  } else {
    lines.push('_No queries met the striking-distance filters this week._')
  }
  lines.push('')

  lines.push('## Page CTR under-performers (rank earned, CTR below expected)')
  lines.push('')
  if (pages.length) {
    lines.push('| # | Page | Impr. | ΔImpr. | Clicks | CTR | Exp. CTR | Pos. | Action |')
    lines.push('|---|---|---:|---:|---:|---:|---:|---:|---|')
    pages.forEach((r, i) => {
      lines.push([
        '', String(i + 1), escapeCell(r.page), fmtInt(r.impressions),
        r.deltaImpressions === null ? '—' : fmtSigned(r.deltaImpressions),
        fmtInt(r.clicks), fmtPct(r.ctr), fmtPct(r.expectedCtr), fmtFloat(r.position), r.action, '',
      ].join(' | '))
    })
  } else {
    lines.push('_No pages met the under-performer filters this week._')
  }
  lines.push('')

  lines.push('## Action key')
  lines.push('')
  lines.push('- `ctr:title-meta-rewrite` — already near page 1; rewrite `seo_title` / `seo_description` (front-load the Hebrew intent modifier + year). Cheapest win.')
  lines.push('- `ctr-or-content:title-meta-or-internal-link-boost` — top of page 2; try a title/meta rewrite and add inbound contextual links from hubs.')
  lines.push('- `content:h1-body-faq-or-depth` — page 2-3; tighten H1, expand body depth, add a visible on-page FAQ (then FAQ JSON-LD).')
  lines.push('- Unmapped queries have no canonical owner yet — assign one in the decision log (existing page vs net-new), avoiding cannibalization.')
  lines.push('')
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function run(argv) {
  const args = parseArgs(argv)
  const asJson = Boolean(args.json)

  const gscDir = path.isAbsolute(String(args['gsc-dir'] || ''))
    ? String(args['gsc-dir'])
    : path.resolve(clientRoot, String(args['gsc-dir'] || 'data/seo/gsc'))

  const opts = {
    minImpr: num(args['min-impressions'], 20),
    posMin: num(args['pos-min'], 8),
    posMax: num(args['pos-max'], 25),
    maxCtr: num(args['max-ctr'], 0.01),
    minGapRel: num(args['min-gap-rel'], 0.4),
    top: num(args.top, 40),
  }

  const dumps = discoverDumps(gscDir)
  if (!dumps.length) {
    const msg = `No GSC dumps with a Queries CSV found under ${gscDir}. ` +
      'See docs/seo-gsc-opportunity-loop.md → "Export GSC data".'
    if (asJson) process.stdout.write(JSON.stringify({ ok: false, reason: 'no-dumps', gscDir }, null, 2) + '\n')
    else console.error(msg)
    return 0
  }

  const latest = args.latest
    ? dumps.find((d) => d.name === String(args.latest)) || dumps[0]
    : dumps[0]

  // Previous = the newest dump whose date prefix differs from latest (a real
  // week-over-week baseline), unless explicitly provided.
  const prev = args.prev
    ? dumps.find((d) => d.name === String(args.prev)) || null
    : dumps.find((d) => datePrefix(d.name) !== datePrefix(latest.name)) || null

  const latestQueries = loadGscCsv(findCsv(latest.abs, QUERIES_NAME))
  const latestPagesCsv = findCsv(latest.abs, PAGES_NAME)
  const latestPages = latestPagesCsv ? loadGscCsv(latestPagesCsv) : []

  const prevQueries = prev ? loadGscCsv(findCsv(prev.abs, QUERIES_NAME)) : []
  const prevPagesCsv = prev ? findCsv(prev.abs, PAGES_NAME) : null
  const prevPages = prevPagesCsv ? loadGscCsv(prevPagesCsv) : []

  const prevQueryByTerm = new Map(prevQueries.map((r) => [r.term, r]))
  const prevPageByTerm = new Map(prevPages.map((r) => [r.term, r]))

  const queries = buildStrikingQueries(latestQueries, prevQueryByTerm, opts)
  const pages = buildPageUnderperformers(latestPages, prevPageByTerm, opts)

  const meta = {
    latest: latest.name,
    prev: prev?.name || null,
    minImpr: opts.minImpr,
    posMin: opts.posMin,
    posMax: opts.posMax,
    maxCtr: opts.maxCtr,
  }

  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, meta, queries, pages }, null, 2) + '\n')
    return 0
  }

  const report = renderReport({ queries, pages, meta })

  const outPath = args.out
    ? (path.isAbsolute(String(args.out)) ? String(args.out) : path.resolve(process.cwd(), String(args.out)))
    : path.join(latest.abs, 'striking-distance.md')
  writeFileSync(outPath, report, 'utf8')

  console.error(`Wrote ${outPath}`)
  console.error(
    `Striking-distance: ${queries.length} queries, ${pages.length} page CTR under-performers ` +
    `(latest=${latest.name}${prev ? `, prev=${prev.name}` : ''}).`,
  )
  // Echo the top few to the terminal so the loop is glanceable without opening the file.
  queries.slice(0, 10).forEach((r, i) => {
    console.error(
      `  ${i + 1}. ${r.term} — impr ${r.impressions}, pos ${r.position.toFixed(1)}, ` +
      `CTR ${(r.ctr * 100).toFixed(2)}% → ${r.action}${r.canonical ? ` (${r.canonical})` : ''}`,
    )
  })
  return 0
}

const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)))
}

export { run, buildStrikingQueries, buildPageUnderperformers, discoverDumps, findCsv }
