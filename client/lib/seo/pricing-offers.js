function numericPrice(value, tierKey) {
  const price = String(value ?? '').replace(/[^\d.-]/g, '')
  if (!price || !Number.isFinite(Number(price)) || Number(price) < 0) {
    throw new TypeError(`Missing or invalid public price for tier "${tierKey}"`)
  }
  return price
}

/**
 * Every price a plan card states, one per billing cycle the plan sells: the
 * monthly price, and the per-month rate on annual billing where that is lower.
 * The card shows all of them whichever cycle the switch is on (the chosen one
 * as its headline, the other on the line under it), and the offers below are
 * built from this same list, so the structured data never quotes a price that
 * is not on the card in the server HTML.
 */
export function tierCyclePrices(tier) {
  // A quote-only plan has no public price.
  if (tier.isContactSales) return []
  const prices = [{ cycle: 'monthly', months: 1, price: tier.monthlyPrice }]
  if (tier.hasYearlyDiscount) prices.push({ cycle: 'yearly', months: 12, price: tier.yearlyPrice })
  return prices
}

export function buildPricingTierOffers(tier, {
  canonicalUrl,
  monthlyLabel,
  yearlyLabel,
  returnPolicy,
  shippingDetails,
}) {
  // Empty for a quote-only plan: an offer at zero would falsely advertise it as free.
  const prices = tierCyclePrices(tier)
  const cycleLabels = { monthly: monthlyLabel, yearly: yearlyLabel }

  const buildOffer = ({ price, months, name }) => ({
    '@type': 'Offer',
    name,
    description: tier.tagline,
    url: `${canonicalUrl}#tier-${tier.key}`,
    priceCurrency: 'ILS',
    price,
    availability: 'https://schema.org/InStock',
    category: 'subscription',
    eligibleRegion: { '@type': 'Country', name: 'IL' },
    hasMerchantReturnPolicy: returnPolicy,
    shippingDetails,
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      price,
      priceCurrency: 'ILS',
      unitCode: 'MON',
      referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' },
      billingDuration: months,
      billingIncrement: months,
    },
  })

  return prices.map(({ cycle, months, price }) => buildOffer({
    price: numericPrice(price, tier.key),
    months,
    name: prices.length > 1 ? `${tier.name} - ${cycleLabels[cycle]}` : tier.name,
  }))
}
