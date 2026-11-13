<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.payments_title')"
    icon="i-heroicons-banknotes"
    :count="payments.length"
    :loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="!loading && !error && !payments.length"
    :empty-label="emptyLabel"
    :reloadable="hasCustomer"
    @reload="load"
  >
    <ul class="divide-y divide-neutral-200 dark:divide-neutral-800">
      <li
        v-for="payment in payments"
        :key="payment.id"
        class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
      >
        <div class="min-w-0">
          <p
            class="text-sm font-medium text-neutral-900 dark:text-neutral-100"
            dir="ltr"
          >
            {{ formatAmount(payment) }}
          </p>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
            <span
              v-if="payment.invoice_number"
              class="font-mono"
              dir="ltr"
            >{{ payment.invoice_number }}</span>
            <span
              v-if="payment.creation_date"
              dir="ltr"
            >{{ subscriptionDateTime(payment.creation_date) }}</span>
          </p>
        </div>
        <UBadge
          :color="payment.status === 'completed' || payment.status === 'paid' ? 'success' : 'neutral'"
          variant="subtle"
          size="sm"
        >
          {{ statusLabel(payment.status) }}
        </UBadge>
      </li>
    </ul>
  </BackofficeLookupPanel>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage, isPermissionError, isMissingBillingCustomer } from '~/lib/backoffice/lookup.js'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { subscriptionDateTime } from '~/lib/backoffice/subscriptions.js'

const props = defineProps({
  userId: { type: [Number, String], required: true },
  hasCustomer: { type: Boolean, default: true },
})

const { t } = useI18n()

const payments = ref([])
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)
const noCustomer = ref(false)

let requestId = 0

const emptyLabel = computed(() => (noCustomer.value || !props.hasCustomer
  ? t('admin.backoffice.lookup.payments_no_customer')
  : t('admin.backoffice.lookup.payments_empty')))

async function load() {
  const current = ++requestId

  if (!props.hasCustomer) {
    payments.value = []
    noCustomer.value = true
    error.value = ''
    permissionDenied.value = false
    loading.value = false
    return
  }

  loading.value = true
  error.value = ''
  permissionDenied.value = false
  noCustomer.value = false

  try {
    const response = await adminApi.billing.getPayments(props.userId)
    if (current !== requestId) return
    payments.value = response?.payments ?? []
  } catch (requestError) {
    if (current !== requestId) return
    payments.value = []
    if (isMissingBillingCustomer(requestError)) {
      noCustomer.value = true
    } else {
      permissionDenied.value = isPermissionError(requestError)
      error.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.payments_error'))
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

function formatAmount(payment) {
  const amount = payment?.amount_paid
  if (amount === null || amount === undefined || amount === '') return '—'
  const currency = payment?.currency || ''
  return currency ? `${amount} ${currency}` : String(amount)
}

function statusLabel(status) {
  return translateEnum(t, 'admin.backoffice.lookup.payment_status_', status)
}

watch(() => [props.userId, props.hasCustomer], load, { immediate: true })
</script>
