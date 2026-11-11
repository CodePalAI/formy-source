import { describe, expect, it } from 'vitest'

import { VAT_RATE_PERCENT, vatBreakdown } from '../../lib/vat.js'

// Known answers for the price-quote generator's VAT, which took over the job of
// the standalone VAT calculator (docs/seo/decision-log/2026-11-05-helpful-content-vat-merge.md).
describe('vatBreakdown', () => {
  it('uses 18%, the rate since 1 January 2025', () => {
    expect(VAT_RATE_PERCENT).toBe(18)
  })

  it('adds 18% to a price before VAT: 1,000 gives 180 VAT and 1,180', () => {
    expect(vatBreakdown(1000, 18)).toEqual({ net: 1000, vat: 180, total: 1180 })
  })

  it('extracts the VAT from a price that includes it: 1,180 is 1,000 plus 180', () => {
    expect(vatBreakdown(1180, 18, { pricesIncludeVat: true })).toEqual({ net: 1000, vat: 180, total: 1180 })
  })

  it('leaves the amount unchanged at 0%, either way', () => {
    expect(vatBreakdown(1000, 0)).toEqual({ net: 1000, vat: 0, total: 1000 })
    expect(vatBreakdown(1000, 0, { pricesIncludeVat: true })).toEqual({ net: 1000, vat: 0, total: 1000 })
  })

  it('rounds to the agora so the net and the VAT add up to the total', () => {
    for (const amount of [0.01, 99.99, 333.33, 1234.56, 999999.99]) {
      for (const pricesIncludeVat of [false, true]) {
        const { net, vat, total } = vatBreakdown(amount, 18, { pricesIncludeVat })
        expect(Math.round((net + vat) * 100), `${amount} ${pricesIncludeVat}`).toBe(Math.round(total * 100))
        expect(Math.abs(vat * 100 - Math.round(vat * 100))).toBeLessThan(1e-6)
      }
    }
    expect(vatBreakdown(333.33, 18)).toEqual({ net: 333.33, vat: 60, total: 393.33 })
    expect(vatBreakdown(100, 18, { pricesIncludeVat: true })).toEqual({ net: 84.75, vat: 15.25, total: 100 })
  })

  it('treats an empty, negative or out-of-range input as no amount or the nearest valid rate', () => {
    expect(vatBreakdown('', 18)).toEqual({ net: 0, vat: 0, total: 0 })
    expect(vatBreakdown(-50, 18)).toEqual({ net: 0, vat: 0, total: 0 })
    expect(vatBreakdown(1000, -5)).toEqual({ net: 1000, vat: 0, total: 1000 })
    expect(vatBreakdown(1000, '')).toEqual({ net: 1000, vat: 0, total: 1000 })
  })
})
