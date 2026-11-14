import { describe, expect, it } from 'vitest'
import {
  CHECKOUT_RECOVERY_FLOWS,
  checkoutRecoveryCompletionRoute,
  checkoutRecoverySuccessPath,
  normalizeCheckoutRecoveryBootstrap,
} from '../../lib/billing/checkout-recovery'

const transactionId = `txn_${'a'.repeat(26)}`

describe('checkout recovery contract', () => {
  it('normalizes a new-subscription recovery response', () => {
    expect(normalizeCheckoutRecoveryBootstrap({
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION,
      plan_family: 'basic',
      plan: 'yearly',
      customer_id: 'must_not_escape',
    }, transactionId)).toEqual({
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION,
      plan_family: 'basic',
      plan: 'yearly',
    })
  })

  it('carries a resumed free trial, and nothing it cannot vouch for', () => {
    const base = {
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION,
      plan_family: 'lite',
      plan: 'monthly',
    }
    expect(normalizeCheckoutRecoveryBootstrap({ ...base, trial: { days: 14 } }, transactionId).trial).toEqual({ days: 14 })
    expect(normalizeCheckoutRecoveryBootstrap({ ...base, trial: { days: 'x' } }, transactionId)).not.toHaveProperty('trial')
    expect(normalizeCheckoutRecoveryBootstrap({ ...base, trial: null }, transactionId)).not.toHaveProperty('trial')
  })

  it('normalizes maintenance without retaining purchase metadata', () => {
    expect(normalizeCheckoutRecoveryBootstrap({
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE,
      plan_family: 'pro',
      plan: 'monthly',
    }, transactionId)).toEqual({
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE,
      plan_family: null,
      plan: null,
    })
  })

  it.each([
    [{}, 'missing fields'],
    [{ client_side_token: 'token', environment: 'production', transaction_id: transactionId, flow: 'unknown' }, 'unknown flow'],
    [{ client_side_token: 'token', environment: 'production', transaction_id: transactionId, flow: CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION, plan_family: 'enterprise', plan: 'monthly' }, 'unknown plan'],
  ])('rejects invalid recovery responses: %s', (response) => {
    expect(() => normalizeCheckoutRecoveryBootstrap(response, transactionId)).toThrow('Invalid checkout recovery response')
  })

  it('routes purchases to activation and maintenance back to the app', () => {
    expect(checkoutRecoverySuccessPath(CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION))
      .toBe('/subscriptions/success')
    expect(checkoutRecoveryCompletionRoute(CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION))
      .toEqual({ name: 'subscriptions-success' })
    expect(checkoutRecoverySuccessPath(CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE))
      .toBe('/home')
    expect(checkoutRecoveryCompletionRoute(CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE))
      .toEqual({ name: 'home' })
  })
})
