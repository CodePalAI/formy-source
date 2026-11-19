// VAT on a price quote. The rate is set by an order of the Finance Minister
// (section 2 of the VAT Law); it has been 18% since 1 January 2025.
export const VAT_RATE_PERCENT = 18

const toAgorot = (shekels) => Math.round((Number(shekels) || 0) * 100)

// Works in agorot so the net and the VAT shown always add up to the total.
// pricesIncludeVat: the amount already includes VAT, so the VAT is extracted
// from it (net = total ÷ (1 + rate)) instead of added on top.
export function vatBreakdown (amount, ratePercent, { pricesIncludeVat = false } = {}) {
  const rate = Math.min(Math.max(Number(ratePercent) || 0, 0), 100)
  const base = Math.max(toAgorot(amount), 0)
  if (pricesIncludeVat) {
    const vat = Math.round(base * rate / (100 + rate))
    return { net: (base - vat) / 100, vat: vat / 100, total: base / 100 }
  }
  const vat = Math.round(base * rate / 100)
  return { net: base / 100, vat: vat / 100, total: (base + vat) / 100 }
}
