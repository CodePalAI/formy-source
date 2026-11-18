import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildPlanCards } from '../../lib/billing/plan-marketing'
import { normalizeMatrix } from '../../lib/billing/plan-matrix'
import { buildPricingTierOffers, tierCyclePrices } from '../../lib/seo/pricing-offers.js'

const options = {
  canonicalUrl: 'https://formy.co.il/pricing',
  monthlyLabel: 'Monthly',
  yearlyLabel: 'Annual',
  returnPolicy: { '@type': 'MerchantReturnPolicy' },
  shippingDetails: { '@type': 'OfferShippingDetails' },
}

const paidTier = {
  key: 'lite',
  name: 'Lite',
  tagline: 'For small teams',
  monthlyPrice: 'ILS 49',
  yearlyPrice: 'ILS 39',
  hasYearlyDiscount: true,
  isContactSales: false,
}

describe('pricing structured-data offers', () => {
  it('does not advertise quote-only plans as free', () => {
    expect(buildPricingTierOffers({
      ...paidTier,
      key: 'enterprise',
      monthlyPrice: 'Contact sales',
      yearlyPrice: 'Contact sales',
      isContactSales: true,
    }, options)).toEqual([])
  })

  it('preserves the genuinely free plan as a zero-price offer', () => {
    const offers = buildPricingTierOffers({
      ...paidTier,
      key: 'free',
      monthlyPrice: 'ILS 0',
      yearlyPrice: 'ILS 0',
      hasYearlyDiscount: false,
    }, options)
    expect(offers).toHaveLength(1)
    expect(offers[0].price).toBe('0')
    expect(offers[0].url).toBe(`${options.canonicalUrl}#tier-free`)
  })

  it('quotes the displayed monthly rates and their respective billing commitments', () => {
    const offers = buildPricingTierOffers(paidTier, options)
    expect(offers.map(offer => offer.price)).toEqual(['49', '39'])
    expect(offers.map(offer => offer.priceSpecification.billingDuration)).toEqual([1, 12])
    for (const offer of offers) {
      expect(offer.priceCurrency).toBe('ILS')
      expect(offer.priceSpecification.price).toBe(offer.price)
      expect(offer.url).toBe(`${options.canonicalUrl}#tier-lite`)
      expect(offer.hasMerchantReturnPolicy).toEqual(options.returnPolicy)
    }
  })

  it('retains decimal rates and strips display-only thousands separators', () => {
    const offers = buildPricingTierOffers({
      ...paidTier,
      monthlyPrice: 'ILS 1,299.50',
      hasYearlyDiscount: false,
    }, options)
    expect(offers[0].price).toBe('1299.50')
  })

  it.each(['', 'Unavailable', 'ILS -10', '1.2.3'])('does not silently replace an invalid price (%s) with zero', (monthlyPrice) => {
    expect(() => buildPricingTierOffers({ ...paidTier, monthlyPrice }, options)).toThrow(TypeError)
  })
})

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const hebrew = JSON.parse(readFileSync(resolve(clientRoot, 'i18n/lang/he.json'), 'utf8'))
const translate = (key: string, params: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<any>((node, part) => node?.[part], hebrew)
  if (typeof value !== 'string') throw new Error(`missing he.json key: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}

// The real ladder the cards render before the feature flags answer, formatted
// the way usePlanMatrix formats it.
const cards = buildPlanCards({
  tiersByKey: Object.fromEntries(normalizeMatrix().map((tier: { key: string }) => [tier.key, tier])),
  t: translate,
  formatPrice: (value: number) => `₪${Number(value).toLocaleString('en-US')}`,
  formatCount: (value: number) => Number(value).toLocaleString('en-US'),
  yearly: true,
})
const amount = (price: string) => Number(price.replace(/[^\d.]/g, ''))

describe('pricing offers restate the plan cards', () => {
  it('lists every price a card shows on either cycle, and nothing for a quote-only plan', () => {
    expect(cards.some(card => card.hasYearlyDiscount)).toBe(true)
    for (const card of cards) {
      const listed = tierCyclePrices(card).map(entry => entry.price)
      if (card.isContactSales) {
        expect(listed, card.key).toEqual([])
        continue
      }
      // The headline on each side of the switch, once each.
      expect(listed, card.key).toContain(card.monthlyPrice)
      expect(listed, card.key).toContain(card.yearlyPrice)
      expect(listed, card.key).toHaveLength(card.hasYearlyDiscount ? 2 : 1)
    }
  })

  it('quotes exactly those prices, each with its own billing cycle', () => {
    for (const card of cards) {
      const listed = tierCyclePrices(card)
      const offers = buildPricingTierOffers(card, options)
      expect(offers.map(offer => Number(offer.price)), card.key).toEqual(listed.map(entry => amount(entry.price)))
      expect(offers.map(offer => offer.priceSpecification.billingDuration), card.key).toEqual(listed.map(entry => entry.months))
    }
  })
})
