<template>
  <div
    ref="root"
    class="pricing-tiers"
  >
    <!-- The billing switch. Every price below changes with it, and the saving
         it buys is stated where the decision happens. -->
    <div
      v-if="showBillingToggle"
      class="tier-cycle"
      data-testid="pricing-cycle-bar"
      @pointerdown.capture="lastInput = 'pointer'"
      @keydown.capture="lastInput = 'keyboard'"
    >
      <PricingCycleToggle
        v-model="isYearly"
        :save-percent="savePercent"
        :instant="lastInput === 'keyboard'"
      />
    </div>

    <ul
      class="tier-grid"
      :class="showBillingToggle && 'has-cycle'"
    >
      <li
        v-for="tier in selfServeTiers"
        :id="`tier-${tier.key}`"
        :key="tier.key"
        class="tier-slot"
      >
        <article
          :class="['tier-card', tier.highlighted && 'tier-card--rec']"
          :data-tier="tier.key"
          :aria-labelledby="`tier-${tier.key}-name`"
        >
          <span
            v-if="tier.highlighted"
            class="tier-ribbon bg-brand-gradient-strong"
          >{{ t('pricing.plans.recommended') }}</span>

          <div class="tier-head">
            <div class="tier-id">
              <component
                :is="headingLevel"
                :id="`tier-${tier.key}-name`"
                class="tier-name"
              >
                {{ tier.name }}
              </component>
              <p class="tier-tag">
                {{ tier.tagline }}
              </p>
            </div>
            <div class="tier-cost">
              <p class="tier-price">
                <bdi
                  :ref="el => setSwapRef(`${tier.key}-amount`, el)"
                  class="tier-amount"
                  dir="ltr"
                  :style="{ minInlineSize: priceWidth(tier) }"
                >{{ displayPrice(tier) }}</bdi>
                <span
                  v-if="!tier.isFree && tier.unit"
                  class="tier-per"
                >{{ tier.unit }}</span>
              </p>
              <!-- The cycle the switch is on, then the price on the other one,
                   so a paid card always states both of its prices: two lines
                   on a phone, one from 768px. -->
              <div
                :ref="el => setSwapRef(`${tier.key}-billed`, el)"
                class="tier-billing"
              >
                <p
                  class="tier-billed"
                  data-testid="pricing-billing-line"
                >
                  {{ billedLine(tier) }}
                </p>
                <p
                  v-if="otherCycle(tier)"
                  class="tier-other"
                  data-testid="pricing-other-cycle"
                >
                  <bdi
                    class="tier-other__amount"
                    dir="ltr"
                  >{{ otherCycle(tier).price }}</bdi>
                  {{ otherCycle(tier).label }}
                </p>
              </div>
            </div>
          </div>

          <!--
            `custom` so the click handler runs before navigation. A plain
            `@click` on NuxtLink fires after RouterLink's own handler has
            already followed the guest href, which sent signed-in buyers to
            /register and on to /home instead of into checkout.
          -->
          <NuxtLink
            v-slot="{ href, navigate }"
            :to="ctaTarget(tier)"
            custom
          >
            <a
              :href="href"
              :class="['tier-btn', 'tier-cta', tier.highlighted && 'tier-btn--primary bg-brand-gradient-strong']"
              :aria-label="`${ctaLabel(tier)} — ${tier.name}`"
              @click="onCtaClick(tier, $event, navigate)"
            >{{ ctaLabel(tier) }}</a>
          </NuxtLink>

          <!-- Rendered on every card, empty where there is no trial, so the
               lines below start at the same height across the row. -->
          <p
            :class="['tier-trial text-emerald-700', !cardTrialDays(tier) && 'is-empty']"
            :data-testid="cardTrialDays(tier) ? 'pricing-trial-note' : null"
          >
            {{ cardTrialDays(tier) ? t('pricing.cards.trial', { days: cardTrialDays(tier) }) : '' }}
          </p>

          <p class="tier-inherit">
            {{ tier.inheritsFrom ? t('pricing.cards.inherits', { plan: tier.inheritsFrom }) : t('pricing.cards.includes') }}
          </p>
          <ul class="tier-lines">
            <li
              v-for="line in tier.lines"
              :key="line"
              class="tier-line"
            >
              <svg
                class="tier-check"
                viewBox="0 0 20 20"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              ><path d="M5 10.5l3.2 3.2L15 7" /></svg>
              <span><PricingKeptText :text="line" /></span>
            </li>
          </ul>
        </article>
      </li>
    </ul>

    <!--
      The contact-priced tier as one light strip under the four cards. On
      /pricing its button opens the callback form right under it; elsewhere it
      jumps to the page's organisation band. A self-hosted install has no
      sales team behind it, so without a quote ref there is no strip.
    -->
    <div
      v-if="contactTier && orgQuoteRef"
      :id="`tier-${contactTier.key}`"
      class="tier-strip"
    >
      <div class="tier-strip__text">
        <component
          :is="headingLevel"
          :id="`tier-${contactTier.key}-name`"
          class="tier-strip__title"
        >
          {{ contactTier.name }}
        </component>
        <p class="tier-strip__body">
          {{ stripBody }}
        </p>
      </div>
      <button
        v-if="quoteControls"
        type="button"
        class="tier-btn tier-strip__cta"
        :aria-expanded="quoteExpanded ? 'true' : 'false'"
        :aria-controls="quoteControls"
        :data-ref="orgQuoteRef"
        data-testid="pricing-org-quote"
        @click="openQuote"
      >
        {{ t('pricing.cards.strip.cta') }}
      </button>
      <a
        v-else
        href="#org-quote"
        class="tier-btn tier-strip__cta"
        :data-ref="orgQuoteRef"
        :aria-label="`${t('pricing.cards.strip.cta')} — ${contactTier.name}`"
        data-testid="pricing-org-quote"
        @click="onQuoteClick(orgQuoteRef)"
      >{{ t('pricing.cards.strip.cta') }}</a>
    </div>

    <p
      v-if="compareHref"
      class="tier-compare"
    >
      <a
        :href="compareHref"
        class="tier-compare__link"
        data-testid="pricing-compare-link"
      >
        {{ t('pricing.cards.compare_link') }}
        <svg
          viewBox="0 0 20 20"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path d="M12 5l-5 5 5 5" /></svg>
      </a>
    </p>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, unref, watch } from 'vue'
import PricingCycleToggle from '~/components/pricing/PricingCycleToggle.vue'
import PricingKeptText from '~/components/pricing/PricingKeptText.vue'
import { usePricingTiers } from '~/composables/usePricingTiers'
import { usePlanCta } from '~/composables/usePlanCta'
import { formatBulletList } from '~/lib/billing/plan-marketing'
import { tierCyclePrices } from '~/lib/seo/pricing-offers.js'

/**
 * PricingTiers — the one plan grid rendered by every public surface that sells
 * a plan, so the pricing page and the homepage cannot drift apart in content or
 * in layout.
 *
 * Four white cards, each a name, a big price, one button and four lines, then
 * the contact-priced tier as one light strip. Card content comes from
 * `usePricingTiers()`, which derives it from the live plan matrix the backend
 * enforces against; nothing is hand-written per tier.
 */
const props = defineProps({
  /** Preselect the annual cycle — the cheaper, advertised default. */
  modelValue: { type: Boolean, default: true },
  showBillingToggle: { type: Boolean, default: true },
  /** Which card wears the ribbon. */
  highlightTier: { type: String, default: 'basic' },
  /**
   * Builds the guest destination for a tier's CTA, so each page can attribute
   * the eventual signup to itself.
   */
  ctaWithRef: {
    type: Function,
    default: (refName) => ({ name: 'register', query: { ref: refName } }),
  },
  /**
   * Set where the page can take an organisation's request: the strip then
   * shows, and its request is tagged with this ref. Null hides the strip.
   */
  orgQuoteRef: { type: String, default: null },
  /**
   * The id of a callback form the strip's button opens in place (on
   * /pricing). Without it the button jumps to the page's `#org-quote` band.
   */
  quoteControls: { type: String, default: null },
  /** Whether that in-place form is open, for the button's `aria-expanded`. */
  quoteExpanded: { type: Boolean, default: false },
  /** Analytics attribution for the in-app checkout the CTA opens. */
  sourceSurface: { type: String, default: 'pricing_page' },
  /** Card names sit under a section heading on the homepage. */
  headingLevel: { type: String, default: 'h3' },
  /** A link to the full comparison under the strip; none without one. */
  compareHref: { type: String, default: null },
  /**
   * More of the page that keeps the help launcher away while it crosses the
   * launcher's corner, as a selector (the callback panel, the rows under the
   * strip). The cards always do.
   */
  launcherGuard: { type: String, default: null },
})

const emit = defineEmits(['update:modelValue', 'quote'])

const { t } = useI18n()

const isYearly = ref(props.modelValue)
watch(() => props.modelValue, (value) => { isYearly.value = value })

// The cycle the prices on screen show. It trails `isYearly` by the length of
// the fade-out, so a figure never changes while it can be read.
const shownYearly = ref(props.modelValue)
const lastInput = ref('pointer')

const tiers = usePricingTiers({ highlightTier: props.highlightTier, yearly: isYearly })
const allTiers = computed(() => unref(tiers) || [])
const selfServeTiers = computed(() => allTiers.value.filter(tier => !tier.isContactSales))
const contactTier = computed(() => allTiers.value.find(tier => tier.isContactSales) || null)

const { isSignedIn, cardTrialDays, ctaLabel, ctaTarget, onCtaClick, onQuoteClick } = usePlanCta({
  yearly: isYearly,
  ctaWithRef: () => props.ctaWithRef,
  sourceSurface: () => props.sourceSurface,
})

const displayPrice = tier => (shownYearly.value ? tier.yearlyPrice : tier.monthlyPrice)

const billedLine = (tier) => {
  if (tier.isFree) return t('pricing.cards.billed.free')
  return t(shownYearly.value ? 'pricing.cards.billed.yearly' : 'pricing.cards.billed.monthly')
}

// The price on the cycle the switch is not on, from the list the structured
// data is built from: whichever cycle is on screen, a paid card states every
// price the page's offers quote.
const otherCycle = (tier) => {
  const prices = tierCyclePrices(tier)
  if (prices.length < 2) return null
  const other = prices.find(entry => entry.cycle === (shownYearly.value ? 'monthly' : 'yearly'))
  return other ? { price: other.price, label: t(`pricing.cards.billed.${other.cycle}`) } : null
}

// The figure keeps the width of the longer of its two prices, so the unit
// beside it never moves when the cycle flips.
const priceWidth = (tier) => {
  const longest = Math.max(String(tier.monthlyPrice || '').length, String(tier.yearlyPrice || '').length)
  return longest ? `${longest}ch` : null
}

const savePercent = computed(() => Math.max(0, ...allTiers.value.map(tier => Number(tier.yearlySavingsPercent) || 0)))

const stripBody = computed(() => {
  const axes = contactTier.value?.unlimitedAxes || []
  return axes.length
    ? t('pricing.cards.strip.body', { axes: formatBulletList(axes) })
    : t('pricing.cards.strip.body_quote')
})

const openQuote = () => {
  onQuoteClick(props.orgQuoteRef)
  emit('quote')
}

// ── The cycle swap ────────────────────────────────────────────────────
// Prices and billed lines blur out, change, and blur back in; nothing around
// them moves. A keyboard change, reduced motion or a browser without the Web
// Animations API swaps them at once.
const swapEls = new Map()
const setSwapRef = (key, el) => {
  if (el) swapEls.set(key, el)
  else swapEls.delete(key)
}
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const prefersReducedMotion = () => typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
let swapRun = 0

watch(isYearly, (value) => {
  emit('update:modelValue', value)
  const els = [...swapEls.values()].filter(el => typeof el.animate === 'function')
  if (!els.length || lastInput.value === 'keyboard' || prefersReducedMotion()) {
    shownYearly.value = value
    return
  }

  const run = ++swapRun
  const fadeOut = els.map(el => el.animate([
    { opacity: 1, filter: 'blur(0)', transform: 'translateY(0)' },
    { opacity: 0, filter: 'blur(2px)', transform: 'translateY(4px)' },
  ], { duration: 90, easing: EASE_OUT, fill: 'forwards' }))

  Promise.all(fadeOut.map(animation => animation.finished))
    .then(() => {
      if (run !== swapRun) return
      shownYearly.value = isYearly.value
      return nextTick().then(() => {
        els.forEach(el => el.animate([
          { opacity: 0, filter: 'blur(2px)', transform: 'translateY(-4px)' },
          { opacity: 1, filter: 'blur(0)', transform: 'translateY(0)' },
        ], { duration: 160, easing: EASE_OUT }))
        fadeOut.forEach(animation => animation.cancel())
      })
    })
    .catch(() => {
      shownYearly.value = isYearly.value
      fadeOut.forEach(animation => animation.cancel())
    })
})

// ── The help launcher ─────────────────────────────────────────────────
// The launcher floats in the bottom corner, where it would sit on a card's
// lines or button. While the cards (or what the page guards with them) fill
// that band of the screen it steps aside; it is back once they have passed.
const root = ref(null)
const launcherSuppressed = useState('support-launcher-suppressed', () => false)
let launcherObserver = null
onMounted(() => {
  if (!root.value || typeof IntersectionObserver === 'undefined') return
  const inBand = new Set()
  launcherObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => (entry.isIntersecting ? inBand.add(entry.target) : inBand.delete(entry.target)))
    launcherSuppressed.value = inBand.size > 0
  }, { rootMargin: '-80% 0px 0px 0px' })
  launcherObserver.observe(root.value)
  if (props.launcherGuard) document.querySelectorAll(props.launcherGuard).forEach(el => launcherObserver.observe(el))
})
onBeforeUnmount(() => {
  launcherObserver?.disconnect()
  launcherSuppressed.value = false
})

defineExpose({ tiers, isSignedIn })
</script>

<style scoped>
/* ── The billing switch ──────────────────────────────────────────────── */

.tier-cycle {
  display: flex;
  justify-content: center;
}

/* ── The four cards ──────────────────────────────────────────────────── */

.tier-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.125rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tier-grid.has-cycle {
  margin-top: 1.875rem;
}

.tier-slot {
  display: flex;
  min-width: 0;
}

.tier-card {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  padding: 1.375rem 1.25rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 1.125rem;
  background: #fff;
  transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}

/* The hover shadow lives on its own layer and fades in, so the card never
 * repaints a moving shadow. */
.tier-card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: 0 24px 48px -28px rgb(15 23 42 / 0.28);
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .tier-card:hover {
    transform: translateY(-3px);
  }

  .tier-card:hover::after {
    opacity: 1;
  }
}

/* The ring is a shadow, so the recommended card is exactly as big as the
 * others. */
.tier-card--rec {
  border-color: transparent;
  box-shadow:
    0 0 0 2px var(--color-brand-500),
    0 28px 56px -28px rgb(37 99 235 / 0.5);
}

.tier-ribbon {
  position: absolute;
  top: -0.8125rem;
  left: 50%;
  display: inline-flex;
  align-items: center;
  height: 1.625rem;
  padding-inline: 0.875rem;
  border-radius: 9999px;
  box-shadow: var(--shadow-glow-brand);
  color: #fff;
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
  transform: translateX(-50%);
}

/* A phone reads the card's head as one row: who it is for at the start,
 * what it costs at the end. */
.tier-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}

.tier-cost {
  flex: none;
  text-align: end;
}

.tier-name {
  margin: 0;
  color: var(--color-ink-950);
  font-size: 1.1875rem;
  font-weight: 700;
  line-height: 1.15;
}

.tier-tag {
  margin: 0.25rem 0 0;
  color: var(--color-ink-500);
  font-size: 0.875rem;
  line-height: 1.55;
}

.tier-price {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: flex-end;
  gap: 0 0.375rem;
  margin: 0;
}

.tier-amount {
  display: inline-block;
  color: var(--color-ink-950);
  font-size: 2.25rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  letter-spacing: -0.02em;
  unicode-bidi: isolate;
}

.tier-per {
  color: var(--color-ink-500);
  font-size: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
}

.tier-billing {
  margin-top: 0.125rem;
}

.tier-billed,
.tier-other {
  margin: 0;
  color: var(--color-ink-500);
  font-size: 0.8125rem;
  line-height: 1.55;
}

.tier-other__amount {
  font-variant-numeric: tabular-nums;
}

.tier-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  padding-inline: 1.25rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 9999px;
  background-color: #fff;
  color: var(--color-ink-800);
  font: inherit;
  font-size: 0.9375rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    transform 160ms cubic-bezier(0.23, 1, 0.32, 1),
    background-color 200ms ease,
    border-color 200ms ease;
}

.tier-btn:active {
  transform: scale(0.97);
}

.tier-btn:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.tier-btn--primary {
  border-color: transparent;
  box-shadow: var(--shadow-glow-brand);
  color: #fff;
}

@media (hover: hover) and (pointer: fine) {
  .tier-btn:not(.tier-btn--primary):hover {
    border-color: var(--color-brand-300);
    background-color: var(--color-brand-50);
  }

  .tier-btn--primary:hover {
    filter: brightness(1.06);
  }
}

.tier-cta {
  width: 100%;
  min-height: 3rem;
  margin-top: 1rem;
  font-size: 1rem;
}

.tier-trial {
  margin: 0.625rem 0 0;
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.55;
  text-align: center;
}

.tier-trial.is-empty {
  display: none;
}

.tier-inherit {
  margin: 1rem 0 0;
  padding-top: 0.875rem;
  border-top: 1px solid var(--color-ink-100);
  color: var(--color-ink-500);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.55;
}

.tier-lines {
  display: grid;
  align-content: start;
  gap: 0.5625rem;
  margin: 0.625rem 0 0;
  padding: 0;
  list-style: none;
}

.tier-line {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  color: var(--color-ink-700);
  font-size: 0.9375rem;
  line-height: 1.45;
}

.tier-line:first-child {
  color: var(--color-ink-900);
  font-weight: 600;
}

.tier-check {
  flex: none;
  margin-top: 0.1875rem;
  color: var(--color-brand-600);
}

/* Two cards a row on a tablet, each wide enough that nothing in its head
 * wraps. */
@media (min-width: 768px) {
  .tier-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem 1.25rem;
  }

  .tier-grid.has-cycle {
    margin-top: 3.25rem;
  }

  .tier-card {
    padding: 1.875rem 1.625rem;
    border-radius: 1.25rem;
  }

  .tier-head {
    display: block;
  }

  .tier-cost {
    text-align: start;
  }

  .tier-name {
    font-size: 1.3125rem;
  }

  .tier-tag {
    min-height: 1.5em;
    font-size: 0.9375rem;
  }

  .tier-price {
    justify-content: flex-start;
    margin-top: 1.375rem;
  }

  .tier-amount {
    font-size: 3.25rem;
  }

  .tier-per {
    font-size: 1rem;
  }

  /* One row from 768px, each phrase kept whole, so the card's head is no
   * taller than with the billed line alone. */
  .tier-billing {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    margin-top: 0.375rem;
  }

  .tier-billed {
    min-height: 1.4em;
  }

  .tier-billed,
  .tier-other {
    font-size: 0.875rem;
    white-space: nowrap;
  }

  .tier-other::before {
    content: '·';
    content: '·' / '';
    margin-inline: 0.375rem;
  }

  .tier-cta {
    margin-top: 1.375rem;
  }

  /* One height on every card in a row, so the lines start level. */
  .tier-trial {
    min-height: 1.3em;
    line-height: 1.3;
  }

  .tier-trial.is-empty {
    display: block;
  }

  .tier-inherit {
    margin-top: 0.875rem;
    padding-top: 1.125rem;
    font-size: 0.875rem;
  }

  .tier-lines {
    gap: 0.75rem;
    margin-top: 0.75rem;
  }
}

/* Four across. Each card is a subgrid of the row, so a tagline or a price
 * that wraps in one card moves the same line in all four. */
@media (min-width: 1024px) {
  .tier-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    grid-template-rows: repeat(8, auto);
    gap: 0 1.25rem;
  }

  .tier-slot,
  .tier-card {
    display: grid;
    grid-row: span 8;
    grid-template-rows: subgrid;
    row-gap: 0;
  }

  .tier-head,
  .tier-id,
  .tier-cost {
    display: contents;
  }
}

/* Below the comp's 1180px container the four cards narrow; a little less
 * inset keeps each price and its unit on one line. */
@media (min-width: 1024px) and (max-width: 1279.98px) {
  .tier-grid {
    column-gap: 1rem;
  }

  .tier-card {
    padding-inline: 1.25rem;
  }

  .tier-amount {
    font-size: min(3.25rem, 4.4vw);
  }
}

/* The narrowest four-across widths: just enough room that each card's
 * allowance and every short line stay on one row, so the lines below them sit
 * level across the four cards. */
@media (min-width: 1024px) and (max-width: 1139.98px) {
  .tier-grid {
    column-gap: 0.75rem;
  }

  .tier-card {
    padding-inline: 1.125rem;
  }

  .tier-line {
    gap: 0.5rem;
    font-size: 0.875rem;
  }
}

/* ── The Unlimited strip ─────────────────────────────────────────────── */

.tier-strip {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 1.25rem;
  margin-top: 1.5rem;
  padding: 1.125rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 1rem;
  background: var(--color-surface-muted);
}

.tier-strip__text {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 0.75rem;
}

.tier-strip__title {
  margin: 0;
  color: var(--color-ink-950);
  font-size: 1.0625rem;
  font-weight: 700;
  line-height: 1.55;
}

.tier-strip__body {
  margin: 0;
  color: var(--color-ink-600);
  font-size: 0.9375rem;
}

.tier-strip__cta {
  width: 100%;
}

@media (min-width: 768px) {
  .tier-strip {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding-block: 1.125rem;
    padding-inline: 1.125rem 1.5rem;
  }

  .tier-strip__cta {
    flex: none;
    width: auto;
  }
}

/* ── The homepage's way to the full comparison ───────────────────────── */

.tier-compare {
  margin: 1rem 0 0;
  text-align: center;
}

.tier-compare__link {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  color: var(--color-brand-700);
  font-weight: 600;
}

.tier-compare__link:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

@media (prefers-reduced-motion: reduce) {
  .tier-card,
  .tier-card::after,
  .tier-btn {
    transition: none;
  }

  .tier-card:hover,
  .tier-btn:active {
    transform: none;
  }
}
</style>
