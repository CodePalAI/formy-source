<template>
  <UModal
    v-model:open="isOpen"
    :title="t(`admin.backoffice.email_workbench.review_title.${action}`)"
    :description="t('admin.backoffice.email_workbench.review_description')"
    :dismissible="!submitting"
    :ui="{ content: 'email-send-review w-full max-w-5xl', title: 'pe-10 text-lg leading-snug sm:text-xl', description: 'pe-10', body: 'min-h-0 overflow-y-auto', footer: 'flex-col items-stretch' }"
  >
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t(errorStage === 'transition' ? 'admin.backoffice.email_workbench.confirmation_error' : 'admin.backoffice.email_workbench.review_error')" :description="error" data-testid="broadcast-review-error" />
      <div v-if="reading" class="space-y-4" aria-busy="true">
        <USkeleton class="h-16 w-full" />
        <USkeleton class="h-72 w-full" />
      </div>
      <div v-else-if="review && !error" class="space-y-5" data-testid="broadcast-review-ready">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 class="break-words text-base font-semibold">{{ review.broadcast.name }}</h3>
            <p class="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
              {{ review.template?.name || review.template?.key }}
              <span v-if="review.template?.version"> · {{ t('admin.backoffice.email_workbench.template_version', { version: review.template.version }) }}</span>
            </p>
          </div>
          <UBadge v-if="review.template?.category" color="neutral" variant="subtle">{{ t(`admin.backoffice.emails.category_${review.template.category}`, review.template.category) }}</UBadge>
        </div>
        <UAlert v-for="code in review.blockers" :key="code" color="warning" variant="subtle" :title="t(`admin.backoffice.email_workbench.blocker.${code}`, code)" />
        <dl class="grid grid-cols-1 gap-3 border-y border-neutral-200 py-3 text-sm sm:grid-cols-3 dark:border-neutral-800" data-testid="broadcast-review-envelope">
          <div class="min-w-0">
            <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.sender') }}</dt>
            <dd class="mt-1 break-words"><bdi>{{ review.sender?.from?.name }}</bdi> <bdi>{{ review.sender?.from?.address || '—' }}</bdi></dd>
          </div>
          <div class="min-w-0">
            <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.reply_to') }}</dt>
            <dd class="mt-1 break-words">
              <template v-if="review.sender?.reply_to?.length"><p v-for="reply in review.sender.reply_to" :key="reply.address"><bdi>{{ reply.name }} {{ reply.address }}</bdi></p></template>
              <span v-else>{{ t('admin.backoffice.email_workbench.reply_to_sender') }}</span>
            </dd>
          </div>
          <div>
            <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.batch_limit') }}</dt>
            <dd class="mt-1">{{ review.broadcast.throttle_per_minute ?? '—' }}</dd>
          </div>
        </dl>
        <BackofficeEmailsAudienceRules :filter="review.broadcast.effective_audience_filter || review.broadcast.audience_filter" :filters="filters" test-id="broadcast-reviewed-rules" />
        <p class="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300" data-testid="broadcast-review-membership">
          {{ t(`admin.backoffice.email_workbench.membership.${review.delivery?.membership || membership}`) }}
        </p>
        <p v-if="action === 'schedule' && scheduledAt" class="text-sm font-medium" data-testid="broadcast-review-scheduled-at">
          {{ t('admin.backoffice.email_workbench.approved_schedule', { time: scheduledTime, timezone }) }}
        </p>
        <BackofficeEmailsDeliveryState :delivery="review.delivery" />
        <div class="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <BackofficeEmailsAudienceInspection :preview="review.audience" read-only testid-prefix="review" />
          <section v-if="review.preview" class="min-w-0 space-y-3" data-testid="broadcast-review-message">
            <h3 class="text-sm font-semibold">{{ t('admin.backoffice.email_workbench.saved_message') }}</h3>
            <p class="break-words text-xs text-neutral-600 dark:text-neutral-400">
              {{ t('admin.backoffice.email_workbench.preview_for', { name: review.preview.recipient?.name || '' }) }}
              <bdi>{{ review.preview.recipient?.email }}</bdi>
            </p>
            <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.preview_safety') }}</p>
            <EmailTemplatePreview :html="review.preview.html" :subject="review.preview.subject" :is-fetching="false" @refresh="refresh" />
          </section>
        </div>
        <p v-if="review.reviewed_at" class="text-xs text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.email_workbench.reviewed_at') }} <BackofficeTimeAgo :value="review.reviewed_at" />
        </p>
      </div>
    </template>
    <template #footer>
      <UCheckbox v-if="review?.can_proceed && !reading && !error" v-model="acknowledged" :disabled="submitting || !ready" :label="t('admin.backoffice.email_workbench.approval_acknowledgement')" data-testid="broadcast-review-acknowledge" />
      <p v-if="!ready" role="alert" class="text-sm text-amber-800 dark:text-amber-300">{{ t('admin.backoffice.email_workbench.approval_invalidated') }}</p>
      <div class="flex w-full flex-wrap items-center justify-end gap-2">
        <UButton color="neutral" variant="outline" class="min-h-11" :disabled="submitting" @click="isOpen = false">{{ t('admin.backoffice.email_workbench.cancel') }}</UButton>
        <UButton color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-arrow-path" :loading="reading" :disabled="submitting || !ready" data-testid="broadcast-review-refresh" @click="refresh">{{ t('admin.backoffice.email_workbench.refresh_review') }}</UButton>
        <UButton color="primary" class="min-h-11" icon="i-heroicons-paper-airplane" :loading="submitting" :disabled="!canConfirm" data-testid="broadcast-review-confirm" @click="confirm">
          {{ t(`admin.backoffice.email_workbench.review_confirm.${action}`) }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { useBackofficeEmailBroadcastMutations } from '~/composables/query/useBackoffice.js'
import { formatAbsolute } from '~/lib/backoffice/time.js'
import EmailTemplatePreview from '~/components/backoffice/emails/EmailTemplatePreview.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  uuid: { type: String, required: true },
  action: { type: String, default: 'send', validator: value => ['send', 'schedule', 'resume'].includes(value) },
  scheduledAt: { type: String, default: null },
  ready: { type: Boolean, default: false },
  filters: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open', 'confirmed'])
const { t, locale } = useI18n()
const mutations = useBackofficeEmailBroadcastMutations()
const isOpen = computed({ get: () => props.open, set: value => { if (!submitting.value) emit('update:open', value) } })
const reading = ref(false)
const submitting = ref(false)
const acknowledged = ref(false)
const review = ref(null)
const error = ref('')
const errorStage = ref('review')
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
const scheduledTime = computed(() => formatAbsolute(props.scheduledAt, { locale: locale.value, timeZone: timezone }))
const membership = computed(() => props.action === 'schedule' ? 'at_start' : props.action === 'resume' ? 'locked' : 'current_snapshot')
const canConfirm = computed(() => props.ready && !reading.value && !submitting.value && !error.value && acknowledged.value && review.value?.can_proceed && Boolean(review.value?.fingerprint))
let generation = 0
let controller

function invalidate() {
  generation++
  controller?.abort()
  review.value = null
  acknowledged.value = false
  error.value = ''
  reading.value = false
}
watch([() => props.open, () => props.uuid, () => props.action, () => props.scheduledAt, () => props.ready], () => {
  invalidate()
  if (props.open && props.ready && props.uuid) refresh()
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(invalidate)

function refresh() {
  if (!props.ready || !props.open || submitting.value) return
  invalidate()
  const requested = generation
  controller = new AbortController()
  reading.value = true
  errorStage.value = 'review'
  return mutations.review.mutateAsync({ uuid: props.uuid, action: props.action, scheduledAt: props.scheduledAt, signal: controller.signal })
    .then(result => { if (generation === requested) review.value = result })
    .catch(failure => {
      if (generation !== requested) return
      error.value = failure?.data?.message || t('admin.backoffice.email_workbench.review_retry_help')
    })
    .finally(() => { if (generation === requested) reading.value = false })
}
function confirm() {
  if (!canConfirm.value) return
  const action = props.action
  submitting.value = true
  errorStage.value = 'transition'
  return mutations.transition.mutateAsync({
    uuid: props.uuid, action, scheduledAt: props.scheduledAt, reviewFingerprint: review.value.fingerprint,
  })
    .then(result => {
      emit('confirmed', { action, broadcast: result })
      emit('update:open', false)
    })
    .catch(failure => {
      const code = failure?.data?.code || failure?.data?.error
      error.value = code === 'review_stale'
        ? t('admin.backoffice.email_workbench.review_stale')
        : failure?.data?.message || t('admin.backoffice.email_workbench.confirmation_unknown')
      review.value = null
      acknowledged.value = false
    })
    .finally(() => { submitting.value = false })
}
</script>
