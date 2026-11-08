import { describe, expect, it } from 'vitest'

import {
  CLASSIFIER_VERSION,
  DEFAULTS,
  adviseRecord,
  buildUniverse,
  classifyIndexStatus,
  createLimiter,
  diffSnapshots,
  formatReport,
  inspectPath,
  latestSnapshot,
  ledgerRemaining,
  normalisePath,
  parseSitemapUrls,
  pruneLedger,
  selectSample,
  shouldFail,
  summarise,
  toRecord,
  toUrl,
} from '../../scripts/seo/gsc-index-monitor.mjs'

/**
 * The five responses below are VERBATIM `indexStatusResult` payloads recorded
 * from the live URL Inspection API on 2026-07-30 for ONE unchanged URL,
 * https://formy.co.il/features/conditional-logic, inspected five times inside
 * 35 seconds. `coverageState` reports three different states across them (and
 * the Hebrew rendering disagrees with the English one taken seconds earlier),
 * while the structural fields never move. This is the reason the monitor
 * classifies structurally, so it is the first thing the tests pin down.
 */
const WOBBLE = [
  { verdict: 'NEUTRAL', coverageState: 'נסרק אך לא נכלל באינדקס', robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED', indexingState: 'INDEXING_STATE_UNSPECIFIED', pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED', sitemap: ['https://formy.co.il/sitemap.xml'], referringUrls: ['https://formy.co.il/features/multi-step-forms'], crawledAs: 'CRAWLING_USER_AGENT_UNSPECIFIED' },
  { verdict: 'NEUTRAL', coverageState: 'Discovered - currently not indexed', robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED', indexingState: 'INDEXING_STATE_UNSPECIFIED', pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED', sitemap: ['https://formy.co.il/sitemap.xml'], referringUrls: ['https://formy.co.il/features/multi-step-forms'], crawledAs: 'CRAWLING_USER_AGENT_UNSPECIFIED' },
  { verdict: 'NEUTRAL', coverageState: 'כתובת האתר לא ידועה ל-Google', robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED', indexingState: 'INDEXING_STATE_UNSPECIFIED', pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED', crawledAs: 'CRAWLING_USER_AGENT_UNSPECIFIED' },
  { verdict: 'NEUTRAL', coverageState: 'URL is unknown to Google', robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED', indexingState: 'INDEXING_STATE_UNSPECIFIED', pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED' },
  { verdict: 'NEUTRAL', coverageState: 'URL is unknown to Google', robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED', indexingState: 'INDEXING_STATE_UNSPECIFIED', pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED' },
]

/** Verbatim from the same session: https://formy.co.il/compare/google-forms (stable across 3 calls). */
const INDEXED = {
  verdict: 'PASS',
  coverageState: 'Submitted and indexed',
  robotsTxtState: 'ALLOWED',
  indexingState: 'INDEXING_ALLOWED',
  lastCrawlTime: '2026-07-18T09:27:18Z',
  pageFetchState: 'SUCCESSFUL',
  googleCanonical: 'https://formy.co.il/compare/google-forms',
  userCanonical: 'https://formy.co.il/compare/google-forms',
  sitemap: ['https://formy.co.il/sitemap.xml'],
  crawledAs: 'MOBILE',
}

const url = (p) => `https://formy.co.il${p}`

describe('index monitor — classification is structural, never string-based', () => {
  it('returns the same state for all five wobbling coverageState responses', () => {
    const states = WOBBLE.map((r) => classifyIndexStatus(r, { url: url('/features/conditional-logic') }))
    expect(new Set(states.map((s) => s.state))).toEqual(new Set(['NEVER_CRAWLED']))
    expect(states.every((s) => s.indexed === false && s.problem === true)).toBe(true)
    // ...even though the strings themselves disagree: four distinct labels
    // carrying three distinct meanings (crawled-not-indexed, discovered-not-
    // indexed, unknown) for one URL that did not change.
    expect(new Set(WOBBLE.map((r) => r.coverageState)).size).toBe(4)
  })

  it('classifies an indexed URL as INDEXED and keeps the label for display only', () => {
    const cls = classifyIndexStatus(INDEXED, { url: url('/compare/google-forms') })
    expect(cls).toMatchObject({ state: 'INDEXED', indexed: true, problem: false, crawled: true })
    const record = toRecord({ inspectionResult: { indexStatusResult: INDEXED } }, {
      path: '/compare/google-forms', tier: 'commercial', checkedAt: '2026-07-30T00:00:00.000Z',
    })
    expect(record.coverageStateLabel).toBe('Submitted and indexed')
    expect(record.state).toBe('INDEXED')
  })

  it('separates "fetched and rejected" from "never fetched" on lastCrawlTime alone', () => {
    const crawled = classifyIndexStatus({ verdict: 'NEUTRAL', lastCrawlTime: '2026-07-01T00:00:00Z' }, { url: url('/x') })
    expect(crawled.state).toBe('CRAWLED_NOT_INDEXED')
    expect(classifyIndexStatus({ verdict: 'NEUTRAL' }, { url: url('/x') }).state).toBe('NEVER_CRAWLED')
  })

  it('reports the blocking cause rather than the downstream symptom', () => {
    expect(classifyIndexStatus({ verdict: 'NEUTRAL', indexingState: 'BLOCKED_BY_META_TAG' }, { url: url('/x') }).state).toBe('BLOCKED_NOINDEX')
    expect(classifyIndexStatus({ verdict: 'NEUTRAL', indexingState: 'BLOCKED_BY_HTTP_HEADER' }, { url: url('/x') }).state).toBe('BLOCKED_NOINDEX')
    expect(classifyIndexStatus({ verdict: 'NEUTRAL', robotsTxtState: 'DISALLOWED' }, { url: url('/x') }).state).toBe('BLOCKED_ROBOTS')
    expect(classifyIndexStatus({ verdict: 'NEUTRAL', pageFetchState: 'NOT_FOUND' }, { url: url('/x') }).state).toBe('FETCH_ERROR')
    expect(classifyIndexStatus({ verdict: 'NEUTRAL', pageFetchState: 'SOFT_404' }, { url: url('/x') }).state).toBe('FETCH_ERROR')
    // A blocked page has no crawl date either; the cause must win over NEVER_CRAWLED.
    expect(classifyIndexStatus({ verdict: 'NEUTRAL', robotsTxtState: 'DISALLOWED' }, { url: url('/x') }).crawled).toBe(false)
  })

  it('separates a consolidation we declared from a canonical Google overrode', () => {
    // Verbatim shape of /ai-form-builder on 2026-07-30: a 301 we ship, Google
    // agreed, both canonicals point at the target. Working as intended.
    const declared = classifyIndexStatus({
      verdict: 'NEUTRAL',
      indexingState: 'INDEXING_ALLOWED',
      pageFetchState: 'SUCCESSFUL',
      lastCrawlTime: '2026-07-28T04:47:25Z',
      googleCanonical: 'https://formy.co.il/features/ai-form-builder',
      userCanonical: 'https://formy.co.il/features/ai-form-builder',
    }, { url: url('/ai-form-builder') })
    expect(declared).toMatchObject({ state: 'CONSOLIDATED', problem: false })

    // Same shape, except the page declares itself canonical: Google overrode us.
    const overridden = classifyIndexStatus({
      verdict: 'NEUTRAL',
      indexingState: 'INDEXING_ALLOWED',
      pageFetchState: 'SUCCESSFUL',
      lastCrawlTime: '2026-07-28T04:47:25Z',
      googleCanonical: 'https://formy.co.il/features/ai-form-builder',
      userCanonical: 'https://formy.co.il/ai-form-builder',
    }, { url: url('/ai-form-builder') })
    expect(overridden).toMatchObject({ state: 'DUPLICATE_ALT_CANONICAL', problem: true })
  })

  it('detects Google choosing a different canonical on an indexed page', () => {
    const indexedElsewhere = classifyIndexStatus({
      ...INDEXED, googleCanonical: 'https://formy.co.il/features/digital-signature',
    }, { url: url('/blog/digital-signature-guide') })
    expect(indexedElsewhere).toMatchObject({ state: 'INDEXED_ALT_CANONICAL', indexed: true, problem: true })

    const duplicate = classifyIndexStatus({
      verdict: 'NEUTRAL', googleCanonical: 'https://formy.co.il/features/digital-signature', lastCrawlTime: '2026-07-01T00:00:00Z',
    }, { url: url('/blog/digital-signature-guide') })
    expect(duplicate).toMatchObject({ state: 'DUPLICATE_ALT_CANONICAL', indexed: false })
  })

  it('treats a trailing slash as the same page, not a different canonical', () => {
    const cls = classifyIndexStatus({ ...INDEXED, googleCanonical: 'https://formy.co.il/compare/google-forms/' }, { url: url('/compare/google-forms') })
    expect(cls.state).toBe('INDEXED')
  })
})

describe('index monitor — advice distinguishes a dead route from a crawl problem', () => {
  it('warns that a 404 also inspects as unknown to Google when the URL is not in the sitemap', () => {
    const advice = adviseRecord({ problem: true, state: 'NEVER_CRAWLED', inSitemap: false })
    expect(advice).toMatch(/404/)
    expect(advice).toMatch(/sitemap/i)
  })

  it('gives crawl-budget advice for a sitemap URL Googlebot never fetched', () => {
    const advice = adviseRecord({ problem: true, state: 'NEVER_CRAWLED', inSitemap: true })
    expect(advice).toMatch(/never fetched/i)
    expect(advice).not.toMatch(/404/)
  })

  it('dates every observation, because index status is as of the last crawl and not live', () => {
    const stale = adviseRecord({ problem: true, state: 'BLOCKED_NOINDEX', inSitemap: true, lastCrawlTime: '2026-06-29T19:18:17Z' })
    expect(stale).toMatch(/2026-06-29/)
    expect(stale).toMatch(/not a live check/i)
    // Real case: /tools/stamp-maker reported noindex from a 2026-06-29 crawl
    // while the live page served none. Accurate about Google, stale about us.
    expect(adviseRecord({ problem: true, state: 'FETCH_ERROR', inSitemap: true, lastCrawlTime: '2026-06-06T01:09:10Z' })).toMatch(/2026-06-06/)
  })

  it('says nothing about an indexed URL', () => {
    expect(adviseRecord({ problem: false, state: 'INDEXED' })).toBeNull()
    expect(adviseRecord({ problem: false, state: 'CONSOLIDATED' })).toBeNull()
  })

  it('never claims the sitemap advertises a URL it does not', () => {
    // Regression guard. The first version of this advice asserted "while the
    // sitemap advertises it" for every BLOCKED_ROBOTS hit. The first live run
    // surfaced /home, which robots.txt disallows and the sitemap does not list
    // - the tool would have reported a fact it had not checked.
    const unknown = adviseRecord({ problem: true, state: 'BLOCKED_ROBOTS', inSitemap: null, tier: 'rotating' })
    expect(unknown).not.toMatch(/sitemap advertises/i)
    expect(unknown).toMatch(/sitemap membership unknown/i)
    const listed = adviseRecord({ problem: true, state: 'BLOCKED_ROBOTS', inSitemap: true, tier: 'rotating' })
    expect(listed).toMatch(/listed in the sitemap/i)
  })
})

describe('index monitor — a block that matches the site\'s own intent is not a defect', () => {
  // Verbatim /home on 2026-07-30. robots.txt has "Disallow: /home" and the
  // sitemap does not list it: the block is working, so alerting on it forever
  // would be noise. Independently confirmed against the live robots.txt.
  const blockedRobots = { inspectionResult: { indexStatusResult: {
    verdict: 'NEUTRAL',
    robotsTxtState: 'DISALLOWED',
    indexingState: 'INDEXING_ALLOWED',
    coverageState: 'Indexed, though blocked by robots.txt',
    lastCrawlTime: '2026-07-17T09:14:33Z',
  } } }

  it('does not count a robots block on a URL the sitemap omits', () => {
    const rec = toRecord(blockedRobots, {
      path: '/home', tier: 'rotating', impressions: 24, inSitemap: false, checkedAt: '2026-07-30T00:00:00.000Z',
    })
    expect(rec.state).toBe('BLOCKED_ROBOTS')
    expect(rec.intentionalBlock).toBe(true)
    expect(rec.problem).toBe(false)
    // Still reported, and it still says where the residual traffic went.
    expect(adviseRecord(rec)).toMatch(/Excluded on purpose/)
    expect(adviseRecord(rec)).toMatch(/24 impressions/)
  })

  it('still counts the same block on a URL the sitemap advertises', () => {
    const rec = toRecord(blockedRobots, {
      path: '/tools/x', tier: 'rotating', inSitemap: true, checkedAt: '2026-07-30T00:00:00.000Z',
    })
    expect(rec.intentionalBlock).toBe(false)
    expect(rec.problem).toBe(true)
  })

  it('still counts it on a keyword-map target even when the sitemap omits it', () => {
    const rec = toRecord(blockedRobots, {
      path: '/tools/stamp-maker', tier: 'commercial', inSitemap: false, checkedAt: '2026-07-30T00:00:00.000Z',
    })
    expect(rec.intentionalBlock).toBe(false)
    expect(rec.problem).toBe(true)
  })

  it('refuses to excuse a block when sitemap membership is unknown', () => {
    const rec = toRecord(blockedRobots, {
      path: '/x', tier: 'rotating', inSitemap: null, checkedAt: '2026-07-30T00:00:00.000Z',
    })
    expect(rec.intentionalBlock).toBe(false)
    expect(rec.problem).toBe(true)
  })

  it('never excuses a state the site did not ask for', () => {
    const notFound = { inspectionResult: { indexStatusResult: { verdict: 'NEUTRAL', pageFetchState: 'NOT_FOUND' } } }
    const rec = toRecord(notFound, {
      path: '/gone', tier: 'rotating', inSitemap: false, checkedAt: '2026-07-30T00:00:00.000Z',
    })
    expect(rec.state).toBe('FETCH_ERROR')
    expect(rec.intentionalBlock).toBe(false)
    expect(rec.problem).toBe(true)
  })
})

describe('index monitor — URL normalisation', () => {
  it('collapses the spellings that would otherwise split one page across cache keys', () => {
    expect(normalisePath('https://formy.co.il/features/')).toBe('/features')
    expect(normalisePath('/features')).toBe('/features')
    expect(normalisePath('features')).toBe('/features')
    expect(normalisePath('/features?utm=x#top')).toBe('/features')
    expect(normalisePath('https://formy.co.il/')).toBe('/')
    expect(normalisePath('https://formy.co.il')).toBe('/')
  })

  it('refuses URLs from another origin so a stray host cannot enter the sample', () => {
    expect(normalisePath('https://example.com/features')).toBeNull()
    expect(normalisePath('')).toBeNull()
  })

  it('round-trips through toUrl', () => {
    expect(toUrl('/features')).toBe('https://formy.co.il/features')
    expect(toUrl('/')).toBe('https://formy.co.il/')
  })

  it('parses and de-duplicates sitemap locs', () => {
    const paths = parseSitemapUrls(`<?xml version="1.0"?><urlset>
      <url><loc>https://formy.co.il/</loc></url>
      <url><loc>https://formy.co.il/features/</loc></url>
      <url><loc>https://formy.co.il/features</loc></url>
      <url><loc>https://other.example/x</loc></url>
    </urlset>`)
    expect(paths).toEqual(['/', '/features'])
  })
})

// ---------------------------------------------------------------------------

const keywordMap = {
  clusters: [
    { id: 'digital-signature', primaryTarget: '/features/digital-signature', keywords: [{ target: '/blog/sign-pdf' }, { target: '/features/digital-signature' }] },
    { id: 'gov-tax-forms', primaryTarget: '/templates/form-101', keywords: [{ target: '/blog/form-106-explained' }] },
    { id: 'dead-cluster', primaryTarget: '/templates/industries', keywords: [] },
  ],
}

const baseline = {
  pages: [
    { path: '/blog/firearms-license-form', impressions: 9000 },
    { path: '/features/digital-signature', impressions: 7613 },
    { path: '/blog/sign-pdf', impressions: 40 },
  ],
  indexCoverage: { zeroImpressionPaths: ['/templates/types/a', '/templates/types/b', '/compare/google-forms'] },
}

const sitemapPaths = ['/', '/features/digital-signature', '/templates/form-101', '/blog/sign-pdf', '/blog/firearms-license-form', '/blog/form-106-explained', '/templates/types/a', '/templates/types/b', '/compare/google-forms']

describe('index monitor — the universe is prioritised and deterministic', () => {
  const universe = buildUniverse({ keywordMap, baseline, sitemapPaths, trafficTop: 2 })

  it('puts every keyword-map primaryTarget in the commercial tier', () => {
    const commercial = universe.filter((u) => u.tier === 'commercial').map((u) => u.path)
    expect(commercial).toEqual(expect.arrayContaining(['/features/digital-signature', '/templates/form-101', '/templates/industries']))
  })

  it('adds the highest-impression pages as the traffic tier without demoting commercial ones', () => {
    const byPath = Object.fromEntries(universe.map((u) => [u.path, u]))
    expect(byPath['/blog/firearms-license-form'].tier).toBe('traffic')
    // Also a top-2 impression page, but already commercial — the stronger tier wins.
    expect(byPath['/features/digital-signature'].tier).toBe('commercial')
  })

  it('sweeps the rest of the sitemap and the zero-impression list into the rotating tier', () => {
    const rotating = universe.filter((u) => u.tier === 'rotating').map((u) => u.path)
    expect(rotating).toEqual(expect.arrayContaining(['/templates/types/a', '/templates/types/b', '/', '/compare/google-forms']))
  })

  it('flags universe URLs that the sitemap does not list', () => {
    const industries = universe.find((u) => u.path === '/templates/industries')
    expect(industries.inSitemap).toBe(false)
    expect(universe.find((u) => u.path === '/templates/form-101').inSitemap).toBe(true)
  })

  it('is stable: same inputs, same order', () => {
    const again = buildUniverse({ keywordMap, baseline, sitemapPaths, trafficTop: 2 })
    expect(again.map((u) => u.path)).toEqual(universe.map((u) => u.path))
  })

  it('prefers a fresh Pages.csv over the frozen baseline for the traffic tier', () => {
    const withFresh = buildUniverse({
      keywordMap,
      baseline,
      sitemapPaths,
      trafficTop: 1,
      pageImpressions: [['https://formy.co.il/blog/form-106-explained', 5000], ['/blog/firearms-license-form', 10]],
    })
    expect(withFresh.find((u) => u.path === '/blog/form-106-explained').tier).toBe('traffic')
    expect(withFresh.find((u) => u.path === '/blog/firearms-license-form').tier).toBe('rotating')
  })

  it('leaves a planned cluster out until its page ships, then inspects it like any other', () => {
    const planned = {
      id: 'calculated-fields',
      status: 'planned',
      primaryTarget: '/features/calculated-fields',
      keywords: [{ target: '/features/calculated-fields', status: 'planned' }],
    }
    const before = buildUniverse({ keywordMap: { clusters: [...keywordMap.clusters, planned] }, baseline, sitemapPaths, trafficTop: 2 })
    expect(before.map((u) => u.path)).not.toContain('/features/calculated-fields')

    const shipped = { ...planned, status: undefined, keywords: [{ target: '/features/calculated-fields', status: 'live' }] }
    const after = buildUniverse({ keywordMap: { clusters: [...keywordMap.clusters, shipped] }, baseline, sitemapPaths, trafficTop: 2 })
    expect(after.find((u) => u.path === '/features/calculated-fields').tier).toBe('commercial')
  })

  it('skips a planned keyword inside a live cluster until its own page ships', () => {
    const split = {
      id: 'document-library-bulk-changes',
      primaryTarget: '/features/document-studio',
      keywords: [
        { target: '/features/document-studio', status: 'live' },
        { target: '/blog/bulk-update-pdf-word-forms', status: 'planned' },
      ],
    }
    const universe = buildUniverse({ keywordMap: { clusters: [...keywordMap.clusters, split] }, baseline, sitemapPaths, trafficTop: 2 })
    const paths = universe.map((u) => u.path)
    expect(paths).toContain('/features/document-studio')
    expect(paths).not.toContain('/blog/bulk-update-pdf-word-forms')
  })
})

describe('index monitor — sampling respects the quota', () => {
  const universe = buildUniverse({ keywordMap, baseline, sitemapPaths, trafficTop: 2 })
  const now = '2026-07-30T12:00:00.000Z'

  it('never selects more than the per-run budget', () => {
    const s = selectSample({ universe, now, budget: 3, rotate: 40 })
    expect(s.selected).toHaveLength(3)
    expect(s.truncated).toBe(true)
    expect(s.selected.every((e) => e.tier === 'commercial')).toBe(true)
  })

  it('never selects more than the remaining daily allowance', () => {
    const s = selectSample({ universe, now, budget: 100, dailyRemaining: 2 })
    expect(s.selected).toHaveLength(2)
    expect(s.cap).toBe(2)
  })

  it('selects nothing at all once the daily allowance is gone', () => {
    expect(selectSample({ universe, now, budget: 100, dailyRemaining: 0 }).selected).toHaveLength(0)
  })

  it('caps the long tail at --rotate so priority URLs cannot be crowded out', () => {
    const s = selectSample({ universe, now, budget: 100, rotate: 1 })
    expect(s.selected.filter((e) => e.tier === 'rotating')).toHaveLength(1)
  })

  it('skips URLs inspected inside --max-age-days, which is what makes a re-run cheap', () => {
    const cache = {
      '/features/digital-signature': { checkedAt: '2026-07-29T12:00:00.000Z', problem: false, classifier: CLASSIFIER_VERSION },
      '/templates/form-101': { checkedAt: '2026-07-20T12:00:00.000Z', problem: false, classifier: CLASSIFIER_VERSION },
    }
    const s = selectSample({ universe, cache, now, budget: 100, maxAgeDays: 6 })
    expect(s.skippedFresh).toContain('/features/digital-signature')
    expect(s.selected.map((e) => e.path)).toContain('/templates/form-101')
  })

  it('re-inspects when the classifier changed, so a logic fix cannot report stale verdicts', () => {
    const cache = {
      '/features/digital-signature': { checkedAt: now, problem: false, classifier: CLASSIFIER_VERSION - 1 },
    }
    const s = selectSample({ universe, cache, now, budget: 100, maxAgeDays: 6 })
    expect(s.selected.map((e) => e.path)).toContain('/features/digital-signature')
    expect(s.skippedFresh).not.toContain('/features/digital-signature')
  })

  it('re-checks a known problem every run, however fresh the cache entry is', () => {
    const cache = { '/features/digital-signature': { checkedAt: now, problem: true, classifier: CLASSIFIER_VERSION } }
    const s = selectSample({ universe, cache, now, budget: 100, maxAgeDays: 6 })
    expect(s.selected.map((e) => e.path)).toContain('/features/digital-signature')
  })

  it('promotes a long-tail URL onto the watchlist once it has a problem', () => {
    const cache = { '/templates/types/a': { checkedAt: now, problem: true, classifier: CLASSIFIER_VERSION } }
    const s = selectSample({ universe, cache, now, budget: 100, rotate: 0 })
    const picked = s.selected.find((e) => e.path === '/templates/types/a')
    expect(picked?.tier).toBe('watchlist')
  })

  it('--refresh ignores the cache', () => {
    const cache = { '/features/digital-signature': { checkedAt: now, problem: false, classifier: CLASSIFIER_VERSION } }
    const s = selectSample({ universe, cache, now, budget: 100, refresh: true })
    expect(s.selected.map((e) => e.path)).toContain('/features/digital-signature')
    expect(s.skippedFresh).toHaveLength(0)
  })

  it('rotates the long tail forward so successive runs cover different URLs', () => {
    const first = selectSample({ universe, now, budget: 100, rotate: 2, cursor: 0, tiers: ['rotating'] })
    const second = selectSample({ universe, now, budget: 100, rotate: 2, cursor: first.cursor, tiers: ['rotating'] })
    expect(first.selected.map((e) => e.path)).not.toEqual(second.selected.map((e) => e.path))
    expect(second.cursor).not.toBe(first.cursor)
  })

  it('wraps the rotation cursor instead of running off the end of the tail', () => {
    const tail = universe.filter((u) => u.tier === 'rotating').length
    const s = selectSample({ universe, now, budget: 100, rotate: 2, cursor: tail + 1, tiers: ['rotating'] })
    expect(s.selected).toHaveLength(2)
    expect(s.cursor).toBeLessThan(tail)
  })

  it('honours a tier filter', () => {
    const s = selectSample({ universe, now, budget: 100, tiers: ['commercial'] })
    expect(s.selected.every((e) => e.tier === 'commercial')).toBe(true)
  })

  it('defaults keep a single run far below Google\'s 2000/day per-site limit', () => {
    expect(DEFAULTS.budget + DEFAULTS.rotate).toBeLessThan(2000)
    expect(DEFAULTS.dailyBudget).toBeLessThanOrEqual(400)
    expect(DEFAULTS.concurrency).toBeLessThanOrEqual(6)
  })
})

describe('index monitor — daily ledger', () => {
  it('reports what is left of today\'s self-imposed budget', () => {
    expect(ledgerRemaining({ ledger: { '2026-07-30': 120 } }, '2026-07-30', 400)).toBe(280)
    expect(ledgerRemaining({ ledger: { '2026-07-29': 400 } }, '2026-07-30', 400)).toBe(400)
    expect(ledgerRemaining({ ledger: { '2026-07-30': 500 } }, '2026-07-30', 400)).toBe(0)
    expect(ledgerRemaining(null, '2026-07-30', 400)).toBe(400)
  })

  it('prunes ledger days older than the retention window', () => {
    const pruned = pruneLedger({ '2026-05-01': 10, '2026-07-25': 20, '2026-07-30': 30 }, '2026-07-30', 30)
    expect(Object.keys(pruned).sort()).toEqual(['2026-07-25', '2026-07-30'])
  })
})

describe('index monitor — diffing against the previous snapshot', () => {
  const previous = {
    urls: [
      { path: '/features/digital-signature', state: 'INDEXED', indexed: true },
      { path: '/templates/form-101', state: 'INDEXED', indexed: true },
      { path: '/features/conditional-logic', state: 'NEVER_CRAWLED', indexed: false },
    ],
  }

  const records = [
    { path: '/features/digital-signature', tier: 'commercial', state: 'CRAWLED_NOT_INDEXED', indexed: false, problem: true, impressions: 7613 },
    { path: '/templates/form-101', tier: 'commercial', state: 'INDEXED', indexed: true, problem: false, impressions: 100 },
    { path: '/features/conditional-logic', tier: 'commercial', state: 'INDEXED', indexed: true, problem: false, impressions: 0 },
    { path: '/features/embed-forms', tier: 'commercial', state: 'NEVER_CRAWLED', indexed: false, problem: true, impressions: 0 },
    { path: '/templates/types/a', tier: 'rotating', state: 'NEVER_CRAWLED', indexed: false, problem: true, impressions: 0 },
  ]

  const diff = diffSnapshots(previous, records)

  it('reports a page that stopped being indexed as a regression', () => {
    expect(diff.regressions).toEqual([{ path: '/features/digital-signature', tier: 'commercial', from: 'INDEXED', to: 'CRAWLED_NOT_INDEXED', impressions: 7613 }])
  })

  it('reports a recovery', () => {
    expect(diff.recoveries.map((r) => r.path)).toEqual(['/features/conditional-logic'])
  })

  it('reports a first-seen problem as new rather than as a regression', () => {
    expect(diff.regressions.map((r) => r.path)).not.toContain('/features/embed-forms')
    expect(diff.newProblems.map((p) => p.path)).toEqual(['/features/embed-forms', '/templates/types/a'])
  })

  it('records every state change, including ones that are not indexation changes', () => {
    expect(diff.changed.map((c) => c.path)).toEqual(['/features/digital-signature', '/features/conditional-logic'])
  })

  it('treats a missing previous snapshot as "no regressions", not as everything broken', () => {
    const cold = diffSnapshots(null, records)
    expect(cold.regressions).toHaveLength(0)
    expect(cold.newProblems).toHaveLength(3)
  })

  it('drives the exit code the way each --fail-on mode promises', () => {
    expect(shouldFail('none', { diff, records })).toBe(false)
    expect(shouldFail('regression', { diff, records })).toBe(true)
    expect(shouldFail('priority', { diff, records })).toBe(true)
    expect(shouldFail('any', { diff, records })).toBe(true)

    const clean = records.filter((r) => !r.problem)
    const cleanDiff = diffSnapshots(previous, clean)
    expect(shouldFail('regression', { diff: cleanDiff, records: clean })).toBe(false)
    expect(shouldFail('any', { diff: cleanDiff, records: clean })).toBe(false)

    // A long-tail problem alone must not fail a --fail-on priority run.
    const tailOnly = [records[4]]
    expect(shouldFail('priority', { diff: diffSnapshots(previous, tailOnly), records: tailOnly })).toBe(false)
  })
})

describe('index monitor — summary and report', () => {
  const records = [
    { path: '/a', tier: 'commercial', state: 'INDEXED', indexed: true, problem: false, impressions: 10 },
    { path: '/b', tier: 'commercial', state: 'NEVER_CRAWLED', indexed: false, problem: true, impressions: 0, advice: 'check links' },
    { path: '/c', tier: 'rotating', state: 'NEVER_CRAWLED', indexed: false, problem: true, impressions: 0 },
  ]

  it('summarises by state and tier', () => {
    const s = summarise(records)
    expect(s).toMatchObject({ checked: 3, indexed: 1, notIndexed: 2, indexedPct: 33.3, problems: 2 })
    expect(s.byState).toEqual({ INDEXED: 1, NEVER_CRAWLED: 2 })
    expect(s.byTier.commercial).toEqual({ checked: 2, indexed: 1, problems: 1 })
  })

  it('renders the quota spend and the problems, and never renders coverageState', () => {
    const text = formatReport({
      generatedAt: '2026-07-30T12:00:00.000Z',
      property: 'sc-domain:formy.co.il',
      comparedTo: 'docs/seo/index-coverage-2026-07-30.json',
      quota: { spent: 3, dayRemainingAfter: 397, dailyBudget: 400, skippedFresh: 5, maxAgeDays: 6 },
      summary: summarise(records),
      diff: { regressions: [{ path: '/b', tier: 'commercial', from: 'INDEXED', to: 'NEVER_CRAWLED' }], recoveries: [], newProblems: [], changed: [] },
      urls: records.map((r) => ({ ...r, coverageStateLabel: 'URL is unknown to Google' })),
    })
    expect(text).toContain('3 inspections this run')
    expect(text).toContain('397 of 400')
    expect(text).toContain('REGRESSION [commercial] /b')
    expect(text).not.toContain('unknown to Google')
  })
})

describe('index monitor — throttling and retries', () => {
  it('runs at most --concurrency requests at a time', async () => {
    const limit = createLimiter({ concurrency: 2, minIntervalMs: 0 })
    let active = 0
    let peak = 0
    await Promise.all(Array.from({ length: 8 }, () => limit(async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 5))
      active--
    })))
    expect(peak).toBeLessThanOrEqual(2)
  })

  it('spaces request starts by at least --min-interval-ms, without delaying the first', async () => {
    const waits = []
    let clock = 0
    const limit = createLimiter({
      concurrency: 4,
      minIntervalMs: 250,
      nowFn: () => clock,
      sleepFn: async (ms) => { waits.push(ms); clock += ms },
    })
    await Promise.all(Array.from({ length: 3 }, () => limit(async () => {})))
    expect(waits).toEqual([250, 250])
  })

  it('retries a 429 and then aborts rather than hammering a shared quota', async () => {
    let calls = 0
    const fetchImpl = async () => {
      calls++
      return { ok: false, status: 429, text: async () => 'quota', headers: { get: () => null } }
    }
    await expect(inspectPath({
      fetchImpl, token: 't', property: 'sc-domain:formy.co.il', path: '/x', sleepFn: async () => {}, maxAttempts: 3,
    })).rejects.toThrow(/429/)
    expect(calls).toBe(3)
  })

  it('does not retry a hard error such as 403', async () => {
    let calls = 0
    const fetchImpl = async () => {
      calls++
      return { ok: false, status: 403, text: async () => 'forbidden', headers: { get: () => null } }
    }
    await expect(inspectPath({ fetchImpl, token: 't', property: 'p', path: '/x', sleepFn: async () => {} })).rejects.toThrow(/403/)
    expect(calls).toBe(1)
  })

  it('asks for an English label and the index status of the absolute URL', async () => {
    let body = null
    const fetchImpl = async (_url, init) => {
      body = JSON.parse(init.body)
      return { ok: true, json: async () => ({ inspectionResult: { indexStatusResult: INDEXED } }) }
    }
    await inspectPath({ fetchImpl, token: 't', property: 'sc-domain:formy.co.il', path: '/compare/google-forms' })
    expect(body).toEqual({
      inspectionUrl: 'https://formy.co.il/compare/google-forms',
      siteUrl: 'sc-domain:formy.co.il',
      languageCode: 'en',
    })
  })
})

describe('index monitor — snapshot discovery', () => {
  it('picks the newest dated snapshot to diff against', () => {
    const list = () => ['baseline-2026-07-27.json', 'index-coverage-2026-07-30.json', 'index-coverage-2026-08-06.json', 'README.md']
    expect(latestSnapshot('/docs/seo', list)).toBe('/docs/seo/index-coverage-2026-08-06.json')
  })

  it('returns null when there is none, instead of throwing on a cold start', () => {
    expect(latestSnapshot('/docs/seo', () => [])).toBeNull()
    expect(latestSnapshot('/docs/seo', () => ['baseline-2026-07-27.json'])).toBeNull()
  })
})
