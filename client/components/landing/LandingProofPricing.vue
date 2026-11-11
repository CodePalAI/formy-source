<template>
  <!--
    LandingProofPricing — capability proof modules + pricing tiers + final
    CTA. No fake testimonials or fake brand logos: trust is built from real
    capability descriptions, transparent pricing, and a focused close.
  -->
  <section
    ref="root"
    id="pricing"
    class="lpp scroll-mt-24 bg-surface-muted border-y border-ink-100 px-5 py-20 sm:px-6 sm:py-24 lg:px-10 lg:py-32"
    aria-labelledby="lpp-heading"
  >
    <div class="mx-auto max-w-7xl">
      <!-- The heading leads the section so the tiers below it sit inside a
           named region in the outline, instead of under the previous
           section's h2. -->
      <div class="mx-auto max-w-2xl text-center">
        <h2 id="lpp-heading" class="text-balance text-2xl md:text-4xl font-bold text-ink-900">
          יכולות מקצועיות, מתומחר בשקיפות.
        </h2>
        <p class="mt-4 text-pretty text-base md:text-lg text-ink-600 leading-relaxed">
          כל מה שעסק ישראלי צריך כדי לאסוף, לחתום, להפעיל ולהבין — בלי תוספים, בלי הפתעות.
        </p>
      </div>

      <!-- Pricing tiers — the same component the /pricing page renders, so the
           two surfaces can never disagree about what a plan contains. -->
      <PricingTiers
        class="lpp-tiers mx-auto mt-10 max-w-7xl sm:mt-14"
        :cta-with-ref="ctaWithRef"
        source-surface="home_pricing"
        :org-quote-ref="selfHosted ? null : 'home_org_quote'"
        compare-href="/pricing#compare"
      />

      <!-- Capability strip — what every plan is built on, right under the
           prices it explains. -->
      <ul class="lpp-caps mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        <li
          v-for="cap in capabilities"
          :key="cap.key"
          class="lpp-cap rounded-2xl border border-ink-100 bg-white p-4 t-default hover:-translate-y-0.5 hover:shadow-md hover:border-brand-200 sm:p-5"
        >
          <div class="flex items-start gap-3">
            <span class="lpp-cap-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
              <LandingIcon :name="cap.icon" class="h-[22px] w-[22px]" />
            </span>
            <div>
              <h3 class="text-base font-semibold text-ink-900">{{ cap.title }}</h3>
              <p class="mt-1 text-sm text-ink-600 leading-relaxed">{{ cap.desc }}</p>
              <NuxtLink
                v-if="cap.to"
                :to="cap.to"
                class="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-700 t-fast hover:text-brand-800"
              >
                {{ cap.linkLabel || 'מידע נוסף' }}
                <span class="iconify i-lucide:arrow-left h-3.5 w-3.5" aria-hidden="true" />
              </NuxtLink>
            </div>
          </div>
        </li>
      </ul>

      <!-- The organisation path comes after the self-serve proof, so its h2
           does not swallow the capability cards. A self-hosted install has
           no sales team behind the callback. -->
      <PricingOrgBand
        v-if="!selfHosted"
        class="mx-auto mt-12 max-w-7xl sm:mt-16"
        source="home_org_callback"
        brief-to="#contact"
      />

      <!-- Final CTA -->
      <div class="lpp-final relative mx-auto mt-16 max-w-5xl overflow-hidden rounded-2xl border border-ink-100 bg-white px-5 py-12 text-center sm:mt-24 sm:px-14 sm:py-20">
        <div class="absolute inset-0 -z-10 opacity-60 lpp-final-glow" />
        <h2 class="text-balance text-2xl md:text-4xl font-bold text-ink-950">
          הטופס הבא שלכם <span class="text-brand-600">מחכה</span>.
        </h2>
        <div class="mt-9 flex flex-wrap items-center justify-center gap-3">
          <LandingSceneCta
            :to="ctaWithRef('home_final_cta')"
            :label="primaryCta.label"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import LandingSceneCta from '~/components/landing/LandingSceneCta.vue'
import PricingTiers from '~/components/pricing/Tiers.vue'
import PricingOrgBand from '~/components/pricing/PricingOrgBand.vue'
import { useRenderDiagnostics } from '~/composables/useRenderDiagnostics'
import { useHomePerfDebugFlag } from '~/composables/useHomePerfDebugFlag'

defineProps({
  capabilities: { type: Array, required: true },
  primaryCta: { type: Object, required: true },
  ctaWithRef: { type: Function, required: true },
  selfHosted: { type: Boolean, default: false },
})

// Note: no GSAP reveal here. This section sits below the fold and GSAP is
// lazy-loaded, so a `from({ opacity: 0 })` reveal would cause a visible
// flash — the SSR-rendered cards appear, then a moment later GSAP mounts
// and forces them back to opacity 0 until the ScrollTrigger fires. The
// content is strong enough to stand without entrance motion; we keep
// hover/focus micro-interactions instead.
const root = ref(null)
const homePerfDebug = useHomePerfDebugFlag()
useRenderDiagnostics('LandingProofPricing', {
  enabled: () => homePerfDebug.value,
  maxLogs: 60,
})

defineExpose({ root })
</script>

<style scoped>
/* The section is on the muted ground, so the Unlimited strip turns white like
 * the cards above it instead of reading as an outline. */
.lpp-tiers :deep(.tier-strip) {
  background: #fff;
}

/* The capability list is not a multiple of the column count, so the last
 * row is spread across the full width instead of leaving an empty cell:
 * one leftover card spans the row, two leftovers split it. */
@media (min-width: 640px) and (max-width: 1023.98px) {
  .lpp-cap:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
}
@media (min-width: 1024px) {
  .lpp-caps {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
  .lpp-cap {
    grid-column: span 2 / span 2;
  }
  .lpp-cap:nth-last-child(2):nth-child(3n + 1),
  .lpp-cap:last-child:nth-child(3n + 2) {
    grid-column: span 3 / span 3;
  }
  .lpp-cap:last-child:nth-child(3n + 1) {
    grid-column: 1 / -1;
  }
}

.lpp-final-glow {
  background:
    radial-gradient(600px 280px at 50% 50%, color-mix(in srgb, var(--color-brand-500) 12%, transparent), transparent 70%),
    radial-gradient(500px 240px at 20% 80%, color-mix(in srgb, var(--color-accent-500) 10%, transparent), transparent 70%),
    radial-gradient(500px 240px at 80% 80%, color-mix(in srgb, var(--color-brand-500) 8%, transparent), transparent 70%);
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lpp {
    padding-top: 4.5rem;
    padding-bottom: 4.5rem;
  }

  .lpp h2 {
    font-size: 2rem;
  }

  .lpp h2 + p {
    margin-top: 0.75rem;
    font-size: 0.95rem;
    line-height: 1.55;
  }

  .lpp-caps {
    gap: 0.75rem;
    margin-top: 2rem;
  }

  .lpp-cap {
    border-radius: 1rem;
    padding: 1rem;
  }

  .lpp-cap h3 {
    font-size: 0.95rem;
  }

  .lpp-cap p {
    font-size: 0.8125rem;
    line-height: 1.45;
  }

  .lpp-tiers {
    margin-top: 2.5rem;
  }
}

@media (min-width: 1024px) and (max-height: 740px) {
  .lpp {
    padding-top: 3.5rem;
    padding-bottom: 3.75rem;
  }

  .lpp-tiers {
    margin-top: 2rem;
  }
}
</style>
