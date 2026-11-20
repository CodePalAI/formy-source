<template>
  <span
    class="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium"
    :class="TONE_CLASSES[presentation.tone]"
    data-testid="payment-status-badge"
    :data-status="presentation.status"
  >
    <UIcon
      :name="presentation.icon"
      class="size-3 shrink-0"
      aria-hidden="true"
    />
    {{ $t(`payments.owner.status.${presentation.status}`) }}
  </span>
</template>

<script setup>
import { paymentStatusPresentation } from '~/lib/forms/payments/owner-payment.js'

/**
 * Where a response's payment stands, at a glance. The same chip in the
 * table, the card list and the response itself, so "שולם" looks the same
 * wherever the owner meets it.
 */
const props = defineProps({
  status: { type: String, default: null },
})

// The signing chip's palette, so the two read as one family in the table.
const TONE_CLASSES = {
  success: 'bg-green-50 text-green-700 ring-1 ring-green-200',
  warning: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  error: 'bg-red-50 text-red-700 ring-1 ring-red-200',
  neutral: 'bg-neutral-100 text-neutral-600 ring-1 ring-neutral-200',
}

const presentation = computed(() => paymentStatusPresentation(props.status))
</script>
