import { describe, expect, it } from 'vitest'
import {
  PAYMENT_METHOD_INTENT,
  billingPortalQuery,
  paymentMethodUpdateRoute,
} from '../../lib/billing/payment-method-link.js'

describe('payment-method link', () => {
  it('asks the redirect page for the payment-method deep link', () => {
    expect(paymentMethodUpdateRoute).toEqual({
      name: 'redirect-billing-portal',
      query: { intent: 'payment_method' },
    })
  })

  it('forwards only the known intent to the API', () => {
    expect(billingPortalQuery(PAYMENT_METHOD_INTENT)).toEqual({ intent: 'payment_method' })
    expect(billingPortalQuery(undefined)).toEqual({})
    expect(billingPortalQuery('cancel')).toEqual({})
  })
})
