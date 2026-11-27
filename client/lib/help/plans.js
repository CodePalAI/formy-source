/**
 * @fileoverview Plan facts for the help articles, read from the same plan
 * matrix the pricing page renders (lib/billing/plan-matrix.js, the offline
 * mirror of api/config/plans.php). An article's "limits and plans" table is
 * built from these helpers rather than typed in, so a price-list change shows
 * up in every article that depends on it.
 *
 * Plan names are the ones /pricing shows. In the editor, a feature a plan
 * lacks carries a Hebrew tag (`plan_limits.plan_labels`, e.g. "בייסיק").
 */

import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'

export const HELP_PLAN_ORDER = Object.freeze([...FALLBACK_PLAN_MATRIX.tier_order])

export const HELP_PLAN_NAMES = Object.freeze({
  free: 'Free',
  lite: 'Lite',
  basic: 'Basic',
  pro: 'Pro',
  enterprise: 'Unlimited',
})

export const planTier = (tier) => FALLBACK_PLAN_MATRIX.tiers[tier]

export const planLimit = (tier, key) => planTier(tier).limits[key]

export const planHasFeature = (tier, feature) => planTier(tier).features[feature] === true

/** The plans that include a feature, cheapest first. */
export const plansWithFeature = (feature) => HELP_PLAN_ORDER.filter((tier) => planHasFeature(tier, feature))

/** The name of the cheapest plan that includes a feature, e.g. "Basic". */
export const lowestPlanName = (feature) => HELP_PLAN_NAMES[plansWithFeature(feature)[0]]

/** 1500 -> "1,500": the same in Node and in every browser. */
export const formatCount = (value) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/**
 * One table row per plan: its name, then one cell per column, each a function
 * of the tier's matrix entry and its key.
 */
export const planRows = (columns) => HELP_PLAN_ORDER.map((tier) => [
  HELP_PLAN_NAMES[tier],
  ...columns.map((cell) => String(cell(planTier(tier), tier))),
])

/** "כלול" / "לא כלול" for a plan feature. */
export const includedCell = (feature, { yes = 'כלול', no = 'לא כלול' } = {}) => (tier) => (tier.features[feature] === true ? yes : no)

/** A number limit, with `unlimited` for null. */
export const limitCell = (key, { unlimited = 'ללא הגבלה', suffix = '' } = {}) => (tier) => {
  const value = tier.limits[key]
  return value === null || value === undefined ? unlimited : `${formatCount(value)}${suffix}`
}
