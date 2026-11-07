#!/usr/bin/env node
/**
 * Quarterly content-freshness / decay audit — the standing cadence that keeps
 * high-impression Hebrew posts from slowly slipping down the SERP.
 *
 * Why this exists
 * ---------------
 * The weekly GSC loop (`seo-opportunity-loop.mjs`) only looks at the
 * *striking-distance* band — pages already on the edge of page 1 (pos 8-25)
 * where a small nudge unlocks clicks. It deliberately ignores the other,
 * slower failure mode: a well-indexed, high-impression post that was written
 * once, never refreshed, and is quietly decaying down into the pos 26-60 zone.
 * Time-sensitive facts may need another source check. Age and search position
 * help prioritise that work; neither proves inaccuracy, lost rankings, or that
 * changing a date will help a reader.
 *
 * This audit closes that gap. It is the *detection + prioritisation* layer that
 * the seasonal calendar (`docs/seo/seasonal-seo-calendar.md`, the *when*) and
 * the decision-log (the *what we committed*) assume but never had a tool for:
 *
 *   1. Reads every Hebrew blog post and computes its age from the
 *      author-declared `updatedAt` (falling back to `publishedAt`) — the exact
 *      date `client/sitemap.js` turns into each post's `lastmod`.
 *   2. Classifies each post into a freshness tier against a quarterly cadence
 *      (fresh / due / stale / critical) so "what should I refresh this quarter"
 *      has a deterministic answer.
 *   3. When a GSC Pages export is present (auto-discovered under
 *      `data/seo/gsc/`), joins impressions + position per `/blog/<slug>` and
 *      ranks the backlog by *wasted authority*: high-impression, decaying
 *      (pos 26-60), and stale floats to the top — while pages that already win
 *      (pos < 12) are de-prioritised so we never churn a winner.
 *   4. Emits a prioritised Markdown "refresh backlog" (and `--json`) routed to
 *      manual factchecking, correction of verified issues, and review of the
 *      complete publishable revision, including metadata and image alt text.
 *
 * It NEVER fails the build — it is a research aid, not a gate. Confirmed
 * refreshes are promoted by a human into `docs/seo/decision-log/<date>.md`
 * before any edit, exactly like the weekly loop. A no-op date bump is NOT a
 * freshness signal: only a real content edit should move `updatedAt`.
 *
 * Usage
 *   cd client
 *   npm run seo:freshness                         # blog age backlog (no GSC needed)
 *   npm run seo:freshness -- --json               # machine-readable JSON to stdout
 *   npm run seo:freshness -- --gsc-dir data/seo/gsc   # join the latest Pages dump
 *   node scripts/seo-content-freshness.mjs --quarter-days 90 --stale-days 180
 *   node scripts/seo-content-freshness.mjs --out ../docs/seo/decision-log/2026-06-28.freshness.md
 */

import { readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { blogPosts } from '../data/seo/blog-posts.js'
import { loadGscCsv, expectedCtr } from './seo-gsc-opportunities.mjs'
import { SEO_GOV_FORM_ANCHOR_YEAR, currentSeoYear } from '../lib/seo/serp-appearance.js'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// ---------------------------------------------------------------------------
// defaults — the quarterly cadence
// ---------------------------------------------------------------------------

export const DEFAULTS = {
  quarterDays: 90, // every post should be reviewed once a quarter
  staleDays: 180, // review-priority thresholds, not findings of inaccuracy
  criticalDays: 365,
  decayMin: 26, // below striking distance (8-25, owned by the weekly loop)…
  decayMax: 60, // …and above "too cold to matter" — the decay danger zone
  winnerPos: 12, // never churn a post already winning page 1
  minImpressions: 30, // GSC noise floor (the named decayers are 300-1,900)
  top: 60,
}

// ---------------------------------------------------------------------------
// pure helpers (exported for the unit test)
// ---------------------------------------------------------------------------

/** Whole days between two ISO-ish dates (b - a), or null if unparseable. */
export function daysBetween(aIso, bIso) {
  const a = new Date(aIso)
  const b = new Date(bIso)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return Math.floor((b.getTime() - a.getTime()) / 86_400_000)
}

/** Age in days of a post's freshness date (updatedAt || publishedAt). */
export function postAgeDays(post, nowIso) {
  const stamp = post?.updatedAt || post?.publishedAt || null
  if (!stamp) return null
  const age = daysBetween(stamp, nowIso)
  return age === null ? null : Math.max(0, age)
}

/**
 * Freshness tier from age against the quarterly cadence.
 *   fresh    — refreshed this quarter (≤ quarterDays)
 *   due      — one cadence cycle overdue, review it (≤ staleDays)
 *   stale    — two+ cycles overdue for review (≤ criticalDays)
 *   critical — a year+ untouched; prioritise review, do not presume error
 *   unknown  — no parseable date
 */
export function freshnessTier(ageDays, opts = DEFAULTS) {
  if (ageDays === null || ageDays === undefined) return 'unknown'
  if (ageDays <= opts.quarterDays) return 'fresh'
  if (ageDays <= opts.staleDays) return 'due'
  if (ageDays <= opts.criticalDays) return 'stale'
  return 'critical'
}

/** True when a position sits in the decay danger zone (below striking distance). */
export function isDecaying(position, opts = DEFAULTS) {
  return Number.isFinite(position) && position >= opts.decayMin && position <= opts.decayMax
}

/**
 * Staleness multiplier: 0.25 (brand new) → 1 (one quarter) → capped at 4 (a
 * year+). The floor keeps even fresh posts comparable; the cap stops a single
 * ancient orphan from dominating the ranking.
 */
export function stalenessFactor(ageDays, opts = DEFAULTS) {
  if (ageDays === null || ageDays === undefined) return 1
  const ratio = ageDays / opts.quarterDays
  return Math.min(4, Math.max(0.25, ratio))
}

/**
 * Position multiplier encoding "where is a refresh worth it":
 *   winner (< 12)        → 0.5  (already winning — do not churn)
 *   striking (12-25)     → 1.0  (the weekly loop owns this band)
 *   decaying (26-60)     → 1.6  (the target: high-impression slow slide)
 *   cold (> 60) / unknown→ 0.9 / 1.0
 */
export function positionFactor(position, opts = DEFAULTS) {
  if (!Number.isFinite(position)) return 1
  if (position < opts.winnerPos) return 0.5
  if (position < opts.decayMin) return 1.0
  if (position <= opts.decayMax) return 1.6
  return 0.9
}

/**
 * Priority score = wasted authority. Impressions weighted by how stale the post
 * is and how much a refresh could move it. With no GSC signal, impressions
 * default to 1 so the backlog still orders by staleness alone.
 */
export function priorityScore({ impressions, ageDays, position } = {}, opts = DEFAULTS) {
  const impr = Number.isFinite(impressions) && impressions > 0 ? impressions : 1
  return Math.round(impr * stalenessFactor(ageDays, opts) * positionFactor(position, opts))
}

/** The concrete refresh action for a backlog row. */
export function refreshAction({ tier, decaying }) {
  if (tier === 'fresh' || tier === 'unknown') return 'monitor'
  if (decaying) return 'factcheck+review'
  if (tier === 'stale' || tier === 'critical') return 'review-factual-accuracy'
  return 'review-this-quarter' // due
}

/**
 * Flags annual review work without changing published content. Tax rules,
 * historical periods and official editions cannot be advanced by the clock.
 */
export function govFormYearStatus(anchorYear = SEO_GOV_FORM_ANCHOR_YEAR, currentYear = currentSeoYear()) {
  const delta = currentYear - anchorYear
  if (delta <= 0) {
    return {
      anchorYear,
      currentYear,
      delta,
      status: 'current',
      note: `Gov-form review baseline is ${anchorYear}; no calendar-triggered review is due. This does not verify individual form editions or tax rules.`,
    }
  }
  const years = delta === 1 ? 'year' : 'years'
  return {
    anchorYear,
    currentYear,
    delta,
    status: 'review-due',
    note:
      `The tax year rolled to ${currentYear} (${delta} ${years} past the ${anchorYear} anchor). ` +
      'Published years remain unchanged until review. Verify credit-point values, income-tax brackets, ' +
      'ביטוח לאומי caps and official form editions against gov.il / btl.gov.il. Update affected copy, ' +
      'headings and structured data together; retain historical/reporting years where appropriate. ' +
      `Only after that review, advance SEO_GOV_FORM_ANCHOR_YEAR to ${currentYear}.`,
  }
}

/** Extract the `/blog/<slug>` slug from a GSC page URL or path; else null. */
export function blogSlugFromUrl(urlOrPath) {
  const s = String(urlOrPath || '').trim()
  if (!s) return null
  let pathname = s
  try {
    pathname = new URL(s).pathname
  } catch {
    pathname = s.startsWith('/') ? s : `/${s}`
  }
  const m = /\/blog\/([^/?#]+)\/?$/.exec(pathname)
  return m ? decodeURIComponent(m[1]) : null
}

/** Normalise any GSC term/URL to a clean pathname for the "decaying pages" view. */
export function toPathname(urlOrPath) {
  const s = String(urlOrPath || '').trim()
  if (!s) return ''
  try {
    return new URL(s).pathname.replace(/\/+$/, '') || '/'
  } catch {
    return s.startsWith('/') ? s.replace(/\/+$/, '') || '/' : `/${s.replace(/\/+$/, '')}`
  }
}

/**
 * Build the blog freshness backlog. `pageStatsBySlug` is an optional
 * Map<slug, { impressions, clicks, ctr, position }> from a GSC Pages export.
 * Returns rows sorted by priority score (most wasted authority first).
 */
export function buildBlogBacklog(posts, pageStatsBySlug, opts = DEFAULTS, nowIso = new Date().toISOString()) {
  const stats = pageStatsBySlug || new Map()
  return posts
    .map((post) => {
      const ageDays = postAgeDays(post, nowIso)
      const tier = freshnessTier(ageDays, opts)
      const gsc = stats.get(post.slug) || null
      const position = gsc && Number.isFinite(gsc.position) ? gsc.position : null
      const impressions = gsc && Number.isFinite(gsc.impressions) ? gsc.impressions : null
      const decaying = isDecaying(position, opts)
      return {
        slug: post.slug,
        url: `/blog/${post.slug}`,
        title: post.title || post.slug,
        category: post.category || null,
        updatedAt: post.updatedAt || post.publishedAt || null,
        ageDays,
        tier,
        impressions,
        clicks: gsc && Number.isFinite(gsc.clicks) ? gsc.clicks : null,
        ctr: gsc && Number.isFinite(gsc.ctr) ? gsc.ctr : null,
        position,
        expectedCtr: position !== null ? expectedCtr(position) : null,
        decaying,
        score: priorityScore({ impressions, ageDays, position }, opts),
        action: refreshAction({ tier, decaying }),
      }
    })
    .sort((a, b) => b.score - a.score || (b.ageDays ?? -1) - (a.ageDays ?? -1))
}

/**
 * Split the backlog into the report's priority groups.
 *   p0 — decaying & not-fresh & enough impressions: act this quarter
 *   p1 — stale/critical by age (verify & refresh), not already in p0
 *   p2 — due this quarter (one cycle overdue), not already surfaced
 *   fresh / unknown — counts only
 */
export function groupBacklog(backlog, opts = DEFAULTS) {
  const p0 = []
  const p1 = []
  const p2 = []
  let fresh = 0
  let unknown = 0
  for (const row of backlog) {
    if (row.tier === 'fresh') { fresh++; continue }
    if (row.tier === 'unknown') { unknown++; continue }
    const hasImpr = Number.isFinite(row.impressions) && row.impressions >= opts.minImpressions
    if (row.decaying && hasImpr) p0.push(row)
    else if (row.tier === 'stale' || row.tier === 'critical') p1.push(row)
    else p2.push(row) // due
  }
  return { p0, p1, p2, fresh, unknown }
}

// ---------------------------------------------------------------------------
// args + GSC dump discovery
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

const PAGES_NAME = /(^pages\.csv$|-pages\.csv$|pages.*\.csv$)/i
const isDir = (p) => { try { return statSync(p).isDirectory() } catch { return false } }

function findCsv(dirAbs, matcher) {
  if (!isDir(dirAbs)) return null
  const hit = readdirSync(dirAbs)
    .filter((f) => f.toLowerCase().endsWith('.csv') && matcher.test(f))
    .sort((a, b) => a.length - b.length)[0]
  return hit ? path.join(dirAbs, hit) : null
}

/** Newest dated dump folder under gscDir that contains a Pages CSV, or null. */
function discoverLatestPagesCsv(gscDirAbs) {
  if (!isDir(gscDirAbs)) return null
  const dumps = readdirSync(gscDirAbs)
    .map((name) => ({ name, abs: path.join(gscDirAbs, name) }))
    .filter((d) => isDir(d.abs) && findCsv(d.abs, PAGES_NAME))
    .sort((a, b) => b.name.localeCompare(a.name))
  if (!dumps.length) return null
  return { dump: dumps[0].name, csv: findCsv(dumps[0].abs, PAGES_NAME) }
}

/** Map<slug, stats> from a GSC Pages export, keyed by extracted /blog/<slug>. */
function pageStatsBySlugFromCsv(csvPath) {
  const rows = loadGscCsv(csvPath)
  const map = new Map()
  for (const r of rows) {
    const slug = blogSlugFromUrl(r.term)
    if (!slug) continue
    map.set(slug, { impressions: r.impressions, clicks: r.clicks, ctr: r.ctr, position: r.position })
  }
  return map
}

/** Non-blog pages in the decay band (templates/solutions carry no per-item date). */
function decayingNonBlogPages(csvPath, opts) {
  const rows = loadGscCsv(csvPath)
  return rows
    .filter((r) => !blogSlugFromUrl(r.term))
    .filter((r) => Number.isFinite(r.impressions) && r.impressions >= opts.minImpressions)
    .filter((r) => isDecaying(r.position, opts))
    .map((r) => ({
      page: toPathname(r.term),
      impressions: r.impressions,
      clicks: r.clicks,
      ctr: r.ctr,
      expectedCtr: expectedCtr(r.position),
      position: r.position,
    }))
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position)
    .slice(0, opts.top)
}

// ---------------------------------------------------------------------------
// render
// ---------------------------------------------------------------------------

const fmtInt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—')
const fmtFloat = (n) => (Number.isFinite(n) ? n.toFixed(1) : '—')
const fmtPct = (n) => (Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : '—')
const escapeCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')

const TIER_LABEL = {
  fresh: '🟢 fresh',
  due: '🟡 due',
  stale: '🟠 stale',
  critical: '🔴 critical',
  unknown: '⚪ unknown',
}

function backlogTable(rows) {
  const lines = []
  lines.push('| # | Post | Tier | Age (d) | Updated | Impr. | CTR | Pos. | Score | Action |')
  lines.push('|---|---|---|---:|---|---:|---:|---:|---:|---|')
  rows.forEach((r, i) => {
    lines.push([
      '', String(i + 1), escapeCell(`${r.title} (${r.url})`), TIER_LABEL[r.tier] || r.tier,
      r.ageDays === null ? '—' : fmtInt(r.ageDays), escapeCell(r.updatedAt || '—'),
      r.impressions === null ? '—' : fmtInt(r.impressions),
      r.ctr === null ? '—' : fmtPct(r.ctr),
      r.position === null ? '—' : fmtFloat(r.position),
      fmtInt(r.score), r.action, '',
    ].join(' | '))
  })
  return lines.join('\n')
}

function renderReport({ groups, decayPages, meta, govYear }) {
  const today = new Date().toISOString().slice(0, 10)
  const lines = []
  lines.push(`# Content-Freshness Audit — ${today}`)
  lines.push('')
  lines.push('Generated by `client/scripts/seo-content-freshness.mjs` (`npm run seo:freshness`).')
  lines.push('This backlog prioritises human review using age and search signals; neither proves')
  lines.push('that content is inaccurate or that a refresh will improve rankings. Its scores are')
  lines.push('heuristics, not completed factchecks. Promote verified corrections into')
  lines.push('`docs/seo/decision-log/<yyyy-mm-dd>.md` before editing. A no-op date bump is NOT a')
  lines.push('freshness signal — only a real content edit should move `updatedAt`.')
  lines.push('')
  lines.push('**Inputs**')
  lines.push('')
  lines.push(`- Blog posts scanned: \`${meta.totalPosts}\``)
  lines.push(`- GSC Pages dump: ${meta.gscDump ? `\`${meta.gscDump}\`` : '_none — backlog ordered by staleness only_'}`)
  lines.push(`- Cadence: review ≤ ${meta.opts.quarterDays}d · stale ≤ ${meta.opts.staleDays}d · critical > ${meta.opts.criticalDays}d`)
  lines.push(`- Decay band: position ∈ [${meta.opts.decayMin}, ${meta.opts.decayMax}] · winners < ${meta.opts.winnerPos} de-prioritised · impressions ≥ ${meta.opts.minImpressions}`)
  lines.push('')
  lines.push(`**Summary:** ${groups.p0.length} act-now · ${groups.p1.length} stale · ${groups.p2.length} due · ${groups.fresh} fresh · ${groups.unknown} undated`)
  lines.push('')

  lines.push('## P0 — Decaying & stale (refresh this quarter)')
  lines.push('')
  lines.push('_High-impression posts in the decay band (pos 26-60) that are past the cadence._')
  lines.push('')
  lines.push(groups.p0.length ? backlogTable(groups.p0) : '_None — no decaying high-impression posts past the cadence._')
  lines.push('')

  lines.push('## P1 — Stale by age (verify & refresh)')
  lines.push('')
  lines.push('_Two+ cycles overdue. Verify stats/years are still correct, then refresh._')
  lines.push('')
  lines.push(groups.p1.length ? backlogTable(groups.p1.slice(0, meta.opts.top)) : '_None — nothing stale by age._')
  lines.push('')

  lines.push('## P2 — Due this quarter (review)')
  lines.push('')
  lines.push('_One cadence cycle overdue. A light review may be enough; no churn if complete._')
  lines.push('')
  lines.push(groups.p2.length ? backlogTable(groups.p2.slice(0, meta.opts.top)) : '_None — nothing due this cycle._')
  lines.push('')

  if (decayPages && decayPages.length) {
    lines.push('## Decaying non-blog pages (templates / solutions — verify freshness)')
    lines.push('')
    lines.push('_These carry no per-item date; their `lastmod` is the source-file git commit._')
    lines.push('')
    lines.push('| # | Page | Impr. | CTR | Exp. CTR | Pos. |')
    lines.push('|---|---|---:|---:|---:|---:|')
    decayPages.forEach((r, i) => {
      lines.push([
        '', String(i + 1), escapeCell(r.page), fmtInt(r.impressions),
        fmtPct(r.ctr), fmtPct(r.expectedCtr), fmtFloat(r.position), '',
      ].join(' | '))
    })
    lines.push('')
  }

  lines.push('## Annual gov-form year-stamp')
  lines.push('')
  if (govYear.status === 'current') {
    lines.push(`🟢 **Current** — anchored to tax year \`${govYear.anchorYear}\` (= this year). ${govYear.note}`)
  } else {
    lines.push(`🟠 **Review due** — anchor \`${govYear.anchorYear}\` vs current \`${govYear.currentYear}\`. ${govYear.note}`)
  }
  lines.push('')

  lines.push('## The manual review recipe (per row)')
  lines.push('')
  lines.push('1. **Manually factcheck** claims against primary sources, including financial, legal,')
  lines.push('   medical and government requirements. Record claim/source/finding evidence.')
  lines.push('2. **Correct demonstrated issues** and add useful missing information, not text for length.')
  lines.push('3. **Review the complete revision before publication**, including titles, descriptions,')
  lines.push('   structured data, images/alt text, authorship, dates and AI disclosures. Automated')
  lines.push('   checks and prompts do not count as human review.')
  lines.push('4. **Change `updatedAt` only for an actual content update.** A no-op source check must')
  lines.push('   not imply a new edition, current eligibility, or completed review of other claims.')
  lines.push('5. **Record the human review** against the current `content:review:inventory` revision')
  lines.push('   in `data/editorial/blog-reviews.json`, then run `npm run content:review:check`.')
  lines.push('')
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2))
  const opts = {
    quarterDays: num(args['quarter-days'], DEFAULTS.quarterDays),
    staleDays: num(args['stale-days'], DEFAULTS.staleDays),
    criticalDays: num(args['critical-days'], DEFAULTS.criticalDays),
    decayMin: num(args['pos-min'], DEFAULTS.decayMin),
    decayMax: num(args['pos-max'], DEFAULTS.decayMax),
    winnerPos: num(args['winner-pos'], DEFAULTS.winnerPos),
    minImpressions: num(args['min-impressions'], DEFAULTS.minImpressions),
    top: num(args.top, DEFAULTS.top),
  }
  const nowIso = typeof args.now === 'string' ? new Date(args.now).toISOString() : new Date().toISOString()

  // Optional GSC Pages join.
  let gscDump = null
  let pageStatsBySlug = new Map()
  let decayPages = []
  const gscDirArg = typeof args['gsc-dir'] === 'string' ? args['gsc-dir'] : 'data/seo/gsc'
  const gscDirAbs = path.isAbsolute(gscDirArg) ? gscDirArg : path.resolve(clientRoot, gscDirArg)
  const found = typeof args.pages === 'string'
    ? { dump: path.basename(path.dirname(path.resolve(process.cwd(), args.pages))), csv: path.resolve(process.cwd(), args.pages) }
    : discoverLatestPagesCsv(gscDirAbs)
  if (found && found.csv) {
    try {
      pageStatsBySlug = pageStatsBySlugFromCsv(found.csv)
      decayPages = decayingNonBlogPages(found.csv, opts)
      gscDump = found.dump
    } catch (err) {
      console.error(`Warning: could not read GSC Pages CSV (${found.csv}): ${err.message}`)
    }
  }

  const backlog = buildBlogBacklog(blogPosts, pageStatsBySlug, opts, nowIso)
  const groups = groupBacklog(backlog, opts)
  const govYear = govFormYearStatus(SEO_GOV_FORM_ANCHOR_YEAR, new Date(nowIso).getFullYear())
  const meta = { totalPosts: blogPosts.length, gscDump, opts }

  if (args.json) {
    process.stdout.write(JSON.stringify({ meta: { ...meta, generatedAt: nowIso }, groups, decayPages, govYear }, null, 2))
    return
  }

  const report = renderReport({ groups, decayPages, meta, govYear })
  if (typeof args.out === 'string') {
    const outPath = path.isAbsolute(args.out) ? args.out : path.resolve(process.cwd(), args.out)
    writeFileSync(outPath, report, 'utf8')
    console.error(`Wrote ${outPath}`)
  } else {
    process.stdout.write(report)
  }

  // Console summary (stderr so --json/stdout stays clean).
  console.error(
    `\nFreshness: ${groups.p0.length} act-now · ${groups.p1.length} stale · ${groups.p2.length} due · ` +
    `${groups.fresh} fresh · ${groups.unknown} undated${gscDump ? ` · GSC ${gscDump}` : ' · no GSC dump'}` +
    `\nGov-form year: ${govYear.status === 'current' ? `🟢 current (${govYear.anchorYear})` : `🟠 review due (anchor ${govYear.anchorYear} → ${govYear.currentYear})`}`,
  )
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
