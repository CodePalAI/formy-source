import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CREATOR_RETURN_COUNTS, CREATOR_RETURN_COVERAGE, CREATOR_RETURN_SELECTION, CREATOR_RETURN_LIMITS, CREATOR_RETURN_INSPECTED_ROWS,
  creatorReturnExport, creatorReturnOutcome, downloadCreatorReturn, readCreatorReturnReport,
} from '../../lib/backoffice/creator-return.js'
import { ACTIVATION_EVIDENCE_COUNTS, creatorActivationError } from '../../lib/backoffice/creator-activation.js'
import { creatorReturnBounds, creatorReturnPayload, creatorReturnSegment } from '../fixtures/creator-return'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('creator return observed-anchor aggregate', () => {
  it('preserves mature denominators, provisional immature returns and actual backend status', () => {
    const report = readCreatorReturnReport(creatorReturnPayload(), creatorReturnBounds)
    expect(report.totals).toMatchObject({
      cohort_accounts: 9, mature_accounts: 5, immature_accounts: 4,
      observed_returning_accounts: 5, mature_returning_accounts: 3,
      immature_observed_returning_accounts: 2, mature_accounts_without_observed_return: 2,
      return_24h_30d: { status: 'observed_lower_bound', reason: null, numerator: 3, denominator: 5, rate: 0.6 },
    })
    expect(report).not.toHaveProperty('signup_from')
    expect(report.totals).not.toHaveProperty('d7')
    for (const key of CREATOR_RETURN_COUNTS) {
      expect(report.segments.reduce((sum, row) => sum + row[key], 0)).toBe(report.totals[key])
    }
    for (const key of CREATOR_RETURN_COVERAGE) {
      expect(report.segments.reduce((sum, row) => sum + row.coverage[key], 0)).toBe(report.totals.coverage[key])
    }
  })

  it('makes no mature anchors unavailable even when immature returns are already observed', () => {
    const noAnchors = readCreatorReturnReport(creatorReturnPayload(creatorReturnBounds, []), creatorReturnBounds)
    expect(noAnchors.totals.return_24h_30d).toEqual({ status: 'unavailable', reason: 'no_mature_accounts', numerator: 0, denominator: 0, rate: null })
    expect(creatorReturnOutcome(noAnchors.totals)).toBe('no_anchors')
    expect(noAnchors.population.unseeded_population.status).toBe('unavailable')
    const immature = readCreatorReturnReport(creatorReturnPayload(creatorReturnBounds, [creatorReturnSegment(2, 0, 0, 1)]), creatorReturnBounds)
    expect(immature.totals.observed_returning_accounts).toBe(1)
    expect(immature.totals.immature_observed_returning_accounts).toBe(1)
    expect(immature.totals.return_24h_30d.rate).toBeNull()
    expect(creatorReturnOutcome(immature.totals)).toBe('immature')
  })

  it('retains a measured zero among mature anchors without treating evidence gaps as failures', () => {
    const segment = creatorReturnSegment(3, 3, 0, 0, {}, {
      undated_completed_responses: 2, accounts_with_undated_completed_responses: 2, left_censored_accounts: 3,
    })
    const report = readCreatorReturnReport(creatorReturnPayload(creatorReturnBounds, [segment]), creatorReturnBounds)
    expect(report.totals.return_24h_30d).toMatchObject({ rate: 0, denominator: 3, status: 'observed_lower_bound' })
    expect(creatorReturnOutcome(report.totals)).toBe('zero_observed')
    expect(report.totals.coverage.undated_completed_responses).toBe(2)
    expect(report.totals.coverage.left_censored_accounts).toBe(3)
  })

  it('preserves bounded discovery, older-signup censoring and earlier-anchor vetoes as separate observations', () => {
    const report = readCreatorReturnReport(creatorReturnPayload(), creatorReturnBounds)
    expect(report.population).toMatchObject({
      candidate_accounts: 19, eligible_candidate_accounts: 15,
      excluded_candidate_accounts: { base_policy: 3, retained_staff_role: 1 },
      selection: { first_observed_before_history: 2, first_observed_between_history_and_cohort: 1, first_observed_in_cohort: 9 },
    })
    expect(report.totals.coverage.left_censored_accounts).toBe(3)
    expect(report.population.candidate_coverage.undated_completed_responses).toBe(2)
    expect(report.totals.coverage.undated_completed_responses).toBe(1)
    expect(report.population.candidate_coverage).not.toHaveProperty('left_censored_accounts')
    expect(report.evidence_policy.first_ever_activation).toContain('unavailable')
    expect(report.evidence_policy.rate_basis).toContain('not first-ever retention or a population-retention lower bound')
    expect(report.evidence_policy.candidate_discovery).toContain('no signup lower bound')
  })

  it('keeps source and provenance separate from legacy social or direct classification', () => {
    const report = readCreatorReturnReport(creatorReturnPayload(), creatorReturnBounds)
    expect(report.segments[1].acquisition).toMatchObject({
      source: 'chatgpt.com', channel: 'social', source_basis: 'first_referrer_domain',
      payload_source: 'legacy_utm', capture_coverage: 'legacy_or_unknown', landing_family: 'tools',
    })
    expect(report.segments[2].acquisition).toMatchObject({ source: 'unknown', channel: 'direct', source_basis: 'unknown' })
  })

  it.each([
    ['null denominator', (p: any) => { p.totals.return_24h_30d.denominator = null }],
    ['null mature rate', (p: any) => { p.totals.return_24h_30d.rate = null }],
    ['wrong rate', (p: any) => { p.totals.return_24h_30d.rate = 1 }],
    ['assumed available status', (p: any) => { p.totals.return_24h_30d.status = 'available' }],
    ['wrong unavailable reason', (p: any) => { p.totals.return_24h_30d.reason = 'no_mature_accounts' }],
    ['missing mature count', (p: any) => { delete p.totals.mature_accounts }],
    ['string count', (p: any) => { p.totals.mature_accounts = '5' }],
    ['incorrect maturity sum', (p: any) => { p.totals.immature_accounts = 0 }],
    ['incorrect observed return sum', (p: any) => { p.totals.observed_returning_accounts = 3 }],
    ['incorrect segment sum', (p: any) => { p.segments.pop() }],
    ['missing coverage', (p: any) => { delete p.totals.coverage.undated_completed_responses }],
    ['bad discovery partition', (p: any) => { p.population.selection.first_observed_before_history = 0 }],
    ['bad discovery admission', (p: any) => { p.population.selection.first_observed_in_cohort = 8 }],
    ['bad candidate/cohort coverage', (p: any) => { p.population.candidate_coverage.undated_completed_responses = 0 }],
    ['missing unseeded population', (p: any) => { delete p.population.unseeded_population }],
    ['wrong contract', (p: any) => { p.contract = 'completed-response-activation-v1' }],
  ])('refuses %s rather than manufacturing zeroes', (_name, mutate) => {
    const payload = creatorReturnPayload()
    mutate(payload)
    expect(() => readCreatorReturnReport(payload, creatorReturnBounds)).toThrow('Invalid creator return aggregate')
  })

  it.each(['from', 'to', 'as_of', 'history_from'] as const)('never exports a report as a new %s selection', (field) => {
    expect(() => creatorReturnExport(creatorReturnPayload(), { ...creatorReturnBounds, [field]: '2026-07-01T00:00:00Z' })).toThrow()
  })

  it('projects all aggregate rows and known qualifications, withholding private values and future raw fields', () => {
    const secret = 'private-person@example.invalid'
    const segment = creatorReturnSegment(1, 1, 1, 0, { source: secret, source_basis: secret, landing_family: '/forms/private?answer=secret' })
    const payload = creatorReturnPayload(creatorReturnBounds, Array.from({ length: 26 }, () => structuredClone(segment))) as any
    payload.users = [{ id: 7, email: secret }]
    payload.segments[0].answers = [secret]
    payload.segments[0].submission_id = 9387
    payload.segments[0].acquisition.raw_url = secret
    payload.population.unseeded_population.reason = secret
    payload.population.candidate_coverage.private = secret
    payload.evidence_policy.first_ever_activation = secret
    payload.evidence_policy.debug = secret
    payload.inspected_rows.raw_rows = [{ email: secret }]
    payload.limits.private = secret
    payload.audit_coverage.private = secret
    const exported = creatorReturnExport(payload, creatorReturnBounds)
    const json = JSON.stringify(exported)
    expect(exported.segments).toHaveLength(26)
    expect(exported.segments[0].acquisition).toMatchObject({ source: 'other_recorded', source_basis: 'unknown', landing_family: 'other_recorded' })
    expect(json).not.toContain(secret)
    expect(json).not.toContain('submission_id')
    expect(json).not.toContain('raw_rows')
    expect(json).not.toContain('raw_url')
    expect(exported.history_from).toBe(creatorReturnBounds.history_from)
    expect(exported.selection_timezone).toBe('Asia/Jerusalem')
    expect(exported.evidence_policy.first_ever_activation).toContain('unavailable')
    expect(exported.interpretation.join(' ')).toContain('not a population-retention lower bound')
    expect(exported.interpretation.join(' ')).toContain('a social label is not Facebook performance')
  })

  it('keeps every dynamic counter, bound, error and metadata label translated in Hebrew and English', () => {
    const keys = [
      ...CREATOR_RETURN_COUNTS,
      ...CREATOR_RETURN_COVERAGE.filter((key) => !ACTIVATION_EVIDENCE_COUNTS.includes(key)),
      ...CREATOR_RETURN_SELECTION.map((key) => `selection_${key}`),
      ...CREATOR_RETURN_LIMITS.map((key) => `limits_${key}`),
      ...CREATOR_RETURN_INSPECTED_ROWS.map((key) => `inspected_rows_${key}`),
      ...['from', 'to', 'as_of', 'history_from'].flatMap((key) => [key, `applied_${key}`]),
      ...['date', 'timestamp', 'history_order', 'order', 'observation_before_end', 'future', 'cohort_span', 'history_span'].map((key) => `validation_${key}`),
      ...['bounds', 'oversized', 'unauthenticated', 'forbidden', 'throttled', 'request', 'invalid_response'].flatMap((key) => [`error_${key}`, `error_${key}_title`]),
    ]
    for (const messages of [en, he]) {
      for (const key of keys) expect((messages.admin.backoffice.creator_return as Record<string, string>)[key], key).toBeTruthy()
    }
    expect(he.dashboard.onboarding.steps.collect_cta).toBe('בחירת טופס פעיל')
    expect(en.dashboard.onboarding.steps.collect_cta).toBe('Choose a published form')
  })

  it('maps return-specific failures through the shared safe error classifier', () => {
    expect(creatorActivationError({ code: 'invalid_return_report' })).toBe('invalid_response')
    expect(creatorActivationError({ code: 'invalid_return_bounds' })).toBe('bounds')
    expect(creatorActivationError({ status: 422, data: { errors: { from: ['Narrow the cohort: maximum 100000 submissions per report.'] } } })).toBe('oversized')
  })

  it('downloads only the exact history/activation/cutoff snapshot and releases its object URL', async () => {
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() }
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:return')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } })
    downloadCreatorReturn(creatorReturnPayload(), creatorReturnBounds)
    const json = JSON.parse(await (create.mock.calls[0][0] as Blob).text())
    expect(json.return_24h_30d).toBeUndefined()
    expect(json.totals.return_24h_30d.denominator).toBe(5)
    expect(json.history_from).toBe(creatorReturnBounds.history_from)
    expect(link.download).toBe('creator-return-20260731T210000Z-20260828T210000Z-history-20260630T210000Z-asof-20260909T120000Z.json')
    expect(link.click).toHaveBeenCalledOnce()
    expect(link.remove).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith('blob:return')
  })

  it.each(['append', 'click'])('releases the download URL after a failed DOM %s operation', (stage) => {
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() }
    const append = vi.fn()
    const failingOperation = stage === 'append' ? append : link.click
    failingOperation.mockImplementationOnce(() => { throw new Error('Download unavailable') })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:return')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: append } })
    expect(() => downloadCreatorReturn(creatorReturnPayload(), creatorReturnBounds)).toThrow('Download unavailable')
    expect(link.remove).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith('blob:return')
  })
})
