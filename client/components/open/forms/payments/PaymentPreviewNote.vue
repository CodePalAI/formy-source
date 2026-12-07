<template>
  <div
    class="mx-auto flex w-full max-w-md items-start gap-3 rounded-lg border border-dashed border-neutral-300 px-4 py-3 text-start text-sm text-neutral-700 dark:border-neutral-600 dark:text-neutral-200"
    data-testid="payment-preview-note"
  >
    <UIcon
      name="i-lucide-credit-card"
      class="mt-0.5 size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
      aria-hidden="true"
    />
    <i18n-t
      keypath="forms.payment.cardcom.preview_note"
      tag="p"
      class="leading-6"
    >
      <template #amount>
        <bdi
          dir="ltr"
          class="font-medium tabular-nums"
        >{{ amountText }}</bdi>
      </template>
    </i18n-t>
  </div>
</template>

<script setup>
import { formatShekels } from '~/lib/forms/payments/resolvePaymentAmount.js'

/**
 * Where the published form hands the respondent to Cardcom. A preview never
 * opens a payment page or charges anyone; this says what would happen.
 */
const props = defineProps({
  amountMinor: { type: Number, required: true },
})

const amountText = computed(() => formatShekels(props.amountMinor))
</script>
