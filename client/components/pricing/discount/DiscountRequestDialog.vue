<template>
  <ModalDialog
    v-model:open="open"
    class="ph-no-capture"
    :content="{ 'data-clarity-mask': true, 'data-sentry-mask': true }"
    :title="t('discount_request.dialog.title', { percent: view.percent })"
    :description="t('discount_request.dialog.description')"
    :close="{ 'aria-label': t('discount_request.dialog.close') }"
    :ui="{ content: 'w-[calc(100vw-2rem)] max-w-lg max-h-[calc(100dvh-2rem)]', body: 'p-5 sm:p-6' }"
    data-testid="discount-request-dialog"
  >
    <template #body>
      <div
        v-if="isLoading"
        class="space-y-3"
        aria-busy="true"
      >
        <USkeleton class="h-16 w-full rounded-lg" />
        <USkeleton class="h-40 w-full rounded-lg" />
        <span class="sr-only">{{ t('discount_request.loading') }}</span>
      </div>

      <div
        v-else-if="view.state === 'hidden'"
        role="alert"
        class="space-y-3 text-sm leading-6 text-ink-700"
      >
        <p>{{ t('discount_request.dialog.unavailable') }}</p>
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          @click="refetch()"
        >
          {{ t('discount_request.retry') }}
        </UButton>
      </div>

      <div
        v-else-if="view.state === 'pending'"
        ref="statusElement"
        role="status"
        tabindex="-1"
        class="space-y-3 focus:outline-none"
        data-testid="discount-request-pending"
      >
        <div class="flex items-start gap-3">
          <Icon
            name="i-lucide-hourglass"
            class="mt-0.5 size-6 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <div class="min-w-0">
            <h3 class="font-semibold text-ink-900">
              {{ justSubmitted ? t('discount_request.dialog.received_title') : t('discount_request.dialog.pending_title') }}
            </h3>
            <p class="mt-1 text-sm leading-6 text-ink-700">
              {{ t('discount_request.dialog.pending_body') }}
            </p>
          </div>
        </div>
        <p class="rounded-lg bg-ink-50 px-3 py-2.5 text-sm leading-6 text-ink-700">
          {{ t('discount_request.dialog.pending_meanwhile') }}
        </p>
        <p
          v-if="withdrawError"
          role="alert"
          class="text-sm text-red-700"
        >
          {{ withdrawError }}
        </p>
        <div class="flex flex-wrap gap-2 pt-1">
          <UButton
            class="min-h-11"
            @click="open = false"
          >
            {{ t('discount_request.dialog.done') }}
          </UButton>
          <UButton
            color="neutral"
            variant="ghost"
            class="min-h-11"
            :loading="withdraw.isPending.value"
            data-testid="discount-request-withdraw"
            @click="withdrawRequest"
          >
            {{ t('discount_request.dialog.withdraw') }}
          </UButton>
        </div>
      </div>

      <div
        v-else-if="view.state === 'approved'"
        role="status"
        class="space-y-3"
        data-testid="discount-request-approved"
      >
        <div class="flex items-start gap-3">
          <Icon
            name="i-lucide-badge-check"
            class="mt-0.5 size-6 shrink-0 text-emerald-700"
            aria-hidden="true"
          />
          <div class="min-w-0">
            <h3 class="font-semibold text-ink-900">
              {{ t('discount_request.dialog.approved_title', { percent: view.percent }) }}
            </h3>
            <p class="mt-1 text-sm leading-6 text-ink-700">
              {{ approvedBody }}
            </p>
          </div>
        </div>
        <UButton
          class="min-h-11"
          @click="open = false"
        >
          {{ t('discount_request.dialog.done') }}
        </UButton>
      </div>

      <div
        v-else
        class="space-y-4"
      >
        <UAlert
          v-if="view.state === 'rejected'"
          color="warning"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="t('discount_request.dialog.rejected_title')"
          :description="view.reason || t('discount_request.dialog.rejected_no_reason')"
          data-testid="discount-request-rejected"
        />
        <UAlert
          v-else-if="view.state === 'expired'"
          color="neutral"
          variant="subtle"
          icon="i-lucide-clock"
          :title="t('discount_request.dialog.expired_title')"
          :description="t('discount_request.dialog.expired_body')"
        />

        <p
          v-if="!view.canSubmit"
          class="text-sm leading-6 text-ink-700"
        >
          {{ t('discount_request.dialog.cannot_submit') }}
        </p>
        <DiscountRequestForm
          v-else
          :context="context"
          :limits="eligibility?.limits || {}"
          :retention-days="Number(eligibility?.limits?.proof_retention_days) || 30"
          cancellable
          @submitted="onSubmitted"
          @cancel="open = false"
        />
      </div>
    </template>
  </ModalDialog>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import ModalDialog from '~/components/accessibility/ModalDialog.vue'
import DiscountRequestForm from '~/components/pricing/discount/DiscountRequestForm.vue'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'
import { readableServerMessage } from '~/lib/server-message.js'

/**
 * Asking for the nonprofit / student discount, or seeing where the request
 * stands, without leaving the page — the pricing page, the plan modal or the
 * checkout itself, with its payment form still open behind it.
 */
defineProps({
  /** `{ planFamily, planInterval, sourceSurface }` of the page that opened it. */
  context: { type: Object, default: () => ({}) },
})

const open = defineModel('open', { type: Boolean, default: false })

const { t } = useI18n()
const alert = useAlert()
const { eligibility, view, isLoading, refetch, withdraw } = useDiscountEligibility({ enabled: open })
const justSubmitted = ref(false)
const statusElement = ref(null)
const withdrawError = ref('')

const approvedBody = computed(() => {
  if (view.value.subscriptionDiscounted) return t('discount_request.dialog.approved_applied')
  if (['active', 'trialing'].includes(view.value.subscriptionState)) return t('discount_request.dialog.approved_subscription')
  return t('discount_request.dialog.approved_body')
})

watch(open, (isOpen) => {
  if (!isOpen) {
    justSubmitted.value = false
    withdrawError.value = ''
  }
})

function onSubmitted() {
  justSubmitted.value = true
  nextTick(() => statusElement.value?.focus())
}

function withdrawRequest() {
  withdrawError.value = ''
  return withdraw.mutateAsync()
    .then((response) => {
      alert.success(response?.message || t('discount_request.dialog.withdrawn'))
      justSubmitted.value = false
    })
    .catch((error) => {
      withdrawError.value = readableServerMessage(error) || t('discount_request.form.errors.failed')
    })
}
</script>
