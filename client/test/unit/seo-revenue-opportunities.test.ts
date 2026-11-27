import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildRevenueOpportunityReport, COHORT_METRICS, COHORT_SOURCE_VERSION, evidenceTimestamp, publicLanding,
} from '../../lib/seo/revenue-opportunity-report.js'
import { generateReport, loadPublicPaths, run } from '../../scripts/seo-revenue-opportunities.mjs'
import { createCaptureRun, makeClient, pullWindow, resolveWindows } from '../../scripts/seo-gsc-pull.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const script = join(clientRoot, 'scripts/seo-revenue-opportunities.mjs')
const roots: string[] = []
const scope = () => ({
  contract_version: COHORT_SOURCE_VERSION, label: 'current_28d',
  signup_from: '2026-01-01T08:00:00Z', signup_to_exclusive: '2026-01-29T08:00:00Z',
  observed_at: '2026-01-30T08:00:00Z',
  exclusion_policy: 'legacy-staff-blocked-test-domains-v1',
  acquisition_model: 'stored_first_touch', normalizer_version: null, landing_row_limit: 200,
})
const row = (landing = '/', channel = 'organic', extra = {}) => ({
  ...Object.fromEntries(Object.keys(COHORT_METRICS).map((key) => [key, 0])),
  label: 'current_28d', channel, landing, signups: 2, mature_d7_signups: 1,
  ...extra,
})
const cohorts = (rows = [row('/', 'organic', { published_form_as_of: 1 })]) => ({
  generated_at: scope().observed_at, read_only: 'on',
  reports: {
    cohort_by_landing: rows,
    cohort_by_channel: [...new Set(rows.map((entry) => entry.channel))].map((channel) => ({
      label: 'current_28d', channel,
      ...Object.fromEntries(Object.keys(COHORT_METRICS).map((key) => [
        key, rows.filter((entry) => entry.channel === channel).reduce((sum, entry) => sum + entry[key], 0),
      ])),
    })),
    signup_path_assists: [{ email: 'private-person@example.test', browser_id: 'private-browser' }],
  },
})
const gscRow = (keys: string[], clicks = 1, impressions = 10) => ({
  keys, key: keys[0] ?? '', clicks, impressions, ctr: clicks / impressions, position: 3,
})
const report = (source = cohorts(), search = {}) => buildRevenueOpportunityReport({
  scope: scope(), cohorts: source, gsc: search, publicPaths: loadPublicPaths(),
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-opportunity-'))
  roots.push(root)
  writeFileSync(join(root, 'cohorts.json'), JSON.stringify(cohorts()))
  writeFileSync(join(root, 'queries.json'), JSON.stringify({ cohort_by_landing: 'synthetic aggregate definition' }))
  const input = {
    schema_version: 1, cohorts_file: 'cohorts.json', cohort_queries_file: 'queries.json', cohort_scope: scope(),
  }
  writeFileSync(join(root, 'input.json'), JSON.stringify(input))
  return { root, input }
}

function retained(root: string, name: string, dimensions: string[], rows: ReturnType<typeof gscRow>[], override = {}) {
  const saved = {
    property: 'sc-domain:formy.co.il', fetchedAt: '2026-01-30T09:00:00Z',
    request: {
      startDate: '2026-01-01', endDate: '2026-01-28', type: 'web', dataState: 'final',
      startRow: 0, dimensionFilterGroups: [{ filters: [{ dimension: 'country', operator: 'equals', expression: 'isr' }] }],
      dimensions, rowLimit: dimensions.length ? 25000 : 1,
      aggregationType: dimensions.includes('page') ? 'byPage' : 'byProperty',
      ...override,
    },
    response: { rows, responseAggregationType: dimensions.includes('page') ? 'byPage' : 'byProperty' },
  }
  writeFileSync(join(root, `${name}.json`), JSON.stringify(saved))
  return saved
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('aggregate landing evidence', () => {
  it('reconciles all metrics including private buckets and keeps channel and raw alias observations', () => {
    const source = cohorts([
      row('/ai-form-builder', 'organic', { published_form_as_of: 1, positive_payment_as_of: 1 }),
      row('/features/ai-form-builder', 'social'),
      row('/forms/secret-private-slug', 'organic'),
    ])
    const result = report(source)
    expect(result.reconciliation.status).toBe('matched_independent_source_aggregates')
    for (const channel of result.reconciliation.by_channel) {
      for (const metric of Object.values(channel.metrics)) {
        expect(metric.source_total).toBe(metric.returned_landing_total)
        expect(metric.unallocated_residual).toBe(0)
      }
    }
    expect(result.pages).toHaveLength(1)
    const page = result.pages[0]
    expect(page.canonical_path).toBe('/features/ai-form-builder')
    expect(page.public_raw_paths).toEqual(['/ai-form-builder', '/features/ai-form-builder'])
    expect(page.raw_landing_cohorts).toHaveLength(2)
    expect(page.acquisition_channels.map((entry) => entry.channel)).toEqual(['organic', 'social'])
    expect(page.decision.band).toBe('investigate_observed_activation')
    expect(page.cohort.counts.historical_positive_original_record_accounts_as_of).toBe(1)
    expect(result.reconciliation.withheld_private_or_unknown_landing_totals.counts.signup_accounts).toBe(2)
    expect(JSON.stringify(result)).not.toMatch(/secret-private-slug|private-person|private-browser|positive_payment_as_of/)
    expect(result.financial_outcomes.captured_payment_accounts.value).toBeNull()
  })

  it('keeps the AI-assistant channel as its own channel rather than an unknown label', () => {
    const result = report(cohorts([
      row('/features/ai-form-builder', 'ai_assistant', { published_form_as_of: 1 }),
      row('/features/ai-form-builder', 'organic'),
    ]))

    expect(result.pages[0].acquisition_channels.map((entry) => entry.channel)).toEqual(['ai_assistant', 'organic'])
    expect(result.reconciliation.by_channel.map((entry) => entry.channel)).toEqual(['ai_assistant', 'organic'])
  })

  it('preserves zero maturity as unavailable while a mature measured zero remains zero', () => {
    const result = report()
    const cohort = result.pages[0].cohort
    expect(cohort.d30.historical_positive_original_record_accounts).toMatchObject({
      value: null, source_count: 0, status: 'unavailable', denominator: 0, reason: 'no_mature_accounts',
    })
    expect(cohort.d7.built_accounts).toMatchObject({ value: 0, denominator: 1, rate: 0 })
    expect(cohort.d7.published_accounts.status).toBe('unavailable')
    expect(cohort.d7.counterparty_completed_accounts.status).toBe('unavailable')
    expect(result.cohort_scope.normalizer_version.value).toBeNull()
  })

  it('uses qualitative evidence bands without inventing customer keyword joins or zero signups', () => {
    const result = report(cohorts([row()]), {
      pages: [gscRow(['https://formy.co.il/pricing'])],
      queryPages: [
        gscRow(['formy', 'https://formy.co.il/pricing'], 1),
        gscRow(['private-person@example.test', 'https://formy.co.il/pricing'], 0),
      ],
    })
    expect(result.pages.find((entry) => entry.canonical_path === '/')?.decision.band).toBe('investigate_observed_signup_demand')
    const pricing = result.pages.find((entry) => entry.canonical_path === '/pricing')
    expect(pricing.decision.band).toBe('search_only_observation')
    expect(pricing.cohort.value).toBeNull()
    expect(pricing.search.query_bands.brand_mention.clicks).toBe(1)
    expect(pricing.search.query_bands.no_brand_mention.clicks).toBe(0)
    expect(JSON.stringify(result)).not.toContain('private-person')
    expect(result.prohibited_inferences.click_to_signup_rate.value).toBeNull()
    expect(pricing.decision).not.toHaveProperty('score')
  })

  it('shows bounded-extraction residuals and withholds a recommendation on incomplete landings', () => {
    const source = cohorts([row(), row('/pricing')])
    source.reports.cohort_by_landing.pop()
    const result = report(source)
    expect(result.reconciliation.status).toBe('incomplete_returned_landings')
    expect(result.reconciliation.by_channel[0].metrics.signup_accounts.unallocated_residual).toBe(2)
    expect(result.pages[0].decision).toMatchObject({
      band: 'insufficient_coverage', recommendation: { value: null, reason: 'landing_counts_do_not_reconcile' },
    })

  })

  it.each([
    ['\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05e4\u05d5\u05e8\u05de\u05d9\u05e7\u05d4', false],
    ['\u05d1\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05dc\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05de\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05d5\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05d5\u05d1\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05d5\u05dc\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05d5\u05de\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['\u05d1-\u05e4\u05d5\u05e8\u05de\u05d9', true],
    ['"\u05e4\u05d5\u05e8\u05de\u05d9"', true],
    ['\u05d8\u05e4\u05d5\u05e8\u05de\u05d9', false],
    ['\u05e9\u05d1\u05e4\u05d5\u05e8\u05de\u05d9', false],
    ['\u05d1\u05d1\u05e4\u05d5\u05e8\u05de\u05d9', false],
    ['\u05e4\u05d5\u05e8\u05de\u05d9\u05dd', false],
    ['\u05e4\u05d5\u05e8\u05de\u05d9\u05b4', false],
    ['\u05e4\u05b9\u05d5\u05e8\u05de\u05d9', false],
    ['\u05e4\u05d5\u05e8\u05de\u05d9_guide', false],
    ['\u05e4\u05d5\u05e8\u05de\u05d9123', false],
    ['Formy', true],
    ['FORMY pricing', true],
    ['formy.co.il', true],
    ['compare-formy', true],
    ['platformy', false],
    ['formy123', false],
    ['formy_guide', false],
    ['formy\u00e9', false],
    ['\u00e9formy', false],
    ['formy\u0301', false],
    ['\u05d1formy', false],
    ['formy\u05e7', false],
    ['\u0661formy', false],
  ])('classifies complete Unicode brand tokens through the report: %s', (query, isBrand) => {
    const result = report(cohorts(), {
      queryPages: [gscRow([query, 'https://formy.co.il/'], 1, 2)],
    })
    const bands = result.pages[0].search.query_bands
    expect(bands[isBrand ? 'brand_mention' : 'no_brand_mention']).toMatchObject({
      rows: 1, clicks: 1, impressions: 2,
    })
    expect(bands[isBrand ? 'no_brand_mention' : 'brand_mention'].value).toBeNull()
    expect(result.pages[0].search.returned_query_page_pairs).toMatchObject({ clicks: 1, impressions: 2 })
    expect(result.pages[0].search).not.toHaveProperty('queries')
    expect(JSON.stringify(result)).not.toContain(JSON.stringify(query))
    expect(result.query_band_model).toMatchObject({
      version: 'formy-brand-tokens-v2',
      hebrew_prefixes: 'optional_vav_then_optional_bet_lamed_or_mem_only',
    })
  })

  it('never adds overlapping 90-day cohorts to the selected 28-day cohort', () => {
    const source = cohorts()
    source.reports.cohort_by_landing.push({ ...row(), label: 'current_90d' })
    source.reports.cohort_by_channel.push({ ...row(), label: 'current_90d' })
    expect(report(source).reconciliation.independent_cohort_totals.counts.signup_accounts).toBe(2)
  })

  it.each([
    ['negative', (source) => { source.reports.cohort_by_landing[0].signups = -1 }],
    ['missing', (source) => { delete source.reports.cohort_by_landing[0].built_form_d7 }],
    ['fraction', (source) => { source.reports.cohort_by_landing[0].built_form_d7 = 0.5 }],
    ['unsafe integer', (source) => { source.reports.cohort_by_landing[0].signups = Number.MAX_SAFE_INTEGER + 1 }],
    ['over denominator', (source) => { source.reports.cohort_by_landing[0].built_form_d7 = 2 }],
    ['duplicate', (source) => { source.reports.cohort_by_landing.push(source.reports.cohort_by_landing[0]) }],
    ['excess', (source) => { source.reports.cohort_by_channel[0].signups = 1 }],
    ['missing totals', (source) => { delete source.reports.cohort_by_channel }],
    ['impossible maturity', (source) => {
      source.reports.cohort_by_landing[0].mature_d30_signups = 1
      source.reports.cohort_by_channel[0].mature_d30_signups = 1
    }],
  ])('rejects %s cohort evidence', (_name, mutate) => {
    const source = cohorts()
    mutate(source)
    expect(() => report(source)).toThrow()
  })

  it.each([
    '/forms/secret', '/templates/unknown-person', 'https://outside.test/pricing',
    '//formy.co.il/pricing', 'https://person:secret@formy.co.il/pricing',
    '/forms/secret/../../', '/%2e%2e/pricing', '/pricing\\secret', 'https://formy.co.il//',
  ])('withholds private, unknown or misleading raw landing %s', (value) => {
    expect(publicLanding(value, loadPublicPaths())).toBeNull()
  })

  it('removes query/fragment identifiers from allowlisted public paths', () => {
    expect(publicLanding('https://formy.co.il/pricing?email=private#answer', loadPublicPaths()))
      .toEqual({ raw_path: '/pricing', canonical_path: '/pricing' })
  })

  it.each(['2026-02-30T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01', 'not-a-date'])('rejects malformed scope timestamp %s', (value) => {
    expect(() => evidenceTimestamp(value)).toThrow()
  })
})

describe('offline report CLI and source provenance', () => {
  it('reads retained actual pairs offline, separates property totals, and reruns deterministically', async () => {
    const { root, input } = fixture()
    retained(root, 'totals', [], [gscRow([], 20, 100)])
    retained(root, 'pages', ['page'], [gscRow(['https://formy.co.il/'], 2, 10)])
    retained(root, 'pairs', ['query', 'page'], [gscRow(['formy', 'https://formy.co.il/'], 1, 4)])
    Object.assign(input, { gsc: { records: { totals: 'totals.json', pages: 'pages.json', queryPages: 'pairs.json' } } })
    writeFileSync(join(root, 'input.json'), JSON.stringify(input))
    const network = vi.fn(() => { throw new Error('Network forbidden') })
    vi.stubGlobal('fetch', network)
    const first = await generateReport(join(root, 'input.json'))
    expect(await generateReport(join(root, 'input.json'))).toEqual(first)
    expect(network).not.toHaveBeenCalled()
    expect(first.search.property_totals.clicks).toBe(20)
    expect(first.search.comparisons.pages.aggregateMinusReturnedClicks).toBe(18)
    expect(first.search.scope.country).toBe('isr')
    expect(first.search.signup_window_alignment).toBe('same_pacific_dates_but_different_populations_and_event_times')
    expect(first.search.datasets.queryPages.requests[0].dimensions).toEqual(['query', 'page'])
    expect(first.provenance.search_evidence[0].mode).toBe('retained_json_object_not_original_wire_bytes')
    expect(JSON.stringify(first)).not.toContain(root)
  })

  it('retains absent search datasets as not requested rather than manufacturing pairs', async () => {
    const { root } = fixture()
    const result = await generateReport(join(root, 'input.json'))
    expect(result.search.datasets.pages.availability).toBe('not_requested')
    expect(result.search.datasets.queryPages.availability).toBe('not_requested')
    expect(result.pages[0].search.query_bands.brand_mention.value).toBeNull()
  })

  it('labels differing search/cohort windows and rejects error responses rather than reporting empty data', async () => {
    const { root, input } = fixture()
    const saved = retained(root, 'pages', ['page'], [], { startDate: '2025-12-01', endDate: '2025-12-28' })
    Object.assign(input, { gsc: { records: { pages: 'pages.json' } } })
    writeFileSync(join(root, 'input.json'), JSON.stringify(input))
    const result = await generateReport(join(root, 'input.json'))
    expect(result.search.signup_window_alignment).toBe('different_or_partial_windows_do_not_compare')
    Object.assign(saved, { response: { error: { message: 'private value' } } })
    writeFileSync(join(root, 'pages.json'), JSON.stringify(saved))
    await expect(generateReport(join(root, 'input.json'))).rejects.toThrow(/successful retained/)
  })

  it('rejects unknown source contracts, false legacy versions and mismatched observation times', () => {
    for (const override of [
      { contract_version: 'local-financial-evidence-v1' }, { normalizer_version: 2 },
      { signup_to_exclusive: '2026-01-28T08:00:00Z' }, { observed_at: '2026-01-31T08:00:00Z' },
    ]) {
      expect(() => buildRevenueOpportunityReport({
        scope: { ...scope(), ...override }, cohorts: cohorts(), publicPaths: loadPublicPaths(),
      })).toThrow()
    }
  })

  it.each([
    ['query-only masquerading as pairs', { dimensions: ['query'] }],
    ['missing aggregation', { aggregationType: undefined }],
    ['private filter', { dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'equals', expression: 'secret' }] }] }],
    ['invalid window', { startDate: '2026-02-30' }],
  ])('rejects %s without exposing private inputs', async (_name, override) => {
    const { root, input } = fixture()
    retained(root, 'pairs', ['query', 'page'], [], override)
    Object.assign(input, { gsc: { records: { queryPages: 'pairs.json' } } })
    writeFileSync(join(root, 'input.json'), JSON.stringify(input))
    await expect(generateReport(join(root, 'input.json'))).rejects.toThrow()
  })

  it('rejects conflicting windows, duplicate dimensions and incomplete captured pagination', async () => {
    const { root, input } = fixture()
    retained(root, 'pages', ['page'], [gscRow(['https://formy.co.il/'])])
    retained(root, 'pairs', ['query', 'page'], [], { endDate: '2026-01-27' })
    Object.assign(input, { gsc: { records: { pages: 'pages.json', queryPages: 'pairs.json' } } })
    writeFileSync(join(root, 'input.json'), JSON.stringify(input))
    await expect(generateReport(join(root, 'input.json'))).rejects.toThrow(/conflicting/)
    retained(root, 'pairs', ['query', 'page'], [
      gscRow(['formy', 'https://formy.co.il/']), gscRow(['formy', 'https://formy.co.il/']),
    ])
    await expect(generateReport(join(root, 'input.json'))).rejects.toThrow(/Duplicate/)
    retained(root, 'pairs', ['query', 'page'], [gscRow(['formy', 'https://formy.co.il/'])], { rowLimit: 1 })
    await expect(generateReport(join(root, 'input.json'))).rejects.toThrow(/pagination/)
  })

  it('reuses byte-backed capture replay without any live fetch', async () => {
    const { root, input } = fixture()
    const opts = {
      property: 'sc-domain:formy.co.il', country: 'isr', searchType: 'web', dataState: 'final',
      baseWindow: 28, includeQueryPages: true, today: '2026-01-30',
    }
    const capture = createCaptureRun(root, opts, '2026-01-28')
    const client = makeClient({
      token: '', property: opts.property, recordResponse: capture.recordResponse,
      fetchImpl: (_url, options) => {
        const request = JSON.parse(options.body)
        return Promise.resolve(new Response(JSON.stringify({
          rows: [], responseAggregationType: request.aggregationType,
        })))
      },
    })
    for (const window of resolveWindows('2026-01-28')) await pullWindow(client, window, opts)
    capture.finish('completed')
    Object.assign(input, { gsc: { capture_directory: capture.directory, window: '28d' } })
    writeFileSync(join(root, 'input.json'), JSON.stringify(input))
    vi.stubGlobal('fetch', () => { throw new Error('Network forbidden') })
    const result = await generateReport(join(root, 'input.json'))
    expect(result.search.datasets.queryPages.availability).toBe('no_rows_returned')
    expect(result.provenance.search_evidence[0].mode).toBe('verified_byte_capture_replay')
  })

  it('writes a private new output, preserves source bytes and refuses overwrite or repository paths', async () => {
    const { root } = fixture()
    const input = join(root, 'input.json')
    const before = readFileSync(input)
    const out = join(root, 'report.json')
    await run(['--input', input, '--out', out])
    expect(statSync(out).mode & 0o777).toBe(0o600)
    expect(readFileSync(input)).toEqual(before)
    await expect(run(['--input', input, '--out', out])).rejects.toThrow()
    expect(() => run(['--input', input, '--out', join(clientRoot, 'must-not-write.json')])).toThrow(/outside/)
    symlinkSync(clientRoot, join(root, 'repo-link'))
    expect(() => run(['--input', input, '--out', join(root, 'repo-link', 'must-not-write.json')])).toThrow(/outside/)
  })

  it('executes the real CLI with network disabled and sanitizes parser failures', () => {
    const { root } = fixture()
    const output = execFileSync(process.execPath, [
      '--import=data:text/javascript,globalThis.fetch=()=>{throw new Error("Network forbidden")}',
      script, '--input', join(root, 'input.json'), '--out', join(root, 'cli.json'),
    ], { encoding: 'utf8' })
    expect(output).toContain('Private landing-evidence-v1 report written')
    expect(JSON.parse(readFileSync(join(root, 'cli.json'), 'utf8')).contract_version).toBe('landing-evidence-v1')
    writeFileSync(join(root, 'input.json'), 'private-email@example.test not json')
    try {
      execFileSync(process.execPath, [script, '--input', join(root, 'input.json'), '--out', join(root, 'bad.json')], { stdio: 'pipe' })
      throw new Error('CLI unexpectedly accepted malformed input')
    } catch (error) {
      expect(error.status).toBe(1)
      expect(String(error.stderr)).not.toContain('private-email')
    }
  })
})
