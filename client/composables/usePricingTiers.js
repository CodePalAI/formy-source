import { computed, unref } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { buildPlanCards } from '~/lib/billing/plan-marketing'

/**
 * usePricingTiers — the marketing plan cards, derived from the live plan matrix.
 *
 * The pricing page and homepage render these cards. The upgrade modal and
 * checkout popover use the same underlying bullet builder and availability
 * flag, keeping catalog entitlement distinct from an enabled service feature.
 *
 * Returns a `ComputedRef` because the plan matrix arrives with the feature
 * flags and can be refreshed by `invalidateFlags()`.
 *
 * `yearly` may be a ref: the signed-document allowance pools across the year on
 * annual billing, so the cards have to re-derive when the visitor flips the
 * billing toggle rather than quoting one cycle's number under both prices.
 */
export function usePricingTiers({ highlightTier = 'basic', bulletLimit = 10, yearly = false } = {}) {
  const { t } = useI18n()
  const { tiersByKey, formatPlanPrice } = usePlanMatrix()
  const customDomainsAvailable = useFeatureFlagRef('custom_domains', null)

  // Hebrew reads these as Western digits with thousands separators ("2,500"),
  // which is what the rest of the pricing surface already does.
  const formatCount = (value) => Number(value).toLocaleString('en-US')

  return computed(() => buildPlanCards({
    tiersByKey: tiersByKey.value,
    t,
    formatPrice: formatPlanPrice,
    formatCount,
    highlightTier,
    bulletLimit,
    yearly: unref(yearly),
    customDomainsAvailable: customDomainsAvailable.value,
  }))
}
