import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ACTIVATION_COUNTS,
  ACTIVATION_DIMENSIONS,
  ACTIVATION_HORIZONS,
  ACTIVATION_SOURCES,
  activationOutcome,
  creatorActivationError,
  creatorActivationExport,
  downloadCreatorActivation,
  readCreatorActivationReport,
} from '../../lib/backoffice/creator-activation.js'
import { activationBounds, activationSegment, creatorActivationPayload } from '../fixtures/creator-activation'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('creator activation aggregate contract', () => {
  it('keeps exact denominators, counts and disjoint segment reconciliation for every horizon', () => {
    const payload = creatorActivationPayload()
    const report = readCreatorActivationReport(payload, activationBounds)
    expect(report.totals.cohort_accounts).toBe(10)
    expect(report.totals.d7).toMatchObject({
      eligible_accounts: 8, immature_accounts: 2, accounts_created: 6, accounts_published: 3,
      accounts_completed_response: 2, activation: { numerator: 2, denominator: 8, rate: 0.25 },
    })
    expect(report.totals.d30.eligible_accounts).toBe(2)
    for (const horizon of ACTIVATION_HORIZONS) {
      for (const field of ACTIVATION_COUNTS) {
        expect(report.segments.reduce((sum, row) => sum + row[horizon][field], 0)).toBe(report.totals[horizon][field])
      }
    }
    expect(report.signup_from).toBe(activationBounds.from)
    expect(payload.signup_from).toContain('+00:00')
  })

  it('distinguishes an empty cohort, immature cohort, and zero observed activation without dropping evidence gaps', () => {
    const empty = readCreatorActivationReport(creatorActivationPayload(activationBounds, []), activationBounds)
    expect(activationOutcome(empty.totals.d7)).toBe('no_eligible')
    expect(empty.totals.d7.activation.rate).toBeNull()
    const immature = activationSegment(2, {}, { as_of: [2, 2, 1, 1], d7: [0, 0, 0, 0], d30: [0, 0, 0, 0] })
    const report = readCreatorActivationReport(creatorActivationPayload(activationBounds, [immature]), activationBounds)
    expect(activationOutcome(report.totals.d7)).toBe('immature')
    expect(report.totals.d7.activation).toMatchObject({ rate: null, numerator: 0, denominator: 0 })
    expect(report.totals.as_of.accounts_completed_response).toBe(1)
    const zero = activationSegment(2, {}, { as_of: [2, 2, 0, 0], d7: [2, 2, 0, 0], d30: [0, 0, 0, 0] })
    const observed = readCreatorActivationReport(creatorActivationPayload(activationBounds, [zero]), activationBounds)
    expect(activationOutcome(observed.totals.d7)).toBe('zero_observed')
    expect(observed.totals.d7.activation.rate).toBe(0)
    expect(observed.totals.d7.accounts_with_missing_publication_evidence).toBe(2)
    expect(observed.totals.d7.undated_completed_responses).toBe(2)
  })

  it.each([
    ['null denominator', (p: any) => { p.totals.d7.activation.denominator = null }],
    ['missing count', (p: any) => { delete p.totals.d7.accounts_created }],
    ['string count', (p: any) => { p.totals.d7.accounts_created = '6' }],
    ['null rate with eligible accounts', (p: any) => { p.totals.d7.activation.rate = null }],
    ['incorrect rate', (p: any) => { p.totals.d7.activation.rate = 0.9 }],
    ['non-disjoint totals', (p: any) => { p.segments.pop() }],
    ['inconsistent maturity', (p: any) => { p.totals.d7.immature_accounts = 0 }],
    ['different contract', (p: any) => { p.contract = 'old-cumulative-funnel' }],
    ['missing exclusions', (p: any) => { delete p.excluded_accounts }],
  ])('fails explicitly for %s, never manufacturing zeroes', (_name, mutate) => {
    const payload = creatorActivationPayload()
    mutate(payload)
    expect(() => readCreatorActivationReport(payload, activationBounds)).toThrow('Invalid creator activation aggregate')
  })

  it.each(['from', 'to', 'as_of'] as const)('rejects a stale response or export for changed %s', (field) => {
    const selected = { ...activationBounds, [field]: '2026-09-08T00:00:00Z' }
    expect(() => creatorActivationExport(creatorActivationPayload(), selected)).toThrow()
  })

  it('preserves unknown source, recorded direct, source basis and legacy ChatGPT social independently', () => {
    const report = readCreatorActivationReport(creatorActivationPayload(), activationBounds)
    expect(report.segments[1].acquisition).toMatchObject({
      source: 'chatgpt.com', channel: 'social', source_basis: 'first_referrer_domain',
      capture_coverage: 'legacy_or_unknown', payload_source: 'legacy_utm', landing_family: 'tools',
    })
    expect(report.segments[2].acquisition).toMatchObject({ source: 'unknown', channel: 'direct', source_basis: 'unknown' })
    const utm = activationSegment(1, { source: 'chatgpt', source_basis: 'first_utm_source' })
    expect(readCreatorActivationReport(creatorActivationPayload(activationBounds, [utm]), activationBounds).segments[0].acquisition)
      .toMatchObject({ source: 'chatgpt', source_basis: 'first_utm_source' })
  })

  it('allows only server-listed public sources and localized coarse provenance labels', () => {
    const phpList = (file: string, constant: string) => {
      const php = readFileSync(new URL(`../../../api/app/Service/Acquisition/${file}`, import.meta.url), 'utf8')
      return [...php.split(`const ${constant} = [`)[1].split('];')[0].matchAll(/'([^']+)'/g)].map((match) => match[1])
    }
    // ActivationAcquisitionDimensions::isPublicSource(): its own list plus AiAssistantSources::publicSources().
    const sources = [
      ...phpList('ActivationAcquisitionDimensions.php', 'SOURCES'),
      ...['SOURCE_ALIASES', 'HOSTS', 'APP_PACKAGES'].flatMap((constant) => phpList('AiAssistantSources.php', constant)),
    ]
    expect([...ACTIVATION_SOURCES].sort()).toEqual(sources.sort())
    for (const messages of [en, he]) {
      const keys = messages.admin.backoffice.creator_activation as Record<string, string>
      for (const [field, values] of Object.entries(ACTIVATION_DIMENSIONS)) {
        if (field === 'channel') continue
        for (const value of values) expect(keys[`${field}_${value}`]).toBeTruthy()
      }
      for (const key of ACTIVATION_COUNTS.filter((key) => key !== 'accounts_without_observed_activation')) expect(keys[key]).toBeTruthy()
    }
  })

  it('exports all aggregate rows with qualifications and never unrecognized fields or arbitrary values', () => {
    const secret = 'private-person@example.invalid'
    const segment = activationSegment(1, {
      source: secret, landing_family: '/forms/private?answer=secret',
      channel: 'private-channel', source_basis: secret, payload_source: secret,
    })
    const payload = creatorActivationPayload(activationBounds, Array.from({ length: 26 }, () => structuredClone(segment))) as any
    payload.users = [{ id: 42, email: secret }]
    payload.segments[0].model_id = 91
    payload.segments[0].answers = [secret]
    payload.segments[0].acquisition.raw_url = secret
    payload.evidence_policy.extra = secret
    payload.limitations.push(secret)
    payload.audit_coverage.extra = secret
    const exported = creatorActivationExport(payload, activationBounds)
    const json = JSON.stringify(exported)
    expect(exported.segments).toHaveLength(26)
    expect(exported.segments[0].acquisition).toMatchObject({
      source: 'other_recorded', channel: 'unknown', source_basis: 'unknown',
      landing_family: 'other_recorded', payload_source: 'unknown',
    })
    expect(json).not.toContain(secret)
    expect(json).not.toContain('model_id')
    expect(json).not.toContain('raw_url')
    expect(exported.interpretation.join(' ')).toContain('lower bounds')
    expect(exported.interpretation.join(' ')).toContain('not proof of typed traffic')
    expect(exported.interpretation.join(' ')).toContain('not an atomic historical snapshot')
    expect(exported).toMatchObject({ selection_timezone: 'Asia/Jerusalem', observed_at: activationBounds.as_of, exclusion_policy: 'completed-response-creators-v1' })
  })

  it('keeps absent audit settings unknown and configured unlimited retention distinct', () => {
    const payload = creatorActivationPayload()
    payload.audit_coverage.form_retention_days = null
    delete payload.audit_coverage.submission_retention_days
    payload.audit_coverage.form_sample_rate_now = 'unknown'
    delete payload.audit_coverage.enabled_now
    expect(readCreatorActivationReport(payload, activationBounds).audit_coverage).toMatchObject({
      form_retention_days: null, submission_retention_days: 'unknown',
      form_sample_rate_now: null, enabled_now: null, submission_enabled_now: false,
    })
  })
})

describe('safe report errors and JSON download', () => {
  it.each([
    [{ statusCode: 401 }, 'unauthenticated'],
    [{ status: 419 }, 'unauthenticated'],
    [{ response: { status: 403 } }, 'forbidden'],
    [{ status: 422 }, 'bounds'],
    [{ status: 422, data: { errors: { from: ['Narrow the cohort: maximum 10000 accounts per report.'] } } }, 'oversized'],
    [{ status: 422, data: { errors: { from: ['Narrow the cohort: maximum 50000 retained audit rows per evidence source per report.'] } } }, 'oversized'],
    [{ status: 429 }, 'throttled'],
    [{ code: 'invalid_activation_report' }, 'invalid_response'],
    [{ status: 500, message: 'private database error' }, 'request'],
    [new Error('Network error'), 'request'],
  ])('classifies failures without rendering their raw message: %s', (error, kind) => {
    expect(creatorActivationError(error)).toBe(kind)
  })

  it('downloads only projected JSON and names the file with exact applied bounds', async () => {
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() }
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:activation')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } })
    downloadCreatorActivation(creatorActivationPayload(), activationBounds)
    const blob = create.mock.calls[0][0] as Blob
    const exported = JSON.parse(await blob.text())
    expect(blob.type).toBe('application/json;charset=utf-8')
    expect(exported.observed_at).toBe(activationBounds.as_of)
    expect(exported.totals.d7.activation.denominator).toBe(8)
    expect(exported.interpretation.length).toBeGreaterThan(10)
    expect(link.download).toBe('creator-activation-20260731T210000Z-20260828T210000Z-asof-20260909T120000Z.json')
    expect(link.click).toHaveBeenCalledOnce()
    expect(link.remove).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith('blob:activation')
  })
})
