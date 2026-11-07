/**
 * Contract for the seasonal pre-season window checker
 * (`client/scripts/seo-seasonal-window.mjs`).
 *
 * The script exists because `docs/seo/seasonal-seo-calendar.md` was a document
 * nobody had a reason to open in the right month — it ends with "Next review:
 * July 2026" and that review never happened. Turning the schedule into code
 * only helps if the schedule stays correct, so this suite pins the parts that
 * rot silently:
 *
 *   - every canonical URL in the calendar resolves to a page that exists (two
 *     of the original doc's links, /templates/lease-extension-addendum-template
 *     and /templates/parental-consent-form-template, were already 404 when this
 *     was written, and /solutions/education-forms was never the real slug —
 *     it is /solutions/forms-for-schools);
 *   - the window maths handles the two shapes that actually occur: a window
 *     that wraps the year end, and a cluster with two separate windows in one
 *     year (events runs Mar-Apr and again in Aug);
 *   - freshness is judged per URL, not per source file. `blog-posts.js` holds
 *     all 60 posts, so "a commit touched the file" marks unrelated clusters as
 *     shipped — the first version of the script did exactly that and reported
 *     two green windows off one unrelated commit;
 *   - the calendar never tells an agent to make a claim the build forbids.
 *     The original doc's prescribed events angle was literally
 *     "אישור הגעה בוואטסאפ", which check-commercial-claims.sh exists to stop.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SEASONAL_CLUSTERS,
  monthInWindow,
  windowStart,
  freshnessForUrls,
  buildReport,
} from '../../scripts/seo-seasonal-window.mjs'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const lastmod = JSON.parse(
  readFileSync(path.join(clientRoot, 'data/seo/lastmod.generated.json'), 'utf8'),
)

const KNOWN_URLS = new Set([
  ...solutionPages.map((p) => `/solutions/${p.slug}`),
  ...blogPosts.map((p) => `/blog/${p.slug}`),
  ...Object.keys(lastmod.entries || {}),
  ...Object.keys(lastmod.pages || {}),
])

describe('seasonal calendar data', () => {
  it('has unique cluster ids', () => {
    const ids = SEASONAL_CLUSTERS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('uses only real month numbers', () => {
    for (const c of SEASONAL_CLUSTERS) {
      for (const m of [...c.peak, ...c.preSeason]) {
        expect(Number.isInteger(m), `${c.id}: ${m}`).toBe(true)
        expect(m, `${c.id}: ${m}`).toBeGreaterThanOrEqual(1)
        expect(m, `${c.id}: ${m}`).toBeLessThanOrEqual(12)
      }
    }
  })

  it('gives every seasonal cluster a pre-season window that precedes its peak', () => {
    for (const c of SEASONAL_CLUSTERS) {
      if (c.alwaysOn) {
        expect(c.peak, c.id).toHaveLength(0)
        expect(c.preSeason, c.id).toHaveLength(0)
        continue
      }
      expect(c.peak.length, `${c.id} needs a peak`).toBeGreaterThan(0)
      expect(c.preSeason.length, `${c.id} needs a pre-season`).toBeGreaterThan(0)
      // A pre-season month must never also be a peak month: shipping in-season
      // is the exact failure the calendar exists to prevent.
      for (const m of c.preSeason) {
        expect(c.peak.includes(m), `${c.id}: month ${m} is both pre-season and peak`).toBe(false)
      }
    }
  })

  it('points every canonical URL at a page that exists', () => {
    for (const c of SEASONAL_CLUSTERS) {
      for (const url of c.canonical) {
        expect(KNOWN_URLS.has(url), `${c.id}: ${url} does not resolve to a known page`).toBe(true)
      }
    }
  })

  it('gives every cluster an action and at least one canonical page', () => {
    for (const c of SEASONAL_CLUSTERS) {
      expect(c.canonical.length, c.id).toBeGreaterThan(0)
      expect(typeof c.action, c.id).toBe('string')
      expect(c.action.length, c.id).toBeGreaterThan(40)
    }
  })

  it('never prescribes an action the claims guard forbids', () => {
    // Formy sends no WhatsApp for customers and SMS only within the limits in
    // docs/competitive/positioning-and-claims.md §3, and it must not claim an
    // approved/secure signature tier. The calendar is read as an instruction,
    // so a landmine here becomes a landmine on a page.
    const FORBIDDEN = [
      /formy\s+(שולח|שולחת)/,
      /שליחת\s+(וואטסאפ|whatsapp|sms|סמס)/i,
      /חתימה\s+מאושרת/,
      /חתימה\s+מאובטחת/,
      /eIDAS/i,
    ]
    for (const c of SEASONAL_CLUSTERS) {
      const prose = `${c.action} ${c.constraint || ''}`
      for (const rx of FORBIDDEN) {
        // The constraint cells legitimately quote these phrases in order to
        // forbid them, so only the action half is held to the strict rule.
        expect(rx.test(c.action), `${c.id} action contains forbidden claim ${rx}`).toBe(false)
      }
      expect(prose.length).toBeGreaterThan(0)
    }
  })
})

describe('window maths', () => {
  it('matches months inside a window', () => {
    expect(monthInWindow(8, [3, 4, 8])).toBe(true)
    expect(monthInWindow(5, [3, 4, 8])).toBe(false)
    expect(monthInWindow(1, undefined)).toBe(false)
  })

  it('returns null when the month is outside the window', () => {
    expect(windowStart(new Date('2026-05-15T00:00:00Z'), [3, 4])).toBeNull()
  })

  it('finds the start of a contiguous window', () => {
    // form-101 pre-season is Oct-Nov; asking in November must return 1 October.
    const s = windowStart(new Date('2026-11-20T00:00:00Z'), [10, 11])
    expect(s.toISOString().slice(0, 10)).toBe('2026-10-01')
  })

  it('does not merge two separate windows in the same year', () => {
    // A cluster with a spring window and a second one in August must report
    // 1 August, not 1 March. (No cluster is currently shaped this way, but the
    // events cluster was until measurement collapsed it to the autumn wave, and
    // a two-wave cluster is the obvious next thing somebody adds.)
    const s = windowStart(new Date('2026-08-15T00:00:00Z'), [3, 4, 8])
    expect(s.toISOString().slice(0, 10)).toBe('2026-08-01')
  })

  it('walks back across the year boundary', () => {
    // A Dec-Jan window asked about in January starts the previous December.
    const s = windowStart(new Date('2027-01-10T00:00:00Z'), [12, 1])
    expect(s.toISOString().slice(0, 10)).toBe('2026-12-01')
  })
})

describe('per-URL freshness', () => {
  const since = new Date('2026-08-01T00:00:00Z')
  const fake = {
    entries: {
      '/a': '2026-08-10T00:00:00+03:00',
      '/b': '2026-06-01T00:00:00+03:00',
    },
    pages: { '/c': '2026-08-05T00:00:00+03:00' },
  }

  it('splits fresh from stale against the window start', () => {
    const r = freshnessForUrls(['/a', '/b', '/c'], since, { lastmod: fake })
    expect(r.shipped).toBe(true)
    expect(r.fresh.map((f) => f.url).sort()).toEqual(['/a', '/c'])
    expect(r.stale.map((s) => s.url)).toEqual(['/b'])
  })

  it('reports NOT shipped when every known page predates the window', () => {
    const r = freshnessForUrls(['/b'], since, { lastmod: fake })
    expect(r.shipped).toBe(false)
  })

  it('refuses to claim a miss it cannot prove', () => {
    // An unknown URL must not be counted as stale — that would invent a miss.
    const r = freshnessForUrls(['/nope'], since, { lastmod: fake })
    expect(r.shipped).toBeNull()
    expect(r.unknown).toEqual(['/nope'])
  })

  it('does not mark a cluster fresh because a file it shares was touched', () => {
    // The regression that motivated this: /blog/rsvp-form-guide and an
    // unrelated post both live in blog-posts.js. Judging the events cluster by
    // the file would call it shipped; judging by the URL must not.
    const shared = {
      entries: {
        '/blog/rsvp-form-guide': '2026-06-16T00:00:00+03:00',
        '/blog/unrelated-post': '2026-08-15T00:00:00+03:00',
      },
    }
    const r = freshnessForUrls(['/blog/rsvp-form-guide'], since, { lastmod: shared })
    expect(r.shipped).toBe(false)
  })
})

describe('report', () => {
  const at = (iso) => buildReport(new Date(`${iso}T00:00:00Z`), { lastmod })

  it('opens the HR and events windows in August', () => {
    const r = at('2026-08-15')
    expect(r.open.map((o) => o.cluster.id).sort()).toEqual(['events', 'hr'])
  })

  it('opens the form-101 and survey windows in October', () => {
    const r = at('2026-10-15')
    expect(r.open.map((o) => o.cluster.id).sort()).toEqual(['form-101', 'surveys'])
  })

  it('reports form 101 as in-peak, not open, in January', () => {
    const r = at('2027-01-15')
    expect(r.inPeak.map((p) => p.cluster.id)).toContain('form-101')
    expect(r.open.map((o) => o.cluster.id)).not.toContain('form-101')
  })

  it('flags clusters whose window opens within two months', () => {
    // Asking in August, the October form-101 window should already be visible.
    const r = at('2026-08-15')
    expect(r.upcoming.map((u) => u.cluster.id)).toContain('form-101')
  })

  it('always lists the always-on clusters separately', () => {
    const r = at('2026-08-15')
    expect(r.alwaysOn.map((a) => a.cluster.id).sort()).toEqual(['miluim', 'signature'])
  })

  it('never reports a cluster as both open and in peak', () => {
    for (let m = 1; m <= 12; m += 1) {
      const r = at(`2026-${String(m).padStart(2, '0')}-15`)
      const open = new Set(r.open.map((o) => o.cluster.id))
      for (const p of r.inPeak) {
        expect(open.has(p.cluster.id), `month ${m}: ${p.cluster.id} is open and in peak`).toBe(false)
      }
    }
  })
})
