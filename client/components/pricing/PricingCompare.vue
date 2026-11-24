<template>
  <section
    id="compare"
    class="cmp scroll-mt-24"
    aria-labelledby="compare-title"
    data-testid="pricing-compare"
  >
    <div class="cmp-head">
      <h2
        id="compare-title"
        class="cmp-title"
      >
        {{ t('pricing.compare.title') }}
      </h2>
      <p class="cmp-lede">
        {{ t('pricing.compare.lede') }}
      </p>
    </div>

    <div class="cmp-tools">
      <!-- Rows that read the same on every plan are what the product is,
           not what a plan changes; they stay in the page and one press
           shows them. -->
      <button
        v-if="sameCount"
        type="button"
        class="cmp-same"
        :aria-pressed="showSame ? 'true' : 'false'"
        data-testid="pricing-compare-same"
        @click="showSame = !showSame"
      >
        <span
          class="cmp-same__track"
          aria-hidden="true"
        ><span class="cmp-same__thumb" /></span>
        {{ t('pricing.compare.show_same', { count: sameCount }) }}
      </button>
    </div>

    <!-- A phone compares two plans side by side; the visitor picks which. -->
    <div
      class="cmp-picker"
      data-testid="pricing-compare-picker"
    >
      <label
        v-for="(slot, index) in pair"
        :key="index"
        class="cmp-picker__field"
      >
        <span class="sr-only">{{ t('pricing.compare.choose_plan', { number: index + 1 }) }}</span>
        <select
          class="cmp-picker__select"
          :value="slot"
          :data-testid="`pricing-compare-pick-${index + 1}`"
          @change="pick(index, $event.target.value)"
        >
          <option
            v-for="plan in plans"
            :key="plan.key"
            :value="plan.key"
          >
            {{ plan.name }}
          </option>
        </select>
        <LandingIcon
          name="chevron"
          class="cmp-picker__chevron"
          :stroke-width="2"
        />
      </label>
    </div>

    <table class="cmp-table">
      <caption class="sr-only">
        {{ t('pricing.compare.caption') }}
      </caption>
      <colgroup>
        <col class="cmp-col-feature">
      </colgroup>
      <thead>
        <tr>
          <th
            scope="col"
            class="cmp-corner"
          >
            <span class="sr-only">{{ t('pricing.compare.feature_column') }}</span>
          </th>
          <th
            v-for="plan in plans"
            :key="plan.key"
            scope="col"
            :class="['cmp-plan', columnClass(plan.key), plan.highlighted && 'is-featured']"
          >
            <span class="cmp-plan__name">{{ plan.name }}</span>
            <span class="cmp-plan__price">
              <span
                class="cmp-plan__amount"
                dir="ltr"
              >{{ planPrice(plan) }}</span>
              <span
                v-if="plan.unit"
                class="cmp-plan__unit"
              >{{ plan.unit }}</span>
            </span>
            <a
              v-if="plan.isContactSales && orgQuoteRef"
              href="#org-quote"
              :data-ref="orgQuoteRef"
              class="cmp-plan__cta"
              :aria-label="`${headerCta(plan)} — ${plan.name}`"
              @click="onQuoteClick(orgQuoteRef)"
            >{{ headerCta(plan) }}</a>
            <NuxtLink
              v-else
              v-slot="{ href, navigate }"
              :to="ctaTarget(plan, `pricing_compare_${plan.key}`)"
              custom
            >
              <a
                :href="href"
                :class="['cmp-plan__cta', plan.highlighted && 'is-strong bg-brand-gradient-strong']"
                :aria-label="`${headerCta(plan)} — ${plan.name}`"
                @click="onCtaClick(plan, $event, navigate)"
              >{{ headerCta(plan) }}</a>
            </NuxtLink>
          </th>
        </tr>
      </thead>
      <tbody
        v-for="(group, groupIndex) in table.groups"
        :id="`cmp-group-${group.key}`"
        :key="group.key"
        :class="['cmp-group', groupState(groupIndex), !showSame && group.rows.every(row => row.same) && 'is-all-same']"
      >
        <!-- One cell per column rather than a spanning header: a phone hides
             the plans it is not comparing, and a span across hidden columns
             would keep their width. -->
        <tr class="cmp-group__row">
          <th
            scope="rowgroup"
            class="cmp-group__head"
          >
            <!-- One title: the group's header, or on a phone the button
                 that folds the group. -->
            <button
              v-if="isPhone"
              type="button"
              class="cmp-group__toggle"
              :aria-expanded="isOpen(groupIndex) ? 'true' : 'false'"
              :aria-controls="`cmp-group-${group.key}`"
              @click="toggle(groupIndex)"
            >
              {{ group.title }}
              <LandingIcon
                name="chevron"
                class="cmp-group__chevron"
                :stroke-width="2"
              />
            </button>
            <span
              v-else
              class="cmp-group__title"
            >{{ group.title }}</span>
          </th>
          <td
            v-for="plan in plans"
            :key="plan.key"
            :class="['cmp-group__fill', columnClass(plan.key), featuredKey === plan.key && 'is-featured']"
          />
        </tr>
        <tr
          v-for="row in group.rows"
          :key="row.key"
          :class="['cmp-row', row.same && 'is-same', row.same && !showSame && 'is-tucked']"
          :data-same="row.same ? 'true' : null"
        >
          <th
            scope="row"
            class="cmp-row__label"
          >
            <PricingKeptText :text="row.label" /><sup
              v-if="row.note"
              class="cmp-note-ref"
            ><a
              :href="`#cmp-note-${row.note}`"
              :aria-label="t('pricing.compare.note_ref', { number: row.note })"
            >{{ row.note }}</a></sup>
          </th>
          <td
            v-for="cell in row.cells"
            :key="cell.tier"
            :class="['cmp-cell', columnClass(cell.tier), featuredKey === cell.tier && 'is-featured']"
          >
            <template v-if="cell.kind === 'yes'">
              <span
                class="cmp-yes"
                aria-hidden="true"
              >
                <LandingIcon
                  name="check"
                  :stroke-width="2.6"
                />
              </span>
              <span class="sr-only">{{ t('pricing.compare.values.yes') }}</span>
            </template>
            <template v-else-if="cell.kind === 'no' || cell.kind === 'na'">
              <span
                class="cmp-no"
                aria-hidden="true"
              />
              <span class="sr-only">{{ cell.sr || t('pricing.compare.values.no') }}</span>
            </template>
            <span
              v-else
              class="cmp-text"
            >{{ cell.text }}</span>
          </td>
        </tr>
      </tbody>
    </table>

    <div
      v-if="table.notes.length"
      class="cmp-notes"
    >
      <h3 class="sr-only">
        {{ t('pricing.compare.notes_title') }}
      </h3>
      <ol class="cmp-notes__list">
        <li
          v-for="note in table.notes"
          :id="`cmp-note-${note.number}`"
          :key="note.key"
          class="cmp-notes__item"
        >
          <span
            class="cmp-notes__number"
            aria-hidden="true"
          >{{ note.number }}</span>
          <span>{{ note.text }}</span>
        </li>
      </ol>
      <NuxtLink
        to="/features/digital-signature#signature-evidence"
        class="cmp-notes__link"
      >
        {{ t('pricing.compare.evidence_link') }}
      </NuxtLink>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, unref } from 'vue'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { usePricingTiers } from '~/composables/usePricingTiers'
import { usePlanCta } from '~/composables/usePlanCta'
import PricingKeptText from '~/components/pricing/PricingKeptText.vue'
import { buildComparisonTable } from '~/lib/billing/plan-comparison'
import { MARKETING_TIER_ORDER } from '~/lib/billing/plan-marketing'

/**
 * PricingCompare — every plan side by side, from the plan matrix.
 *
 * Server-rendered in full: every row of every group is in the HTML whatever
 * the viewport. From 768px all five plans are columns under a sticky header;
 * a phone shows two chosen plans at a time and folds all but the first group,
 * by CSS until the page hydrates and by state after, so nothing is ever
 * missing from the document.
 */
const props = defineProps({
  yearly: { type: Boolean, default: true },
  ctaWithRef: { type: Function, required: true },
  contactTo: { type: Object, default: () => ({ path: '/', hash: '#contact' }) },
  orgQuoteRef: { type: String, default: null },
  sourceSurface: { type: String, default: 'pricing_page' },
})

const { t } = useI18n()
const { tiersByKey, extraSeatPrice, formatPlanPrice } = usePlanMatrix()
const customDomainsAvailable = useFeatureFlagRef('custom_domains', null)
// The MCP connection is switched per installation (NUXT_PUBLIC_MCP_ENABLED),
// never per plan.
const runtimeConfig = useRuntimeConfig()
const mcpAvailable = computed(() => [true, 'true'].includes(runtimeConfig.public.mcp?.enabled))
const cards = usePricingTiers({ yearly: computed(() => props.yearly) })
const formatCount = value => Number(value).toLocaleString('en-US')

const plans = computed(() => (unref(cards) || []).filter(card => MARKETING_TIER_ORDER.includes(card.key)))
const featuredKey = computed(() => plans.value.find(plan => plan.highlighted)?.key || null)

const table = computed(() => buildComparisonTable({
  tiers: plans.value.map(plan => unref(tiersByKey)?.[plan.key]).filter(Boolean),
  t,
  formatCount,
  formatPrice: formatPlanPrice,
  extraSeatPrice: unref(extraSeatPrice),
  yearly: props.yearly,
  customDomainsAvailable: unref(customDomainsAvailable),
  mcpAvailable: mcpAvailable.value,
}))

const planPrice = plan => (plan.isContactSales || !props.yearly ? plan.monthlyPrice : plan.yearlyPrice)

const showSame = ref(false)
const sameCount = computed(() => table.value.groups.reduce((count, group) => count + group.rows.filter(row => row.same).length, 0))

const { trialDays, ctaTarget, onCtaClick, onQuoteClick } = usePlanCta({
  yearly: () => props.yearly,
  ctaWithRef: () => props.ctaWithRef,
  contactTo: () => props.contactTo,
  sourceSurface: () => props.sourceSurface,
})

const headerCta = (plan) => {
  if (plan.isContactSales) return t(props.orgQuoteRef ? 'pricing.plans.cta.quote' : 'pricing.plans.cta.contact')
  if (plan.isFree) return t('pricing.ladder.cta_free')
  return trialDays(plan) ? t('pricing.ladder.cta_trial') : t('pricing.ladder.cta_paid')
}

// ── The phone's two columns ────────────────────────────────────────────
// Until anything is known about the visitor, the recommended plan and the
// one below it: the step most buyers weigh.
const defaultPair = () => {
  const keys = plans.value.map(plan => plan.key)
  const featured = keys.indexOf(featuredKey.value)
  if (featured > 0) return [keys[featured - 1], keys[featured]]
  return keys.slice(0, 2)
}
const pair = ref(defaultPair())

const pick = (index, key) => {
  const next = [...pair.value]
  const other = next[1 - index]
  if (key === other) next[1 - index] = next[index]
  next[index] = key
  // Keep the ladder's order left to right in reading order.
  const order = plans.value.map(plan => plan.key)
  pair.value = next.sort((a, b) => order.indexOf(a) - order.indexOf(b))
}

const columnClass = key => (pair.value.includes(key) ? 'is-paired' : 'is-unpaired')

// ── Folding groups on a phone ──────────────────────────────────────────
// `null` is the default: open on a wide screen, folded on a phone after the
// first group. A press records an explicit choice for every width. Known only
// once mounted, so the server HTML carries each group's title once, as a
// header, and a phone turns it into the button that folds the group.
const expanded = ref({})
const isPhone = ref(false)
let phoneQuery = null
const syncPhone = () => { isPhone.value = Boolean(phoneQuery?.matches) }
onMounted(() => {
  if (typeof window.matchMedia !== 'function') return
  phoneQuery = window.matchMedia('(max-width: 767.98px)')
  syncPhone()
  phoneQuery.addEventListener?.('change', syncPhone)
})
onBeforeUnmount(() => phoneQuery?.removeEventListener?.('change', syncPhone))

const isOpen = (index) => {
  const choice = expanded.value[index]
  if (choice === true || choice === false) return choice
  return !(isPhone.value && index > 0)
}
const toggle = (index) => {
  expanded.value = { ...expanded.value, [index]: !isOpen(index) }
}
const groupState = (index) => {
  const choice = expanded.value[index]
  if (choice === true) return 'is-open'
  if (choice === false) return 'is-closed'
  return index > 0 ? 'is-folded-on-phone' : 'is-open'
}
</script>

<style scoped>
.cmp-head {
  max-width: 42rem;
  margin-inline: auto;
  text-align: center;
}

.cmp-title {
  color: var(--color-ink-950);
  font-size: var(--text-2xl);
  font-weight: 700;
  line-height: 1.2;
  text-wrap: balance;
}

@media (min-width: 640px) {
  .cmp-title {
    font-size: var(--text-3xl);
  }
}

.cmp-lede {
  margin-top: 0.75rem;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: 1.6;
  text-wrap: pretty;
}

/* ── Tools over the table ─────────────────────────────────────────────── */

.cmp-tools {
  display: flex;
  justify-content: center;
  margin-top: 1rem;
}

.cmp-same {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.625rem;
  padding-inline: 0.5rem;
  border-radius: 9999px;
  color: var(--color-ink-800);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cmp-same__track {
  position: relative;
  display: inline-block;
  flex: none;
  width: 2.25rem;
  height: 1.25rem;
  border-radius: 9999px;
  background: var(--color-ink-200);
  transition: background-color 160ms ease;
}

.cmp-same__thumb {
  position: absolute;
  top: 0.125rem;
  inset-inline-start: 0.125rem;
  width: 1rem;
  height: 1rem;
  border-radius: 9999px;
  background: #fff;
  box-shadow: 0 1px 2px rgb(22 32 68 / 0.25);
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cmp-same[aria-pressed='true'] .cmp-same__track {
  background: var(--color-brand-600);
}

.cmp-same[aria-pressed='true'] .cmp-same__thumb {
  transform: translateX(-1rem);
}

:where([dir='ltr']) .cmp-same[aria-pressed='true'] .cmp-same__thumb {
  transform: translateX(1rem);
}

.cmp-row.is-tucked,
.cmp-group.is-all-same {
  display: none;
}

/* ── The phone's plan picker ──────────────────────────────────────────── */

.cmp-picker {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.5rem;
  margin-top: 0.75rem;
}

@media (min-width: 768px) {
  .cmp-picker {
    display: none;
  }
}

.cmp-picker__field {
  position: relative;
  display: block;
}

.cmp-picker__select {
  width: 100%;
  min-height: 2.75rem;
  padding-inline: 1rem 2.25rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 9999px;
  background: #fff;
  color: var(--color-ink-950);
  font-size: var(--text-base);
  font-weight: 600;
  appearance: none;
  -webkit-appearance: none;
}

.cmp-picker__chevron {
  position: absolute;
  top: 50%;
  inset-inline-end: 0.875rem;
  width: 1rem;
  height: 1rem;
  color: var(--color-ink-600);
  transform: translateY(-50%);
  pointer-events: none;
}

/* ── The table ────────────────────────────────────────────────────────── */

.cmp-table {
  width: 100%;
  margin-top: 0.75rem;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}

@media (min-width: 768px) {
  .cmp-table {
    margin-top: 1rem;
  }
}

.cmp-col-feature {
  width: 42%;
}

@media (min-width: 768px) {
  .cmp-col-feature {
    width: 30%;
  }
}

@media (max-width: 767.98px) {
  .cmp-plan.is-unpaired,
  .cmp-cell.is-unpaired,
  .cmp-group__fill.is-unpaired {
    display: none;
  }
}

/* The plan header stays under the site header while the rows scroll. */
.cmp-plan,
.cmp-corner {
  position: sticky;
  top: var(--site-navbar-height, 4rem);
  z-index: 2;
  padding: 0.75rem 0.375rem 0.625rem;
  background: color-mix(in srgb, #fff 94%, transparent);
  border-bottom: 1px solid var(--color-ink-200);
  vertical-align: bottom;
}

@supports (backdrop-filter: blur(1px)) {
  .cmp-plan,
  .cmp-corner {
    backdrop-filter: blur(8px);
  }
}

.cmp-plan {
  text-align: center;
}

.cmp-plan.is-featured {
  background: color-mix(in srgb, var(--color-brand-50) 92%, transparent);
}

.cmp-plan__name {
  display: block;
  color: var(--color-ink-950);
  font-size: var(--text-base);
  font-weight: 700;
}

.cmp-plan__price {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 0 0.25rem;
  margin-top: 0.125rem;
}

.cmp-plan__amount {
  color: var(--color-ink-950);
  font-size: var(--text-lg);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.cmp-plan__unit {
  color: var(--color-ink-600);
  font-size: var(--text-xs);
}

.cmp-plan__cta {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  justify-content: center;
  margin-top: 0.5rem;
  padding-inline: 0.875rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 9999px;
  background-color: #fff;
  color: var(--color-ink-900);
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.2;
  text-decoration: none;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 160ms ease, border-color 160ms ease, color 160ms ease;
}

.cmp-plan__cta.is-strong {
  border-color: transparent;
  color: #fff;
}

.cmp-plan__cta:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .cmp-plan__cta:not(.is-strong):hover {
    border-color: var(--color-brand-300);
    background: var(--color-brand-50);
    color: var(--color-brand-800);
  }
}

/* ── Groups ───────────────────────────────────────────────────────────── */

.cmp-group__head,
.cmp-group__fill {
  padding: 1rem 0 0.375rem;
  border-bottom: 1px solid var(--color-ink-200);
}

.cmp-group__head {
  color: var(--color-ink-950);
  font-size: var(--text-base);
  font-weight: 700;
  text-align: start;
}

.cmp-group__fill.is-featured {
  background: color-mix(in srgb, var(--color-brand-50) 55%, transparent);
}

@media (max-width: 767.98px) {
  .cmp-group__head,
  .cmp-group__fill {
    padding: 0.25rem 0 0;
  }

  .cmp-group__toggle {
    display: flex;
    width: 100%;
    min-height: 2.75rem;
    align-items: center;
    justify-content: space-between;
    color: var(--color-ink-950);
    font-size: var(--text-base);
    font-weight: 700;
    text-align: start;
  }

  .cmp-group__chevron {
    width: 1.125rem;
    height: 1.125rem;
    color: var(--color-ink-600);
    transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .cmp-group__toggle[aria-expanded='true'] .cmp-group__chevron {
    transform: rotate(180deg);
  }

  .cmp-group.is-folded-on-phone .cmp-row,
  .cmp-group.is-closed .cmp-row {
    display: none;
  }
}

@media (min-width: 768px) {
  .cmp-group.is-closed .cmp-row {
    display: none;
  }
}

/* ── Rows and cells ───────────────────────────────────────────────────── */

.cmp-row__label,
.cmp-cell {
  padding: 0.4375rem 0.5rem;
  border-bottom: 1px solid var(--color-ink-100);
  font-size: var(--text-sm);
  line-height: 1.4;
  vertical-align: middle;
}

@media (max-width: 767.98px) {
  .cmp-row__label,
  .cmp-cell {
    padding-block: 0.625rem;
  }
}

.cmp-row__label {
  padding-inline-start: 0;
  color: var(--color-ink-800);
  font-weight: 500;
  text-align: start;
}

.cmp-cell {
  color: var(--color-ink-900);
  text-align: center;
}

.cmp-cell.is-featured {
  background: color-mix(in srgb, var(--color-brand-50) 55%, transparent);
}

.cmp-text {
  font-variant-numeric: tabular-nums;
  text-wrap: balance;
}

.cmp-yes {
  display: inline-grid;
  place-items: center;
  width: 1.375rem;
  height: 1.375rem;
  border-radius: 9999px;
  background: var(--color-brand-50);
  color: var(--color-brand-600);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

.cmp-yes :deep(svg) {
  width: 0.875rem;
  height: 0.875rem;
}

.cmp-no {
  display: inline-block;
  width: 0.75rem;
  height: 2px;
  border-radius: 9999px;
  background: var(--color-ink-500);
  vertical-align: middle;
}

.cmp-note-ref {
  margin-inline-start: 0.125rem;
  font-size: var(--text-xs);
  line-height: 0;
}

.cmp-note-ref a {
  display: inline-block;
  min-width: 1.25rem;
  padding: 0.25rem 0.125rem;
  color: var(--color-brand-700);
  font-weight: 600;
  text-align: center;
  text-decoration: none;
}

.cmp-note-ref a:hover {
  text-decoration: underline;
}

/* ── Footnotes ────────────────────────────────────────────────────────── */

.cmp-notes {
  margin-top: 1.5rem;
}

.cmp-notes__list {
  display: grid;
  gap: 0.625rem;
}

@media (min-width: 1024px) {
  .cmp-notes__list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 2.5rem;
  }
}

@media (min-width: 1280px) {
  .cmp-notes__list {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.cmp-notes__item {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  line-height: 1.55;
  scroll-margin-top: calc(var(--site-navbar-height, 4rem) + 7rem);
}

.cmp-notes__item:target {
  color: var(--color-ink-900);
}

.cmp-notes__number {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.0625rem;
  border-radius: 9999px;
  background: var(--color-ink-100);
  color: var(--color-ink-800);
  font-size: var(--text-xs);
  font-weight: 600;
}

.cmp-notes__link {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  margin-top: 0.5rem;
  color: var(--color-brand-700);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 4px;
}

@media (prefers-reduced-motion: reduce) {
  .cmp-plan__cta,
  .cmp-group__chevron,
  .cmp-same__track,
  .cmp-same__thumb {
    transition: none;
  }

  .cmp-plan__cta:active {
    transform: none;
  }
}
</style>
