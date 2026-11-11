<template>
  <div
    v-if="view"
    class="flex min-w-0 items-center gap-1.5"
    data-testid="submission-payment-cell"
  >
    <PaymentStatusBadge :status="view.status" />
    <span
      v-if="view.amountText"
      class="truncate text-xs tabular-nums text-neutral-600"
    >{{ view.amountText }}</span>
    <UIcon
      v-if="view.needsAttention && view.status !== 'needs_review'"
      name="i-heroicons-exclamation-triangle"
      class="size-4 shrink-0 text-red-600"
      role="img"
      :aria-label="$t('payments.owner.attention')"
    />
    <span
      v-if="view.testMode"
      class="shrink-0 rounded px-1 text-xs font-medium text-amber-800 ring-1 ring-amber-300"
    >{{ $t('payments.owner.test_badge') }}</span>
  </div>
</template>

<script setup>
import PaymentStatusBadge from '~/components/payments/PaymentStatusBadge.vue'
import { paymentPresentation } from '~/lib/forms/payments/owner-payment.js'

/**
 * A response's payment in the submissions table and the card list: where it
 * stands and for how much. A response the form asked nothing of has no
 * payment, and its cell stays empty like any unanswered field.
 */
const props = defineProps({
  payment: { type: Object, default: null },
  // Bound on every cell by the table and the card list; see OpenText.vue.
  // A payment block collects no answer, so `value` is never read.
  value: { required: false, default: null },
  property: { type: Object, required: false, default: null },
})

const view = computed(() => paymentPresentation(props.payment))
</script>
