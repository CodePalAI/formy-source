import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DEFAULTS,
  buildDumps,
  createCaptureRun,
  describeExtraction,
  dumpFolderName,
  fileNamesFor,
  formatCtr,
  formatNumber,
  findDataEndDate,
  makeClient,
  pullWindow,
  renderWindowSummary,
  replayCapture,
  resolveWindows,
  shiftDate,
  toGscCsv,
  windowSummary,
} from '../../scripts/seo-gsc-pull.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const pullScript = resolve(clientRoot, 'scripts/seo-gsc-pull.mjs')
const opportunityLoop = resolve(clientRoot, 'scripts/seo-opportunity-loop.mjs')

// Outside the repository. A capture directory under client/data/seo/gsc sat in
// the tree other suites walk while this one runs: the symlink test below made
// no-upstream-brand.test.ts loop until ENAMETOOLONG when the two collected
// together. The script treats a path outside the repository like an ignored one.
function createTestDirectory(prefix: string) {
  return mkdtempSync(join(tmpdir(), `formy-gsc-pull-${prefix}`))
}

type Row = { key: string, clicks: number, impressions: number, ctr: number, position: number }

const row = (key: string, clicks: number, impressions: number, position: number): Row => ({
  key,
  clicks,
  impressions,
  ctr: impressions ? clicks / impressions : 0,
  position,
})

const pullFor = (label: string, days: number, startDate: string, endDate: string, queries: Row[], pages: Row[]) => ({
  window: { label, days, startDate, endDate },
  queries,
  pages,
  totals: null,
})

const OPTS = {
  property: 'sc-domain:formy.co.il',
  country: 'isr',
  searchType: 'web',
  dataState: 'final',
  baseWindow: 28,
  now: '2026-07-30T00:00:00.000Z',
  today: '2026-07-30',
  includeQueryPages: false,
}

describe('GSC weekly pull — window arithmetic', () => {
  it('builds inclusive, non-overlapping windows ending on the data end date', () => {
    const windows = resolveWindows('2026-07-27')
    const byLabel = Object.fromEntries(windows.map((w) => [w.label, w]))

    // Search Console ranges are inclusive on both ends: 28 days ending 07-27 starts 06-30.
    expect(byLabel['7d']).toMatchObject({ startDate: '2026-07-21', endDate: '2026-07-27' })
    expect(byLabel['28d']).toMatchObject({ startDate: '2026-06-30', endDate: '2026-07-27' })
    expect(byLabel['90d']).toMatchObject({ startDate: '2026-04-29', endDate: '2026-07-27' })

    // The previous 28d window must end the day BEFORE the current one starts.
    expect(byLabel['28d-prev']).toMatchObject({ startDate: '2026-06-02', endDate: '2026-06-29' })
    expect(shiftDate(byLabel['28d-prev'].endDate, 1)).toBe(byLabel['28d'].startDate)
  })

  it('keeps every window exactly the requested number of days', () => {
    const days = (start: string, end: string) =>
      Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1
    for (const w of resolveWindows('2026-07-27')) {
      expect(days(w.startDate, w.endDate)).toBe(w.days)
    }
  })

  it('adds an equal-length previous7 with adjacent dates and matching weekdays only when requested', () => {
    const windows = resolveWindows('2026-09-12', { includePrevious7: true })
    expect(windows).toEqual([
      { label: '7d', days: 7, startDate: '2026-09-06', endDate: '2026-09-12' },
      { label: '28d', days: 28, startDate: '2026-08-16', endDate: '2026-09-12' },
      { label: '90d', days: 90, startDate: '2026-06-15', endDate: '2026-09-12' },
      { label: '28d-prev', days: 28, startDate: '2026-07-19', endDate: '2026-08-15' },
      { label: '7d-prev', days: 7, startDate: '2026-08-30', endDate: '2026-09-05' },
    ])
    const current = windows[0]
    const previous = windows[4]
    const currentDates = Array.from({ length: current.days }, (_, index) => shiftDate(current.startDate, index))
    const previousDates = Array.from({ length: previous.days }, (_, index) => shiftDate(previous.startDate, index))
    expect(currentDates.at(-1)).toBe(current.endDate)
    expect(previousDates.at(-1)).toBe(previous.endDate)
    expect(previousDates.filter((date) => currentDates.includes(date))).toEqual([])
    expect(shiftDate(previous.endDate, 1)).toBe(current.startDate)
    for (let index = 0; index < 7; index++) {
      expect(shiftDate(previousDates[index], 7)).toBe(currentDates[index])
      expect(new Date(`${previousDates[index]}T00:00:00Z`).getUTCDay())
        .toBe(new Date(`${currentDates[index]}T00:00:00Z`).getUTCDay())
    }
    expect(resolveWindows('2026-09-12')).toEqual(windows.slice(0, 4))
    expect(resolveWindows('2026-09-12', { baseWindow: 7, includePrevious7: true })
      .filter((window) => window.label === '7d-prev')).toHaveLength(1)
  })

  it('rejects a malformed end date instead of dating a dump wrongly', () => {
    expect(() => resolveWindows('27/07/2026')).toThrow(/Invalid end date/)
    expect(() => resolveWindows('2026-02-30')).toThrow(/Invalid end date/)
    expect(() => resolveWindows('2026-13-01')).toThrow(/Invalid end date/)
    expect(() => resolveWindows('2026-07-27', { windows: [0] })).toThrow(/positive integers/)
  })

  it('keeps calendar boundaries and leap days inclusive', () => {
    expect(resolveWindows('2024-03-01')[0].startDate).toBe('2024-02-24')
    expect(resolveWindows('2026-01-01')[1].startDate).toBe('2025-12-05')
    expect(shiftDate('2024-03-01', -1)).toBe('2024-02-29')
  })
})

describe('GSC weekly pull — CSV compatibility with the Search Console export', () => {
  it('renders numbers exactly like the UI export (2dp, trailing zeros trimmed)', () => {
    expect(formatNumber(17.0612)).toBe('17.06')
    expect(formatNumber(9.9)).toBe('9.9')
    expect(formatNumber(32)).toBe('32')
    expect(formatCtr(0)).toBe('0%')
    expect(formatCtr(0.0026)).toBe('0.26%')
    expect(formatCtr(0.5732)).toBe('57.32%')
  })

  it('writes the GSC header and sorts by clicks then impressions', () => {
    const csv = toGscCsv([
      row('טופס 101', 0, 900, 42),
      row('formy', 47, 82, 17.06),
      row('טופס 101 להדפסה', 4, 1543, 9.9),
    ], 'query')
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('Top queries,Clicks,Impressions,CTR,Position')
    expect(lines[1]).toBe('formy,47,82,57.32%,17.06')
    expect(lines[2]).toBe('טופס 101 להדפסה,4,1543,0.26%,9.9')
    expect(lines[3]).toBe('טופס 101,0,900,0%,42')
    expect(toGscCsv([], 'page').trim()).toBe('Top pages,Clicks,Impressions,CTR,Position')
  })

  it('quotes queries containing commas so the row does not split', () => {
    const csv = toGscCsv([row('טופס 101, 2026', 1, 10, 5)], 'query')
    expect(csv).toContain('"טופס 101, 2026",1,10,10%,5')
  })

  it('derives CSV CTR from the displayed counts and leaves zero-denominator CTR unavailable', () => {
    expect(toGscCsv([{ ...row('synthetic', 1, 10, 5), ctr: 0.8 }], 'query')).toContain('synthetic,1,10,10%,5')
    expect(toGscCsv([row('empty', 0, 0, 5)], 'query')).toContain('empty,0,0,,5')
  })
})

describe('GSC weekly pull — dump layout the existing loop discovers', () => {
  const pulls = [
    pullFor('7d', 7, '2026-07-21', '2026-07-27', [row('טופס 101 להדפסה', 1, 400, 9.4)], [row('https://formy.co.il/templates/form-101', 1, 380, 9.4)]),
    pullFor('28d', 28, '2026-06-30', '2026-07-27', [row('טופס 101 להדפסה', 4, 1779, 9.4)], [row('https://formy.co.il/templates/form-101', 4, 1700, 9.4)]),
    pullFor('90d', 90, '2026-04-29', '2026-07-27', [row('טופס 101 להדפסה', 9, 4200, 10.2)], [row('https://formy.co.il/templates/form-101', 9, 4000, 10.2)]),
    pullFor('28d-prev', 28, '2026-06-02', '2026-06-29', [row('טופס 101 להדפסה', 3, 1346, 9.9)], [row('https://formy.co.il/templates/form-101', 3, 1300, 9.9)]),
  ]

  it('reserves Queries.csv/Pages.csv for the 28d window so findCsv picks it', () => {
    expect(fileNamesFor('28d')).toEqual({ query: 'Queries.csv', page: 'Pages.csv' })
    // The loop's findCsv picks the SHORTEST matching name — every other window
    // must therefore produce a longer file name than the canonical pair.
    for (const label of ['7d', '90d', '28d-prev', '7d-prev']) {
      const names = fileNamesFor(label)
      expect(names.query.length).toBeGreaterThan('Queries.csv'.length)
      expect(names.page.length).toBeGreaterThan('Pages.csv'.length)
    }
  })

  it('emits the current dump plus the previous 28d window as its own dated dump', () => {
    const dumps = buildDumps(pulls, OPTS)
    expect(dumps.map((d) => d.dir)).toEqual(['2026-07-27-28d', '2026-06-29-28d'])
    expect(dumps[0].role).toBe('current')
    expect(dumps[1].role).toBe('previous')

    expect(Object.keys(dumps[0].files).sort()).toEqual([
      '28d-pages-prev.csv', '28d-queries-prev.csv', '7d-pages.csv', '7d-queries.csv',
      '90d-pages.csv', '90d-queries.csv', 'Pages.csv', 'Queries.csv', 'manifest.json',
    ])
    expect(Object.keys(dumps[1].files).sort()).toEqual(['Pages.csv', 'Queries.csv', 'manifest.json'])

    // Queries.csv in each dump must carry that dump's own window.
    expect(dumps[0].files['Queries.csv']).toContain('1779')
    expect(dumps[1].files['Queries.csv']).toContain('1346')

    // The previous dump's manifest must describe the files it actually wrote.
    const prevManifest = JSON.parse(dumps[1].files['manifest.json'])
    expect(prevManifest.windows['28d']).toMatchObject({
      startDate: '2026-06-02',
      endDate: '2026-06-29',
      files: { query: 'Queries.csv', page: 'Pages.csv' },
    })
  })

  it('records the exact window and filters in a manifest so a report is traceable', () => {
    const manifest = JSON.parse(buildDumps(pulls, OPTS)[0].files['manifest.json'])
    expect(manifest.property).toBe('sc-domain:formy.co.il')
    expect(manifest.country).toBe('isr')
    expect(manifest.searchType).toBe('web')
    expect(manifest.windows['28d']).toMatchObject({ startDate: '2026-06-30', endDate: '2026-07-27', days: 28 })
    expect(manifest.windows['28d'].queries).toMatchObject({ rows: 1, clicks: 4, impressions: 1779 })
    expect(manifest.schemaVersion).toBe(2)
    expect(manifest.ctrUnit).toBe('fraction')
    expect(manifest.caveats.join(' ')).toMatch(/does not establish its cause/)
    expect(manifest.caveats.join(' ')).toMatch(/Positive completed billing records alone do not prove captured cash/)
    expect(manifest.windows['28d']).not.toHaveProperty('daily')
    expect(manifest.windows['28d'].extraction.datasets).not.toHaveProperty('daily')
  })

  it('keeps previous7 inside the current dump without replacing the loop baseline', () => {
    const previous7 = pullFor('7d-prev', 7, '2026-07-14', '2026-07-20', [row('previous seven', 2, 800, 10)], [])
    const dumps = buildDumps([...pulls, previous7], { ...OPTS, includePrevious7: true })
    expect(dumps.map((dump) => dump.dir)).toEqual(['2026-07-27-28d', '2026-06-29-28d'])
    expect(dumps[0].files['7d-prev-queries.csv']).toBe(toGscCsv(previous7.queries, 'query'))
    const manifest = JSON.parse(dumps[0].files['manifest.json'])
    expect(manifest.windows['7d-prev']).toMatchObject({
      ...previous7.window,
      files: { query: '7d-prev-queries.csv', page: '7d-prev-pages.csv' },
      queries: { rows: 1, clicks: 2, impressions: 800 },
    })
    expect(dumps[1].files['Queries.csv']).toBe(toGscCsv(pulls[3].queries, 'query'))
  })

  it('fails loudly when the base window is missing rather than writing a half dump', () => {
    expect(() => buildDumps(pulls.filter((p) => p.window.label !== '28d'), OPTS)).toThrow(/No 28d window/)
  })

  it.each([false, true])('feeds seo:gsc:loop a real 28d-vs-28d ΔImpressions baseline (optional datasets=%s)', (includeDaily) => {
    const dir = createTestDirectory('unit-pull-')
    const withDaily = [
      ...pulls,
      pullFor('7d-prev', 7, '2026-07-14', '2026-07-20', [row('טופס 101 להדפסה', 2, 9999, 10)], []),
    ].map((pull) => ({ ...pull, daily: [{ ...row(pull.window.endDate, 5, 50, 8), keys: [pull.window.endDate] }] }))
    try {
      for (const dump of buildDumps(includeDaily ? withDaily : pulls, OPTS)) {
        mkdirSync(join(dir, dump.dir), { recursive: true })
        for (const [name, contents] of Object.entries(dump.files)) {
          writeFileSync(join(dir, dump.dir, name), contents as string, 'utf8')
        }
      }

      const out = execFileSync(
        process.execPath,
        [opportunityLoop, '--json', '--gsc-dir', dir, '--min-impressions', '20'],
        { cwd: clientRoot, encoding: 'utf8' },
      )
      const result = JSON.parse(out)

      expect(result.ok).toBe(true)
      expect(result.meta.latest).toBe('2026-07-27-28d')
      expect(result.meta.prev).toBe('2026-06-29-28d')

      const q = result.queries.find((r: { term: string }) => r.term === 'טופס 101 להדפסה')
      // 1779 - 1346: a genuine 28d-over-28d delta, not a window-length artefact.
      expect(q.deltaImpressions).toBe(433)
      expect(q.canonical).toBe('/templates/form-101')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('GSC weekly pull — safety rails', () => {
  let outDir: string

  beforeEach(() => {
    outDir = createTestDirectory('unit-out-')
  })

  afterEach(() => {
    rmSync(outDir, { recursive: true, force: true })
  })

  // The key must never be read from the repo, so every run here points
  // GSC_SA_KEY_FILE at a path that does not exist.
  const env = () => ({
    ...process.env, GSC_SA_KEY_JSON: '',
    GSC_SA_KEY_FILE: join('/nonexistent-gsc-test-keys', basename(outDir), 'missing-key.json'),
  })

  const runPull = (args: string[]) => execFileSync(
    process.execPath,
    [pullScript, ...args],
    { cwd: clientRoot, encoding: 'utf8', env: env() },
  )

  const stderrOf = (args: string[]) => {
    try {
      runPull(args)
    } catch (err) {
      return String((err as { stderr?: string }).stderr ?? '')
    }
    return ''
  }

  it('defaults the key path outside the repository', () => {
    expect(DEFAULTS.keyFile).toMatch(/\.config\/formy\/gsc-sa\.json$/)
    expect(DEFAULTS.keyFile.startsWith(resolve(clientRoot, '..'))).toBe(false)
  })

  it('plans the pull without credentials or network in --dry-run', () => {
    const plan = JSON.parse(runPull(['--dry-run', '--json', '--end-date', '2026-07-27', '--out-dir', outDir, '--allow-tracked-out']))
    expect(plan.dryRun).toBe(true)
    expect(plan.windows.map((w: { label: string }) => w.label)).toEqual(['7d', '28d', '90d', '28d-prev'])
    expect(plan).toMatchObject({ country: 'isr', searchType: 'web', dataState: 'final', includeQueryPages: false })
    expect(plan).not.toHaveProperty('includeDaily')
    expect(plan).not.toHaveProperty('includePrevious7')
  })

  it('shows opt-in scopes and rejects invalid pinned options before credentials', () => {
    const plan = JSON.parse(runPull(['--dry-run', '--json', '--no-country', '--include-query-pages']))
    expect(plan).toMatchObject({ country: null, includeQueryPages: true })
    expect(stderrOf(['--dry-run', '--end-date', '2026-02-30'])).toMatch(/Invalid end date/)
    expect(stderrOf(['--dry-run', '--country', 'Israel'])).toMatch(/three-letter/)
    expect(stderrOf(['--dry-run', '--data-state', 'hourly_all'])).toMatch(/not an hourly exporter/)
  })

  it('plans daily and previous7 independently without changing the default scope', () => {
    const planFor = (flags: string[]) => JSON.parse(runPull(['--dry-run', '--json', '--end-date', '2026-09-12', ...flags]))
    const daily = planFor(['--include-daily'])
    expect(daily).toMatchObject({ includeDaily: true, country: 'isr', dataState: 'final' })
    expect(daily.windows).toEqual(resolveWindows('2026-09-12'))
    expect(daily).not.toHaveProperty('includePrevious7')
    const previous = planFor(['--include-previous7'])
    expect(previous.windows).toEqual(resolveWindows('2026-09-12', { includePrevious7: true }))
    expect(previous).not.toHaveProperty('includeDaily')
    expect(planFor(['--include-daily', '--include-previous7', '--no-country', '--data-state', 'all']))
      .toMatchObject({ includeDaily: true, includePrevious7: true, country: null, dataState: 'all', windows: previous.windows })
  })
  it('refuses to write raw Search Console data into a path that is not gitignored', () => {
    expect(stderrOf(['--dry-run', '--json', '--out-dir', resolve(clientRoot, 'data/seo')])).toMatch(/not gitignored/)
    expect(stderrOf(['--json', '--allow-tracked-out', '--out-dir', resolve(clientRoot, 'data/seo')])).toMatch(/not gitignored/)
  })

  it('accepts the gitignored default dump directory', () => {
    const plan = JSON.parse(runPull(['--dry-run', '--json', '--end-date', '2026-07-27']))
    expect(plan.outDir).toBe(resolve(clientRoot, 'data/seo/gsc'))
  })

  it('reports a missing key with a fix instead of a stack trace', () => {
    const stderr = stderrOf(['--json', '--end-date', '2026-07-27'])
    expect(stderr).toMatch(/Service-account key not found/)
    expect(stderr).toMatch(/GSC_SA_KEY_FILE/)
  })

  it('refuses a key path inside the repository', () => {
    expect(stderrOf(['--json', '--end-date', '2026-07-27', '--key-file', 'gsc-sa.json']))
      .toMatch(/Refusing to read the service-account key from inside the repository/)
  })

  it('names dumps by window end date so a folder is self-describing', () => {
    expect(dumpFolderName('2026-07-27', 28)).toBe('2026-07-27-28d')
  })

  it('keeps raw dumps out of git', () => {
    const gitignore = readFileSync(resolve(clientRoot, '.gitignore'), 'utf8')
    expect(gitignore).toMatch(/^data\/seo\/gsc\/$/m)
  })
})

const apiRow = (keys: string[], clicks = 3, impressions = 40, position = 8) => ({
    keys, clicks, impressions, ctr: clicks / impressions, position,
  })
  const BODY = {
    startDate: '2026-07-27', endDate: '2026-07-27', dimensions: ['page'],
    type: 'web', dataState: 'final', aggregationType: 'byPage',
  }
  const response = (rows: ReturnType<typeof apiRow>[], aggregation: string | null = 'byPage') =>
    new Response(JSON.stringify({ rows, ...(aggregation ? { responseAggregationType: aggregation } : {}) }))

  describe('GSC request scope, dimensional keys and pagination', () => {
    afterEach(() => vi.restoreAllMocks())

    it.each(['isr', null])('keeps the full base scope identical for country=%s and pairs opt-in', async (country) => {
      const requests: Record<string, unknown>[] = []
      const fetchImpl = vi.fn(async (_url, init) => {
        const request = JSON.parse(init.body)
        requests.push(request)
        return response([apiRow(request.dimensions.map((dimension: string) => dimension === 'page' ? 'https://example.test/a' : 'query'))], request.aggregationType)
      })
      const fetchRows = makeClient({ property: 'sc-domain:example.test', token: 'synthetic', fetchImpl })
      const opts = { ...OPTS, property: 'sc-domain:example.test', country }
      const window = { label: '1d', days: 1, startDate: BODY.startDate, endDate: BODY.endDate }
      const pull = await pullWindow(fetchRows, window, opts)
      expect(requests).toHaveLength(3)
      expect(pull.queryPages).toBeNull()
      expect(pull).not.toHaveProperty('daily')
      expect(pull.extraction).not.toHaveProperty('daily')
      expect(describeExtraction(pull).datasets.queryPages.availability).toBe('not_requested')
      for (const request of requests) {
        expect(request).toMatchObject({ startDate: window.startDate, endDate: window.endDate, type: 'web', dataState: 'final', startRow: 0 })
        expect(request.dimensionFilterGroups).toEqual(country ? [{ filters: [{ dimension: 'country', operator: 'equals', expression: 'isr' }] }] : undefined)
      }
      expect(requests.map((request) => request.aggregationType)).toEqual(['byProperty', 'byPage', 'byProperty'])
      expect(requests[2].rowLimit).toBe(1)
      const paired = await pullWindow(fetchRows, window, { ...opts, includeQueryPages: true })
      expect(requests).toHaveLength(7)
      expect(requests[6].dimensions).toEqual(['query', 'page'])
      expect(paired.queryPages?.[0].keys).toEqual(['query', 'https://example.test/a'])
      expect(paired.extraction.queryPages?.responseAggregationType).toBe('byPage')
    })

    it.each([
      ['isr', 'final', 'web', 'byProperty'],
      [null, 'final', 'web', 'byProperty'],
      ['isr', 'all', 'web', 'byProperty'],
      [null, 'all', 'web', 'byProperty'],
      [null, 'final', 'discover', 'byPage'],
      [null, 'all', 'googleNews', 'byPage'],
    ])('requests daily rows for every window with country=%s, state=%s, type=%s', async (country, dataState, searchType, aggregation) => {
      const requests: Record<string, unknown>[] = []
      const fetchImpl = vi.fn(async (_url, init) => {
        const request = JSON.parse(init.body)
        requests.push(request)
        const keys = request.dimensions.map((dimension: string) =>
          dimension === 'date' ? request.startDate : dimension === 'page' ? 'https://example.test/a#section' : 'query')
        return response([apiRow(keys)], request.aggregationType)
      })
      const opts = { ...OPTS, property: 'sc-domain:example.test', country, dataState, searchType, includeDaily: true, includePrevious7: true }
      const windows = resolveWindows('2026-09-12', opts)
      const fetchRows = makeClient({ property: opts.property, token: '', fetchImpl })
      for (const window of windows) {
        const pull = await pullWindow(fetchRows, window, opts)
        expect(pull.daily).toEqual([{ ...row(window.startDate, 3, 40, 8), keys: [window.startDate] }])
        expect(pull.pages[0].key).toBe('https://example.test/a#section')
        expect(pull.extraction.daily?.responseAggregationType).toBe(aggregation)
        expect(describeExtraction(pull).comparisons.daily).toMatchObject({
          status: 'equal_returned_sums', sameAggregation: true, causeStatus: 'unestablished',
        })
        expect(pull.extraction.daily?.pagination.completeness).toBe('not_established')
      }
      expect(requests).toEqual(windows.flatMap((window) => {
        const scope = {
          startDate: window.startDate, endDate: window.endDate, type: searchType, dataState,
          ...(country ? { dimensionFilterGroups: [{ filters: [{ dimension: 'country', operator: 'equals', expression: country }] }] } : {}),
          startRow: 0,
        }
        return [
          { ...scope, dimensions: ['query'], aggregationType: aggregation, rowLimit: 25000 },
          { ...scope, dimensions: ['page'], aggregationType: 'byPage', rowLimit: 25000 },
          { ...scope, dimensions: [], aggregationType: aggregation, rowLimit: 1 },
          { ...scope, dimensions: ['date'], aggregationType: aggregation, rowLimit: 25000 },
        ]
      }))
      for (const [url] of fetchImpl.mock.calls) {
        expect(url).toBe('https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.test/searchAnalytics/query')
      }
    })

    it.each(['final', 'all'])('retains dated %s observations and metadata without filling missing dates', async (dataState) => {
      const opts = { ...OPTS, dataState, includeDaily: true }
      const window = resolveWindows('2026-09-14')[1]
      const dailyRows = [apiRow(['2026-09-12'], 0, 40), ...(dataState === 'all' ? [apiRow(['2026-09-14'], 2, 50)] : [])]
      const metadata = dataState === 'all' ? { firstIncompleteDate: '2026-09-13' } : null
      const fetchRows = makeClient({
        property: opts.property, token: '',
        fetchImpl: async (_url, init) => {
          const request = JSON.parse(init.body)
          return new Response(JSON.stringify({
            ...(request.dimensions[0] === 'date' ? { rows: dailyRows, metadata } : {}),
            responseAggregationType: request.aggregationType,
          }))
        },
      })
      const pull = await pullWindow(fetchRows, window, opts)
      const dump = buildDumps([pull], opts)[0]
      const manifest = JSON.parse(dump.files['manifest.json'])
      expect(manifest.dataState).toBe(dataState)
      expect(manifest.windows['28d'].files.daily).toBe('28d-daily-rows.json')
      expect(JSON.parse(dump.files['28d-daily-rows.json'])).toEqual(dailyRows.map((raw) => ({ ...raw, key: raw.keys[0] })))
      expect(pull.daily?.map((observation) => observation.key)).toEqual(dataState === 'all' ? ['2026-09-12', '2026-09-14'] : ['2026-09-12'])
      expect(manifest.windows['28d'].extraction.datasets.daily.requests[0].metadata).toEqual(metadata)
      expect(manifest.windows['28d'].extraction.datasets.daily.requests[0].request.dataState).toBe(dataState)
      expect(manifest.windows['28d'].totals).toBeNull()
      expect(windowSummary(pull).daily).toMatchObject({ rows: dailyRows.length, availability: 'available' })
    })

    it('preserves a recent7 aggregate decline alongside 28d growth without replacing totals with returned sums', async () => {
      const totalsByStart: Record<string, [number, number]> = {
        '2026-09-06': [295, 12377],
        '2026-08-16': [1357, 51043],
        '2026-06-15': [2442, 132278],
        '2026-07-19': [625, 39054],
        '2026-08-30': [398, 13402],
      }
      const opts = { ...OPTS, includeDaily: true, includePrevious7: true }
      const fetchRows = makeClient({
        property: opts.property, token: '',
        fetchImpl: async (_url, init) => {
          const request = JSON.parse(init.body)
          const keys = request.dimensions.map((dimension: string) =>
            dimension === 'date' ? request.startDate : dimension === 'page' ? 'https://example.test/a' : 'synthetic query')
          const [clicks, impressions] = keys.length ? [3, 40] : totalsByStart[request.startDate]
          return response([apiRow(keys, clicks, impressions)], request.aggregationType)
        },
      })
      const pulls = []
      for (const window of resolveWindows('2026-09-12', opts)) pulls.push(await pullWindow(fetchRows, window, opts))
      const windows = JSON.parse(buildDumps(pulls, opts)[0].files['manifest.json']).windows
      expect(windows['7d'].totals).toMatchObject({ clicks: 295, impressions: 12377 })
      expect(windows['7d-prev'].totals).toMatchObject({ clicks: 398, impressions: 13402 })
      expect((windows['7d'].totals.clicks / windows['7d-prev'].totals.clicks - 1) * 100).toBeCloseTo(-25.9, 1)
      expect((windows['28d'].totals.clicks / windows['28d-prev'].totals.clicks - 1) * 100).toBeCloseTo(117.1, 1)
      expect(windows['7d'].daily).toMatchObject({ rows: 1, clicks: 3, impressions: 40 })
      expect(windows['7d'].extraction.comparisons.daily).toMatchObject({
        status: 'observed_difference', aggregateMinusReturnedClicks: 292, sameAggregation: true, causeStatus: 'unestablished',
      })
    })

    it.each([{ rows: undefined }, { rows: [] }])('retains an absent/empty daily row set (%j) as unavailable, not zero-filled dates', async ({ rows }) => {
      const opts = { ...OPTS, includeDaily: true }
      const fetchRows = makeClient({
        property: opts.property, token: '',
        fetchImpl: async () => new Response(JSON.stringify({ rows })),
      })
      const pull = await pullWindow(fetchRows, resolveWindows('2026-09-12')[1], opts)
      const summary = windowSummary(pull)
      expect(pull.daily).toEqual([])
      expect(summary.daily).toEqual({ rows: 0, clicks: 0, impressions: 0, ctr: null, availability: 'no_rows_returned' })
      expect(summary.extraction.datasets.daily).toMatchObject({ availability: 'no_rows_returned', responseAggregationType: null })
      expect(summary.extraction.comparisons.daily).toMatchObject({
        status: 'unavailable', aggregateMinusReturnedClicks: null, aggregateMinusReturnedImpressions: null,
      })
      expect(JSON.parse(buildDumps([pull], opts)[0].files['28d-daily-rows.json'])).toEqual([])
      expect(renderWindowSummary(summary)).toContain('returned daily [aggregation unavailable]: unavailable (no_rows_returned)')
    })

    it.each(['2026-09-05', '2026-09-13', '2026-02-30', '2026-9-12'])('rejects invalid or out-of-window daily dates (%s)', async (date) => {
      const fetchRows = makeClient({
        property: OPTS.property, token: '',
        fetchImpl: async (_url, init) => {
          const request = JSON.parse(init.body)
          return response(request.dimensions[0] === 'date' ? [apiRow([date])] : [], request.aggregationType)
        },
      })
      await expect(pullWindow(fetchRows, resolveWindows('2026-09-12')[0], { ...OPTS, includeDaily: true }))
        .rejects.toThrow(/daily date is invalid or outside/)
    })

    it('discovers final dates using the same country/type scope without assuming the lag', async () => {
      const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) => response([apiRow(['2026-07-25']), apiRow(['2026-07-27'])], 'byProperty'))
      const fetchRows = makeClient({ property: OPTS.property, token: '', fetchImpl })
      expect(await findDataEndDate(fetchRows, OPTS)).toBe('2026-07-27')
      expect(JSON.parse(String(fetchImpl.mock.calls[0][1].body))).toMatchObject({
        startDate: '2026-07-10', endDate: '2026-07-30', dimensions: ['date'],
        dataState: 'final', type: 'web', aggregationType: 'byProperty',
        dimensionFilterGroups: [{ filters: [{ dimension: 'country', operator: 'equals', expression: 'isr' }] }],
      })
      const empty = makeClient({ property: OPTS.property, token: '', fetchImpl: async () => response([], 'byProperty') })
      await expect(findDataEndDate(empty, OPTS)).rejects.toThrow(/no dated rows/)
    })

    it.each(['short_page', 'empty_page', 'client_row_cap'])('records %s without claiming complete data', async (reason) => {
      const batches = [
        [apiRow(['a']), apiRow(['b'])],
        reason === 'empty_page' ? [] : [apiRow(['c'])],
      ]
      const fetchImpl = vi.fn(async () => response(batches.shift()!))
      const fetchRows = makeClient({ property: OPTS.property, token: '', fetchImpl, pageSize: 2, maxRows: reason === 'client_row_cap' ? 3 : 10 })
      const result = await fetchRows(BODY)
      expect(result.pagination).toMatchObject({ stopReason: reason, completeness: 'not_established' })
      expect(result.requests.map((record) => record.request.startRow)).toEqual([0, 2])
      expect(result.requests.map((record) => record.request.rowLimit)).toEqual([2, reason === 'client_row_cap' ? 1 : 2])
      expect(result.rows).toHaveLength(reason === 'empty_page' ? 2 : 3)
    })

    it('retries a transient response without appending its data or restarting the offset', async () => {
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(new Response('{"error":"quota"}', { status: 429 }))
        .mockResolvedValueOnce(response([apiRow(['a'])]))
      const wait = vi.fn(async () => {})
      const result = await makeClient({ property: OPTS.property, token: '', fetchImpl, wait })(BODY)
      expect(result.rows).toHaveLength(1)
      expect(result.requests.map((record) => record.status)).toEqual([429, 200])
      expect(result.requests.map((record) => record.request.startRow)).toEqual([0, 0])
      expect(wait).toHaveBeenCalledWith(1000)
    })

    it('rejects duplicates, unexpected aggregation and malformed values instead of inflating totals', async () => {
      const duplicate = makeClient({ property: OPTS.property, token: '', pageSize: 1, fetchImpl: async () => response([apiRow(['a'])]) })
      await expect(duplicate(BODY)).rejects.toThrow(/Duplicate dimension tuple/)
      const mismatch = makeClient({ property: OPTS.property, token: '', fetchImpl: async () => response([apiRow(['a'])], 'byProperty') })
      await expect(mismatch(BODY)).rejects.toThrow(/aggregation differs/)
      const invalidRows = [
        { rows: [{ keys: ['a'], impressions: 4, ctr: 0, position: 1 }] },
        { rows: [{ ...apiRow(['a']), clicks: null }] },
        { rows: [apiRow(['a', 'extra'])] },
        { rows: null },
      ]
      for (const data of invalidRows) {
        const fetchRows = makeClient({ property: OPTS.property, token: '', fetchImpl: async () => new Response(JSON.stringify(data)) })
        await expect(fetchRows(BODY)).rejects.toThrow(/metric|keys|rows/)
      }
    })

    it('records absent server aggregation as unknown, not the requested value', async () => {
      const result = await makeClient({ property: OPTS.property, token: '', fetchImpl: async () => response([apiRow(['a'])], null) })(BODY)
      expect(result.responseAggregationType).toBeNull()
      expect(result.requests[0].responseAggregationType).toBeNull()
    })
  })

  describe('GSC reports separate returned rows, totals and unavailable observations', () => {
    it('uses matching impressions for CTR, including sums larger than property totals', () => {
      const pull = {
        ...pullFor('28d', 28, '2026-06-30', '2026-07-27', [row('a', 1, 10, 4), row('b', 9, 190, 10)], [row('https://example.test/', 12, 200, 10)]),
        totals: row('', 20, 100, 5),
      }
      const summary = windowSummary(pull)
      expect(summary.queries.ctr).toBe(0.05)
      expect(summary.pages.ctr).toBe(0.06)
      expect(summary.totals?.ctr).toBe(0.2)
      expect(summary.extraction.comparisons.pages.aggregateMinusReturnedImpressions).toBe(-100)
      const text = renderWindowSummary(summary)
      expect(text).toContain('12 clicks / 200 impressions; CTR 6%')
      expect(text).toContain('20 clicks / 100 impressions; CTR 20%')
      expect(text).toContain('cause unestablished')
      expect(summary.extraction.comparisons.pages.sameAggregation).toBeNull()
    })

    it('distinguishes no rows, not requested, missing totals and an observed zero-click row', () => {
      const empty = pullFor('28d', 28, '2026-06-30', '2026-07-27', [], [])
      const summary = windowSummary(empty)
      expect(summary.totals).toBeNull()
      expect(summary.queries.ctr).toBeNull()
      expect(summary.extraction.datasets.pages.availability).toBe('no_rows_returned')
      expect(summary.extraction.datasets.queryPages.availability).toBe('not_requested')
      expect(summary.extraction.comparisons.pages).toMatchObject({
        status: 'unavailable', aggregateMinusReturnedClicks: null, aggregateMinusReturnedImpressions: null,
      })
      expect(renderWindowSummary(summary)).toContain('unavailable (no_rows_returned)')
      const zero = windowSummary({ ...empty, pages: [row('https://example.test/a', 0, 40, 6)] })
      expect(zero.extraction.datasets.pages.availability).toBe('available')
      expect(zero.pages.ctr).toBe(0)
    })

    it('does not call equal returned sums complete and surfaces the client cap', () => {
      const metric = row('a', 2, 30, 8)
      const pull = {
        ...pullFor('28d', 28, '2026-06-30', '2026-07-27', [metric], [metric]),
        totals: metric,
        extraction: { pages: { requests: [], responseAggregationType: 'byPage', pagination: { stopReason: 'client_row_cap' } } },
      }
      const summary = windowSummary(pull)
      expect(summary.extraction.comparisons.pages.status).toBe('equal_returned_sums')
      expect(renderWindowSummary(summary)).toContain('client row cap reached')
      expect(renderWindowSummary(summary)).toContain('not proof of complete data')
    })

    it('keeps legacy baseline labels honest without importing its live collector', () => {
      const baseline = readFileSync(resolve(clientRoot, 'scripts/seo/gsc-baseline.mjs'), 'utf8')
      expect(baseline).toContain('no matching returned Israel/web page row')
      expect(baseline).toContain('legacy extraction provenance is unavailable')
      expect(baseline).not.toContain('rows Google considers privacy-sensitive or low volume')
      expect(baseline).not.toContain('earned zero impressions')
      expect(baseline).not.toContain('lower than totals above by design')
    })
  })

  describe('GSC immutable capture and independent offline replay', () => {
    let directory: string
    beforeEach(() => { directory = createTestDirectory('unit-capture-') })
    afterEach(() => {
      vi.unstubAllGlobals()
      rmSync(directory, { recursive: true, force: true })
    })

    async function captureFixture({
      discovery = false, paired = true, retry = false, daily = false, previous7 = false,
      country = OPTS.country as string | null, dataState = OPTS.dataState,
    } = {}) {
      const opts = {
        ...OPTS, property: 'sc-domain:example.test', includeQueryPages: paired, country, dataState,
        ...(daily ? { includeDaily: true } : {}),
        ...(previous7 ? { includePrevious7: true } : {}),
      }
      const capture = createCaptureRun(directory, opts, discovery ? null : '2026-07-27')
      const bytes: string[] = []
      let calls = 0
      const fetchRows = makeClient({
        property: opts.property, token: 'synthetic-not-retained', recordResponse: capture.recordResponse,
        wait: async () => {},
        fetchImpl: async (_url, init) => {
          const request = JSON.parse(init.body)
          const keys = request.dimensions.map((dimension: string) => dimension === 'date'
            ? (request.endDate === opts.today ? '2026-07-27' : request.endDate)
            : dimension === 'page' ? 'https://example.test/a' : 'synthetic query')
          const raw = retry && calls++ === 0 ? '{"error":"transient"}' : `${JSON.stringify({
            rows: [apiRow(keys, request.dimensions.length ? 3 : 8, request.dimensions.length ? 40 : 100)],
            responseAggregationType: request.aggregationType,
            metadata: { fixture: true, ...(dataState === 'all' ? { firstIncompleteDate: '2026-07-27' } : {}) },
          }, null, 4)}\n`
          bytes.push(raw)
          return new Response(raw, { status: raw.includes('transient') ? 503 : 200 })
        },
      })
      const endDate = discovery ? await findDataEndDate(fetchRows, opts) : '2026-07-27'
      const pulls = []
      for (const window of resolveWindows(endDate, opts)) pulls.push(await pullWindow(fetchRows, window, opts))
      capture.finish('completed')
      return { capture, opts, pulls, bytes }
    }

    it.each([false, true])('preserves exact bytes and replays all scopes without network (date discovery=%s)', async (discovery) => {
      const { capture, opts, pulls, bytes } = await captureFixture({ discovery, retry: true })
      const manifest = JSON.parse(readFileSync(join(capture.directory, 'capture.json'), 'utf8'))
      expect(manifest.records).toHaveLength(discovery ? 18 : 17)
      manifest.records.forEach((record: { responseFile: string, responseSha256: string }, index: number) => {
        const raw = readFileSync(join(capture.directory, record.responseFile))
        expect(raw.toString()).toBe(bytes[index])
        expect(createHash('sha256').update(raw).digest('hex')).toBe(record.responseSha256)
      })
      expect(JSON.stringify(manifest)).not.toMatch(/synthetic-not-retained|Authorization|private_key/)
      const network = vi.fn(() => { throw new Error('Network forbidden during replay') })
      vi.stubGlobal('fetch', network)
      const replay = await replayCapture(capture.directory)
      expect(replay.pulls.map(windowSummary)).toEqual(pulls.map(windowSummary))
      expect(network).not.toHaveBeenCalled()
      const original = buildDumps(pulls, { ...opts, captureDirectory: capture.directory })
      expect(buildDumps(replay.pulls, replay.opts)).toEqual(original)
      expect(original[0].files['28d-query-page-rows.json']).toContain('"synthetic query"')
      expect(original[1].files['28d-query-page-rows.json']).toContain('"https://example.test/a"')
      const next = createCaptureRun(directory, opts, '2026-07-27')
      expect(next.directory).not.toBe(capture.directory)
      expect(readFileSync(join(capture.directory, manifest.records[0].responseFile), 'utf8')).toBe(bytes[0])
    })

    it.each([
      { daily: true, previous7: false },
      { daily: false, previous7: true },
      { daily: true, previous7: true },
    ])('captures and replays optional datasets with hashes and original dates: %j', async (options) => {
      const { capture, opts, pulls } = await captureFixture({ ...options, country: null, dataState: 'all' })
      const manifest = JSON.parse(readFileSync(join(capture.directory, 'capture.json'), 'utf8'))
      expect(manifest.options.country).toBeNull()
      expect(manifest.options.includeDaily).toBe(options.daily || undefined)
      expect(manifest.options.includePrevious7).toBe(options.previous7 || undefined)
      expect(manifest.records).toHaveLength((options.previous7 ? 5 : 4) * (options.daily ? 5 : 4))
      const original = buildDumps(pulls, { ...opts, captureDirectory: capture.directory })
      const dumpManifest = JSON.parse(original[0].files['manifest.json'])
      expect(dumpManifest.country).toBeNull()
      expect(dumpManifest.dataState).toBe('all')
      for (const pull of pulls) {
        expect(dumpManifest.windows[pull.window.label].extraction).toEqual(describeExtraction(pull))
        if (!options.daily) continue
        const dataset = dumpManifest.windows[pull.window.label].extraction.datasets.daily
        expect(dataset).toEqual(describeExtraction(pull).datasets.daily)
        expect(dataset.requests).toHaveLength(1)
        const record = dataset.requests[0]
        expect(record.request).toEqual({
          startDate: pull.window.startDate, endDate: pull.window.endDate, type: 'web', dataState: 'all',
          dimensions: ['date'], aggregationType: 'byProperty', rowLimit: 25000, startRow: 0,
        })
        expect(record.metadata.firstIncompleteDate).toBe('2026-07-27')
        expect(record).toEqual(manifest.records.find((captured: { requestFile: string }) => captured.requestFile === record.requestFile))
        for (const kind of ['request', 'response']) {
          const bytes = readFileSync(join(capture.directory, record[`${kind}File`]))
          expect(createHash('sha256').update(bytes).digest('hex')).toBe(record[`${kind}Sha256`])
        }
        const responseBody = JSON.parse(readFileSync(join(capture.directory, record.responseFile), 'utf8'))
        const dailyFile = dumpManifest.windows[pull.window.label].files.daily
        expect(JSON.parse(original[0].files[dailyFile])).toEqual(responseBody.rows.map((raw: { keys: string[] }) => ({ ...raw, key: raw.keys[0] })))
      }
      if (options.daily) {
        const previous = JSON.parse(original[1].files['manifest.json'])
        expect(previous.windows['28d'].files.daily).toBe('28d-daily-rows.json')
        expect(JSON.parse(original[1].files['28d-daily-rows.json'])).toEqual(pulls[3].daily)
        expect(previous.windows['28d'].extraction.datasets.daily.requests[0].request).toMatchObject({
          startDate: '2026-06-02', endDate: '2026-06-29', dimensions: ['date'],
        })
      }
      const network = vi.fn(() => { throw new Error('Network forbidden during replay') })
      vi.stubGlobal('fetch', network)
      const replay = await replayCapture(capture.directory)
      expect(replay.pulls.map(windowSummary)).toEqual(pulls.map(windowSummary))
      expect(buildDumps(replay.pulls, replay.opts)).toEqual(original)
      expect(network).not.toHaveBeenCalled()
    })

    it('replays the CLI without credentials, and keeps default paired extraction unavailable', async () => {
      const { capture } = await captureFixture({ paired: false })
      const result = JSON.parse(execFileSync(process.execPath, [pullScript, '--replay', capture.directory, '--json'], {
        cwd: clientRoot, encoding: 'utf8', env: { ...process.env, GSC_SA_KEY_JSON: 'invalid-json', GSC_SA_KEY_FILE: '/missing-key' },
      }))
      expect(result.replay).toBe(true)
      expect(result.windows[1].queryPages).toBeNull()
      expect(result.windows[1].extraction.datasets.queryPages.availability).toBe('not_requested')
      expect(result.windows.map((window: { label: string }) => window.label)).toEqual(['7d', '28d', '90d', '28d-prev'])
      expect(result.windows[1]).not.toHaveProperty('daily')
      expect(result.windows[1].extraction.datasets).not.toHaveProperty('daily')
    })

    it.each(['includeDaily', 'includePrevious7'])('rejects invalid or removed recorded %s options', async (option) => {
      const { capture } = await captureFixture({ daily: true, previous7: true })
      const file = join(capture.directory, 'capture.json')
      const manifest = JSON.parse(readFileSync(file, 'utf8'))
      for (const invalid of [null, 'true', 1]) {
        manifest.options[option] = invalid
        writeFileSync(file, JSON.stringify(manifest))
        await expect(replayCapture(capture.directory)).rejects.toThrow(/Invalid optional capture options/)
      }
      manifest.options[option] = false
      writeFileSync(file, JSON.stringify(manifest))
      await expect(replayCapture(capture.directory)).rejects.toThrow(/scope\/order|unconsumed requests/)
    })

    it.each(['request', 'response'])('rejects altered daily %s bytes instead of trusting derived rows', async (kind) => {
      const { capture } = await captureFixture({ daily: true })
      const manifest = JSON.parse(readFileSync(join(capture.directory, 'capture.json'), 'utf8'))
      const record = manifest.records.find((entry: { request: { dimensions: string[] } }) => entry.request.dimensions[0] === 'date')
      writeFileSync(join(capture.directory, record[`${kind}File`]), '{}')
      await expect(replayCapture(capture.directory)).rejects.toThrow(/hash mismatch/)
    })

    it.each(['response', 'request', 'scope', 'property', 'partial'])('rejects %s corruption or unavailable provenance', async (kind) => {
      const { capture } = await captureFixture()
      const file = join(capture.directory, 'capture.json')
      const manifest = JSON.parse(readFileSync(file, 'utf8'))
      if (kind === 'response' || kind === 'request') {
        writeFileSync(join(capture.directory, manifest.records[0][`${kind}File`]), '{}')
      } else {
        if (kind === 'scope') manifest.options.country = 'usa'
        if (kind === 'property') manifest.options.property = 'sc-domain:different.test'
        if (kind === 'partial') manifest.state = 'failed'
        writeFileSync(file, JSON.stringify(manifest))
      }
      await expect(replayCapture(capture.directory)).rejects.toThrow(/hash mismatch|scope\/order|completed version-1/)
    })

    it('refuses capture output under a tracked repository path', () => {
      expect(() => createCaptureRun(resolve(clientRoot, 'data/seo'), { ...OPTS }, null)).toThrow(/not gitignored/)
    })

    it('refuses ignored symlinks into tracked output before retaining raw data', () => {
      const linked = join(directory, 'linked')
      symlinkSync(resolve(clientRoot, 'data/seo'), linked, 'dir')
      expect(() => createCaptureRun(linked, { ...OPTS }, null)).toThrow(/not gitignored/)
      symlinkSync(resolve(clientRoot, 'data/seo'), join(directory, 'captures'), 'dir')
      expect(() => createCaptureRun(directory, { ...OPTS }, null)).toThrow(/not gitignored/)
    })
  })
