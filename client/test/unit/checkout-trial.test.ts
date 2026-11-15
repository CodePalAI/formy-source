import { describe, expect, it } from 'vitest'
import { checkoutTrialDays, checkoutTrialRule, pricingTrialPromise, trialFirstChargeDate } from '../../lib/billing/checkout-trial'

const matrix = { trial: { days: 14, plans: { lite: { monthly: true, yearly: false }, basic: { monthly: true, yearly: true } } } }

describe('the checkout trial a page may promise', () => {
  it('is promised to a guest wherever a plan has one', () => {
    expect(checkoutTrialDays({ matrix, family: 'lite', interval: 'monthly', guest: true })).toBe(14)
    expect(checkoutTrialDays({ matrix, family: 'lite', interval: 'yearly', guest: true })).toBeNull()
    expect(checkoutTrialDays({ matrix, family: 'pro', interval: 'monthly', guest: true })).toBeNull()
  })

  it('is promised to an account only while the account still qualifies', () => {
    expect(checkoutTrialDays({ matrix, family: 'basic', interval: 'yearly', user: { checkout_trial_eligible: true } })).toBe(14)
    expect(checkoutTrialDays({ matrix, family: 'basic', interval: 'yearly', user: { checkout_trial_eligible: false } })).toBeNull()
    // Not loaded yet reads as "no": a promise the checkout then breaks is worse than a late one.
    expect(checkoutTrialDays({ matrix, family: 'basic', interval: 'yearly', user: null })).toBeNull()
  })

  it('is never promised while no trial is configured', () => {
    expect(checkoutTrialDays({ matrix: { trial: null }, family: 'lite', interval: 'monthly', guest: true })).toBeNull()
    expect(checkoutTrialDays({ matrix: {}, family: 'lite', interval: 'monthly', guest: true })).toBeNull()
    expect(checkoutTrialDays({ matrix: { trial: { days: 0, plans: matrix.trial.plans } }, family: 'lite', interval: 'monthly', guest: true })).toBeNull()
  })

  it('dates the first charge the trial length after today', () => {
    expect(trialFirstChargeDate(14, new Date(2026, 5, 20)).toDateString()).toBe(new Date(2026, 6, 4).toDateString())
  })
})

describe('the trial the pricing page promises a guest', () => {
  it('names the checkout trial on the plans the current cycle carries it on', () => {
    expect(pricingTrialPromise({ matrix, yearly: false })).toEqual({ kind: 'checkout', days: 14, families: ['lite', 'basic'] })
    expect(pricingTrialPromise({ matrix, yearly: true })).toEqual({ kind: 'checkout', days: 14, families: ['basic'] })
  })

  it('prefers the checkout trial, which the paid buttons on the same page open', () => {
    expect(pricingTrialPromise({ matrix: { ...matrix, plan_trial: { tier: 'basic', days: 14 } }, yearly: false }).kind).toBe('checkout')
  })

  it('falls back to the no-card plan trial when no checkout trial is configured', () => {
    expect(pricingTrialPromise({ matrix: { trial: null, plan_trial: { tier: 'basic', days: 14 } } }))
      .toEqual({ kind: 'plan', days: 14, tier: 'basic', withheld: [] })
  })

  it('promises nothing it cannot back', () => {
    expect(pricingTrialPromise({ matrix: { trial: null, plan_trial: null } })).toBeNull()
    expect(pricingTrialPromise({ matrix: {} })).toBeNull()
    expect(pricingTrialPromise({ matrix: { plan_trial: { tier: 'enterprise', days: 14 } } })).toBeNull()
    expect(pricingTrialPromise({ matrix: { plan_trial: { tier: 'basic', days: 0 } } })).toBeNull()
  })
})

describe('the checkout trial stated as a standing rule', () => {
  it('names every plan and cycle that carries it, whatever cycle is on screen', () => {
    expect(checkoutTrialRule({ matrix })).toEqual({ days: 14, families: ['lite', 'basic'], intervals: ['monthly', 'yearly'] })
    const monthlyOnly = { trial: { days: 14, plans: { lite: { monthly: true, yearly: false } } } }
    expect(checkoutTrialRule({ matrix: monthlyOnly })).toEqual({ days: 14, families: ['lite'], intervals: ['monthly'] })
  })

  it('is null while no trial price is configured', () => {
    expect(checkoutTrialRule({ matrix: { trial: null } })).toBeNull()
  })

  it('carries what the no-card trial holds back', () => {
    expect(pricingTrialPromise({ matrix: { plan_trial: { tier: 'basic', days: 14, withheld: ['bulk_send', 'team_invites'] } } }))
      .toEqual({ kind: 'plan', days: 14, tier: 'basic', withheld: ['bulk_send', 'team_invites'] })
  })
})
