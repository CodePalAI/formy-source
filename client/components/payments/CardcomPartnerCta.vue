<template>
  <section
    v-if="url"
    :aria-labelledby="headingId"
    class="grid gap-2 rounded-xl border border-ink-200 bg-ink-50 p-4"
  >
    <component
      :is="headingTag"
      :id="headingId"
      class="text-[0.9375rem] font-semibold text-ink-800"
    >
      אין לכם עדיין חשבון סליקה בקארדקום?
    </component>
    <p
      v-if="benefitConfirmed"
      class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-700"
    >
      פתיחת חשבון דרך Formy מזכה בתנאי סליקה מוזלים.
    </p>

    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <!-- The configured link exactly as it is: no query of ours, no
           referrer, nothing about the visitor. `sponsored` because Formy may
           be paid for it. -->
      <UButton
        :to="url"
        target="_blank"
        rel="sponsored noopener noreferrer"
        external
        color="neutral"
        variant="outline"
        trailing-icon="i-heroicons-arrow-top-right-on-square"
        class="max-sm:min-h-11"
        @click="onOpen"
        @auxclick="onOpen"
      >
        פתיחת חשבון בקארדקום<span class="sr-only"> (נפתח בלשונית חדשה)</span>
      </UButton>
      <UButton
        v-if="showReturnLink"
        color="neutral"
        variant="link"
        class="min-h-11 px-0 sm:min-h-9"
        @click="emit('connect')"
      >
        חזרתם עם חשבון? חברו אותו כאן
      </UButton>
    </div>

    <p class="max-w-prose text-xs leading-relaxed text-ink-500">
      קישור שותפים: Formy עשויה לקבל עמלה מקארדקום. זה לא משנה את המחיר שלכם.
    </p>
  </section>
</template>

<script setup>
import { computed, useId } from 'vue'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { useIsAuthenticated } from '~/composables/useAuthFlow'
import { trackAuditEvent } from '~/lib/audit/track'
import { safePartnerUrl } from '~/lib/payments/cardcom-connect.js'

/**
 * "No Cardcom account yet?": Cardcom's partner signup link.
 *
 * Renders nothing until the link is configured, which happens only once the
 * partner agreement is signed. Usable anywhere, signed in or not: it reads
 * only the public feature flags, and counts a click only for a signed-in
 * user (the audit endpoint is theirs alone; Cardcom's monthly statement is
 * the real referral count).
 */
const props = defineProps({
  // Where the link was shown, for the click count.
  surface: { type: String, required: true },
  // "Back with an account? Connect it here", where connecting is possible.
  showReturnLink: { type: Boolean, default: false },
  headingLevel: { type: Number, default: 4 },
})

const emit = defineEmits(['connect'])

const headingId = useId()
const partnerUrl = useFeatureFlagRef('payments.cardcom_partner_url', null)
const partnerBenefit = useFeatureFlagRef('payments.cardcom_partner_benefit', false)
const { isAuthenticated } = useIsAuthenticated()

const url = computed(() => safePartnerUrl(partnerUrl.value))
const benefitConfirmed = computed(() => partnerBenefit.value === true)
const headingTag = computed(() => `h${Math.min(6, Math.max(2, props.headingLevel))}`)

let counted = false

function onOpen (event) {
  // A middle click opens the link too; a right click only shows the menu.
  if (event?.type === 'auxclick' && event.button !== 1) return
  if (counted || !isAuthenticated?.value) return
  counted = true
  trackAuditEvent('integration.cardcom_partner_link_opened', { properties: { surface: props.surface } })
}
</script>
