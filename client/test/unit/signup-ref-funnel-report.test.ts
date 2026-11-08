import { describe, expect, it } from 'vitest'
import {
  SIGNUP_REF_HORIZONS,
  SIGNUP_REF_STAGES,
  defaultSignupRefFunnelDraft,
  readSignupRefFunnel,
  sameSignupRefFunnelRequest,
  signupRefFunnelDraftRequest,
  signupRefFunnelError,
  signupRefFunnelParams,
  signupRefFunnelRequestError,
  signupRefPercent,
  signupRefPoints,
  signupRefPrefix,
} from '../../lib/backoffice/signup-ref-funnel.js'
import fixture from '../fixtures/signup-ref-funnel.json'

const NOW = Date.parse('2026-09-09T12:00:00.999Z')
const rangeRequest = { mode: 'range', from: '2026-08-01T00:00:00Z', to: '2026-09-09T12:00:00Z', as_of: '2026-09-09T12:00:00Z', ref_prefix: '' }
const compareRequest = { mode: 'compare', split_at: '2026-08-20T00:00:00Z', window_days: 7, as_of: '2026-09-09T12:00:00Z', ref_prefix: '' }
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

describe('signup ref funnel reader', () => {
  it('accepts the real range payload and keeps every label, including unknown', () => {
    const report = readSignupRefFunnel(clone(fixture.range), rangeRequest)
    const refs = report.window.rows.map((row) => row.signup_ref)
    expect(refs).toEqual(['home_hero', 'pricing_hero', 'home_start_price_quote', 'none', 'other_recorded', 'unknown'])
    expect(report.window).toMatchObject({
      signup_from: '2026-08-01T00:00:00Z', signup_to_exclusive: '2026-09-09T12:00:00Z', observed_at: '2026-09-09T12:00:00Z',
      cohort_accounts: 11, matched_accounts: 11, unknown_ref_accounts: 1,
    })
    const hero = report.window.rows[0]
    expect(hero.signups).toBe(5)
    expect(hero.as_of.activated).toMatchObject({ count: 3, rate: 0.6, status: 'observed_lower_bound' })
    expect(hero.d7.paid).toMatchObject({ status: 'unavailable', count: null, rate: null })
    expect(hero.as_of.paid.count).toBe(1)
    for (const horizon of SIGNUP_REF_HORIZONS) {
      expect(report.window.rows.reduce((sum, row) => sum + row[horizon].eligible_accounts, 0)).toBe(report.window.totals[horizon].eligible_accounts)
    }
  })

  it('accepts the real compare payload with equal windows and the same follow-up lag', () => {
    const report = readSignupRefFunnel(clone(fixture.compare), compareRequest)
    expect(report).toMatchObject({
      mode: 'compare', split_at: '2026-08-20T00:00:00Z', window_days: 7, window_seconds: 7 * 86400,
      window_clipped: false, follow_up_seconds: 13 * 86400 + 12 * 3600,
    })
    expect(report.before).toMatchObject({ signup_from: '2026-08-13T00:00:00Z', observed_at: '2026-09-02T12:00:00Z' })
    expect(report.after).toMatchObject({ signup_from: '2026-08-20T00:00:00Z', observed_at: '2026-09-09T12:00:00Z' })
    const pricing = report.comparison.rows.find((row) => row.signup_ref === 'pricing_hero')
    // Seen only after the split: the before side is an empty group with no invented rate.
    expect(pricing?.before.signups).toBe(0)
    expect(pricing?.before.as_of.activated).toMatchObject({ count: 0, rate: null })
    expect(pricing?.delta.signups_change).toBeNull()
    expect(pricing?.delta.as_of.activated).toEqual({ rate_delta: null, comparable: false })
    expect(report.comparison.totals.signups).toBe(2)
    expect(report.comparison.totals.as_of.activated.comparable).toBe(false)
  })

  it.each([
    ['contract', (raw: any) => { raw.contract = 'signup-ref-funnel-v0' }],
    ['mode', (raw: any) => { raw.mode = 'compare' }],
    ['prefix echo', (raw: any) => { raw.ref_prefix = 'home_' }],
    ['row count above its denominator', (raw: any) => { raw.window.rows[0].as_of.activated.count = 6 }],
    ['rate that does not match its count', (raw: any) => { raw.window.rows[0].as_of.activated.rate = 0.7 }],
    ['negative count', (raw: any) => { raw.window.rows[0].signups = -1 }],
    ['rows that do not add up to totals', (raw: any) => { raw.window.totals.as_of.signed_document.count += 1 }],
    ['matched accounts different from totals', (raw: any) => { raw.window.matched_accounts = 10 }],
    ['a d7 paid count the API cannot know', (raw: any) => { raw.window.rows[0].d7.paid = { status: 'observed_lower_bound', count: 0, rate: 0, interval: { low: 0, high: 0.5 } } }],
    ['a small-sample flag that disagrees with the threshold', (raw: any) => { raw.window.rows[0].as_of.small_sample = false }],
    ['an arbitrary label', (raw: any) => { raw.window.rows[0].signup_ref = 'Home Hero' }],
    ['duplicate refs', (raw: any) => { raw.window.rows[1].signup_ref = 'home_hero' }],
    ['bounds other than the request', (raw: any) => { raw.window.signup_from = '2026-08-02T00:00:00+00:00' }],
  ])('rejects a range payload with a tampered %s', (_name, mutate) => {
    const raw = clone(fixture.range)
    mutate(raw)
    expect(() => readSignupRefFunnel(raw, rangeRequest)).toThrow(expect.objectContaining({ code: 'invalid_signup_ref_report' }))
  })

  it.each([
    ['unequal windows', (raw: any) => { raw.before.signup_from = '2026-08-12T00:00:00+00:00' }],
    ['a different follow-up lag', (raw: any) => { raw.before.observed_at = '2026-09-03T12:00:00+00:00' }],
    ['a clipped flag that disagrees with the window', (raw: any) => { raw.window_clipped = true }],
    ['a wrong rate delta', (raw: any) => { raw.comparison.totals.as_of.activated.rate_delta = 0.1 }],
    ['a comparable flag on a small sample', (raw: any) => { raw.comparison.totals.as_of.activated.comparable = true }],
    ['a wrong signup change', (raw: any) => { raw.comparison.rows[0].delta.signups_change = 0.5 }],
    ['a missing comparison row', (raw: any) => { raw.comparison.rows.pop() }],
    ['a window length other than the request', (raw: any) => { raw.window_days = 8 }],
  ])('rejects a compare payload with %s', (_name, mutate) => {
    const raw = clone(fixture.compare)
    mutate(raw)
    expect(() => readSignupRefFunnel(raw, compareRequest)).toThrow(expect.objectContaining({ code: 'invalid_signup_ref_report' }))
  })

  it('formats rates and deltas as one-decimal percentages without coercing null', () => {
    expect(signupRefPercent(0.6667)).toBe(66.7)
    expect(signupRefPoints(-0.6667)).toBe(-66.7)
    expect(signupRefPercent(null)).toBeNull()
    expect(signupRefPoints(undefined)).toBeNull()
    expect(SIGNUP_REF_STAGES).toEqual(['activated', 'signed_document', 'paid'])
  })
})

describe('signup ref funnel request', () => {
  it('canonicalises the prefix the same way the API does', () => {
    expect(signupRefPrefix(' Home-Start ')).toBe('home_start')
    expect(signupRefPrefix('')).toBe('')
    expect(signupRefPrefix(null)).toBe('')
    expect(signupRefPrefix('_home')).toBeNull()
    expect(signupRefPrefix('home hero')).toBeNull()
    expect(signupRefPrefix('a'.repeat(97))).toBeNull()
  })

  it('builds a range request from Jerusalem calendar dates', () => {
    const draft = { ...defaultSignupRefFunnelDraft(NOW), from: '2026-08-01', to: '2026-09-01', ref_prefix: 'home_' }
    expect(signupRefFunnelDraftRequest(draft, NOW)).toEqual({
      error: '',
      request: { mode: 'range', from: '2026-07-31T21:00:00Z', to: '2026-08-31T21:00:00Z', as_of: '2026-09-09T12:00:00Z', ref_prefix: 'home_' },
    })
  })

  it('builds a compare request split at Jerusalem midnight', () => {
    const draft = { ...defaultSignupRefFunnelDraft(NOW), mode: 'compare', split: '2026-08-20', window_days: ' 7 ' }
    const result = signupRefFunnelDraftRequest(draft, NOW)
    expect(result).toEqual({
      error: '',
      request: { mode: 'compare', split_at: '2026-08-19T21:00:00Z', window_days: 7, as_of: '2026-09-09T12:00:00Z', ref_prefix: '' },
    })
    expect(signupRefFunnelParams(result.request)).toEqual({
      mode: 'compare', split_at: '2026-08-19T21:00:00Z', window_days: 7, as_of: '2026-09-09T12:00:00Z',
    })
  })

  it.each([
    [{ mode: 'compare', split: '2026-08-20', window_days: '0' }, 'window_days'],
    [{ mode: 'compare', split: '2026-08-20', window_days: '94' }, 'window_days'],
    [{ mode: 'compare', split: '2026-08-20', window_days: '1.5' }, 'window_days'],
    [{ mode: 'compare', split: '2026-09-10', window_days: '7' }, 'split_after_as_of'],
    [{ mode: 'compare', split: 'not-a-date', window_days: '7' }, 'date'],
    [{ mode: 'compare', split: '2026-08-20', window_days: '7', as_of: '2026-09-10T00:00:00Z' }, 'future'],
    [{ mode: 'compare', split: '2026-08-20', window_days: '7', as_of: '2026-09-09T12:00:00.5Z' }, 'timestamp'],
    [{ mode: 'range', from: '2026-09-01', to: '2026-08-01' }, 'order'],
    [{ mode: 'range', ref_prefix: 'home hero' }, 'prefix'],
  ])('rejects draft %o with %s', (patch, error) => {
    const result = signupRefFunnelDraftRequest({ ...defaultSignupRefFunnelDraft(NOW), ...patch }, NOW)
    expect(result).toEqual({ error, request: null })
  })

  it('rejects an unknown mode before sending', () => {
    expect(signupRefFunnelRequestError({ mode: 'cohort' }, NOW)).toBe('mode')
  })

  it('sends only the fields each mode accepts', () => {
    expect(signupRefFunnelParams({ ...rangeRequest, split_at: 'x', window_days: 3, ref_prefix: 'pricing_' })).toEqual({
      mode: 'range', from: rangeRequest.from, to: rangeRequest.to, as_of: rangeRequest.as_of, ref_prefix: 'pricing_',
    })
  })

  it('treats equivalent timestamps and prefixes as the same request', () => {
    expect(sameSignupRefFunnelRequest(compareRequest, { ...compareRequest, split_at: '2026-08-20T00:00:00+00:00', window_days: '7' })).toBe(true)
    expect(sameSignupRefFunnelRequest(compareRequest, { ...compareRequest, window_days: 8 })).toBe(false)
    expect(sameSignupRefFunnelRequest(rangeRequest, { ...rangeRequest, ref_prefix: 'home_' })).toBe(false)
  })

  it('maps failures to distinct admin-facing states', () => {
    expect(signupRefFunnelError({ statusCode: 401 })).toBe('unauthenticated')
    expect(signupRefFunnelError({ status: 403 })).toBe('forbidden')
    expect(signupRefFunnelError({ statusCode: 422, data: { errors: { from: ['Narrow the cohort: maximum 10000 eligible accounts.'] } } })).toBe('oversized')
    expect(signupRefFunnelError({ statusCode: 422, data: { errors: { split_at: ['Too early.'] } } })).toBe('bounds')
    expect(signupRefFunnelError({ statusCode: 429 })).toBe('throttled')
    expect(signupRefFunnelError({ code: 'invalid_signup_ref_request' })).toBe('bounds')
    expect(signupRefFunnelError({ code: 'invalid_signup_ref_report' })).toBe('invalid_response')
    expect(signupRefFunnelError(new Error('offline'))).toBe('request')
  })
})
