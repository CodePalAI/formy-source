<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.billing_title')"
    icon="i-heroicons-credit-card"
    :count="subscriptions.length"
    :loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="isEmpty"
    :empty-label="emptyLabel"
    :reloadable="hasCustomer"
    @reload="load"
  >
    <div class="space-y-3">
      <dl
        v-if="customer"
        class="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2"
      >
        <div class="flex gap-2">
          <dt class="text-neutral-500">
            {{ t('admin.backoffice.lookup.billing_email') }}
          </dt>
          <dd
            class="min-w-0 truncate font-mono text-xs text-neutral-900 dark:text-neutral-100"
            dir="ltr"
          >
            {{ customer.billing_email || '—' }}
          </dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-neutral-500">
            {{ t('admin.backoffice.lookup.billing_name') }}
          </dt>
          <dd class="min-w-0 truncate text-neutral-900 dark:text-neutral-100">
            {{ customer.billing_name || '—' }}
          </dd>
        </div>
      </dl>

      <ul
        v-if="subscriptions.length"
        class="divide-y divide-neutral-200 dark:divide-neutral-800"
      >
        <li
          v-for="subscription in subscriptions"
          :key="subscription.id"
          class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              {{ planLabel(subscription.plan) }}
            </p>
            <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
              <span
                class="font-mono"
                dir="ltr"
              >{{ subscription.paddle_id }}</span>
              <span dir="ltr">{{ subscription.creation_date }}</span>
              <span v-if="subscription.canceled_at">
                {{ t('admin.backoffice.lookup.billing_ends', { date: subscription.canceled_at }) }}
              </span>
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <UBadge
              :color="statusColor(subscription.status)"
              variant="subtle"
              size="sm"
            >
              {{ statusLabel(subscription.status) }}
            </UBadge>
            <UButton
              v-if="isCancellable(subscription)"
              size="xs"
              variant="outline"
              color="error"
              icon="i-heroicons-x-circle-16-solid"
              :disabled="Boolean(cancelling)"
              :loading="cancelling === subscription.id"
              @click="askCancel(subscription)"
            >
              {{ t('admin.backoffice.lookup.billing_cancel') }}
            </UButton>
          </div>
        </li>
      </ul>
    </div>

    <BackofficeLookupConfirm
      v-model:open="confirmOpen"
      :title="t('admin.backoffice.lookup.billing_cancel')"
      :subject="cancelSubject"
      :consequence="t('admin.backoffice.lookup.billing_cancel_consequence')"
      :confirm-label="t('admin.backoffice.lookup.billing_cancel')"
      color="error"
      tone="danger"
      icon="i-heroicons-x-circle-16-solid"
      :busy="Boolean(cancelling)"
      :error="cancelError"
      require-reason
      :reason-label="t('admin.backoffice.lookup.billing_cancel_reason')"
      :reason-help="t('admin.backoffice.lookup.billing_cancel_reason_help')"
      @confirm="cancel"
    />
  </BackofficeLookupPanel>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage, isPermissionError, isMissingBillingCustomer } from '~/lib/backoffice/lookup.js'
import { translateEnum } from '~/lib/backoffice/labels.js'

/**
 * Billing customer + subscriptions.
 *
 * The endpoints answer HTTP 400 when the account was never linked to a
 * payment provider, which is the normal state for most users. Rendering that
 * as a red failure taught operators to ignore the panel, so an unlinked
 * account gets a plain empty state and only genuine faults stay loud.
 */
const props = defineProps({
  userId: { type: [Number, String], required: true },
  hasCustomer: { type: Boolean, default: true },
  canRunActions: { type: Boolean, default: false },
})

const emit = defineEmits(['refresh'])

const { t } = useI18n()
const alert = useAlert()

const customer = ref(null)
const subscriptions = ref([])
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)
const noCustomer = ref(false)

const confirmOpen = ref(false)
const cancelTarget = ref(null)
const cancelling = ref(null)
const cancelError = ref('')

let requestId = 0

const isEmpty = computed(() => !loading.value && !error.value && !customer.value && !subscriptions.value.length)

const emptyLabel = computed(() => (noCustomer.value || !props.hasCustomer
  ? t('admin.backoffice.lookup.billing_no_customer')
  : t('admin.backoffice.lookup.billing_empty')))

const cancelSubject = computed(() => (cancelTarget.value
  ? `${planLabel(cancelTarget.value.plan)} · ${cancelTarget.value.paddle_id}`
  : ''))

async function load() {
  const current = ++requestId

  // Short-circuit: the profile already told us there is no payment provider
  // record, so three guaranteed-400 round trips buy nothing.
  if (!props.hasCustomer) {
    customer.value = null
    subscriptions.value = []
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
    const [customerResult, subscriptionResult] = await Promise.allSettled([
      adminApi.billing.getCustomer(props.userId),
      adminApi.billing.getSubscriptions(props.userId),
    ])
    if (current !== requestId) return

    customer.value = customerResult.status === 'fulfilled' ? customerResult.value : null
    subscriptions.value = subscriptionResult.status === 'fulfilled'
      ? (subscriptionResult.value?.subscriptions ?? [])
      : []

    const failure = [customerResult, subscriptionResult].find((result) => result.status === 'rejected')
    if (failure && !customer.value && !subscriptions.value.length) {
      if (isMissingBillingCustomer(failure.reason)) {
        noCustomer.value = true
      } else {
        permissionDenied.value = isPermissionError(failure.reason)
        error.value = lookupErrorMessage(failure.reason, t('admin.backoffice.lookup.billing_error'))
      }
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

function planLabel(plan) {
  return translateEnum(t, 'admin.backoffice.subscriptions.plan_', plan)
}

function statusLabel(status) {
  return translateEnum(t, 'admin.backoffice.lookup.sub_status_', status)
}

function statusColor(status) {
  switch (status) {
    case 'active':
      return 'success'
    case 'trialing':
      return 'info'
    case 'past_due':
    case 'paused':
      return 'warning'
    case 'canceled':
      return 'neutral'
    default:
      return 'neutral'
  }
}

function isCancellable(subscription) {
  return props.canRunActions && ['active', 'trialing'].includes(subscription.status)
}

function askCancel(subscription) {
  if (cancelling.value) return
  cancelTarget.value = subscription
  cancelError.value = ''
  confirmOpen.value = true
}

async function cancel(reason) {
  const subscription = cancelTarget.value
  if (!subscription || cancelling.value) return

  cancelling.value = subscription.id
  cancelError.value = ''

  try {
    const response = await adminApi.cancelSubscription({
      user_id: props.userId,
      subscription_id: subscription.id,
      cancellation_reason: reason,
    })
    confirmOpen.value = false
    alert.success(response?.message || t('admin.backoffice.lookup.billing_cancelled'))
    await load()
    emit('refresh')
  } catch (requestError) {
    cancelError.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.billing_cancel_failed'))
  } finally {
    cancelling.value = null
  }
}

watch(() => [props.userId, props.hasCustomer], load, { immediate: true })
</script>
