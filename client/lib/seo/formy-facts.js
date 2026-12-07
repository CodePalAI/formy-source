/**
 * formy-facts — the data behind /about, the one page an assistant or a buyer
 * can quote for "what is Formy and what does it cost".
 *
 * Every price and quota on that page is read from the plan matrix (the live
 * `/content/feature-flags` payload, falling back to the mirror of
 * `api/config/plans.php`), never typed into the template. What this module
 * owns is the shape: which facts the table carries, how a null ("unlimited")
 * reads in Hebrew, and the matching schema.org nodes.
 *
 * `FORMY_FACTS_REVIEWED_AT` is the date the page was last checked against the
 * product: the prices and quotas against the live plan matrix, the other facts
 * against the code, the infrastructure definitions and the policies they cite
 * (docs/seo/entity-facts.md lists the sources). `FORMY_FACTS_REVIEWED_LADDER`
 * is the ladder it was checked against; `test/unit/formy-facts.test.ts` fails
 * the moment the plan matrix stops matching it, so the date on the page cannot
 * outlive the numbers.
 */

import { buildFormySoftwareApplicationCore } from './global-jsonld.js'

export const FORMY_FACTS_REVIEWED_AT = '2026-10-17'

/** The ladder as reviewed on `FORMY_FACTS_REVIEWED_AT`. */
export const FORMY_FACTS_REVIEWED_LADDER = Object.freeze({
  extraSeat: { monthly: 29, yearly: 25 },
  tiers: {
    free: { monthly: 0, yearly: 0, signedLimit: 5, signedWindow: 'month', fieldsPerForm: 30, uploadMb: 5, storageMb: 50, includedSeats: 1, aiGenerations: 10, maxSigningSteps: 3 },
    lite: { monthly: 35, yearly: 29, signedLimit: 25, signedWindow: 'period', fieldsPerForm: null, uploadMb: 10, storageMb: 500, includedSeats: 1, aiGenerations: 100, maxSigningSteps: 5 },
    basic: { monthly: 89, yearly: 74, signedLimit: 150, signedWindow: 'period', fieldsPerForm: null, uploadMb: 25, storageMb: 5000, includedSeats: 3, aiGenerations: 400, maxSigningSteps: 10 },
    pro: { monthly: 179, yearly: 149, signedLimit: 500, signedWindow: 'period', fieldsPerForm: null, uploadMb: 50, storageMb: 20000, includedSeats: 10, aiGenerations: 1500, maxSigningSteps: null },
    enterprise: { monthly: null, yearly: null, signedLimit: null, signedWindow: 'period', fieldsPerForm: null, uploadMb: 100, storageMb: null, includedSeats: null, aiGenerations: null, maxSigningSteps: null },
  },
})

/**
 * Where a plan sets no participant cap, a signing round still stores at most
 * this many steps (`UpdateSigningStepsRequest`: `steps` max:20).
 */
export const SIGNING_STEPS_STORAGE_CAP = 20

const FACT_KEYS = ['monthly', 'yearly', 'signedLimit', 'signedWindow', 'fieldsPerForm', 'uploadMb', 'storageMb', 'includedSeats', 'aiGenerations', 'maxSigningSteps']

/** The facts the page states about each tier, in the reviewed-ladder shape. */
export function factsLadder(tiers, extraSeatPrice) {
  return {
    extraSeat: { monthly: extraSeatPrice?.monthly ?? null, yearly: extraSeatPrice?.yearly ?? null },
    tiers: Object.fromEntries(tiers.map((tier) => [
      tier.key,
      Object.fromEntries(FACT_KEYS.map((key) => [key, tier[key] ?? null])),
    ])),
  }
}

const isContactPriced = (tier) => tier.monthly === null || tier.monthly === undefined
const isFree = (tier) => Number(tier.monthly) === 0 && Number(tier.yearly ?? 0) === 0
const hasAnnualPrice = (tier) => !isContactPriced(tier) && !isFree(tier) && tier.yearly !== null && tier.yearly !== undefined

const megabytes = (mb, formatCount) => (mb >= 1000 && mb % 1000 === 0
  ? `${formatCount(mb / 1000)}GB`
  : `${formatCount(mb)}MB`)

/** The cheapest self-serve paid tier's prices, for the summary sentence. */
export function entryPaidPrices(tiers) {
  const paid = tiers.filter((tier) => hasAnnualPrice(tier))
  if (!paid.length) return null
  return {
    monthly: Math.min(...paid.map((tier) => Number(tier.monthly))),
    yearly: Math.min(...paid.map((tier) => Number(tier.yearly))),
  }
}

/**
 * The plan table: one column per tier, one row per fact. Cells are plain
 * strings so the server renders the whole table and a test can read it.
 *
 * @param {object} options
 * @param {object[]} options.tiers normalized tiers (`normalizeTier`) in ladder order
 * @param {(key: string) => string} options.tierName Hebrew display name
 * @param {(value: number) => string} options.formatPrice e.g. `₪35`
 * @param {(value: number) => string} options.formatCount e.g. `1,500`
 */
export function buildFactsPlanTable({ tiers, tierName, formatPrice, formatCount }) {
  const unlimited = 'ללא מכסה'

  const rows = [
    {
      key: 'monthly',
      label: 'מחיר בחיוב חודשי',
      cell: (tier) => {
        if (isContactPriced(tier)) return 'בהצעת מחיר'
        return isFree(tier) ? formatPrice(0) : `${formatPrice(tier.monthly)} לחודש`
      },
    },
    {
      key: 'yearly',
      label: 'מחיר בחיוב שנתי',
      cell: (tier) => {
        if (isContactPriced(tier)) return 'בהצעת מחיר'
        if (!hasAnnualPrice(tier)) return formatPrice(0)
        return `${formatPrice(tier.yearly)} לחודש · ${formatPrice(tier.yearly * 12)} לשנה`
      },
    },
    {
      key: 'signed',
      label: 'מסמכים חתומים',
      cell: (tier) => {
        if (tier.signedLimit === null) return unlimited
        if (tier.signedWindow === 'month') return `${formatCount(tier.signedLimit)} בכל חודש קלנדרי`
        return `${formatCount(tier.signedLimit)} בחודש, או ${formatCount(tier.signedLimit * 12)} לשנה בחיוב שנתי`
      },
    },
    {
      key: 'forms',
      label: 'טפסים ותגובות ללא חתימה',
      cell: () => 'ללא הגבלה',
    },
    {
      key: 'fields',
      label: 'שדות בטופס',
      cell: (tier) => (tier.fieldsPerForm === null ? 'ללא הגבלה' : `עד ${formatCount(tier.fieldsPerForm)}`),
    },
    {
      key: 'participants',
      label: 'משתתפים בסבב חתימות',
      cell: (tier) => (tier.maxSigningSteps === null
        ? `עד ${formatCount(SIGNING_STEPS_STORAGE_CAP)} בסבב`
        : `עד ${formatCount(tier.maxSigningSteps)}`),
    },
    {
      key: 'seats',
      label: 'חברי צוות כלולים',
      cell: (tier) => (tier.includedSeats === null ? unlimited : formatCount(tier.includedSeats)),
    },
    {
      key: 'upload',
      label: 'שדה העלאת קבצים',
      cell: (tier) => {
        if (tier.features?.file_upload === false) return 'לא כלול'
        return tier.uploadMb === null ? 'כלול' : `עד ${megabytes(tier.uploadMb, formatCount)} לקובץ`
      },
    },
    {
      key: 'storage',
      label: 'אחסון קבצים כולל',
      cell: (tier) => (tier.storageMb === null ? unlimited : megabytes(tier.storageMb, formatCount)),
    },
    {
      key: 'ai',
      label: 'בקשות AI בחודש',
      cell: (tier) => (tier.aiGenerations === null ? unlimited : formatCount(tier.aiGenerations)),
    },
  ]

  return {
    columns: tiers.map((tier) => ({ key: tier.key, name: tierName(tier.key) })),
    rows: rows.map((row) => ({
      key: row.key,
      label: row.label,
      cells: tiers.map((tier) => row.cell(tier)),
    })),
  }
}

/**
 * SoftwareApplication with one Offer per published price, built from the same
 * tiers the table renders, so the markup can never quote a price the page
 * does not show. No rating: Formy has none it can show on the page.
 *
 * The node is the site's one Formy application (`<origin>/#software-application`,
 * shared with the home page), with the shared name, alternate name, one-line
 * description and category from `buildFormySoftwareApplicationCore`.
 */
export function buildFactsSoftwareApplication({ origin, appName, tiers, tierName }) {
  const offers = []
  for (const tier of tiers) {
    if (isContactPriced(tier)) continue
    const base = {
      '@type': 'Offer',
      priceCurrency: 'ILS',
      url: `${origin}/pricing#tier-${tier.key}`,
      availability: 'https://schema.org/InStock',
      category: isFree(tier) ? 'free' : 'subscription',
    }
    if (isFree(tier)) {
      offers.push({ ...base, name: tierName(tier.key), price: '0' })
      continue
    }
    const priced = (price, months, cycle) => ({
      ...base,
      name: `${tierName(tier.key)} - ${cycle}`,
      price: String(price),
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: String(price),
        priceCurrency: 'ILS',
        unitCode: 'MON',
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' },
        billingDuration: months,
        billingIncrement: months,
      },
    })
    offers.push(priced(tier.monthly, 1, 'חיוב חודשי'))
    if (hasAnnualPrice(tier)) offers.push(priced(tier.yearly, 12, 'חיוב שנתי'))
  }

  return {
    ...buildFormySoftwareApplicationCore({ origin, appName }),
    offers,
  }
}
