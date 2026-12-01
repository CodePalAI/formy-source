import { computed } from 'vue'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { FALLBACK_PLAN_MATRIX, normalizeTier } from '~/lib/billing/plan-matrix'
import { minimumTierForPlanLimit } from '~/lib/plan/limit-gates'


const CURRENCY_SYMBOLS = {
  ILS: '\u20aa',
  USD: '$',
}

// Prices are grouped ("₪1,788"), which matters once an annual total reaches
// four digits. The schema.org offers strip non-digits before emitting, so the
// separator never reaches the structured data.
const formatNumber = (value) => Number(value).toLocaleString('en-US')

export function usePlanMatrix() {
  const matrix = useFeatureFlagRef('plans', FALLBACK_PLAN_MATRIX)

  const currency = computed(() => matrix.value?.currency || FALLBACK_PLAN_MATRIX.currency)
  const currencySymbol = computed(() => CURRENCY_SYMBOLS[currency.value] || `${currency.value} `)

  const tierOrder = computed(() => matrix.value?.tier_order || FALLBACK_PLAN_MATRIX.tier_order)

  // Seats are bundled per plan and billed per extra head. The pricing page
  // quotes this next to the bundle sizes, so it is read from the same matrix
  // the bundle sizes come from rather than typed into the page.
  const extraSeatPrice = computed(() => ({
    monthly: matrix.value?.extra_seat_price?.monthly ?? FALLBACK_PLAN_MATRIX.extra_seat_price.monthly,
    yearly: matrix.value?.extra_seat_price?.yearly ?? FALLBACK_PLAN_MATRIX.extra_seat_price.yearly,
  }))

  const buildTier = (key) => normalizeTier(key, matrix.value?.tiers?.[key] || {})

  const free = computed(() => buildTier('free'))
  const lite = computed(() => buildTier('lite'))
  const basic = computed(() => buildTier('basic'))
  const pro = computed(() => buildTier('pro'))
  const enterprise = computed(() => buildTier('enterprise'))

  // All tiers in display order (free → … → Unlimited).
  const tiers = computed(() => tierOrder.value.map((key) => buildTier(key)))
  const tiersByKey = computed(() => Object.fromEntries(tiers.value.map((tier) => [tier.key, tier])))

  // Self-serve paid families that map 1:1 to a Paddle checkout (excludes the
  // free tier and the contact-sales Unlimited tier).
  const paidFamilies = ['lite', 'basic', 'pro']

  // The highest self-serve tier — the ceiling for an in-app upgrade CTA. Pro
  // is the top Paddle-checkout tier; the contact-sales Unlimited tier has no
  // self-serve path, so a generic upgrade button never nudges toward it.
  const topSelfServeTier = paidFamilies[paidFamilies.length - 1]

  // Ordinal position of a tier on the ascending ladder (free → … → Unlimited).
  // Unknown/empty tiers rank lowest so they always read as "can upgrade".
  const tierRank = (tier) => {
    const idx = tierOrder.value.indexOf(String(tier || 'free').toLowerCase())
    return idx === -1 ? 0 : idx
  }

  // True when a workspace on `tier` can still self-serve upgrade to a higher
  // paid tier. Gates the dashboard/sidebar upgrade CTAs across *all* tiers
  // (free, Lite, Basic) — not the binary `is_pro` flag, which wrongly treated
  // every paid tier as "fully upgraded" and hid the path up for Lite/Basic.
  const canUpgrade = (tier) => tierRank(tier) < tierRank(topSelfServeTier)

  // The next rung up the ladder, or null at the top. The in-app upgrade nudge
  // offers exactly one step rather than a catalogue: "שדרגו לבייסיק" is a
  // decision a customer can make from the sidebar, "compare our plans" is
  // homework. Unknown/missing tiers rank lowest, so they are offered the entry
  // plan rather than nothing.
  const nextTier = (tier) => {
    const idx = tierOrder.value.indexOf(String(tier || 'free').toLowerCase())
    return tierOrder.value[(idx === -1 ? 0 : idx) + 1] || null
  }

  const minimumTierForLimit = (limitKey, requiredValue, options = {}) =>
    minimumTierForPlanLimit(limitKey, requiredValue, { ...options, matrix: matrix.value })

  const formatPlanPrice = (value) => `${currencySymbol.value}${formatNumber(value)}`

  // Whether a self-serve family has a usable Paddle price behind it. The
  // backend publishes this so the UI never sends someone into a checkout that
  // cannot complete. Unknown families (older cached flags, the offline
  // fallback matrix) read as purchasable: the checkout endpoint still guards
  // the real thing, and failing open here avoids hiding buyable plans.
  const isPurchasable = (family) => {
    const flags = matrix.value?.purchasable
    if (!flags || !(family in flags)) return true
    return Boolean(flags[family])
  }

  return {
    matrix,
    currency,
    currencySymbol,
    tierOrder,
    extraSeatPrice,
    tiers,
    tiersByKey,
    paidFamilies,
    topSelfServeTier,
    tierRank,
    canUpgrade,
    nextTier,
    isPurchasable,
    minimumTierForLimit,
    free,
    lite,
    basic,
    pro,
    enterprise,
    formatPlanPrice,
  }
}