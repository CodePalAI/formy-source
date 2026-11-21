import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  addDays,
  aggregateFor,
  aggregateSearchRows,
  aiFeaturesForPage,
  buildRegistry,
  buildScorecard,
  carryForward,
  collectSearch,
  covers,
  daysBetween,
  deployLookupFromRuns,
  familyPrefix,
  findDeploy,
  firstDeployContaining,
  geoForPage,
  judgeDay14,
  localDate,
  main,
  milestonesFor,
  monitorChecks,
  needsInspection,
  nextMilestone,
  normalisePath,
  parseAdditions,
  parseDay90,
  parseDeployRuns,
  parseFrontMatter,
  readBriefRegistry,
  readSignups,
  readSupplement,
  refOwners,
  refPrefix,
  renderMarkdown,
  resolveShip,
  signalFor,
  signupsForPage,
  sinceShipWindow,
  summariseGeoRuns,
  windowsFor,
} from '../../scripts/seo/launch-scorecard.mjs'

/*
 * The launch scorecard (SEO + GEO plan item #43) measures every page the plan
 * created or upgraded from the day it shipped, and leaves the day-90 decision
 * to a person. Only the tooling is tested here, on fixtures: whether a page is
 * indexed, gets clicks or has a decision recorded is the report's business,
 * never a test's. Nothing here may fail because a page, a brief or production
 * changed, and the report itself must never fail a build.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = resolve(clientRoot, '..')

const entry = (overrides: Record<string, unknown> = {}) => ({
  url: '/features/example',
  planItem: '#12',
  change: 'new',
  pageType: 'feature',
  source: 'brief',
  brief: 'docs/seo/briefs/features/example.md',
  marker: 'docs/seo/briefs/features/example.md',
  shipped: null,
  refs: [],
  day90: null,
  ...overrides,
})

const shippedPage = (shipDate: string, overrides: Record<string, unknown> = {}) => ({
  ...entry(),
  ship: { shipped: true, date: shipDate, source: 'deploy', commit: 'abc', note: null },
  indexable: true,
  milestones: milestonesFor(shipDate),
  windows: windowsFor(shipDate),
  index: { latest: null, firstIndexedCheck: null, firstImpression: null, byDay14: null, indexedOn: null },
  search: {} as Record<string, any>,
  signups: null,
  ai: { answers: null, features: null },
  ...overrides,
})

describe('a page brief is a registry entry', () => {
  it('reads front matter the way the briefs write it', () => {
    const fields = parseFrontMatter([
      '---',
      'url: /features/example/',
      'plan_item: "#12"',
      'capabilities: [webhook, make]            # a comment',
      'change: upgrade # why',
      'lastVerified: null',
      'day90: improve 2027-01-20',
      '---',
      '# Brief',
    ].join('\n'))
    expect(fields).toEqual({
      url: '/features/example/',
      plan_item: '#12',
      capabilities: ['webhook', 'make'],
      change: 'upgrade',
      lastVerified: null,
      day90: 'improve 2027-01-20',
    })
    expect(parseFrontMatter('# no front matter')).toBeNull()
    expect(normalisePath('/features/example/')).toBe('/features/example')
    expect(normalisePath('https://formy.co.il/features/a?ref=x#faq')).toBe('/features/a')
    expect(normalisePath('features/a')).toBeNull()
  })

  it('reads a day-90 decision and its date, and nothing it does not recognise', () => {
    expect(parseDay90('Merge 2027-01-20 into /features/x')).toMatchObject({ decision: 'merge', date: '2027-01-20' })
    expect(parseDay90('noindex')).toMatchObject({ decision: 'noindex', date: null })
    expect(parseDay90('later, maybe')).toMatchObject({ decision: null, date: null })
    expect(parseDay90(null)).toBeNull()
  })

  it('takes every page brief, a batch brief only through its urls, and never the README', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scorecard-briefs-'))
    try {
      mkdirSync(join(dir, 'features'))
      writeFileSync(join(dir, 'README.md'), '---\nurl: /readme\n---\n')
      writeFileSync(join(dir, 'features', 'example.md'), '---\nurl: /features/example\nplan_item: "#12"\nchange: new\nshipped: 2026-10-20\nrefs: [features-example, about_x]\n---\n')
      writeFileSync(join(dir, 'features', 'no-url.md'), '---\nchange: new\n---\n')
      writeFileSync(join(dir, 'features', '_batch-2026-10-16-fixes.md'), '# corrections, no front matter\n')
      writeFileSync(join(dir, 'features', '_batch-2026-10-20-chips.md'), '---\nplan_item: "#10"\nchange: batch\nurls: [/templates/a, /templates/b/, /templates/*]\n---\n')
      const { entries, problems } = readBriefRegistry(dir, dir)
      expect(entries.map((page: { url: string, source: string, family: boolean }) => [page.url, page.source, page.family])).toEqual([
        ['/templates/a', 'batch-brief', false],
        ['/templates/b', 'batch-brief', false],
        ['/templates/*', 'batch-brief', true],
        ['/features/example', 'brief', false],
      ])
      const example = entries.find((page: { url: string }) => page.url === '/features/example')
      expect(example).toMatchObject({ planItem: '#12', change: 'new', shipped: '2026-10-20', marker: 'features/example.md', refs: ['features_example', 'about_x'] })
      expect(problems).toEqual(['features/no-url.md: no url in the front matter'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('adds the pages without a brief from registry.json, and says when one cannot be dated', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scorecard-registry-'))
    try {
      const file = join(dir, 'registry.json')
      writeFileSync(file, JSON.stringify({ pages: [
        { url: '/features', plan_item: '#8', change: 'upgrade', marker: 'client/data/seo/capability-directory.js' },
        { url: '/help' },
        { url: 'not-a-path' },
      ] }))
      const { entries, problems } = readSupplement(file, dir)
      expect(entries.map((page: { url: string, marker: string | null }) => [page.url, page.marker])).toEqual([['/features', 'client/data/seo/capability-directory.js'], ['/help', null]])
      expect(problems).toEqual([
        'registry.json: /help has neither a marker file nor a shipped date, so it can\'t be dated',
        'registry.json: an entry without a valid url',
      ])
      expect(readSupplement(join(dir, 'missing.json'), dir)).toEqual({ entries: [], problems: [] })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps one entry per URL: a page brief over a batch listing over registry.json', () => {
    const { pages, problems } = buildRegistry([
      entry({ url: '/b', source: 'registry', brief: null }),
      entry({ url: '/b', source: 'brief', brief: 'docs/seo/briefs/b.md' }),
      entry({ url: '/a', source: 'batch-brief', brief: 'docs/seo/briefs/_batch-x.md' }),
    ])
    expect(pages.map((page: { url: string, source: string }) => [page.url, page.source])).toEqual([['/a', 'batch-brief'], ['/b', 'brief']])
    expect(problems).toEqual(['/b is declared twice (docs/seo/briefs/b.md is used, registry.json is not)'])
  })
})

describe('when a page shipped', () => {
  const log = [
    '\x1eNEWSHA\x1f2026-11-02T10:00:00+02:00', '', 'docs/seo/briefs/b.md', '',
    '\x1eOLDSHA\x1f2026-10-20T23:30:00+03:00', '', 'docs/seo/briefs/a.md', 'docs/seo/briefs/b.md', '',
  ].join('\n')
  const additions = parseAdditions(log)

  it('takes the earliest commit on main that added each marker', () => {
    expect(additions.get('docs/seo/briefs/a.md')).toEqual({ sha: 'OLDSHA', committedAt: '2026-10-20T23:30:00+03:00' })
    expect(additions.get('docs/seo/briefs/b.md')?.sha).toBe('OLDSHA')
  })

  it('dates a deploy by the day in Israel', () => {
    expect(localDate('2026-10-20T22:30:00Z')).toBe('2026-10-21')
    expect(localDate('2026-10-20T20:59:00Z')).toBe('2026-10-20')
  })

  it('prefers a recorded date, then the first production deploy that contains the commit', () => {
    const runs = parseDeployRuns([
      '{"sha":"D3","completedAt":"2026-10-22T08:00:00Z"}',
      'not json',
      '{"sha":"D1","completedAt":"2026-10-19T08:00:00Z"}',
      '{"sha":"D2","completedAt":"2026-10-21T09:00:00Z"}',
    ].join('\n'))
    expect(runs.map((run: { sha: string }) => run.sha)).toEqual(['D1', 'D2', 'D3'])
    const isAncestor = (sha: string, head: string) => sha === 'OLDSHA' && ['D1', 'D2', 'D3'].includes(head)
    // D1 finished before the commit existed, so it cannot have shipped it.
    expect(firstDeployContaining('OLDSHA', runs, isAncestor, '2026-10-20T23:30:00+03:00')?.sha).toBe('D2')

    const marker = 'docs/seo/briefs/a.md'
    const deployFor = deployLookupFromRuns(runs, isAncestor)
    expect(resolveShip(entry({ marker, shipped: '2026-10-25' }), { additions, deployFor, isAncestor })).toMatchObject({ shipped: true, date: '2026-10-25', source: 'recorded' })
    expect(resolveShip(entry({ marker }), { additions, deployFor, isAncestor })).toMatchObject({ shipped: true, date: '2026-10-21', source: 'deploy', commit: 'OLDSHA' })
    expect(resolveShip(entry({ marker }), { additions, deployFor: deployLookupFromRuns([], isAncestor), isAncestor })).toMatchObject({ shipped: false, note: 'on main, not deployed to production yet' })
    expect(resolveShip(entry({ marker: 'docs/seo/briefs/c.md' }), { additions, deployFor, isAncestor })).toMatchObject({ shipped: false, note: 'not on main yet' })
    expect(resolveShip(entry({ marker: null }), { additions })).toMatchObject({ shipped: false, note: 'no launch marker or shipped date' })
  })

  it('asks GitHub three weeks at a time from the commit, so no request reaches its 1,000-run cap', () => {
    const added = { sha: 'OLDSHA', committedAt: '2026-10-20T23:30:00+03:00' }
    const asked: string[] = []
    const isAncestor = (sha: string, head: string) => head === 'LATE'
    const fetchRuns = ({ since, until }: { since: string, until: string }) => {
      asked.push(`${since}..${until}`)
      return { runs: since <= '2026-11-12' && until >= '2026-11-12' ? [{ sha: 'LATE', completedAt: '2026-11-12T10:00:00Z' }] : [], truncated: false, error: null }
    }
    expect(findDeploy(added, { fetchRuns, isAncestor, today: '2026-12-01' })).toEqual({ status: 'deployed', date: '2026-11-12' })
    expect(asked).toEqual(['2026-10-19..2026-11-08', '2026-11-09..2026-11-29'])

    const none = findDeploy(added, { fetchRuns: () => ({ runs: [], truncated: false, error: null }), isAncestor, today: '2026-10-25' })
    expect(none).toEqual({ status: 'not-deployed' })
    expect(findDeploy(added, { fetchRuns: () => ({ runs: Array(1000).fill({ sha: 'X', completedAt: '2026-10-21T00:00:00Z' }), truncated: true, error: null }), isAncestor, today: '2026-10-25' }))
      .toEqual({ status: 'unknown', error: 'more than 1000 deploy runs between 2026-10-19 and 2026-10-25' })
    expect(findDeploy(added, { fetchRuns: () => ({ runs: null, truncated: false, error: 'gh api: HTTP 404' }), isAncestor, today: '2026-10-25' }))
      .toEqual({ status: 'unknown', error: 'gh api: HTTP 404' })
    expect(findDeploy(added, { fetchRuns: () => ({ runs: [], truncated: false, error: null }), isAncestor, today: '2027-12-01', maxSteps: 2 }))
      .toEqual({ status: 'unknown', error: 'no deploy found within 42 days of the commit' })
  })

  it('falls back to the commit date when deploys cannot be read, unless production does not run that commit yet', () => {
    const marker = 'docs/seo/briefs/a.md'
    expect(resolveShip(entry({ marker }), { additions })).toMatchObject({ shipped: true, date: '2026-10-20', source: 'commit' })
    const notLive = resolveShip(entry({ marker }), { additions, liveVersion: 'LIVE', isAncestor: () => false })
    expect(notLive).toMatchObject({ shipped: false, note: 'on main, not live in production yet' })
    expect(resolveShip(entry({ marker }), { additions, liveVersion: 'LIVE', isAncestor: () => true })).toMatchObject({ shipped: true, source: 'commit' })
  })
})

describe('milestones and windows', () => {
  it('counts day 14, 30, 60 and 90 from the ship date', () => {
    expect(milestonesFor('2026-10-20')).toEqual({ d14: '2026-11-03', d30: '2026-11-19', d60: '2026-12-19', d90: '2027-01-18' })
    expect(nextMilestone('2026-10-20', '2026-11-04')).toEqual({ milestone: 'd30', date: '2026-11-19', inDays: 15 })
    expect(nextMilestone('2026-10-20', '2027-01-19')).toBeNull()
  })

  it('compares equal, non-overlapping 28-day windows: before the launch, and to day 30, 60 and 90', () => {
    const windows = windowsFor('2026-10-20')
    expect(windows).toEqual({
      baseline: { start: '2026-09-22', end: '2026-10-19' },
      d30: { start: '2026-10-23', end: '2026-11-19' },
      d60: { start: '2026-11-22', end: '2026-12-19' },
      d90: { start: '2026-12-22', end: '2027-01-18' },
    })
    for (const window of Object.values(windows)) expect(daysBetween(window.start, window.end) + 1).toBe(28)
    expect(sinceShipWindow('2026-10-20', '2026-11-01')).toEqual({ start: '2026-10-21', end: '2026-11-01' })
    expect(sinceShipWindow('2026-10-20', '2027-03-01')).toEqual({ start: '2026-10-21', end: '2027-01-18' })
    expect(sinceShipWindow('2026-10-20', '2026-10-20')).toBeNull()
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('Search Console', () => {
  it('folds jump links and hosts into the page, and weights position by impressions', () => {
    const pages = aggregateSearchRows([
      { key: '2026-10-25 | https://formy.co.il/features/example', clicks: 1, impressions: 10, position: 10 },
      { key: '2026-10-23 | https://formy.co.il/features/example#faq', clicks: 0, impressions: 30, position: 20 },
      { key: '2026-10-22 | https://www.formy.co.il/features/example/', clicks: 0, impressions: 0, position: 0 },
      { key: '2026-10-22 | https://formy.co.il/other', clicks: 5, impressions: 5, position: 1 },
    ], ['date', 'page'])
    expect(pages.get('/features/example')).toEqual({ impressions: 40, clicks: 1, weighted: 700, firstImpression: '2026-10-23' })
  })

  it('asks once per window for the whole property, only for closed windows, and never again for one already measured', () => {
    const calls: string[][] = []
    const query = (args: string[]) => {
      calls.push(args)
      return { rows: [{ key: args.includes('date,page') ? '2026-10-24 | https://formy.co.il/features/example' : 'https://formy.co.il/features/example', clicks: 2, impressions: 40, position: 12 }] }
    }
    const a = shippedPage('2026-10-20')
    const b = shippedPage('2026-10-20', { url: '/features/other' })
    const c = shippedPage('2026-10-20', { url: '/features/measured' })
    c.search.baseline = { ...windowsFor('2026-10-20').baseline, measured: true, impressions: 7 }
    const result = collectSearch([a, b, c], { query, lastFinal: '2026-11-21', today: '2026-11-24' })
    expect(result).toEqual({ requests: 3, errors: [] })
    expect(calls.map((args) => args.join(' '))).toEqual([
      '--start 2026-09-22 --end 2026-10-19 --dims page',
      '--start 2026-10-23 --end 2026-11-19 --dims page',
      '--start 2026-10-21 --end 2026-11-21 --dims date,page',
    ])
    expect(a.search.d30).toMatchObject({ measured: true, impressions: 40, clicks: 2, ctr: 0.05, position: 12, measuredOn: '2026-11-24' })
    expect(a.search.d60).toBeUndefined()
    expect(a.index.firstImpression).toBe('2026-10-24')
    expect(b.search.d30).toMatchObject({ impressions: 0, clicks: 0, position: null })
    expect(c.search.baseline.impressions).toBe(7)
  })

  it('records a failed request instead of failing', () => {
    const page = shippedPage('2026-10-20')
    const result = collectSearch([page], { query: () => { throw new Error('quota') }, lastFinal: '2026-11-21', today: '2026-11-24' })
    expect(result.errors).toEqual(['quota'])
    expect(page.search.d30).toBeUndefined()
  })

  it('sums a family row over every page under its prefix, and never inspects it', () => {
    expect([familyPrefix('/templates/*'), familyPrefix('/templates/**'), familyPrefix('/templates'), covers('/templates/*', '/templates/a'), covers('/templates/*', '/templates'), covers('/a', '/a')])
      .toEqual(['/templates/', '/templates/', null, true, false, true])
    expect([covers('/templates/*', '/templates/types/x'), covers('/templates/**', '/templates/types/x')]).toEqual([false, true])
    const pages = new Map([
      ['/templates/a', { impressions: 10, clicks: 1, weighted: 100, firstImpression: '2026-10-25' }],
      ['/templates/b', { impressions: 30, clicks: 0, weighted: 900, firstImpression: '2026-10-22' }],
      ['/templates', { impressions: 99, clicks: 9, weighted: 99, firstImpression: '2026-10-21' }],
    ])
    expect(aggregateFor(pages, '/templates/*')).toEqual({ impressions: 40, clicks: 1, weighted: 1000, firstImpression: '2026-10-22' })
    expect(aggregateFor(pages, '/templates')).toBe(pages.get('/templates'))
    const family = shippedPage('2026-10-20', { url: '/templates/*', family: true })
    expect(needsInspection(family, '2026-11-27')).toBe(false)
    family.search.d30 = { measured: true, impressions: 4000, clicks: 0, position: 30 }
    expect(signalFor(family, '2026-11-25')).toMatchObject({ code: 'measuring', text: expect.stringContaining('4,000 impressions but no clicks') })
    expect(signalFor(shippedPage('2026-10-20', { url: '/templates/*', family: true }), '2026-11-25').code).toBe('early')
  })
})

describe('indexed by day 14', () => {
  const index = (overrides = {}) => ({ latest: null, firstIndexedCheck: null, firstImpression: null, ...overrides })

  it('is yes when the first evidence of indexing is on or before day 14', () => {
    expect(judgeDay14({ shipDate: '2026-10-20', today: '2026-11-10', index: index({ firstImpression: '2026-10-30' }) })).toEqual({ byDay14: true, indexedOn: '2026-10-30' })
    expect(judgeDay14({ shipDate: '2026-10-20', today: '2026-11-10', index: index({ firstIndexedCheck: '2026-11-03' }) })).toEqual({ byDay14: true, indexedOn: '2026-11-03' })
  })

  it('is no when it was first seen indexed later, or a check after day 14 found it not indexed', () => {
    expect(judgeDay14({ shipDate: '2026-10-20', today: '2026-11-20', index: index({ firstImpression: '2026-11-05' }) })).toEqual({ byDay14: false, indexedOn: '2026-11-05' })
    const notIndexed = index({ latest: { on: '2026-11-04', indexed: false, state: 'CRAWLED_NOT_INDEXED' } })
    expect(judgeDay14({ shipDate: '2026-10-20', today: '2026-11-04', index: notIndexed })).toEqual({ byDay14: false, indexedOn: null })
  })

  it('is unknown before day 14 and when nobody has checked', () => {
    expect(judgeDay14({ shipDate: '2026-10-20', today: '2026-10-30', index: index() })).toEqual({ byDay14: null, indexedOn: null })
    expect(judgeDay14({ shipDate: '2026-10-20', today: '2026-11-30', index: index() })).toEqual({ byDay14: null, indexedOn: null })
  })

  it('inspects a shipped, indexable page from day 7 until it is seen indexed, once a day', () => {
    expect(needsInspection(shippedPage('2026-10-20'), '2026-10-26')).toBe(false)
    expect(needsInspection(shippedPage('2026-10-20'), '2026-10-27')).toBe(true)
    expect(needsInspection(shippedPage('2026-10-20', { indexable: false }), '2026-11-27')).toBe(false)
    const seen = shippedPage('2026-10-20')
    seen.index.firstImpression = '2026-10-25'
    expect(needsInspection(seen, '2026-11-27')).toBe(false)
    const checkedToday = shippedPage('2026-10-20')
    checkedToday.index.latest = { on: '2026-11-27', indexed: false }
    expect(needsInspection(checkedToday, '2026-11-27')).toBe(false)
  })

  it('reads the index monitor\'s cache only for checks made after the page shipped', () => {
    const page = shippedPage('2026-10-20')
    expect(monitorChecks({ '/features/example': { checkedAt: '2026-10-18T10:00:00Z', indexed: true } }, page)).toBeNull()
    expect(monitorChecks({ '/features/example': { checkedAt: '2026-11-01T10:00:00Z', indexed: true, state: 'INDEXED', lastCrawlTime: 'x' } }, page))
      .toEqual({ on: '2026-11-01', state: 'INDEXED', indexed: true, lastCrawl: 'x', source: 'index monitor' })
  })
})

describe('AI answers', () => {
  const runs = [
    { ok: true, prompt_id: 'he-cap-x', panel: 'capability', extract: { formy: { mentioned: true, cited: true, cited_urls: ['https://formy.co.il/features/example?utm_source=x', 'https://formy.co.il/features/example#a'] } } },
    { ok: true, prompt_id: 'he-cap-x', panel: 'capability', extract: { formy: { mentioned: false, cited: false, cited_urls: [] } } },
    { ok: true, prompt_id: 'he-kb-x', panel: 'knowledge', grade: 'correct', extract: { formy: { mentioned: true, cited: true, cited_urls: ['https://formy.co.il/'] } } },
    { ok: true, prompt_id: 'he-kb-x', panel: 'knowledge', extract: { formy: { mentioned: true, cited: false, cited_urls: [] } } },
    { ok: false, prompt_id: 'he-cap-x', panel: 'capability', extract: { formy: { mentioned: true, cited_urls: ['https://formy.co.il/features/example'] } } },
  ]
  const promptPages = new Map([['he-cap-x', '/features/example'], ['he-kb-x', '/features/example']])

  it('counts answers citing the page once each, and its prompts by panel', () => {
    const summary = summariseGeoRuns(runs, promptPages)
    expect(summary.answers).toBe(4)
    expect(summary.cited.get('/features/example')).toBe(1)
    expect(summary.cited.get('/')).toBe(1)
    const stats = summary.targeted.get('/features/example')
    expect({ ...stats, prompts: [...stats.prompts] }).toEqual({ prompts: ['he-cap-x', 'he-kb-x'], answers: 4, cited: 2, unbranded: 2, named: 1, graded: 1, correct: 1 })
  })

  it('compares the last reading before the page could be found with the first month after it', () => {
    const months = [
      { month: '2026-10', dates: ['2026-10-10', '2026-10-16'], files: [] },
      { month: '2026-11', dates: ['2026-11-03'], files: [] },
      { month: '2026-12', dates: ['2026-12-02'], files: [] },
    ]
    const summarise = () => summariseGeoRuns(runs, promptPages)
    const view = geoForPage('/features/example', months, '2026-10-20', summarise)
    expect([view.before?.month, view.after?.month]).toEqual(['2026-10', '2026-12'])
    // A reading inside the settle week is still a baseline.
    expect(geoForPage('/features/example', months, '2026-10-30', summarise).before?.month).toBe('2026-11')
    expect(geoForPage('/features/example', months, null, summarise)).toMatchObject({ before: { month: '2026-12' }, after: null })
  })

  it('counts an answer once for a family row, however many of its pages the answer cites', () => {
    const familyRuns = [
      { ok: true, prompt_id: 'x', extract: { formy: { cited_urls: ['https://formy.co.il/templates/a', 'https://formy.co.il/templates/b'] } } },
      { ok: true, prompt_id: 'x', extract: { formy: { cited_urls: ['https://formy.co.il/templates/b'] } } },
      { ok: true, prompt_id: 'x', extract: { formy: { cited_urls: ['https://formy.co.il/templates/types/forms'] } } },
    ]
    const months = [{ month: '2026-12', dates: ['2026-12-02'], files: [] }]
    const view = geoForPage('/templates/*', months, '2026-10-20', () => summariseGeoRuns(familyRuns, new Map()))
    expect(view.after).toMatchObject({ answers: 3, cited: 2 })
  })

  it('reads Google AI-feature impressions from the export before and after the launch', () => {
    const snapshots = [
      { snapshot: '2026-10-16', window: { start: '2026-09-16', end: '2026-10-13' }, pages: new Map([['/features/example', 3]]) },
      { snapshot: '2026-11-05', window: { start: '2026-10-06', end: '2026-11-02' }, pages: new Map() },
      { snapshot: '2026-12-04', window: { start: '2026-11-04', end: '2026-12-01' }, pages: new Map([['/features/example', 41]]) },
    ]
    expect(aiFeaturesForPage('/features/example', snapshots, '2026-10-20')).toEqual({
      before: { snapshot: '2026-10-16', window: snapshots[0].window, impressions: 3 },
      after: { snapshot: '2026-12-04', window: snapshots[2].window, impressions: 41 },
    })
  })
})

describe('signups', () => {
  const doc = {
    meta: { now: '2026-12-01T08:00:00Z' },
    window: { from: '2025-10-27', to: '2026-12-01' },
    signups: {
      by_landing_path: { '/features/example': { '2026-10-25': 2, '2026-11-25': 1, '2026-10-01': 4 } },
      by_signup_ref: {
        features_example: { '2026-10-26': 1 },
        features_example_final: { '2026-11-02': 1 },
        features_hero_pricing: { '2026-10-26': 5 },
        about_author: { '2026-10-26': 1 },
      },
    },
  }

  it('reads a prod-readonly result, counting to the day before the run', () => {
    expect(readSignups(doc)).toMatchObject({ error: null, from: '2025-10-27', to: '2026-11-30', asOf: '2026-12-01T08:00:00Z' })
    expect(readSignups({ signups: { error: 'QueryException', message: 'boom' } })).toEqual({ error: 'QueryException: boom' })
    expect(readSignups({}).error).toBe('no signups section in the file')
  })

  it('gives each CTA ref to its page: declared refs first, then the longest <family>_<slug>', () => {
    expect(refPrefix('/features/calculated-fields')).toBe('features_calculated_fields')
    expect(refPrefix('/')).toBe('home')
    const prefixes = new Map(['/features', '/features/example', '/about', '/authors/x'].map((url) => [refPrefix(url), url]))
    const owners = refOwners(Object.keys(doc.signups.by_signup_ref), { declared: new Map([['about_author', '/authors/x']]), prefixes })
    expect(Object.fromEntries(owners)).toEqual({
      features_example: '/features/example',
      features_example_final: '/features/example',
      features_hero_pricing: '/features',
      about_author: '/authors/x',
    })
  })

  it('adds up landings and CTA signups per window, and only windows the read fully covers', () => {
    const signups = readSignups(doc)
    const owners = new Map([['features_example', '/features/example'], ['features_example_final', '/features/example']])
    const counts = signupsForPage(shippedPage('2026-10-20'), signups, owners)
    expect(counts.refs).toEqual(['features_example', 'features_example_final'])
    expect(counts.baseline).toMatchObject({ landing: 4, cta: 0 })
    expect(counts.d30).toMatchObject({ landing: 2, cta: 2 })
    expect(counts.d60).toBeNull()
    expect(counts.sinceShip).toMatchObject({ start: '2026-10-21', end: '2026-11-30', landing: 3, cta: 2 })
  })

  it('counts a family row over its landing paths and its family\'s refs', () => {
    const signups = readSignups({
      ...doc,
      signups: {
        by_landing_path: { '/templates/a': { '2026-10-25': 2 }, '/templates/b': { '2026-10-30': 1 }, '/templates': { '2026-10-25': 7 } },
        by_signup_ref: { templates_detail: { '2026-10-26': 3 }, template_other: { '2026-10-26': 5 } },
      },
    })
    const counts = signupsForPage(shippedPage('2026-10-20', { url: '/templates/*', family: true }), signups, new Map())
    expect(counts.refs).toEqual(['templates_detail'])
    expect(counts.d30).toMatchObject({ landing: 3, cta: 3 })
  })
})

describe('the signal', () => {
  it('asks for a decision from day 90 and describes the numbers, but never decides', () => {
    const page = shippedPage('2026-10-20')
    page.search.d90 = { measured: true, impressions: 120, clicks: 0, position: 14.2 }
    const signal = signalFor(page, '2027-01-25')
    expect(signal.code).toBe('decide')
    expect(signal.text).toContain('record keep, improve, merge or noindex')
    expect(signal.text).toContain('120 impressions but no clicks')
    expect(signalFor({ ...page, day90: { decision: 'improve', date: '2027-01-26' } }, '2027-01-27')).toEqual({ code: 'decided', text: 'Day-90 decision: improve (2027-01-26).' })
  })

  it('flags a page that is not indexed at day 14, or no longer indexable', () => {
    const page = shippedPage('2026-10-20')
    page.index.byDay14 = false
    page.index.latest = { on: '2026-11-04', indexed: false, state: 'CRAWLED_NOT_INDEXED' }
    expect(signalFor(page, '2026-11-05').code).toBe('not-indexed')
    expect(signalFor(shippedPage('2026-10-20', { indexable: false }), '2026-11-05').code).toBe('not-indexable')
    expect(signalFor(shippedPage('2026-10-20'), '2026-10-25')).toEqual({ code: 'early', text: 'Shipped 5 days ago. Indexing check on 2026-11-03.' })
  })

  it('reads striking distance, signups and AI citations into the text while it measures', () => {
    const page = shippedPage('2026-10-20', { signups: { sinceShip: { landing: 2, cta: 1 } }, ai: { answers: { after: { cited: 4 } }, features: null } })
    page.index.byDay14 = true
    page.index.indexedOn = '2026-10-28'
    page.search.d30 = { measured: true, impressions: 900, clicks: 12, position: 11.4 }
    expect(signalFor(page, '2026-11-25')).toEqual({ code: 'measuring', text: 'Striking distance: position 11.4, 12 clicks in the 28 days to day 30; 3 signups since it shipped; cited in 4 AI answers.' })
    const upgrade = { ...page, change: 'upgrade', search: { ...page.search, baseline: { measured: true, impressions: 700, clicks: 3 } } }
    expect(signalFor(upgrade, '2026-11-25').text).toContain('12 clicks in the 28 days to day 30 (before: 700 impressions, 3 clicks);')
  })
})

describe('carrying numbers forward', () => {
  it('keeps closed windows, index checks and signups an earlier run measured for the same ship date', () => {
    const page = shippedPage('2026-10-20')
    const previous = {
      ship: { date: '2026-10-20' },
      search: { d30: { ...windowsFor('2026-10-20').d30, measured: true, impressions: 5 }, d60: { start: 'x', end: 'y', measured: true } },
      index: { latest: { on: '2026-11-04', indexed: true }, firstIndexedCheck: '2026-11-04', firstImpression: '2026-10-29' },
      signups: { asOf: 'earlier' },
    }
    carryForward(page, previous)
    expect(page.search.d30.impressions).toBe(5)
    expect(page.search.d60).toBeUndefined()
    expect(page.index).toMatchObject({ firstIndexedCheck: '2026-11-04', firstImpression: '2026-10-29' })
    expect(page.signups).toEqual({ asOf: 'earlier' })
    const reshipped = shippedPage('2026-11-01')
    carryForward(reshipped, previous)
    expect(reshipped.search).toEqual({})
  })
})

describe('the report', () => {
  const git = (responses: Record<string, { status: number, stdout?: string }>) => (args: string[]) => {
    const key = args[0] === 'merge-base' ? `merge-base ${args[2]} ${args[3]}` : args[0]
    return { stdout: '', stderr: '', ...(responses[key] ?? { status: 1 }) }
  }
  const deps = (overrides: Record<string, unknown> = {}) => ({
    briefs: { entries: [entry({ marker: 'docs/seo/briefs/features/example.md' }), entry({ url: '/features/later', marker: 'docs/seo/briefs/features/later.md' })], problems: [] },
    supplement: { entries: [], problems: ['registry.json: a problem'] },
    git: git({
      'rev-parse': { status: 0 },
      log: { status: 0, stdout: '\x1eSHIPSHA\x1f2026-10-19T12:00:00+03:00\n\ndocs/seo/briefs/features/example.md\n' },
      'merge-base SHIPSHA DEPLOY': { status: 0 },
    }),
    fetchDeployRuns: () => ({ runs: [{ sha: 'DEPLOY', completedAt: '2026-10-20T09:00:00Z' }], truncated: false, error: null }),
    provenance: { pages: [{ url: '/features/example', family: 'features', capabilities: ['x'], lastVerified: '2026-10-16' }], error: null },
    hasGscKey: () => true,
    gscQuery: (args: string[]) => {
      if (args[0] === '--last') return { summary: { window: { end: '2026-11-21' } } }
      if (args[0] === '--inspect') return { verdict: 'PASS', lastCrawlTime: '2026-10-25T00:00:00Z', googleCanonical: 'https://formy.co.il/features/example' }
      return { rows: [] }
    },
    classifyIndexStatus: (result: { verdict: string }) => ({ state: result.verdict === 'PASS' ? 'INDEXED' : 'NEVER_CRAWLED', indexed: result.verdict === 'PASS' }),
    geoPrompts: [],
    geoMonths: [],
    aiFeatureSnapshots: [],
    ...overrides,
  })
  const options = { today: '2026-11-24', previous: '/nonexistent/scorecard.json', monitorCache: '/nonexistent/cache.json' }

  it('puts the registry, ship dates, Search and indexing together, and says where each number came from', async () => {
    const report = await buildScorecard(options, deps())
    expect(report.sources.ship.method).toBe('production deploys (deploy-prod runs of main): 1 commit looked up, 0 reused from the previous scorecard')
    expect(report.sources.gsc).toMatchObject({ available: true, lastFinal: '2026-11-21' })
    expect(report.sources.inspection).toMatchObject({ spent: 1 })
    expect(report.problems).toEqual(['registry.json: a problem'])
    const [example, later] = report.pages
    expect(example).toMatchObject({ url: '/features/example', indexable: true, age: 35, ship: { shipped: true, date: '2026-10-20', source: 'deploy' } })
    expect(example.search.d30).toMatchObject({ start: '2026-10-23', end: '2026-11-19', impressions: 0, measured: true })
    expect(example.index).toMatchObject({ byDay14: false, indexedOn: '2026-11-24', latest: { state: 'INDEXED', source: 'URL Inspection' } })
    expect(later).toMatchObject({ url: '/features/later', indexable: false, ship: { shipped: false, note: 'not on main yet' }, signal: { code: 'not-shipped' } })
    const markdown = renderMarkdown(report)
    for (const heading of ['## Needs a look', '## Where each page stands', '## Search (Google, web, all countries)', '## Signups and AI answers', '## Not shipped yet', '## Registry problems']) {
      expect(markdown).toContain(heading)
    }
    expect(markdown).toContain('- `/features/later` (#12, new): not on main yet')
  })

  it('reports a source it cannot read instead of failing', async () => {
    const report = await buildScorecard({ ...options, signups: '/nonexistent/result.json' }, deps({
      hasGscKey: () => false,
      fetchDeployRuns: () => ({ runs: null, truncated: false, error: 'gh api: HTTP 404' }),
      readLiveVersion: async () => null,
    }))
    expect(report.sources.gsc).toMatchObject({ available: false, reason: expect.stringContaining('no Search Console key') })
    expect(report.sources.ship.method).toContain('the commit\'s date (gh api: HTTP 404)')
    expect(report.sources.signups).toMatchObject({ available: false, reason: expect.stringContaining('ENOENT') })
    expect(report.pages[0].ship).toMatchObject({ shipped: true, source: 'commit', date: '2026-10-19' })
  })

  it('keeps a deploy date an earlier scorecard found for the same commit, without asking GitHub again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'scorecard-previous-'))
    try {
      const previous = join(dir, '2026-11-01.json')
      writeFileSync(previous, JSON.stringify({ pages: [{ url: '/features/example', ship: { shipped: true, source: 'deploy', commit: 'SHIPSHA', date: '2026-10-21' } }] }))
      const report = await buildScorecard({ ...options, previous }, deps({ fetchDeployRuns: () => { throw new Error('GitHub must not be asked') } }))
      expect(report.pages[0].ship).toMatchObject({ shipped: true, source: 'deploy', date: '2026-10-21' })
      expect(report.sources.ship.deploys).toEqual({ lookedUp: 0, reused: 1, errors: [] })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // It reads the real registry, provenance inventory and answer-share files, so it gets more than the 5 s default on a loaded machine.
  it('never fails: it runs offline on this repository and resolves to exit code 0', async () => {
    const written: string[] = []
    const { exitCode, output } = await main(['--offline', '--json', '--today', '2026-10-16'], { stdout: { write: (text: string) => written.push(text) } })
    expect(exitCode).toBe(0)
    const json = JSON.parse(output)
    expect(json.error).toBeUndefined()
    expect(json.schema).toBe('formy-launch-scorecard/v1')
    expect(Array.isArray(json.pages)).toBe(true)
    expect(written.join('')).toBe(output)
  }, 30_000)

  it('turns its own crash into the report', async () => {
    const { exitCode, output } = await main(['--offline'], { stdout: { write: () => true }, deps: { briefs: { entries: null, problems: [] } } })
    expect(exitCode).toBe(0)
    expect(output).toContain('The launch scorecard could not run')
  })
})

describe('the wiring', () => {
  it('runs weekly in seo-nightly.yml as a job that cannot fail the workflow', () => {
    const workflow = readFileSync(join(repoRoot, '.github/workflows/seo-nightly.yml'), 'utf8')
    const job = workflow.slice(workflow.indexOf('\n  launch-scorecard:'))
    expect(job).toMatch(/^\s+continue-on-error: true$/m)
    expect(job).toContain('node client/scripts/seo/launch-scorecard.mjs')
    expect(job).toContain('fetch-depth: 0')
  })

  it('reads signups through an aggregate-only production snippet', () => {
    const snippet = readFileSync(join(repoRoot, 'infra/prod-readonly/snippets/launch-signups.php'), 'utf8')
    expect(snippet).toContain("->select(['users.created_at', 'users.first_landing_page', 'users.signup_ref'])")
    expect(snippet).not.toMatch(/users\.(email|name|id)\b/)
    expect(snippet).toContain("$credited = ['partner', 'referral']")
  })
})
