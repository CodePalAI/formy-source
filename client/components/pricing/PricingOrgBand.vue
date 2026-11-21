<template>
  <!--
    PricingOrgBand — "a large organisation? need it tailored?". The night band
    on the homepage (and, with its own words, the partner page) around the
    short callback form, PricingOrgCallbackForm.

    Every claim on it comes from the live plan matrix's top tier.
  -->
  <section
    :id="anchorId"
    tabindex="-1"
    :aria-labelledby="headingId"
    class="pob relative isolate scroll-mt-24 overflow-hidden rounded-3xl bg-ink-950 px-5 py-8 text-white focus:outline-none sm:px-8 sm:py-10 lg:px-12 lg:py-12"
    data-testid="org-quote"
  >
    <div aria-hidden="true" class="pob-glow pointer-events-none absolute -z-10" />

    <div class="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
      <div class="lg:col-span-5">
        <component
          :is="headingLevel"
          :id="headingId"
          class="text-balance text-2xl font-bold text-white sm:text-3xl"
        >
          {{ heading }}
        </component>
        <p class="mt-3 text-pretty text-base leading-7 text-ink-200">
          {{ intro }}
        </p>
        <ul
          v-if="points.length"
          class="mt-6 space-y-3"
        >
          <li
            v-for="point in points"
            :key="point"
            class="flex items-start gap-3 text-[0.9375rem] leading-6 text-ink-100"
          >
            <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-brand-300">
              <LandingIcon name="check" class="h-3 w-3" stroke-width="2.6" />
            </span>
            {{ point }}
          </li>
        </ul>
      </div>

      <div class="lg:col-span-7">
        <PricingOrgCallbackForm
          :source="source"
          :brief-to="briefTo"
          :legend="legend"
          :company-label="companyLabel"
          :subject="subject"
          :whatsapp-message="whatsappMessage"
          tone="night"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import PricingOrgCallbackForm from '~/components/pricing/PricingOrgCallbackForm.vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'

const props = defineProps({
  /** Which page's band sent the request: `home_org_callback` or `pricing_org_callback`. */
  source: { type: String, required: true },
  /** The long brief form, kept as the secondary path; null hides it. */
  briefTo: { type: [String, Object], default: () => ({ path: '/', hash: '#contact' }) },
  headingLevel: { type: String, default: 'h2' },
  // The band's words, for a page whose callback is not an organisation quote
  // (the partner program's application). Defaults are the organisation band's.
  anchorId: { type: String, default: 'org-quote' },
  heading: { type: String, default: 'ארגון גדול? צריכים התאמה?' },
  intro: { type: String, default: 'השאירו שם וטלפון ונחזור אליכם לשיחה קצרה: מה צריך, כמה אנשים יעבדו עם המערכת, ואיזה מסלול מתאים.' },
  legend: { type: String, default: 'נחזור אליכם בטלפון' },
  companyLabel: { type: String, default: 'ארגון (לא חובה)' },
  /** Replaces the plan-matrix points with fixed ones. */
  fixedPoints: { type: Array, default: null },
  /** Recorded on the request so the sales email says what it is about. */
  subject: { type: String, default: '' },
  whatsappMessage: { type: String, default: 'היי, אשמח לשמוע על מסלול לארגון' },
})

const headingId = `org-quote-${props.source.replace(/_/g, '-')}-heading`

const { enterprise } = usePlanMatrix()
// Custom domains are an entitlement only where the instance can serve them,
// the same flag the pricing cards qualify their domain line with.
const customDomainsAvailable = useFeatureFlagRef('custom_domains', null)

const points = computed(() => {
  if (props.fixedPoints) return props.fixedPoints
  const tier = enterprise.value
  if (!tier) return []
  return [
    tier.monthly === null && tier.yearly === null ? 'מחיר לפי היקף השימוש, בהצעה מסודרת' : null,
    tier.signedLimit === null && tier.teamSeats === null
      ? (tier.customDomains === null && customDomainsAvailable.value === true
          ? 'מסמכים חתומים, משתמשים ודומיינים ללא הגבלה'
          : 'מסמכים חתומים ומשתמשים ללא הגבלה')
      : null,
    tier.features?.priority_support ? 'תמיכה מועדפת' : null,
  ].filter(Boolean)
})
</script>

<style scoped>
.pob-glow {
  top: -14rem;
  inset-inline-start: -10rem;
  width: 36rem;
  height: 36rem;
  border-radius: 9999px;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--color-brand-400) 28%, transparent), transparent 70%);
  filter: blur(40px);
}

.pob:focus-visible {
  outline: 2px solid var(--color-brand-400);
  outline-offset: 4px;
}

@media (prefers-reduced-motion: reduce) {
  .pob-glow {
    filter: none;
  }
}
</style>
