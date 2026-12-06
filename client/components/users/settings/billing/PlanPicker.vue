<template>
  <section
    class="overflow-hidden rounded-xl border border-ink-100 bg-white"
    aria-labelledby="billing-plan-picker"
    data-testid="billing-plan-picker"
  >
    <header class="flex flex-col gap-3 border-b border-ink-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0">
        <h4 id="billing-plan-picker" class="font-semibold text-ink-900">המסלולים שלנו</h4>
        <p class="mt-0.5 text-xs leading-5 text-ink-500">{{ subtitle }}</p>
      </div>

      <div
        class="inline-flex shrink-0 items-center rounded-lg bg-ink-50 p-1"
        role="group"
        aria-label="מחזור חיוב"
      >
        <button
          v-for="option in INTERVAL_OPTIONS"
          :key="option.value"
          type="button"
          class="min-h-9 rounded-md px-3 text-sm font-medium transition"
          :class="interval === option.value
            ? 'bg-white text-ink-900 shadow-sm'
            : 'text-ink-500 hover:text-ink-700'"
          :aria-pressed="interval === option.value"
          :data-testid="`billing-interval-${option.value}`"
          @click="$emit('update:interval', option.value)"
        >
          {{ option.label }}
          <span
            v-if="option.value === 'yearly' && savingsPercent > 0"
            class="ms-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800"
          >
            חיסכון {{ savingsPercent }}%
          </span>
        </button>
      </div>
    </header>

    <!--
      This picker lives inside the settings modal, whose content pane is far
      narrower than the viewport, so three columns only fit at the widest
      breakpoint. Matches the usage grid on the same screen.
    -->
    <div class="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
      <article
        v-for="plan in planCards"
        :key="plan.key"
        class="flex flex-col rounded-xl border p-4 transition"
        :class="[
          plan.isCurrent
            ? 'border-brand-300 bg-brand-50/40 ring-1 ring-brand-200'
            : 'border-ink-100 hover:border-ink-200',
          plan.isHighlighted && !plan.isCurrent ? 'border-brand-400 ring-2 ring-brand-300' : '',
        ]"
        :data-testid="`billing-plan-card-${plan.key}`"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h5 class="text-base font-semibold text-ink-900">{{ plan.name }}</h5>
            <p class="mt-0.5 text-xs text-ink-500">{{ plan.tagline }}</p>
          </div>
          <UBadge
            v-if="plan.isCurrent || plan.isHighlighted"
            color="neutral"
            variant="soft"
            size="sm"
            class="shrink-0 bg-brand-100 text-brand-800"
          >
            {{ plan.isCurrent ? 'המסלול שלכם' : 'המסלול שבחרתם' }}
          </UBadge>
        </div>

        <p class="mt-3 flex items-baseline gap-1">
          <span class="text-2xl font-semibold tabular-nums text-ink-900" dir="ltr">{{ plan.priceLabel }}</span>
          <span class="text-xs text-ink-500">לחודש</span>
        </p>
        <p class="mt-0.5 text-xs text-ink-500">
          {{ interval === 'yearly' ? 'בתשלום שנתי מראש' : 'בתשלום חודשי' }}
        </p>

        <dl class="mt-4 flex-1 space-y-2 border-t border-ink-100 pt-3">
          <div
            v-for="item in plan.highlights"
            :key="item.key"
            class="flex items-baseline justify-between gap-2 text-xs"
          >
            <dt class="text-ink-600">{{ item.label }}</dt>
            <dd class="shrink-0 font-medium tabular-nums text-ink-900">{{ item.value }}</dd>
          </div>
        </dl>

        <UButton
          block
          class="mt-4 min-h-11 justify-center"
          :variant="plan.isCurrent ? 'soft' : (plan.direction === 'upgrade' ? 'solid' : 'outline')"
          :color="plan.isCurrent ? 'neutral' : 'primary'"
          :disabled="plan.isCurrent || busy"
          :loading="pendingPlan === plan.key"
          :label="plan.ctaLabel"
          :data-testid="`billing-plan-select-${plan.key}`"
          @click="$emit('select', { plan: plan.key, interval, direction: plan.direction, purchasable: plan.purchasable })"
        />
      </article>
    </div>

    <footer class="flex flex-col gap-3 border-t border-ink-100 bg-ink-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <p class="text-xs leading-5 text-ink-600">
        צריכים יותר? במסלול ללא הגבלה מתאימים את המכסות, הליווי והחוזה בדיוק אליכם.
      </p>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        class="min-h-11 shrink-0"
        label="דברו איתנו"
        data-testid="billing-contact-sales"
        @click="$emit('contact-sales')"
      />
    </footer>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import {
  planHighlights,
  planLabel,
  planTagline,
  yearlySavingsPercent,
} from '~/lib/billing/plan-presentation.js'

/**
 * The in-app plan picker for the subscription settings screen.
 *
 * It renders every self-serve tier with the same weight, upward and downward:
 * a customer who wants to spend less should not have to hunt through the public
 * pricing page to do it. The parent owns the actual swap, so this component
 * never calls the API — it reports which plan and cadence were chosen and
 * whether that is an upgrade or a downgrade.
 */
const props = defineProps({
  /** Tier the workspace is on right now (free/lite/basic/pro/enterprise). */
  currentTier: { type: String, default: 'free' },
  /** Normalized tier objects from usePlanMatrix, keyed by tier. */
  tiersByKey: { type: Object, default: () => ({}) },
  /** Self-serve families, in ladder order. */
  families: { type: Array, default: () => ['lite', 'basic', 'pro'] },
  /** Cadence currently being previewed by the toggle. */
  interval: { type: String, default: 'monthly' },
  /** Cadence the customer actually pays on, so "current" is exact. */
  currentInterval: { type: String, default: null },
  tierRank: { type: Function, required: true },
  formatPlanPrice: { type: Function, required: true },
  isPurchasable: { type: Function, default: () => true },
  /** Plan a deep link asked us to surface, so the customer lands on it. */
  highlightedPlan: { type: String, default: null },
  /** Whether the customer swaps in place or goes through checkout. */
  canSwap: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  pendingPlan: { type: String, default: null },
})

defineEmits(['select', 'update:interval', 'contact-sales'])

// Proration only exists for someone who already pays us; promising it to a
// customer heading for checkout would be a small lie on the way to a charge.
const subtitle = computed(() => (props.canSwap
  ? 'המעבר בין מסלולים מיידי, והחיוב מתעדכן יחסית לימים שנותרו בתקופה.'
  : 'בחרו מסלול והמשיכו לתשלום מאובטח. אפשר לשנות או לבטל בכל רגע.'))

const INTERVAL_OPTIONS = [
  { value: 'monthly', label: 'חודשי' },
  { value: 'yearly', label: 'שנתי' },
]

// The headline saving is the best one on offer, so the toggle never advertises
// a discount that no plan actually gives.
const savingsPercent = computed(() => props.families.reduce(
  (best, family) => Math.max(best, yearlySavingsPercent(props.tiersByKey?.[family])),
  0,
))

const planCards = computed(() => props.families.map((family) => {
  const tier = props.tiersByKey?.[family] || { key: family }
  const isSameFamily = family === props.currentTier
  // Someone on Lite-monthly looking at the yearly toggle is *not* on the card
  // in front of them, so the billing cadence is part of "current".
  const isCurrent = isSameFamily
    && (props.currentInterval === null || props.currentInterval === props.interval)
  const purchasable = props.isPurchasable(family)

  const direction = isCurrent
    ? 'current'
    : isSameFamily
      ? 'interval'
      : props.tierRank(family) > props.tierRank(props.currentTier) ? 'upgrade' : 'downgrade'

  const ctaLabel = (() => {
    if (isCurrent) return 'המסלול הנוכחי'
    if (!purchasable) return 'דברו איתנו'
    if (direction === 'interval') return props.interval === 'yearly' ? 'מעבר לחיוב שנתי' : 'מעבר לחיוב חודשי'
    if (direction === 'upgrade') return `שדרוג ל${planLabel(family)}`
    return `מעבר ל${planLabel(family)}`
  })()

  return {
    key: family,
    isHighlighted: props.highlightedPlan === family,
    name: planLabel(family),
    tagline: planTagline(family),
    priceLabel: props.formatPlanPrice(props.interval === 'yearly' ? tier.yearly : tier.monthly),
    highlights: planHighlights(tier, props.interval),
    isCurrent,
    direction,
    purchasable,
    ctaLabel,
  }
}))
</script>
