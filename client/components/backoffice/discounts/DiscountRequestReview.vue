<template>
  <article
    :id="`discount-request-${request.id}`"
    class="rounded-xl border bg-white p-4 shadow-sm transition dark:bg-neutral-900"
    :class="highlight ? 'border-primary-400 ring-2 ring-primary-400/40 dark:border-primary-500' : 'border-neutral-200 dark:border-neutral-800'"
    :data-testid="`discount-request-${request.id}`"
  >
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :color="discountRequestStatusColor(request.status)"
            variant="subtle"
            size="sm"
          >
            {{ t(discountRequestStatusKey(request.status)) }}
          </UBadge>
          <UBadge
            color="neutral"
            variant="subtle"
            size="sm"
            icon="i-heroicons-academic-cap"
          >
            {{ t(discountRequestTypeKey(request.type)) }}
          </UBadge>
          <span class="font-mono text-xs text-neutral-500" dir="ltr">#{{ request.id }}</span>
        </div>

        <div>
          <h3 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {{ request.organization_name || t('admin.backoffice.discount_requests.organization_missing') }}
          </h3>
          <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-500">
            <NuxtLink
              v-if="request.user?.id"
              :to="`/admin/lookup?user=${request.user.id}`"
              class="font-medium text-primary-600 hover:underline dark:text-primary-400"
            >
              {{ request.user?.name || t('admin.backoffice.discount_requests.user_unknown') }}
            </NuxtLink>
            <span v-else>{{ t('admin.backoffice.discount_requests.user_unknown') }}</span>
            <span v-if="request.user?.email" dir="ltr">{{ request.user.email }}</span>
            <BackofficeUserPhone :user="request.user" />
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-end gap-2">
        <UButton
          v-if="request.proof?.available"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-document-magnifying-glass"
          :loading="openingProof"
          :disabled="openingProof"
          @click="openProof"
        >
          {{ t('admin.backoffice.discount_requests.action_view_proof') }}
        </UButton>
        <UButton
          v-if="canDecideRequest"
          color="primary"
          variant="solid"
          size="sm"
          icon="i-heroicons-check-circle"
          :disabled="Boolean(pendingAction)"
          @click="askApprove"
        >
          {{ t('admin.backoffice.discount_requests.action_approve') }}
        </UButton>
        <UButton
          v-if="canDecideRequest"
          color="error"
          variant="outline"
          size="sm"
          icon="i-heroicons-x-circle"
          :disabled="Boolean(pendingAction)"
          @click="askReject"
        >
          {{ t('admin.backoffice.discount_requests.action_reject') }}
        </UButton>
      </div>
    </header>

    <div class="mt-4 grid gap-3 text-sm lg:grid-cols-3">
      <section class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
        <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
          {{ t('admin.backoffice.discount_requests.section_request') }}
        </h4>
        <dl class="space-y-2">
          <div v-if="request.registration_number" class="flex justify-between gap-3">
            <dt class="text-neutral-500">{{ t('admin.backoffice.discount_requests.registration_number') }}</dt>
            <dd><bdi dir="ltr" class="font-mono tabular-nums">{{ request.registration_number }}</bdi></dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-neutral-500">{{ t('admin.backoffice.discount_requests.submitted_at') }}</dt>
            <dd><BackofficeTimeAgo :value="request.submitted_at" /></dd>
          </div>
          <div v-if="request.source_surface" class="flex justify-between gap-3">
            <dt class="text-neutral-500">{{ t('admin.backoffice.discount_requests.source_surface') }}</dt>
            <dd class="text-end">{{ request.source_surface }}</dd>
          </div>
        </dl>
        <p v-if="request.note" class="mt-3 whitespace-pre-line rounded-md bg-neutral-50 p-2 text-neutral-700 dark:bg-neutral-950 dark:text-neutral-200">
          {{ request.note }}
        </p>
      </section>

      <section class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
        <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
          {{ t('admin.backoffice.discount_requests.section_billing') }}
        </h4>
        <dl class="space-y-2">
          <div class="flex justify-between gap-3">
            <dt class="text-neutral-500">{{ t('admin.backoffice.discount_requests.plan') }}</dt>
            <dd class="text-end">{{ planLabel }}</dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-neutral-500">{{ t('admin.backoffice.discount_requests.subscription_state') }}</dt>
            <dd class="text-end">
              <UBadge
                :color="request.subscription?.discounted ? 'success' : 'neutral'"
                variant="subtle"
                size="sm"
              >
                {{ t(discountRequestSubscriptionStateKey(request.subscription?.state)) }}
              </UBadge>
            </dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-neutral-500">{{ t('admin.backoffice.discount_requests.current_discount') }}</dt>
            <dd>{{ request.subscription?.discounted ? t('common.yes') : t('common.no') }}</dd>
          </div>
        </dl>
        <p class="mt-3 text-xs leading-5 text-neutral-500">
          {{ t(discountRequestApprovalEffectKey(request.subscription?.state)) }}
        </p>
      </section>

      <section class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
        <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
          {{ t('admin.backoffice.discount_requests.section_proof') }}
        </h4>
        <div class="space-y-2">
          <p class="flex items-center gap-2">
            <UIcon
              :name="request.proof?.available ? 'i-heroicons-document-check' : 'i-heroicons-archive-box-x-mark'"
              class="size-4 shrink-0"
              :class="request.proof?.available ? 'text-emerald-500' : 'text-neutral-400'"
              aria-hidden="true"
            />
            <span>{{ proofStatus }}</span>
          </p>
          <p v-if="request.proof?.mime_type" class="font-mono text-xs text-neutral-500" dir="ltr">
            {{ request.proof.mime_type }}<span v-if="proofSize"> · {{ proofSize }}</span>
          </p>
          <p v-if="request.proof?.purged_at" class="text-xs text-neutral-500">
            {{ t('admin.backoffice.discount_requests.proof_purged_at') }}
            <BackofficeTimeAgo :value="request.proof.purged_at" />
          </p>
        </div>
      </section>
    </div>

    <UAlert
      v-if="duplicateWarningsList.length"
      class="mt-3"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('admin.backoffice.discount_requests.duplicates_title')"
    >
      <template #description>
        <ul class="mt-1 list-disc space-y-1 pe-5 text-sm">
          <li v-for="warning in duplicateWarningsList" :key="warning.kind">
            {{ duplicateWarningText(warning) }}
          </li>
        </ul>
      </template>
    </UAlert>

    <section
      v-if="!isDecidable(request)"
      class="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      <h4 class="font-medium text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.discount_requests.section_decision') }}
      </h4>
      <dl class="mt-2 grid gap-2 sm:grid-cols-2">
        <div v-if="request.decided_at">
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.discount_requests.decided_at') }}</dt>
          <dd><BackofficeTimeAgo :value="request.decided_at" /></dd>
        </div>
        <div v-if="request.decided_by">
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.discount_requests.decided_by') }}</dt>
          <dd>{{ request.decided_by.name }}</dd>
        </div>
        <div v-if="request.reason" class="sm:col-span-2">
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.discount_requests.reason') }}</dt>
          <dd class="whitespace-pre-line">{{ request.reason }}</dd>
        </div>
        <div v-if="request.internal_note" class="sm:col-span-2">
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.discount_requests.internal_note') }}</dt>
          <dd class="whitespace-pre-line">{{ request.internal_note }}</dd>
        </div>
      </dl>
    </section>

    <BackofficeLookupConfirm
      v-model:open="confirmOpen"
      :title="dialog.title"
      :subject="dialog.subject"
      :consequence="dialog.consequence"
      :confirm-label="dialog.confirmLabel"
      :color="dialog.color"
      :tone="dialog.tone"
      :icon="dialog.icon"
      :busy="Boolean(pendingAction)"
      :error="dialogError"
      :require-reason="activeDialog === 'reject'"
      :reason-label="t('admin.backoffice.discount_requests.reject_reason_label')"
      :reason-help="t('admin.backoffice.discount_requests.reject_reason_help')"
      @confirm="confirmDecision"
    >
      <template v-if="activeDialog === 'approve'" #fields>
        <div>
          <label
            :for="internalNoteId"
            class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200"
          >
            {{ t('admin.backoffice.discount_requests.internal_note_label') }}
          </label>
          <UTextarea
            :id="internalNoteId"
            v-model="internalNote"
            :dir="fieldDir(internalNote)"
            :rows="3"
            maxlength="1000"
            class="w-full"
            :disabled="Boolean(pendingAction)"
            :placeholder="t('admin.backoffice.discount_requests.internal_note_placeholder')"
            data-lookup-confirm-autofocus
          />
          <p class="mt-1 text-xs text-neutral-500">
            {{ t('admin.backoffice.discount_requests.internal_note_help') }}
          </p>
        </div>
      </template>
    </BackofficeLookupConfirm>
  </article>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import {
  discountRequestApprovalEffectKey,
  discountRequestPlanFamilyKey,
  discountRequestPlanIntervalKey,
  discountRequestStatusColor,
  discountRequestStatusKey,
  discountRequestSubscriptionStateKey,
  discountRequestTypeKey,
  duplicateWarnings,
  formatProofSize,
  isDecidable,
} from '~/lib/backoffice/discount-requests.js'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage } from '~/lib/backoffice/lookup.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  request: { type: Object, required: true },
  canDecide: { type: Boolean, default: true },
  highlight: { type: Boolean, default: false },
})

const emit = defineEmits(['updated'])

const { t, locale } = useI18n()
const alert = useAlert()
const internalNoteId = useId()

const openingProof = ref(false)
const confirmOpen = ref(false)
const activeDialog = ref('')
const pendingAction = ref('')
const dialogError = ref('')
const internalNote = ref('')

const canDecideRequest = computed(() => props.canDecide && isDecidable(props.request))
const duplicateWarningsList = computed(() => duplicateWarnings(props.request))
const proofSize = computed(() => formatProofSize(props.request.proof?.size, locale.value))

const proofStatus = computed(() => {
  if (props.request.proof?.available) return t('admin.backoffice.discount_requests.proof_available')
  if (props.request.proof?.purged_at) return t('admin.backoffice.discount_requests.proof_deleted_retention')
  return t('admin.backoffice.discount_requests.proof_unavailable')
})

const planLabel = computed(() => {
  if (!props.request.plan_family) return t('admin.backoffice.discount_requests.plan_unknown')
  const family = t(discountRequestPlanFamilyKey(props.request.plan_family))
  if (!props.request.plan_interval) return family
  return t('admin.backoffice.discount_requests.plan_with_interval', {
    plan: family,
    interval: t(discountRequestPlanIntervalKey(props.request.plan_interval)),
  })
})

const dialog = computed(() => {
  const subject = t('admin.backoffice.discount_requests.confirm_subject', {
    name: props.request.user?.name || props.request.user?.email || t('admin.backoffice.discount_requests.user_unknown'),
    id: props.request.id,
  })

  if (activeDialog.value === 'reject') {
    return {
      title: t('admin.backoffice.discount_requests.reject_title'),
      subject,
      consequence: t('admin.backoffice.discount_requests.reject_consequence'),
      confirmLabel: t('admin.backoffice.discount_requests.action_reject'),
      color: 'error',
      tone: 'danger',
      icon: 'i-heroicons-x-circle',
    }
  }

  return {
    title: t('admin.backoffice.discount_requests.approve_title'),
    subject,
    consequence: t('admin.backoffice.discount_requests.approve_consequence'),
    confirmLabel: t('admin.backoffice.discount_requests.action_approve'),
    color: 'primary',
    tone: 'info',
    icon: 'i-heroicons-check-circle',
  }
})

function askApprove() {
  activeDialog.value = 'approve'
  dialogError.value = ''
  internalNote.value = ''
  confirmOpen.value = true
}

function askReject() {
  activeDialog.value = 'reject'
  dialogError.value = ''
  confirmOpen.value = true
}

function confirmDecision(reason) {
  if (!activeDialog.value || pendingAction.value) return

  const action = activeDialog.value
  pendingAction.value = action
  dialogError.value = ''

  const request = action === 'approve'
    ? adminApi.discountRequests.approve(props.request.id, { internal_note: internalNote.value.trim() || undefined })
    : adminApi.discountRequests.reject(props.request.id, { reason })

  request
    .then((response) => {
      confirmOpen.value = false
      const message = response?.message || t('admin.backoffice.discount_requests.decision_saved')
      if (response?.warning) alert.warning(message)
      else alert.success(message)
      if (response?.request) emit('updated', response.request)
    })
    .catch((error) => {
      dialogError.value = lookupErrorMessage(error, t('admin.backoffice.discount_requests.decision_failed'))
    })
    .finally(() => {
      pendingAction.value = ''
    })
}

function openProof() {
  if (openingProof.value) return
  openingProof.value = true

  adminApi.discountRequests.proofLink(props.request.id)
    .then((response) => {
      const url = response?.url || response?.data?.url
      if (!url) throw new Error('Missing proof URL')
      const link = document.createElement('a')
      link.href = url
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      document.body.appendChild(link)
      link.click()
      link.remove()
    })
    .catch((error) => {
      alert.error(lookupErrorMessage(error, t('admin.backoffice.discount_requests.proof_open_failed')))
    })
    .finally(() => {
      openingProof.value = false
    })
}

function duplicateWarningText(warning) {
  return t(`admin.backoffice.discount_requests.duplicate_${warning.kind}`, {
    count: warning.count,
    emails: warning.emails.join(', ') || t('admin.backoffice.discount_requests.user_unknown'),
  }, warning.count)
}
</script>
