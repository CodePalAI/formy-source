import { describe, expect, it } from 'vitest'
import {
  checkoutSummary,
  checkoutTotalsFromEvent,
  formatCheckoutAmount,
  nextChargeDate,
  planCheckoutTotals,
} from '../../lib/billing/checkout-summary'

// Local noon, so the dates read the same in every timezone the suite runs in.
const now = new Date(2026, 9, 7, 12, 0)
// The renewal keeps its date on one line.
const unbroken = (date: string) => date.replace(/ /g, '\u00a0')
const lite = { key: 'lite', monthly: 35, yearly: 29 }

// The shape Paddle.js passes to the event callback: major-unit numbers.
function paddleEvent({ totals = {}, recurring = {}, billingCycle = { interval: 'month', frequency: 1 }, trialPeriod = null, currency = 'ILS' } = {}) {
  const full = { subtotal: 35, discount: 0, tax: 0, total: 35, credit: 0, balance: 35, ...totals }
  const renewal = { subtotal: 35, discount: 0, tax: 0, total: 35, ...recurring }
  return {
    name: 'checkout.loaded',
    data: {
      id: 'che_01',
      transaction_id: 'txn_01',
      status: 'draft',
      currency_code: currency,
      items: [{
        price_id: 'pri_lite_monthly',
        price_name: 'Monthly',
        product: { id: 'pro_lite', name: 'Formy Lite', description: null },
        billing_cycle: billingCycle,
        trial_period: trialPeriod,
        quantity: 1,
        totals: full,
        recurring_totals: renewal,
      }],
      totals: full,
      recurring_totals: renewal,
    },
  }
}

describe('formatCheckoutAmount', () => {
  it('quotes amounts the way the pricing page does', () => {
    expect(formatCheckoutAmount(35)).toBe('₪35')
    expect(formatCheckoutAmount(1788)).toBe('₪1,788')
    expect(formatCheckoutAmount(29.66)).toBe('₪29.66')
    expect(formatCheckoutAmount(35.001)).toBe('₪35')
    expect(formatCheckoutAmount(-7)).toBe('−₪7')
    expect(formatCheckoutAmount(9.5, 'USD')).toBe('$9.50')
    expect(formatCheckoutAmount(12, 'CHF')).toBe('12 CHF')
    expect(formatCheckoutAmount(Number.NaN)).toBe('')
  })
})

describe('checkoutTotalsFromEvent', () => {
  it('reads the totals, renewal and billing cycle Paddle reports', () => {
    expect(checkoutTotalsFromEvent(paddleEvent())).toEqual({
      currency: 'ILS',
      subtotal: 35,
      discount: 0,
      tax: 0,
      total: 35,
      recurringTotal: 35,
      cycle: { interval: 'month', frequency: 1 },
      trial: null,
    })
  })

  it('reads a free trial as nothing due today', () => {
    const totals = checkoutTotalsFromEvent(paddleEvent({
      totals: { subtotal: 0, total: 0, balance: 0 },
      trialPeriod: { interval: 'day', frequency: 14 },
    }))

    expect(totals).toMatchObject({ total: 0, recurringTotal: 35, trial: { interval: 'day', frequency: 14 } })
  })

  it('falls back to the item renewal when the checkout-level one is missing', () => {
    const event = paddleEvent()
    delete (event.data as Record<string, unknown>).recurring_totals

    expect(checkoutTotalsFromEvent(event)?.recurringTotal).toBe(35)
  })

  it.each([
    ['an event without data', { name: 'checkout.closed' }],
    ['an error payload', { type: 'error', code: 'invalid_field', detail: 'x' }],
    ['a missing currency', paddleEvent({ currency: '' })],
    ['a total that is not a number', paddleEvent({ totals: { total: '35' as unknown as number } })],
    ['nothing at all', undefined],
  ])('ignores %s', (_label, event) => {
    expect(checkoutTotalsFromEvent(event)).toBeNull()
  })

  it('drops a billing cycle it cannot name', () => {
    const totals = checkoutTotalsFromEvent(paddleEvent({ billingCycle: { interval: 'fortnight', frequency: 1 } }))

    expect(totals?.cycle).toBeNull()
  })
})

describe('planCheckoutTotals', () => {
  it('quotes the monthly list price', () => {
    expect(planCheckoutTotals(lite)).toEqual({
      currency: 'ILS',
      subtotal: null,
      discount: 0,
      tax: null,
      total: 35,
      recurringTotal: 35,
      cycle: { interval: 'month', frequency: 1 },
      trial: null,
    })
  })

  it('quotes the annual plan as the yearly total, not the per-month price', () => {
    expect(planCheckoutTotals(lite, { yearly: true })).toMatchObject({
      total: 348,
      recurringTotal: 348,
      cycle: { interval: 'year', frequency: 1 },
    })
  })

  it('charges nothing today on a trial', () => {
    expect(planCheckoutTotals(lite, { trialDays: 14 })).toMatchObject({
      total: 0,
      recurringTotal: 35,
      trial: { interval: 'day', frequency: 14 },
    })
  })

  it('has no estimate for a plan without a price', () => {
    expect(planCheckoutTotals(undefined)).toBeNull()
    expect(planCheckoutTotals({ key: 'enterprise', monthly: null, yearly: null })).toBeNull()
  })

  it('takes an approved nonprofit or student discount off the first charge and every renewal', () => {
    expect(planCheckoutTotals(lite, { discountPercent: 50 })).toMatchObject({ total: 17.5, recurringTotal: 17.5 })
    expect(planCheckoutTotals(lite, { yearly: true, discountPercent: 50 })).toMatchObject({ total: 174, recurringTotal: 174 })
    expect(planCheckoutTotals({ key: 'pro', monthly: 179, yearly: 149 }, { yearly: true, discountPercent: 50 }))
      .toMatchObject({ total: 894, recurringTotal: 894 })
  })

  it('charges nothing today on a discounted trial, and quotes the discounted renewal', () => {
    const totals = planCheckoutTotals(lite, { trialDays: 14, discountPercent: 50 })
    expect(totals).toMatchObject({ total: 0, recurringTotal: 17.5 })
    expect(checkoutSummary({ estimate: totals, now })).toMatchObject({
      dueToday: '\u20aa0',
      renewal: expect.stringContaining('\u20aa17.50'),
    })
  })

  it('ignores a discount that is not a real percentage', () => {
    for (const discountPercent of [null, 0, 100, -10, 'x']) {
      expect(planCheckoutTotals(lite, { discountPercent })).toMatchObject({ total: 35, recurringTotal: 35 })
    }
  })

  it('quotes the renewal at list price once a partner discount covering one payment is spent', () => {
    // 10% off the first year only: the renewal is the list price.
    expect(planCheckoutTotals(lite, { yearly: true, discountPercent: 10, discountPayments: 1 }))
      .toMatchObject({ total: 313.2, recurringTotal: 348 })
    // 30% off the first 4 monthly payments: the second is still discounted.
    expect(planCheckoutTotals(lite, { discountPercent: 30, discountPayments: 4 }))
      .toMatchObject({ total: 24.5, recurringTotal: 24.5 })
    // After a trial, the first charge is the one the discount covers.
    expect(planCheckoutTotals(lite, { yearly: true, trialDays: 14, discountPercent: 10, discountPayments: 1 }))
      .toMatchObject({ total: 0, recurringTotal: 313.2 })
    for (const discountPayments of [null, 0, -1, 1.5, 'x']) {
      expect(planCheckoutTotals(lite, { yearly: true, discountPercent: 10, discountPayments }))
        .toMatchObject({ total: 313.2, recurringTotal: 313.2 })
    }
  })
})

describe('nextChargeDate', () => {
  it('lands one billing cycle out, clamped to the end of a shorter month', () => {
    expect(nextChargeDate({ cycle: { interval: 'month', frequency: 1 } }, new Date(2027, 0, 31, 12)))
      .toEqual(new Date(2027, 1, 28, 12))
    expect(nextChargeDate({ cycle: { interval: 'year', frequency: 1 } }, now)).toEqual(new Date(2027, 9, 7, 12))
  })

  it('waits for the trial to end before the first charge', () => {
    expect(nextChargeDate({
      cycle: { interval: 'month', frequency: 1 },
      trial: { interval: 'day', frequency: 14 },
    }, now)).toEqual(new Date(2026, 9, 21, 12))
  })
})

describe('checkoutSummary', () => {
  it('shows the list price and the renewal before Paddle has loaded', () => {
    expect(checkoutSummary({ estimate: planCheckoutTotals(lite), now })).toEqual({
      live: false,
      rows: [],
      dueToday: '₪35',
      renewal: `ואחר כך ₪35 בכל חודש, החל מ-${unbroken('7 בנובמבר 2026')}.`,
    })
  })

  it('itemizes subtotal and tax once Paddle reports them', () => {
    const summary = checkoutSummary({
      live: checkoutTotalsFromEvent(paddleEvent()),
      estimate: planCheckoutTotals(lite),
      now,
    })

    expect(summary).toEqual({
      live: true,
      rows: [
        { key: 'subtotal', label: 'סכום ביניים', value: '₪35' },
        { key: 'tax', label: 'מע״מ ומסים', value: '₪0' },
      ],
      dueToday: '₪35',
      renewal: `ואחר כך ₪35 בכל חודש, החל מ-${unbroken('7 בנובמבר 2026')}.`,
    })
  })

  it('adds tax to a tax-exclusive subtotal', () => {
    const summary = checkoutSummary({
      live: checkoutTotalsFromEvent(paddleEvent({ totals: { subtotal: 29.66, tax: 5.34, total: 35 } })),
      now,
    })

    expect(summary?.rows).toEqual([
      { key: 'subtotal', label: 'סכום ביניים', value: '₪29.66' },
      { key: 'tax', label: 'מע״מ ומסים', value: '₪5.34' },
    ])
  })

  it('says the tax is included when the subtotal already carries it', () => {
    const summary = checkoutSummary({
      live: checkoutTotalsFromEvent(paddleEvent({ totals: { subtotal: 35, tax: 5.34, total: 35 } })),
      now,
    })

    expect(summary?.rows.at(-1)).toEqual({ key: 'tax', label: 'מתוכם מע״מ ומסים', value: '₪5.34' })
  })

  it('shows a discount on today\'s charge and the full price on renewal', () => {
    const summary = checkoutSummary({
      live: checkoutTotalsFromEvent(paddleEvent({ totals: { discount: 7, total: 28 } })),
      now,
    })

    expect(summary?.rows).toContainEqual({ key: 'discount', label: 'הנחה', value: '−₪7' })
    expect(summary?.dueToday).toBe('₪28')
    expect(summary?.renewal).toBe(`ואחר כך ₪35 בכל חודש, החל מ-${unbroken('7 בנובמבר 2026')}.`)
  })

  it('shows only the total when Paddle\'s numbers do not add up', () => {
    const summary = checkoutSummary({
      live: checkoutTotalsFromEvent(paddleEvent({ totals: { subtotal: 40, tax: 1, total: 35 } })),
      now,
    })

    expect(summary?.rows).toEqual([])
    expect(summary?.dueToday).toBe('₪35')
  })

  it('names the trial\'s first charge date and lists no zeroes', () => {
    const summary = checkoutSummary({
      live: checkoutTotalsFromEvent(paddleEvent({
        totals: { subtotal: 0, total: 0, balance: 0 },
        trialPeriod: { interval: 'day', frequency: 14 },
      })),
      now,
    })

    expect(summary).toEqual({
      live: true,
      rows: [],
      dueToday: '₪0',
      renewal: `ואחר כך ₪35 בכל חודש, החל מ-${unbroken('21 באוקטובר 2026')}.`,
    })
  })

  it('quotes an annual renewal a year out', () => {
    const summary = checkoutSummary({ estimate: planCheckoutTotals(lite, { yearly: true }), now })

    expect(summary?.dueToday).toBe('₪348')
    expect(summary?.renewal).toBe(`ואחר כך ₪348 בכל שנה, החל מ-${unbroken('7 באוקטובר 2027')}.`)
  })

  it('fills a missing renewal from the estimate only in the same currency', () => {
    const event = paddleEvent({ currency: 'USD', totals: { subtotal: 10, total: 10 } })
    delete (event.data as Record<string, unknown>).recurring_totals
    delete (event.data.items[0] as Record<string, unknown>).recurring_totals
    delete (event.data.items[0] as Record<string, unknown>).billing_cycle

    const dollars = checkoutSummary({ live: checkoutTotalsFromEvent(event), estimate: planCheckoutTotals(lite), now })
    expect(dollars?.dueToday).toBe('$10')
    expect(dollars?.renewal).toBeNull()

    event.data.currency_code = 'ILS'
    const shekels = checkoutSummary({ live: checkoutTotalsFromEvent(event), estimate: planCheckoutTotals(lite), now })
    expect(shekels?.renewal).toBe(`ואחר כך ₪35 בכל חודש, החל מ-${unbroken('7 בנובמבר 2026')}.`)
  })

  it('has nothing to show without a price', () => {
    expect(checkoutSummary({})).toBeNull()
  })
})
