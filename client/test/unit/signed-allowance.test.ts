import { describe, expect, it, vi } from 'vitest'
import { createRouter, toRouteMatcher } from 'radix3'
import { defu } from 'defu'
import type { NitroRouteRules } from 'nitropack/types'
import {
  applySignedAllowanceToCache,
  collectsSignedDocuments,
  signedAllowanceFrom,
  signedAllowanceNextPlan,
  signedAllowanceState,
  upgradeDestination,
  withSignedAllowance,
} from '../../lib/billing/signed-allowance.js'

vi.mock('../../runtimeConfig', () => ({ default: {} }))
vi.mock('../../lib/ensure-server-local-storage', () => ({}))

describe('signed-document allowance', () => {
  it('knows which forms collect signatures, from the list flag or the definition', () => {
    expect(collectsSignedDocuments({ collects_signatures: true })).toBe(true)
    expect(collectsSignedDocuments({ collects_signatures: false })).toBe(false)
    expect(collectsSignedDocuments({ signing_flow_enabled: true, properties: [] })).toBe(true)
    expect(collectsSignedDocuments({ properties: [{ type: 'text' }, { type: 'signature' }] })).toBe(true)
    expect(collectsSignedDocuments({ properties: [{ type: 'text' }] })).toBe(false)
    expect(collectsSignedDocuments(null)).toBe(false)
  })

  it('turns low at the 80% balance alert and exhausted at nothing left', () => {
    expect(signedAllowanceState(3, 5)).toBe('ok')
    expect(signedAllowanceState(4, 5)).toBe('low')
    expect(signedAllowanceState(5, 5)).toBe('exhausted')
    expect(signedAllowanceState(19, 25)).toBe('ok')
    expect(signedAllowanceState(20, 25)).toBe('low')
    expect(signedAllowanceState(30, 25)).toBe('exhausted')
  })

  it('reads a workspace record, and states nothing without a meter', () => {
    expect(signedAllowanceFrom({
      signed_submissions_used: 20,
      signed_submissions_limit: 25,
      signed_submissions_window: 'period',
      signed_submissions_resets_at: '2026-11-03T08:00:00+00:00',
    })).toEqual({
      limit: 25,
      used: 20,
      remaining: 5,
      percent: 80,
      state: 'low',
      window: 'period',
      resetsAt: '2026-11-03T08:00:00+00:00',
      trial: null,
      targetPlan: undefined,
    })
    expect(signedAllowanceFrom({ signed_submissions_used: 0, signed_submissions_limit: null })).toBeNull()
    expect(signedAllowanceFrom({ signed_submissions_used: 0, signed_submissions_limit: 0 })).toBeNull()
    expect(signedAllowanceFrom(null)).toBeNull()
  })

  it('takes the state and next plan a server payload carries', () => {
    const allowance = signedAllowanceFrom({
      limit: 500, used: 500, remaining: 0, percent: 100, window: 'period', resets_at: null, state: 'exhausted', target_plan: 'enterprise',
    })
    expect(allowance).toMatchObject({ remaining: 0, state: 'exhausted', targetPlan: 'enterprise' })
    expect(signedAllowanceNextPlan(allowance)).toBe('enterprise')
  })

  it('names the next plan up on every metered tier', () => {
    const next = (used: number, limit: number, currentTier: string, interval = 'monthly') => signedAllowanceNextPlan(
      signedAllowanceFrom({ signed_submissions_used: used, signed_submissions_limit: limit }),
      { currentTier, interval },
    )
    expect(next(5, 5, 'free')).toBe('lite')
    expect(next(20, 25, 'lite')).toBe('basic')
    expect(next(150, 150, 'basic')).toBe('pro')
    expect(next(500, 500, 'pro')).toBe('enterprise')
    // An annual allowance is pooled for the year, and so is the next one.
    expect(next(300, 300, 'lite', 'yearly')).toBe('basic')
  })

  it('reads the trial that supplies the plan, from a record and from a payload', () => {
    const trial = { ends_at: '2026-12-17T08:00:00+00:00', free_limit: 5 }
    expect(signedAllowanceFrom({
      signed_submissions_used: 0, signed_submissions_limit: 150, signed_submissions_trial: trial,
    })?.trial).toEqual({ endsAt: '2026-12-17T08:00:00+00:00', freeLimit: 5 })
    expect(signedAllowanceFrom({ limit: 150, used: 150, trial })?.trial).toEqual({ endsAt: '2026-12-17T08:00:00+00:00', freeLimit: 5 })
    expect(signedAllowanceFrom({ limit: 150, used: 1, trial: { ends_at: null } })?.trial).toBeNull()

    // A payload without the key keeps the cached trial; one that says null ends it.
    const cached = { id: 4, signed_submissions_used: 1, signed_submissions_limit: 150, signed_submissions_trial: trial }
    expect(withSignedAllowance(cached, { limit: 150, used: 2 }).signed_submissions_trial).toEqual(trial)
    expect(withSignedAllowance(cached, { limit: 5, used: 2, trial: null }).signed_submissions_trial).toBeNull()
  })

  it('folds a fresh balance into a cached workspace without touching anything else', () => {
    const workspace = { id: 4, name: 'צוות', signed_submissions_used: 1, signed_submissions_limit: 5 }
    expect(withSignedAllowance(workspace, { limit: 5, used: 4, window: 'month', resets_at: '2026-11-01T00:00:00+02:00' })).toEqual({
      id: 4,
      name: 'צוות',
      signed_submissions_used: 4,
      signed_submissions_limit: 5,
      signed_submissions_window: 'month',
      signed_submissions_resets_at: '2026-11-01T00:00:00+02:00',
      signed_submissions_trial: null,
    })
    expect(withSignedAllowance(workspace, null)).toBe(workspace)

    let list: unknown = [workspace, { id: 9 }]
    const queryClient = { setQueryData: (_key: unknown, update: (value: unknown) => unknown) => { list = update(list) } }
    applySignedAllowanceToCache(queryClient, 4, { limit: 5, used: 5 })
    expect((list as Array<Record<string, unknown>>)[0].signed_submissions_used).toBe(5)
    expect((list as Array<Record<string, unknown>>)[1]).toEqual({ id: 9 })
  })

  it('sends an email upgrade link where it can work for the account as it is now', () => {
    expect(upgradeDestination('enterprise', { is_subscribed: true })).toBe('contact')
    expect(upgradeDestination('basic', { is_subscribed: true, active_plan_grant: null })).toBe('change')
    expect(upgradeDestination('basic', { is_subscribed: true, active_plan_grant: { source: 'trial' } })).toBe('checkout')
    expect(upgradeDestination('lite', { is_subscribed: false })).toBe('checkout')
    expect(upgradeDestination('lite', null)).toBe('checkout')
    expect(upgradeDestination('platinum', { is_subscribed: true })).toBe('pricing')
  })

  it('never caches a public form page at the edge, so its availability is current', async () => {
    vi.stubEnv('NUXT_PUBLIC_APP_URL', 'https://formy.co.il')
    vi.stubGlobal('defineNuxtConfig', <T>(value: T) => value)
    const { default: nuxtConfig } = await import('../../nuxt.config')
    const matcher = toRouteMatcher(createRouter<NitroRouteRules>({ routes: nuxtConfig.routeRules }))
    const rules = defu({}, ...matcher.matchAll('/forms/consent-form').reverse()) as NitroRouteRules

    expect(rules.swr).toBeFalsy()
    expect(rules.isr).toBeFalsy()
    expect(rules.cache).toBeFalsy()
  })
})
