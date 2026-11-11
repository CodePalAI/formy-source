import { describe, it, expect } from 'vitest'
import parity from '../fixtures/payment-amount-parity.json'
import {
  configuredAmountMinor,
  findPaymentBlock,
  formatShekels,
  resolvePaymentAmount,
} from '../../lib/forms/payments/resolvePaymentAmount.js'

/**
 * The amount the payment card shows is the amount the server charges. The
 * server's half of the shared fixture is
 * api/tests/Feature/Payments/PaymentAmountParityTest.php.
 */

const block = (settings) => ({ id: 'pay', name: 'תשלום', type: 'payment', provider: 'cardcom', ...settings })
const formFor = (settings) => ({ properties: [...parity.properties, block(settings)] })
const bounds = { minMinor: parity.bounds.min_minor, maxMinor: parity.bounds.max_minor }

describe('the shared payment amount fixture', () => {
  it.each(parity.cases)('$name', ({ block: settings, answers, outcome, amount_minor: amountMinor, reason }) => {
    const resolution = resolvePaymentAmount(formFor(settings), answers, bounds)

    expect(resolution.outcome).toBe(outcome)
    expect(resolution.amountMinor).toBe(amountMinor)
    expect(resolution.reason).toBe(reason)
  })
})

describe('resolvePaymentAmount', () => {
  it('owes nothing on a form without a payment block', () => {
    expect(resolvePaymentAmount({ properties: parity.properties }, {})).toEqual({
      outcome: 'nothing',
      amountMinor: null,
      reason: 'no_block',
      source: null,
    })
  })

  it('ignores the inherited Stripe block, which has no provider', () => {
    const stripe = { id: 'stripe', type: 'payment', amount: 10, currency: 'usd' }

    expect(findPaymentBlock([stripe])).toBeNull()
    expect(resolvePaymentAmount({ properties: [stripe] }, {}).reason).toBe('no_block')
  })

  it('applies no limits unless it is given them', () => {
    expect(resolvePaymentAmount(formFor({ amount_source: 'fixed', amount: '60000' }), {}).outcome).toBe('owed')
  })

  it('reports the source it read', () => {
    expect(resolvePaymentAmount(formFor({ amount_source: 'computed', amount_field_id: 'total' }), { people: 2 }, bounds).source)
      .toBe('computed')
  })
})

describe('configuredAmountMinor', () => {
  it.each([
    ['180', 18000],
    [' 180.5 ', 18050],
    ['0.01', 1],
    [180, 18000],
    [95.5, 9550],
    ['999999999.99', 99999999999],
  ])('reads %j as %j agorot', (value, minor) => {
    expect(configuredAmountMinor(value)).toBe(minor)
  })

  it.each([['1.005'], ['-5'], ['1,000'], ['₪180'], [''], [null], [undefined], [['180']], [-1], [Number.NaN]])(
    'refuses %j',
    (value) => {
      expect(configuredAmountMinor(value)).toBeNull()
    },
  )
})

describe('formatShekels', () => {
  it.each([
    [18000, '₪180'],
    [18050, '₪180.50'],
    [125000, '₪1,250'],
    [5, '₪0.05'],
    [123456789, '₪1,234,567.89'],
    [-2500, '-₪25'],
  ])('writes %j agorot as %s, as Money::formatIls does', (minor, text) => {
    expect(formatShekels(minor)).toBe(text)
  })

  it('writes nothing for an amount it does not have', () => {
    expect(formatShekels(null)).toBe('')
  })
})
