import { FALLBACK_PLAN_MATRIX, normalizeTier } from '../billing/plan-matrix.js'
import { signedAllowance } from '../billing/plan-presentation.js'

export function minimumTierForPlanLimit(limitKey, requiredValue, {
  matrix = FALLBACK_PLAN_MATRIX,
  interval = 'monthly',
  currentTier = null,
} = {}) {
  const required = Number(requiredValue)
  if (!Number.isFinite(required)) return null

  const order = matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  const rank = tier => Math.max(0, order.indexOf(String(tier || 'free').toLowerCase()))

  for (const tier of order) {
    if (currentTier && rank(tier) <= rank(currentTier)) continue

    const liveTier = matrix?.tiers?.[tier] || {}
    const liveLimits = liveTier.limits || {}
    const fallbackLimits = FALLBACK_PLAN_MATRIX.tiers[tier]?.limits || {}
    const hasLiveLimit = Object.prototype.hasOwnProperty.call(liveLimits, limitKey)
    const hasFallbackLimit = Object.prototype.hasOwnProperty.call(fallbackLimits, limitKey)
    if (!hasLiveLimit && !hasFallbackLimit) continue

    const limit = hasLiveLimit ? liveLimits[limitKey] : fallbackLimits[limitKey]
    const effectiveLimit = limitKey === 'signed_submissions_limit'
      ? signedAllowance(normalizeTier(tier, liveTier), interval)
      : limit
    if (effectiveLimit === null || required <= Number(effectiveLimit)) return tier
  }

  return null
}
