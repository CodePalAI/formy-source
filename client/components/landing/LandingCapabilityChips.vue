<template>
  <!--
    LandingCapabilityChips — the short "what else is inside" strip under the
    hero. Capabilities come from content, and plan gating comes from the live
    plan matrix, so a chip says "Lite and up" only when plans.php says so.
    Only the AI chip is a link: it is the one capability with its own page
    that a visitor would not guess Formy has.
  -->
  <section
    aria-labelledby="home-capabilities-heading"
    class="lcc border-t border-ink-100 bg-white px-5 py-7 sm:px-6 lg:px-10"
  >
    <div class="mx-auto flex max-w-7xl flex-col gap-4 lg:flex-row lg:items-center lg:gap-8">
      <h2
        id="home-capabilities-heading"
        class="shrink-0 text-sm font-semibold text-ink-700"
      >
        מה עוד יש בפנים
      </h2>

      <ul class="flex flex-1 flex-wrap items-center gap-2">
        <li
          v-for="(chip, index) in items"
          :key="chip.key"
          class="min-w-0"
          :class="{ 'max-sm:hidden': index >= MOBILE_CHIP_LIMIT }"
        >
          <NuxtLink
            v-if="chip.to"
            :to="chip.to"
            :data-testid="`home-capability-${chip.key}`"
            class="lcc-chip lcc-chip--link"
          >
            <LandingIcon :name="chip.icon" class="h-4 w-4 shrink-0 text-brand-600" />
            <span>{{ chip.label }}</span>
            <LandingIcon name="arrowLeft" class="lcc-chip-arrow h-3.5 w-3.5 shrink-0" />
          </NuxtLink>
          <span
            v-else
            :data-testid="`home-capability-${chip.key}`"
            class="lcc-chip"
          >
            <LandingIcon :name="chip.icon" class="h-4 w-4 shrink-0 text-ink-500" />
            <span>{{ chip.label }}</span>
            <span
              v-if="chip.minTier"
              class="font-normal text-ink-600"
            >· {{ tierName(chip.minTier) }} ומעלה</span>
          </span>
        </li>
      </ul>

      <NuxtLink
        to="/features"
        class="inline-flex min-h-11 shrink-0 items-center self-start rounded-md px-1 text-sm font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 lg:self-center"
      >
        כל היכולות
      </NuxtLink>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { resolveCapabilityChips } from '~/lib/landing/capability-chips.js'

const props = defineProps({
  chips: { type: Array, default: () => [] },
  /** Closed self-hosted instance: hide hosted-only capabilities. */
  selfHosted: { type: Boolean, default: false },
})

// A phone stacks the long chips one per row, so it shows the first few and
// leaves the rest to "all capabilities".
const MOBILE_CHIP_LIMIT = 4

const { t } = useI18n()
const { tiers } = usePlanMatrix()

const items = computed(() => resolveCapabilityChips(props.chips, {
  tiers: tiers.value,
  selfHosted: props.selfHosted,
}))

const tierName = key => t(`pricing.plans.tiers.${key}.name`)
</script>

<style scoped>
.lcc-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.5rem;
  padding: 0.45rem 0.9rem;
  border-radius: 999px;
  border: 1px solid var(--color-ink-200);
  background: white;
  color: var(--color-ink-800);
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.4;
}

.lcc-chip--link {
  min-height: 2.75rem;
  border-color: var(--color-brand-200);
  background: var(--color-brand-50);
  color: var(--color-brand-800);
  font-weight: 600;
  text-decoration: none;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.lcc-chip--link:hover {
  border-color: var(--color-brand-300);
  background: var(--color-brand-100);
}

.lcc-chip--link:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.lcc-chip-arrow {
  color: var(--color-brand-600);
  transition: transform var(--dur-fast) var(--ease-out);
}

.lcc-chip--link:hover .lcc-chip-arrow {
  transform: translateX(-2px);
}

@media (prefers-reduced-motion: reduce) {
  .lcc-chip--link,
  .lcc-chip-arrow {
    transition: none;
  }

  .lcc-chip--link:hover .lcc-chip-arrow {
    transform: none;
  }
}
</style>
