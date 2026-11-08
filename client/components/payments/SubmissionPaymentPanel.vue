<template>
  <section
    v-if="view"
    class="rounded-lg border border-default bg-elevated/50 p-4"
    :aria-labelledby="headingId"
    data-testid="submission-payment-panel"
  >
    <div class="flex flex-wrap items-center gap-2">
      <h3
        :id="headingId"
        ref="heading"
        tabindex="-1"
        class="text-sm font-semibold text-highlighted focus:outline-none"
      >
        {{ $t('payments.owner.panel.title') }}
      </h3>
      <PaymentStatusBadge :status="view.status" />
      <span
        v-if="view.testMode"
        class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-300"
      >
        <UIcon
          name="i-heroicons-beaker"
          class="size-3 shrink-0"
          aria-hidden="true"
        />
        {{ $t('payments.owner.panel.test_mode') }}
      </span>
    </div>

    <p
      v-if="statusNote"
      class="mt-2 text-sm text-muted"
    >
      {{ statusNote }}
    </p>

    <dl class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
      <template
        v-for="fact in facts"
        :key="fact.key"
      >
        <dt class="text-muted">
          {{ fact.label }}
        </dt>
        <dd
          class="min-w-0 break-words text-default"
          :class="{ 'tabular-nums': fact.numeric }"
        >
          <template v-if="fact.key === 'document'">
            <span>{{ fact.value }}</span>
            <template v-if="documentUrl">
              <span aria-hidden="true"> · </span>
              <a
                :href="documentUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-primary underline underline-offset-2"
              >{{ $t('payments.owner.panel.open_document') }}</a>
            </template>
          </template>
          <template v-else>
            {{ fact.value }}
          </template>
        </dd>
      </template>
    </dl>

    <ul
      v-if="issues.length"
      class="mt-4 grid gap-2"
      data-testid="submission-payment-issues"
    >
      <li
        v-for="issue in issues"
        :key="`${issue.type}-${issue.transaction_id}`"
        class="flex gap-2 text-sm text-red-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ issueText(issue) }}</span>
      </li>
    </ul>

    <div
      v-if="canManage && hasActions"
      class="mt-4 flex flex-wrap gap-2"
    >
      <UButton
        v-if="current.can_copy_link"
        size="sm"
        color="neutral"
        variant="outline"
        :icon="copied ? 'i-heroicons-check' : 'i-heroicons-link'"
        :loading="busy === 'link'"
        :disabled="busy !== null && busy !== 'link'"
        class="max-sm:min-h-11"
        data-testid="submission-payment-copy-link"
        @click="copyLink"
      >
        {{ copied ? $t('payments.owner.panel.link_copied') : $t('payments.owner.panel.copy_link') }}
      </UButton>
      <UButton
        v-if="canCheck"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :loading="busy === 'check'"
        :disabled="busy !== null && busy !== 'check'"
        class="max-sm:min-h-11"
        data-testid="submission-payment-check"
        @click="check"
      >
        {{ $t('payments.owner.panel.check') }}
      </UButton>
      <UButton
        v-if="current.can_cancel && !confirmingCancel"
        ref="cancelButton"
        size="sm"
        color="error"
        variant="ghost"
        icon="i-heroicons-no-symbol"
        :disabled="busy !== null"
        class="text-red-700 dark:text-red-300 max-sm:min-h-11"
        data-testid="submission-payment-cancel"
        @click="askToCancel"
      >
        {{ $t('payments.owner.panel.cancel') }}
      </UButton>
    </div>

    <div
      v-if="link"
      class="mt-3 grid gap-1"
    >
      <label
        :for="linkFieldId"
        class="text-xs font-medium text-muted"
      >{{ $t('payments.owner.panel.link_label') }}</label>
      <input
        :id="linkFieldId"
        :value="link"
        readonly
        dir="ltr"
        class="w-full rounded-md border border-default bg-default px-2 py-1.5 text-start text-sm text-default max-sm:min-h-11"
        data-testid="submission-payment-link"
        @focus="$event.target.select()"
      >
    </div>

    <div
      v-if="confirmingCancel"
      class="mt-4 grid gap-3 border-t border-default pt-4"
      role="group"
      :aria-labelledby="cancelQuestionId"
      data-testid="submission-payment-cancel-confirm"
      @keydown.esc.stop.prevent="keepRequest"
    >
      <p
        :id="cancelQuestionId"
        class="text-sm text-default"
      >
        {{ $t('payments.owner.panel.cancel_question') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          size="sm"
          color="error"
          :loading="busy === 'cancel'"
          class="max-sm:min-h-11"
          data-testid="submission-payment-cancel-confirm-button"
          @click="cancel"
        >
          {{ $t('payments.owner.panel.cancel_confirm') }}
        </UButton>
        <UButton
          ref="keepButton"
          size="sm"
          color="neutral"
          variant="outline"
          :disabled="busy === 'cancel'"
          class="max-sm:min-h-11"
          @click="keepRequest"
        >
          {{ $t('payments.owner.panel.cancel_keep') }}
        </UButton>
      </div>
    </div>

    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { paymentsApi } from '~/api/payments.js'
import PaymentStatusBadge from '~/components/payments/PaymentStatusBadge.vue'
import { formatShekels } from '~/lib/forms/payments/resolvePaymentAmount.js'
import { paymentPresentation } from '~/lib/forms/payments/owner-payment.js'
import { readableServerMessage } from '~/lib/server-message.js'
import { formatDateTime } from '~/lib/utils.js'

/**
 * A response's payment, in full, with what the owner can do about it: send
 * the payer the link again, ask Cardcom now instead of waiting, or call the
 * request off. Only facts Cardcom confirmed; never a card number beyond its
 * last four digits.
 */
const props = defineProps({
  payment: { type: Object, default: null },
  formId: { type: Number, required: true },
  submissionId: { type: Number, required: true },
  canManage: { type: Boolean, default: false },
})

const emit = defineEmits(['changed'])

const { t, locale } = useI18n()
const alert = useAlert()
const headingId = useId()
const linkFieldId = useId()
const cancelQuestionId = useId()

// The server's answer to an action, shown until the table brings the row back.
const answered = ref(null)
const busy = ref(null)
const link = ref(null)
const copied = ref(false)
const confirmingCancel = ref(false)
const announcement = ref('')
const keepButton = ref(null)
const cancelButton = ref(null)
const heading = ref(null)
let copiedTimer = null

const current = computed(() => (
  answered.value && answered.value.id === props.payment?.id ? answered.value : props.payment
))
const view = computed(() => paymentPresentation(current.value))
const paid = computed(() => current.value?.paid ?? null)
const issues = computed(() => (Array.isArray(current.value?.issues) ? current.value.issues : []))
const canCheck = computed(() => view.value?.status !== 'paid')
const hasActions = computed(() => current.value?.can_copy_link || canCheck.value || current.value?.can_cancel)

const dateLocale = computed(() => (locale.value === 'he' ? 'he-IL' : 'en-GB'))
const when = value => formatDateTime(value, dateLocale.value, { dateStyle: 'medium', timeStyle: 'short' })

const documentUrl = computed(() => {
  const url = paid.value?.document_url
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : null
})

const statusNote = computed(() => {
  const payment = current.value
  switch (view.value?.status) {
    case 'awaiting_payment':
      return payment.resume_expires_at
        ? t('payments.owner.panel.note.awaiting_until', { date: when(payment.resume_expires_at) })
        : t('payments.owner.panel.note.awaiting')
    case 'expired':
      return t('payments.owner.panel.note.expired')
    case 'cancelled':
      return t('payments.owner.panel.note.cancelled')
    case 'needs_review':
      return t('payments.owner.panel.note.needs_review')
    default:
      return view.value?.testMode ? t('payments.owner.panel.note.test') : ''
  }
})

const facts = computed(() => {
  const payment = current.value
  const charge = paid.value
  const rows = [{
    key: 'amount',
    label: t(charge ? 'payments.owner.panel.paid_amount' : 'payments.owner.panel.amount'),
    value: view.value.amountText,
    numeric: true,
  }]

  if (charge) {
    if (Number.isInteger(charge.installments) && charge.installments > 1) {
      rows.push({ key: 'installments', label: t('payments.owner.panel.installments'), value: String(charge.installments), numeric: true })
    }
    if (charge.transaction_id) {
      rows.push({ key: 'transaction', label: t('payments.owner.panel.transaction'), value: charge.transaction_id, numeric: true })
    }
    if (charge.approval_number) {
      rows.push({ key: 'approval', label: t('payments.owner.panel.approval'), value: charge.approval_number, numeric: true })
    }
    if (charge.card_last4) {
      rows.push({
        key: 'card',
        label: t('payments.owner.panel.card'),
        value: charge.card_brand
          ? t('payments.owner.panel.card_brand_last4', { brand: charge.card_brand, last4: charge.card_last4 })
          : t('payments.owner.panel.card_last4', { last4: charge.card_last4 }),
      })
    }
    if (payment.paid_at) {
      rows.push({ key: 'paid_at', label: t('payments.owner.panel.paid_at'), value: when(payment.paid_at) })
    }
    if (charge.document_number) {
      rows.push({ key: 'document', label: t('payments.owner.panel.document'), value: charge.document_number })
    }
  } else if (Number(payment.max_installments) > 1) {
    rows.push({
      key: 'installments',
      label: t('payments.owner.panel.installments'),
      value: t('payments.owner.panel.up_to_installments', { count: payment.max_installments }),
    })
  }

  if (payment.product_name) {
    rows.push({ key: 'product', label: t('payments.owner.panel.product'), value: payment.product_name })
  }

  return rows
})

function issueText(issue) {
  const values = {
    amount: formatShekels(issue.amount_minor) || '—',
    transaction: issue.transaction_id || '—',
  }
  return issue.type === 'duplicate_charge'
    ? t('payments.owner.panel.issue.duplicate_charge', values)
    : t('payments.owner.panel.issue.amount_mismatch', values)
}

watch(() => props.payment, () => {
  answered.value = null
})

watch(() => props.submissionId, () => {
  answered.value = null
  link.value = null
  copied.value = false
  confirmingCancel.value = false
  announcement.value = ''
})

onBeforeUnmount(() => clearTimeout(copiedTimer))

function statusOf(error) {
  return error?.status ?? error?.response?.status ?? null
}

function settle(response) {
  if (response?.payment) answered.value = response.payment
  emit('changed')
}

function copyText(text) {
  if (!import.meta.client || !navigator.clipboard?.writeText) return Promise.reject(new Error('unavailable'))
  return navigator.clipboard.writeText(text)
}

function copyLink() {
  busy.value = 'link'
  paymentsApi.owner.link(props.formId, props.submissionId)
    .then((response) => {
      link.value = response?.url ?? null
      if (!link.value) throw new Error('missing_link')
      return copyText(link.value)
        .then(() => {
          copied.value = true
          announcement.value = t('payments.owner.panel.link_copied')
          clearTimeout(copiedTimer)
          copiedTimer = setTimeout(() => { copied.value = false }, 2500)
        })
        // A browser that refuses the clipboard still shows the link to copy by hand.
        .catch(() => {
          announcement.value = t('payments.owner.panel.link_shown')
        })
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || t('payments.owner.panel.link_failed'))
      if (statusOf(error) === 409) emit('changed')
    })
    .finally(() => {
      busy.value = null
    })
}

function check() {
  busy.value = 'check'
  paymentsApi.owner.check(props.formId, props.submissionId)
    .then((response) => {
      settle(response)
      if (response?.message) alert.success(response.message)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || t('payments.owner.panel.check_failed'))
    })
    .finally(() => {
      busy.value = null
    })
}

// The button that opened a question gets focus back when the question goes.
function focusLater(button) {
  nextTick(() => {
    const target = button.value?.$el ?? button.value
    if (target?.isConnected) target.focus()
  })
}

function askToCancel() {
  confirmingCancel.value = true
  focusLater(keepButton)
}

function keepRequest() {
  confirmingCancel.value = false
  focusLater(cancelButton)
}

function cancel() {
  busy.value = 'cancel'
  paymentsApi.owner.cancel(props.formId, props.submissionId)
    .then((response) => {
      confirmingCancel.value = false
      link.value = null
      settle(response)
      if (response?.message) alert.success(response.message)
      // The question and its button are gone; the new status is where to land.
      focusLater(heading)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || t('payments.owner.panel.cancel_failed'))
      if (statusOf(error) === 409) {
        confirmingCancel.value = false
        emit('changed')
      }
    })
    .finally(() => {
      busy.value = null
    })
}
</script>
