<template>
  <div
    v-if="view !== 'none'"
    :id="block.id"
    class="nf-payment w-full my-1.5 px-2"
  >
    <div
      class="border border-neutral-200 bg-neutral-50 px-4 py-3.5 dark:border-neutral-700 dark:bg-neutral-800/60"
      :class="roundedClass"
    >
      <!--
        The status line below carries the label for assistive tech, so this
        visible copy is hidden from it rather than read twice, as the computed
        read-out does.
      -->
      <div
        class="text-sm text-neutral-600 dark:text-neutral-300"
        :class="{ uppercase: uppercaseLabels }"
        aria-hidden="true"
      >
        {{ label }}
      </div>

      <!--
        One height whether or not the amount has resolved, so an amount that
        appears mid-fill does not push the rest of the form down. The space
        after the label is part of the interpolation: the compiler drops a
        whitespace-only child, which would run the label into the amount.
      -->
      <p
        class="mt-0.5 min-h-9 leading-9"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      ><span class="sr-only">{{ `${label} ` }}</span><bdi
        v-if="view === 'amount'"
        dir="ltr"
        class="text-3xl font-semibold tabular-nums text-neutral-900 dark:text-neutral-50"
      >{{ amountText }}</bdi><span
        v-else-if="view === 'pending'"
        class="text-base text-neutral-500 dark:text-neutral-400"
      >{{ $t('forms.payment.cardcom.amount_pending') }}</span><span
        v-else
        class="text-base text-neutral-500 dark:text-neutral-400"
      >{{ $t('forms.payment.cardcom.preview_unset') }}</span></p>

      <p
        v-if="productName"
        class="mt-1 text-sm text-neutral-800 dark:text-neutral-200"
      >
        {{ productName }}
      </p>
      <p
        v-if="installments > 1"
        class="mt-0.5 text-sm text-neutral-600 dark:text-neutral-300"
      >
        {{ $t('forms.payment.cardcom.installments', { count: installments }) }}
      </p>

      <p class="mt-3 flex items-start gap-1.5 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
        <UIcon
          name="i-heroicons-lock-closed-20-solid"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ $t('forms.payment.cardcom.secure_after_submit') }}</span>
      </p>
    </div>
    <p
      v-if="block.help && block.help_position !== 'above_input'"
      class="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400"
      v-html="block.help"
    />
  </div>
</template>

<script setup>
import { formatShekels, resolvePaymentAmount } from '~/lib/forms/payments/resolvePaymentAmount.js'
import { MAX_AMOUNT_MINOR, MIN_AMOUNT_MINOR } from '~/lib/forms/payments/cardcom-block.js'
import { paymentSummaryView } from '~/lib/forms/payments/payment-summary.js'

/**
 * What a respondent owes, read from the same resolver the server's amount is
 * checked against. It informs; the charge is computed again on submit and paid
 * on Cardcom's page, so nothing shown here is ever sent as an amount.
 */
const props = defineProps({
  block: { type: Object, required: true },
  form: { type: Object, required: true },
  answers: { type: Object, default: () => ({}) },
  isAdminPreview: { type: Boolean, default: false },
  roundedClass: { type: String, default: 'rounded-lg' },
})

const { t } = useI18n()

const resolution = computed(() => resolvePaymentAmount(
  props.form,
  props.answers,
  { minMinor: MIN_AMOUNT_MINOR, maxMinor: MAX_AMOUNT_MINOR },
))

/** `amount`, `pending`, `unset` (the owner's preview only) or `none`. */
const view = computed(() => paymentSummaryView(resolution.value, props.block, props.answers, {
  isAdminPreview: props.isAdminPreview,
}))

const amountText = computed(() => formatShekels(resolution.value.amountMinor))

const label = computed(() => {
  const name = typeof props.block.name === 'string' ? props.block.name.trim() : ''
  return props.block.hide_field_name || name === '' ? t('forms.payment.cardcom.to_pay') : name
})

const uppercaseLabels = computed(() => props.form?.uppercase_labels == 1 || props.form?.uppercase_labels === true)

// Cardcom's page falls back to the form title for an empty product name. Here
// the title is already on screen, so only a name the owner wrote is shown.
const productName = computed(() => {
  const name = props.block.product_name
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : ''
})

const installments = computed(() => {
  const count = Number(props.block.max_installments)
  return Number.isInteger(count) ? count : 1
})
</script>
