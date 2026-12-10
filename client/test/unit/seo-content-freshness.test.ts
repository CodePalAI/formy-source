import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULTS,
  daysBetween,
  postAgeDays,
  freshnessTier,
  isDecaying,
  stalenessFactor,
  positionFactor,
  priorityScore,
  refreshAction,
  blogSlugFromUrl,
  toPathname,
  buildBlogBacklog,
  groupBacklog,
  govFormYearStatus,
} from '../../scripts/seo-content-freshness.mjs'
import { blogPosts } from '../../data/seo/blog-posts.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const scriptPath = resolve(clientRoot, 'scripts/seo-content-freshness.mjs')
const fixtures: string[] = []
afterEach(() => {
  for (const path of fixtures.splice(0)) rmSync(path, { recursive: true, force: true })
})

// The quarterly content-freshness / decay audit. This guard pins the pure
// classification + prioritisation helpers (so a future refactor cannot silently
// change which posts the cadence flags) and proves the CLI surfaces a decaying,
// high-impression, stale blog post into P0 against a synthetic GSC Pages dump.

describe('content-freshness — cadence defaults', () => {
  it('uses a 90-day quarterly cadence with a decay band below striking distance', () => {
    expect(DEFAULTS.quarterDays).toBe(90)
    expect(DEFAULTS.staleDays).toBeGreaterThan(DEFAULTS.quarterDays)
    expect(DEFAULTS.criticalDays).toBeGreaterThan(DEFAULTS.staleDays)
    // Decay band starts where the weekly striking-distance loop (8-25) ends.
    expect(DEFAULTS.decayMin).toBeGreaterThan(25)
    expect(DEFAULTS.decayMax).toBeLessThanOrEqual(60)
    expect(DEFAULTS.winnerPos).toBeLessThanOrEqual(DEFAULTS.decayMin)
  })
})

describe('content-freshness — date + tier helpers', () => {
  it('daysBetween returns whole-day deltas and null on bad input', () => {
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30)
    expect(daysBetween('2026-06-28', '2026-06-28')).toBe(0)
    expect(daysBetween('not-a-date', '2026-06-28')).toBeNull()
  })

  it('postAgeDays prefers updatedAt, falls back to publishedAt, clamps to >= 0', () => {
    const now = '2026-06-28'
    expect(postAgeDays({ updatedAt: '2026-06-18', publishedAt: '2020-01-01' }, now)).toBe(10)
    expect(postAgeDays({ publishedAt: '2026-06-08' }, now)).toBe(20)
    expect(postAgeDays({}, now)).toBeNull()
    // A future updatedAt never reports a negative age.
    expect(postAgeDays({ updatedAt: '2027-01-01' }, now)).toBe(0)
  })

  it('freshnessTier classifies against the cadence thresholds', () => {
    expect(freshnessTier(null)).toBe('unknown')
    expect(freshnessTier(0)).toBe('fresh')
    expect(freshnessTier(90)).toBe('fresh')
    expect(freshnessTier(91)).toBe('due')
    expect(freshnessTier(180)).toBe('due')
    expect(freshnessTier(181)).toBe('stale')
    expect(freshnessTier(365)).toBe('stale')
    expect(freshnessTier(366)).toBe('critical')
  })

  it('isDecaying covers only the decay band (inclusive)', () => {
    expect(isDecaying(25)).toBe(false)
    expect(isDecaying(26)).toBe(true)
    expect(isDecaying(60)).toBe(true)
    expect(isDecaying(61)).toBe(false)
    expect(isDecaying(null)).toBe(false)
  })
})

describe('content-freshness — scoring', () => {
  it('stalenessFactor has a floor (0.25) and a cap (4)', () => {
    expect(stalenessFactor(0)).toBe(0.25)
    expect(stalenessFactor(90)).toBe(1)
    expect(stalenessFactor(360)).toBe(4)
    expect(stalenessFactor(99999)).toBe(4)
    expect(stalenessFactor(null)).toBe(1)
  })

  it('positionFactor de-prioritises winners and peaks in the decay band', () => {
    expect(positionFactor(5)).toBe(0.5) // winner — do not churn
    expect(positionFactor(20)).toBe(1.0) // striking distance (weekly loop owns)
    expect(positionFactor(40)).toBe(1.6) // decay band — the target
    expect(positionFactor(80)).toBe(0.9) // cold
    expect(positionFactor(null)).toBe(1)
  })

  it('priorityScore rises with impressions, staleness, and decay', () => {
    const base = { impressions: 1000, ageDays: 200, position: 40 }
    const moreImpr = priorityScore({ ...base, impressions: 2000 })
    const staler = priorityScore({ ...base, ageDays: 400 })
    const winner = priorityScore({ ...base, position: 5 })
    const baseScore = priorityScore(base)
    expect(moreImpr).toBeGreaterThan(baseScore)
    expect(staler).toBeGreaterThan(baseScore)
    // A winning position scores lower than the same post decaying — no churn.
    expect(winner).toBeLessThan(baseScore)
    // With no GSC signal, impressions default to 1 so staleness still orders.
    expect(priorityScore({ ageDays: 400 })).toBeGreaterThan(0)
  })

  it('refreshAction routes each tier to the right recipe', () => {
    expect(refreshAction({ tier: 'fresh', decaying: false })).toBe('monitor')
    expect(refreshAction({ tier: 'unknown', decaying: false })).toBe('monitor')
    expect(refreshAction({ tier: 'stale', decaying: true })).toBe('factcheck+review')
    expect(refreshAction({ tier: 'critical', decaying: false })).toBe('review-factual-accuracy')
    expect(refreshAction({ tier: 'due', decaying: false })).toBe('review-this-quarter')
  })
})

describe('content-freshness — URL extraction', () => {
  it('blogSlugFromUrl extracts /blog/<slug> from URLs and paths', () => {
    expect(blogSlugFromUrl('https://formy.co.il/blog/free-digital-signature')).toBe('free-digital-signature')
    expect(blogSlugFromUrl('/blog/mobile-digital-signature/')).toBe('mobile-digital-signature')
    expect(blogSlugFromUrl('https://formy.co.il/blog/form-106-explained?utm=x')).toBe('form-106-explained')
    expect(blogSlugFromUrl('/templates/form-101')).toBeNull()
    expect(blogSlugFromUrl('')).toBeNull()
  })

  it('toPathname normalises URLs and strips trailing slashes', () => {
    expect(toPathname('https://formy.co.il/templates/form-101/')).toBe('/templates/form-101')
    expect(toPathname('/features/digital-signature')).toBe('/features/digital-signature')
  })
})

describe('content-freshness — backlog grouping', () => {
  const now = '2026-06-28'
  const posts = [
    { slug: 'decaying-stale', title: 'Decaying & stale', updatedAt: '2025-11-01' }, // stale
    { slug: 'fresh-post', title: 'Fresh', updatedAt: '2026-06-15' }, // fresh
    { slug: 'critical-no-gsc', title: 'Critical, no GSC', updatedAt: '2024-01-01' }, // critical
    { slug: 'undated', title: 'Undated' }, // unknown
    { slug: 'stale-winner', title: 'Stale winner', updatedAt: '2025-11-01' }, // stale but winning
  ]
  const stats = new Map([
    ['decaying-stale', { impressions: 1175, clicks: 3, ctr: 0.0026, position: 30.5 }],
    ['stale-winner', { impressions: 1000, clicks: 90, ctr: 0.09, position: 5.0 }],
  ])

  it('routes a high-impression, decaying, stale post into P0 — and keeps winners out', () => {
    const backlog = buildBlogBacklog(posts, stats, DEFAULTS, now)
    const { p0, p1, p2, fresh, unknown } = groupBacklog(backlog, DEFAULTS)

    expect(p0.map((r) => r.slug)).toEqual(['decaying-stale'])
    expect(p0[0].action).toBe('factcheck+review')
    expect(p0[0].decaying).toBe(true)

    // The winning post is stale by age but must NOT be churned via P0.
    expect(p1.map((r) => r.slug).sort()).toEqual(['critical-no-gsc', 'stale-winner'])
    expect(p2).toHaveLength(0)
    expect(fresh).toBe(1)
    expect(unknown).toBe(1)

    // Wasted-authority ordering: decaying high-impression beats the winner.
    const decaying = backlog.find((r) => r.slug === 'decaying-stale')
    const winner = backlog.find((r) => r.slug === 'stale-winner')
    expect(decaying.score).toBeGreaterThan(winner.score)
  })
})

describe('content-freshness — CLI end to end', () => {
  it('surfaces a real decaying, stale blog post into P0 from a synthetic GSC dump', () => {
    const slug = blogPosts[0].slug
    mkdirSync(join(clientRoot, '.cache'), { recursive: true })
    const tempDir = mkdtempSync(join(clientRoot, '.cache/formy-freshness-'))
    fixtures.push(tempDir)
    const dump = join(tempDir, '2026-06-01-28d')
    mkdirSync(dump, { recursive: true })
    writeFileSync(
      join(dump, 'Pages.csv'),
      [
        'Top pages,Clicks,Impressions,CTR,Position',
        `https://formy.co.il/blog/${slug},2,900,0.22%,38.4`,
      ].join('\n'),
      'utf8',
    )

    const out = execFileSync(
      process.execPath,
      [scriptPath, '--json', '--gsc-dir', tempDir, '--now', '2030-01-01'],
      { cwd: clientRoot, encoding: 'utf8' },
    )
    const data = JSON.parse(out)
    const hit = data.groups.p0.find((r: { slug: string }) => r.slug === slug)
    expect(hit).toBeTruthy()
    expect(hit.impressions).toBe(900)
    expect(hit.decaying).toBe(true)
    expect(hit.action).toBe('factcheck+review')
  })

  it('requires manual review of content and metadata without promising ranking gains', () => {
    const out = execFileSync(process.execPath, [scriptPath], { cwd: clientRoot, encoding: 'utf8' })
    expect(out).toContain('heuristics, not completed factchecks')
    expect(out).toContain('titles, descriptions,')
    expect(out).toContain('structured data, images/alt text')
    expect(out).toContain('prompts do not count as human review')
    expect(out).not.toContain('even when nothing is "wrong"')
    expect(out).not.toContain('Re-stamp `updatedAt`')
  })
})

describe('content-freshness — annual gov-form year-stamp', () => {
  it('is "current" while the anchor matches (or leads) the current year — no action', () => {
    expect(govFormYearStatus(2026, 2026).status).toBe('current')
    expect(govFormYearStatus(2026, 2025).status).toBe('current')
    expect(govFormYearStatus(2026, 2026).delta).toBe(0)
  })

  it('flags "review-due" once the year passes the anchor and names the value-review actions', () => {
    const due = govFormYearStatus(2026, 2028)
    expect(due.status).toBe('review-due')
    expect(due.delta).toBe(2)
    expect(due.currentYear).toBe(2028)
    expect(due.note).toContain('Published years remain unchanged until review')
    expect(due.note).toContain('retain historical/reporting years')
    expect(due.note).toContain('Only after that review, advance SEO_GOV_FORM_ANCHOR_YEAR to 2028')
  })
})
