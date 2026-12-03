import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'

// Self-serve tiers a buyer can start today; Enterprise is quoted, so it is
// mentioned in prose on the page rather than given a price row.
const SUMMARY_TIERS = ['free', 'lite', 'basic', 'pro']

const formatter = new Intl.NumberFormat('he-IL')

/**
 * Price rows for marketing pages, derived from the same plan matrix the
 * pricing page and the backend enforce (`api/config/plans.php`), so a price
 * or quota change never leaves a stale hand-written number behind.
 */
export function solutionPricingRows(matrix = FALLBACK_PLAN_MATRIX) {
  return SUMMARY_TIERS
    .map((key) => ({ key, tier: matrix?.tiers?.[key] }))
    .filter(({ tier }) => tier)
    .map(({ key, tier }) => {
      const monthly = Number(tier.price?.monthly) || 0
      const signed = tier.limits?.signed_submissions_limit
      const window = tier.limits?.signed_submissions_window === 'month' ? 'בכל חודש קלנדרי' : 'בכל חודש חיוב'
      return {
        key,
        name: tier.name,
        price: monthly === 0 ? '₪0' : `₪${formatter.format(monthly)} לחודש`,
        signed: signed == null ? 'מסמכים חתומים ללא מכסה' : `${formatter.format(signed)} מסמכים חתומים ${window}`,
      }
    })
}
