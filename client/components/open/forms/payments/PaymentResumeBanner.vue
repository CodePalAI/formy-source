<template>
  <UAlert
    v-if="pending"
    color="neutral"
    variant="subtle"
    icon="i-lucide-credit-card"
    :close="{ 'aria-label': t('forms.payment.cardcom.resume.dismiss') }"
    data-testid="payment-resume-banner"
    @update:open="dismiss"
  >
    <template #description>
      <i18n-t
        v-if="amountText"
        keypath="forms.payment.cardcom.resume.text"
        tag="span"
      >
        <template #amount>
          <bdi
            dir="ltr"
            class="font-medium tabular-nums"
          >{{ amountText }}</bdi>
        </template>
      </i18n-t>
      <span v-else>{{ t('forms.payment.cardcom.resume.text_plain') }}</span>
    </template>
    <template #actions>
      <UButton
        color="neutral"
        variant="outline"
        :label="t('forms.payment.cardcom.resume.action')"
        data-testid="payment-resume-action"
        @click="resume"
      />
    </template>
  </UAlert>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { paymentsApi } from '~/api/payments.js'
import { getStorageArea } from '~/lib/browser/safe-storage'
import { formatShekels } from '~/lib/forms/payments/resolvePaymentAmount.js'
import {
  STATUS_AWAITING,
  forgetPayment,
  isMissingPayment,
  rememberedPayment,
} from '~/lib/forms/payments/respondent-payment.js'

/**
 * A payment this device left unfinished on this form: sent, never paid. The
 * server is asked first, so the payer is never offered a payment that is
 * already settled, and a record that no longer leads anywhere is dropped.
 */
const props = defineProps({
  slug: { type: String, required: true },
})

const emit = defineEmits(['resume'])

const { t } = useI18n()

const pending = ref(null)
let disposed = false

const amountText = computed(() => formatShekels(pending.value?.view?.amount_minor ?? pending.value?.amountMinor))

function dismiss(open) {
  if (open === false) pending.value = null
}

function resume() {
  const chosen = pending.value
  if (!chosen) return
  emit('resume', { token: chosen.token, view: chosen.view })
}

onMounted(() => {
  const storage = getStorageArea('local')
  const record = rememberedPayment(storage, props.slug)
  if (!record) return

  paymentsApi.respondent.show(props.slug, record.token)
    .then((view) => {
      if (disposed) return
      if (view?.status === STATUS_AWAITING && view?.can_pay === true) {
        pending.value = { ...record, view }
        return
      }
      forgetPayment(storage, props.slug, record.token)
    })
    .catch((error) => {
      // Offline, or the server is busy: say nothing now, ask next time.
      if (!disposed && isMissingPayment(error)) forgetPayment(storage, props.slug, record.token)
    })
})

onBeforeUnmount(() => {
  disposed = true
})
</script>
