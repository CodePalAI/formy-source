<template>
  <div class="space-y-5">
    <BackofficeEmailsSectionNav />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex flex-wrap items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          <span class="break-words">{{ isNew ? t('admin.backoffice.email_broadcasts.add') : broadcast?.name || '—' }}</span>
          <UBadge v-if="broadcast" :color="emailBroadcastStatusColor(broadcast.status)" variant="subtle" size="sm" data-testid="broadcast-status">{{ t(`admin.backoffice.email_broadcasts.status.${broadcast.status}`) }}</UBadge>
        </h2>
        <p class="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.composer_hint') }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton to="/admin/emails/broadcasts" color="neutral" variant="outline" class="min-h-11" :icon="backIcon">{{ t('admin.backoffice.email_broadcasts.back') }}</UButton>
        <UButton
          v-for="action in availableActions"
          :key="action"
          class="min-h-11"
          :color="action === 'stop' ? 'error' : ['send', 'resume'].includes(action) ? 'primary' : 'neutral'"
          :variant="action === 'stop' ? 'ghost' : 'outline'"
          :icon="actionIcon(action)"
          :loading="transitioning === action"
          :disabled="Boolean(loadError) || isLoading || saving || transitioning !== null || (['send', 'resume'].includes(action) && !readyToReview)"
          :data-testid="`broadcast-action-${action}`"
          @click="onAction(action)"
        >
          {{ ['send', 'resume'].includes(action) ? t(`admin.backoffice.email_workbench.review_action.${action}`) : t(`admin.backoffice.email_broadcasts.action.${action}`) }}
        </UButton>
        <UButton v-if="isEditable" color="primary" class="min-h-11" icon="i-heroicons-check" :disabled="!canSave" :loading="saving" data-testid="broadcast-save" @click="save">{{ t('admin.backoffice.email_workbench.save_draft') }}</UButton>
      </div>
    </div>

    <UAlert v-if="isDirty" color="warning" variant="subtle" icon="i-heroicons-pencil" :title="t('admin.backoffice.email_editor.unsaved')" :description="t('admin.backoffice.email_editor.save_before_sending')" data-testid="broadcast-dirty" />
    <div v-if="loadError" class="space-y-3" role="alert" data-testid="broadcast-load-error">
      <UAlert color="error" variant="subtle" :title="t('admin.backoffice.email_workbench.campaign_error_title')" :description="t('admin.backoffice.email_workbench.campaign_error_help')" />
      <UButton color="neutral" variant="outline" class="min-h-11" :loading="recordFetching" @click="refetchRecord()">{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <USkeleton v-else-if="isLoading" class="h-96 w-full" />
    <template v-else>
      <section v-if="broadcast?.audience_locked_at" class="space-y-4" data-testid="broadcast-progress">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">{{ t('admin.backoffice.email_workbench.dispatch_progress') }}</h3>
          <p v-if="etaMinutes" class="text-xs text-neutral-600 dark:text-neutral-400" data-testid="broadcast-eta">{{ t('admin.backoffice.email_workbench.batch_estimate', { minutes: etaMinutes }) }}</p>
        </div>
        <UProgress :model-value="broadcast.progress" :color="broadcast.status === 'sending' ? 'primary' : 'neutral'" :aria-label="t('admin.backoffice.email_workbench.dispatch_progress')" />
        <dl class="grid grid-cols-2 gap-4 border-b border-neutral-200 pb-4 sm:grid-cols-3 xl:grid-cols-6 dark:border-neutral-800">
          <div v-for="counter in counters" :key="counter.key" :data-testid="`broadcast-counter-${counter.key}`">
            <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ counter.label }}</dt>
            <dd class="mt-1 text-lg font-semibold" :class="counter.tone">{{ number(counter.value) }}</dd>
          </div>
        </dl>
        <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.progress_scope') }}</p>
        <p v-if="broadcast.stopped_reason" class="text-sm text-amber-800 dark:text-amber-300" data-testid="broadcast-stopped-reason">{{ t('admin.backoffice.email_broadcasts.stopped_reason', { reason: reasonLabel(broadcast.stopped_reason) }) }}</p>
        <dl v-if="engagement" class="flex flex-wrap gap-x-6 gap-y-3" data-testid="broadcast-engagement">
          <div v-for="metric in engagementMetrics" :key="metric.key" :data-testid="`broadcast-engagement-${metric.key}`">
            <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ metric.label }}</dt>
            <dd class="mt-0.5 text-base font-semibold">{{ number(metric.value) }}</dd>
          </div>
        </dl>
        <p v-if="engagement" class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.engagement_caveat') }}</p>
      </section>

      <BackofficeEmailsDeliveryState v-if="broadcast && ['scheduled', 'sending', 'paused'].includes(broadcast.status)" :delivery="record?.delivery" />
      <BackofficeEmailsBroadcastRecipients v-if="broadcast?.audience_locked_at" :key="uuid" :uuid="uuid" />

      <component :is="broadcast?.audience_locked_at ? 'details' : 'div'" class="group">
        <summary v-if="broadcast?.audience_locked_at" class="min-h-11 cursor-pointer py-3 text-sm font-medium underline-offset-4 hover:underline">{{ t('admin.backoffice.email_workbench.campaign_configuration') }}</summary>
        <div class="space-y-5">
          <UAlert v-if="broadcast?.status === 'scheduled'" color="warning" variant="subtle" :title="t('admin.backoffice.email_workbench.scheduled_edit_title')" :description="t('admin.backoffice.email_workbench.scheduled_edit_help')" />
          <UAlert v-if="broadcast?.approved_at" color="neutral" variant="subtle" :title="t('admin.backoffice.email_workbench.configuration_approved')" :description="t('admin.backoffice.email_workbench.configuration_frozen')" />
          <BackofficeEmailsAudienceRules v-if="broadcast?.approved_at && !broadcast?.audience_locked_at" :filter="broadcast.effective_audience_filter" :filters="options?.filters || []" test-id="broadcast-approved-rules" />
          <div v-if="optionsError" class="space-y-2" role="alert" data-testid="broadcast-options-error">
            <UAlert color="error" variant="subtle" :title="t('admin.backoffice.email_workbench.catalogue_error')" :description="t('admin.backoffice.email_workbench.catalogue_error_help')" />
            <UButton color="neutral" variant="outline" class="min-h-11" :loading="optionsFetching" @click="refetchOptions()">{{ t('admin.backoffice.list.retry') }}</UButton>
          </div>

          <fieldset :disabled="saving || transitioning !== null" class="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <section class="min-w-0 space-y-4 xl:col-start-1 xl:row-start-1">
              <h3 class="text-base font-semibold">{{ t('admin.backoffice.email_broadcasts.section_audience') }}</h3>
              <p class="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.audience_semantics') }}</p>
              <UAlert v-if="initialAudienceProblem" color="warning" variant="subtle" :title="t('admin.backoffice.email_workbench.audience_link_unavailable')" :description="t('admin.backoffice.email_workbench.audience_link_help')">
                <template #actions><UButton color="neutral" variant="outline" class="min-h-11" @click="initialAudienceProblem = false">{{ t('admin.backoffice.email_workbench.use_custom_audience') }}</UButton></template>
              </UAlert>
              <div v-if="isEditable" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <UFormField :label="t('admin.backoffice.email_workbench.audience_shortcut')">
                  <USelectMenu v-model="presetChoice" class="w-full" :items="presetItems" value-key="value" :disabled="!options || Boolean(optionsError)" :aria-label="t('admin.backoffice.email_workbench.audience_shortcut')" data-testid="broadcast-preset" @update:model-value="applyPreset" />
                </UFormField>
                <UFormField :label="t('admin.backoffice.email_broadcasts.field_segment')">
                  <USelect v-model="selectedSegment" class="w-full" :items="segmentItems" :disabled="!options || Boolean(optionsError)" data-testid="broadcast-segment" />
                </UFormField>
              </div>
              <div v-if="previousAudience" class="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                <p>{{ t('admin.backoffice.email_workbench.audience_replaced') }}</p>
                <UButton size="sm" color="neutral" variant="link" class="min-h-11" @click="undoAudience">{{ t('admin.backoffice.email_workbench.undo_audience') }}</UButton>
              </div>
              <p v-if="draft.segment_uuid" class="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                {{ t('admin.backoffice.email_workbench.saved_audience_help') }}
                <NuxtLink :to="`/admin/emails/segments/${draft.segment_uuid}`" target="_blank" rel="noopener" class="font-medium text-primary-700 underline underline-offset-4 dark:text-primary-300">{{ t('admin.backoffice.email_workbench.inspect_saved_audience') }}</NuxtLink>
              </p>
              <BackofficeEmailsAudienceBuilder v-else v-model="draft.filter" :filters="options?.filters || []" :disabled="!isEditable || Boolean(optionsError) || !options" testid-prefix="broadcast" />
            </section>

            <aside class="min-w-0 border-y border-neutral-200 py-5 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:border-y-0 xl:border-s xl:py-0 xl:ps-6 dark:border-neutral-800">
              <BackofficeEmailsAudienceInspection v-if="!broadcast?.audience_locked_at" :preview="preview" :loading="previewing" :error="previewError" :disabled="!options || Boolean(optionsError) || initialAudienceProblem" @refresh="runPreview" />
              <p v-if="broadcast?.audience_locked_at" class="mt-3 text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.locked_audience_help') }}</p>
            </aside>

            <section class="min-w-0 space-y-4 xl:col-start-1 xl:row-start-2">
              <h3 class="text-base font-semibold">{{ t('admin.backoffice.email_broadcasts.section_content') }}</h3>
              <UFormField :label="t('admin.backoffice.email_broadcasts.field_name')" required>
                <UInput v-model="draft.name" :dir="fieldDir(draft.name)" class="w-full" :disabled="!isEditable" data-testid="broadcast-name" />
              </UFormField>
              <UFormField :label="t('admin.backoffice.email_broadcasts.field_template')" required>
                <USelectMenu v-model="draft.template_key" class="w-full" :items="templateItems" value-key="value" :loading="optionsFetching" :disabled="!isEditable || Boolean(optionsError)" :aria-label="t('admin.backoffice.email_broadcasts.field_template')" data-testid="broadcast-template" />
              </UFormField>
              <UAlert v-if="options && !optionsError && !templateItems.length" color="warning" variant="subtle" :title="t('admin.backoffice.email_workbench.no_templates')" :description="t('admin.backoffice.email_workbench.no_templates_help')" data-testid="broadcast-no-templates" />
              <div class="flex flex-wrap items-center gap-2">
                <UBadge v-if="selectedTemplate?.category" color="neutral" variant="subtle">{{ t(`admin.backoffice.emails.category_${selectedTemplate.category}`, selectedTemplate.category) }}</UBadge>
                <UButton v-if="isEditable" to="/admin/emails/templates/new" target="_blank" rel="noopener" color="neutral" variant="outline" class="min-h-11" size="sm" icon="i-heroicons-pencil-square">{{ t('admin.backoffice.email_workbench.write_template') }}</UButton>
                <UButton v-if="selectedTemplate?.uuid" :to="`/admin/emails/templates/${selectedTemplate.uuid}`" target="_blank" rel="noopener" color="neutral" variant="outline" class="min-h-11" size="sm" icon="i-heroicons-arrow-top-right-on-square">{{ t('admin.backoffice.email_workbench.open_template') }}</UButton>
                <UButton v-if="isEditable" color="neutral" variant="ghost" class="min-h-11" size="sm" icon="i-heroicons-arrow-path" :loading="optionsFetching" @click="refetchOptions()">{{ t('admin.backoffice.email_workbench.refresh_templates') }}</UButton>
              </div>
              <p class="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.template_help') }}</p>
              <UFormField :label="t('admin.backoffice.email_broadcasts.field_description')">
                <UTextarea v-model="draft.description" :dir="fieldDir(draft.description)" class="w-full" :rows="2" :disabled="!isEditable" data-testid="broadcast-description" />
              </UFormField>
              <form class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-800" @submit.prevent="sendTest">
                <UFormField :label="t('admin.backoffice.email_broadcasts.field_test_email')">
                  <UInput v-model="testEmail" class="w-full" type="email" dir="ltr" required :disabled="testing" :placeholder="t('admin.backoffice.email_broadcasts.test_placeholder')" data-testid="broadcast-test-email" />
                </UFormField>
                <UButton type="submit" color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-beaker" :disabled="!canSendTest" :loading="testing" data-testid="broadcast-test-send">{{ t('admin.backoffice.email_broadcasts.send_test') }}</UButton>
                <p class="col-span-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.test_help') }}</p>
              </form>
              <section v-if="testResult" class="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800" aria-live="polite" data-testid="broadcast-test-result">
                <h4 class="text-sm font-semibold" :class="testResult.outcome === 'accepted' ? 'text-neutral-900 dark:text-neutral-100' : 'text-amber-800 dark:text-amber-300'">{{ t(`admin.backoffice.email_workbench.test_result_title.${testResult.outcome}`) }}</h4>
                <p class="break-all text-sm"><bdi>{{ testResult.email }}</bdi></p>
                <p class="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{{ testResultDescription }}</p>
                <p v-if="testResult.reason || testResult.error" class="break-words text-xs text-neutral-700 dark:text-neutral-300">{{ testResult.error || reasonLabel(testResult.reason) }}</p>
                <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.test_attempt') }} <BackofficeTimeAgo :value="testResult.attempted_at" /></p>
                <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.test_result_scope') }}</p>
                <UButton :to="testResult.message_uuid ? { path: '/admin/emails', query: { message: testResult.message_uuid } } : { path: '/admin/emails', query: { q: testResult.email } }" target="_blank" rel="noopener" color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-arrow-top-right-on-square" data-testid="broadcast-test-inspect">{{ t(testResult.message_uuid ? 'admin.backoffice.email_workbench.test_inspect' : 'admin.backoffice.email_workbench.test_inspect_log') }}</UButton>
                <UCheckbox v-if="testNeedsDecision" v-model="testRepeatAcknowledged" :disabled="testing" :label="t('admin.backoffice.email_workbench.test_retry_acknowledgement')" data-testid="broadcast-test-repeat-acknowledge" />
              </section>
            </section>

            <section id="broadcast-schedule-fields" class="min-w-0 space-y-4 border-t border-neutral-200 pt-5 xl:col-span-2 xl:row-start-3 dark:border-neutral-800">
              <h3 class="text-base font-semibold">{{ t('admin.backoffice.email_workbench.dispatch_settings') }}</h3>
              <div class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <UFormField :label="t('admin.backoffice.email_workbench.batch_limit')" :help="t('admin.backoffice.email_workbench.batch_limit_help')" :error="validThrottle ? undefined : t('admin.backoffice.email_workbench.invalid_batch_limit')">
                  <UInput v-model.number="draft.throttle_per_minute" class="w-full" type="number" dir="ltr" min="1" max="10000" step="1" :disabled="!isEditable" data-testid="broadcast-throttle" />
                </UFormField>
                <div v-if="isEditable" class="space-y-3">
                  <UFormField :label="t('admin.backoffice.email_broadcasts.field_scheduled_at')" :help="t('admin.backoffice.email_workbench.schedule_timezone', { timezone })">
                    <UInput v-model="scheduleInput" class="w-full" type="datetime-local" :min="minimumSchedule" dir="ltr" data-testid="broadcast-scheduled-at" />
                  </UFormField>
                  <UButton color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-calendar-days" :disabled="!readyToReview || !scheduledAt" data-testid="broadcast-schedule" @click="onAction('schedule')">{{ t('admin.backoffice.email_workbench.review_schedule') }}</UButton>
                </div>
              </div>
              <p class="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.schedule_membership_help') }}</p>
            </section>
          </fieldset>
        </div>
      </component>
    </template>

    <BackofficeEmailsBroadcastReview v-if="uuid" v-model:open="reviewOpen" :uuid="uuid" :action="reviewAction" :scheduled-at="reviewScheduledAt" :ready="readyToReview" :filters="options?.filters || []" @confirmed="onReviewed" />
    <UModal v-model:open="confirmingStop" :title="t('admin.backoffice.email_workbench.stop_title')" :description="t('admin.backoffice.email_workbench.stop_help')" :dismissible="transitioning !== 'stop'" :ui="{ content: 'email-send-review' }">
      <template #body>
        <p class="break-words text-base font-semibold">{{ broadcast?.name }}</p>
        <p class="mt-2 text-sm">{{ t('admin.backoffice.email_workbench.stop_remaining', { count: number(broadcast?.remaining) }) }}</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="outline" class="min-h-11" :disabled="transitioning === 'stop'" @click="confirmingStop = false">{{ t('admin.backoffice.email_workbench.cancel') }}</UButton>
          <UButton color="error" class="min-h-11" :loading="transitioning === 'stop'" :disabled="Boolean(loadError) || !availableActions.includes('stop')" data-testid="broadcast-confirm-stop" @click="transition('stop')">{{ t('admin.backoffice.email_workbench.stop_confirm') }}</UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import cloneDeep from '~/lib/cloneDeep'
import { useEmailEditorDraft } from '~/composables/useEmailEditorDraft.js'
import { useEmailAudiencePreview } from '~/composables/useEmailAudiencePreview.js'
import { useBackofficeEmailBroadcast, useBackofficeEmailBroadcastOptions, useBackofficeEmailBroadcastMutations } from '~/composables/query/useBackoffice.js'
import { emailLocalDateTime, emailScheduleInstant, emailTestFailureOutcome, readEmailTestResult } from '~/lib/backoffice/email-campaign.js'
import { fieldDir } from '~/lib/bidi.js'
import { emailBroadcastActions, emailBroadcastEtaMinutes, emailBroadcastReasonLabel, emailBroadcastStatusColor, emailCount } from '~/lib/backoffice/emails.js'

definePageMeta({ middleware: 'admin', layout: 'dashboard' })

const { t, te, locale } = useI18n()
const { backIcon } = useAppDirection()
const route = useRoute()
const router = useRouter()
const alert = useAlert()
const isNew = computed(() => route.params.uuid === 'new')
const uuid = computed(() => isNew.value ? null : String(route.params.uuid))
const { data: options, error: optionsError, isFetching: optionsFetching, refetch: refetchOptions } = useBackofficeEmailBroadcastOptions()
const { data: record, isLoading, isFetching: recordFetching, error: loadError, refetch: refetchRecord } = useBackofficeEmailBroadcast(uuid, { refetchInterval: 15000 })
const resource = computed(() => record.value?.data ?? record.value ?? null)
const broadcast = computed(() => resource.value?.uuid === uuid.value ? resource.value : null)
const engagement = computed(() => broadcast.value ? record.value?.engagement || null : null)
const isEditable = computed(() => isNew.value || Boolean(broadcast.value?.is_editable))
const mutations = useBackofficeEmailBroadcastMutations()
const BLANK = { name: '', description: '', template_key: null, segment_uuid: '', throttle_per_minute: 60, filter: { all: [] } }
const { draft, isDirty, signature, commit, markClean } = useEmailEditorDraft(broadcast, BLANK, {
  map: value => ({
    name: value.name, description: value.description || '', template_key: value.template_key,
    segment_uuid: value.audience_locked_at ? '' : value.segment?.uuid || '',
    throttle_per_minute: value.throttle_per_minute,
    filter: (value.audience_locked_at ? value.effective_audience_filter : value.audience_filter) || { all: [] },
  }),
  confirmLeave: () => window.confirm(t('forms.unsaved_changes_confirm')),
})
const saving = ref(false)
const testing = ref(false)
const transitioning = ref(null)
const testEmail = ref('')
const testResult = ref(null)
const testRepeatAcknowledged = ref(false)
let testGeneration = 0
const scheduledAt = ref('')
const scheduleTouched = ref(false)
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
const minimumSchedule = emailLocalDateTime(Date.now() + 60000)
const scheduleInput = computed({ get: () => scheduledAt.value, set: value => { scheduledAt.value = value; scheduleTouched.value = true } })
const presetChoice = ref('__custom__')
const previousAudience = ref(null)
const initialAudienceProblem = ref(false)
let initialAudienceResolved = false
const reviewOpen = ref(false)
const reviewAction = ref('send')
const reviewScheduledAt = ref(null)
const confirmingStop = ref(false)

const validThrottle = computed(() => Number.isInteger(draft.throttle_per_minute) && draft.throttle_per_minute >= 1 && draft.throttle_per_minute <= 10000)
const canSave = computed(() => isEditable.value && !loadError.value && !isLoading.value && !optionsError.value && Boolean(options.value)
  && Boolean(draft.name.trim() && draft.template_key) && validThrottle.value && !initialAudienceProblem.value
  && !saving.value && !transitioning.value && (isNew.value || isDirty.value))
const readyToReview = computed(() => !isNew.value && Boolean(broadcast.value) && !isDirty.value && !loadError.value && !isLoading.value
  && !saving.value && !transitioning.value && !initialAudienceProblem.value)
const testNeedsDecision = computed(() => ['uncertain', 'unknown'].includes(testResult.value?.outcome))
const canSendTest = computed(() => readyToReview.value && !testing.value && Boolean(testEmail.value.trim()) && (!testNeedsDecision.value || testRepeatAcknowledged.value))
const testResultDescription = computed(() => {
  const key = { accepted: 'accepted_not_delivered', refused: 'test_refused', uncertain: 'test_uncertain', unknown: 'test_unknown' }[testResult.value?.outcome]
  return key ? t(`admin.backoffice.email_workbench.${key}`) : ''
})
const { preview, previewError, previewing, runPreview } = useEmailAudiencePreview(
  computed(() => ({
    ...(draft.template_key ? { template_key: draft.template_key } : {}),
    ...(draft.segment_uuid ? { segment_uuid: draft.segment_uuid } : { filter: draft.filter }),
  })),
  mutations.preview,
  () => t('admin.backoffice.email_broadcasts.preview_failed'),
)
const presetItems = computed(() => [
  { value: '__custom__', label: t('admin.backoffice.email_workbench.custom_conditions') },
  ...(options.value?.presets || []).map(preset => ({ value: preset.key, label: t(`admin.backoffice.email_workbench.cohorts.${preset.key}.label`, preset.label) })),
])
const segmentItems = computed(() => [
  { value: '__none__', label: t('admin.backoffice.email_broadcasts.segment_none') },
  ...(options.value?.segments || []).map(segment => ({ value: segment.uuid, label: segment.name })),
])
const selectedSegment = computed({
  get: () => draft.segment_uuid || '__none__',
  set: value => {
    draft.segment_uuid = value === '__none__' ? '' : value
    presetChoice.value = '__custom__'
    initialAudienceProblem.value = false
  },
})
const templateItems = computed(() => (options.value?.templates || []).map(template => ({ value: template.key, label: `${template.name} (${template.key})` })))
const selectedTemplate = computed(() => options.value?.templates?.find(template => template.key === draft.template_key))
const availableActions = computed(() => broadcast.value ? emailBroadcastActions(broadcast.value.status).filter(action => action !== 'schedule') : [])
const etaMinutes = computed(() => emailBroadcastEtaMinutes(broadcast.value))
const number = value => value === null || value === undefined ? '—' : emailCount(value, locale.value)
const reasonLabel = reason => emailBroadcastReasonLabel(reason, t, te)
const counters = computed(() => [
  { key: 'total', label: t('admin.backoffice.email_broadcasts.counter_total'), value: broadcast.value?.total_recipients },
  { key: 'sent', label: t('admin.backoffice.email_workbench.accepted'), value: broadcast.value?.sent_count },
  { key: 'skipped', label: t('admin.backoffice.email_broadcasts.counter_skipped'), value: broadcast.value?.skipped_count },
  { key: 'failed', label: t('admin.backoffice.email_broadcasts.counter_failed'), value: broadcast.value?.failed_count, tone: broadcast.value?.failed_count > 0 ? 'text-red-700 dark:text-red-300' : '' },
  { key: 'uncertain', label: t('admin.backoffice.email_broadcasts.recipient_status.uncertain'), value: broadcast.value?.uncertain_count, tone: broadcast.value?.uncertain_count > 0 ? 'text-amber-800 dark:text-amber-300' : '' },
  { key: 'remaining', label: t('admin.backoffice.email_workbench.pending_or_processing'), value: broadcast.value?.remaining },
])
const engagementMetrics = computed(() => [
  { key: 'delivered', label: t('admin.backoffice.email_workbench.confirmed_deliveries'), value: engagement.value?.delivered },
  { key: 'open', label: t('admin.backoffice.email_workbench.observed_opens'), value: engagement.value?.opened },
  { key: 'click', label: t('admin.backoffice.email_workbench.observed_clicks'), value: engagement.value?.clicked },
  { key: 'bounce', label: t('admin.backoffice.emails.status_bounced'), value: engagement.value?.bounced },
])

watch(options, value => {
  if (!value || !isNew.value) return
  if (!isDirty.value) { draft.throttle_per_minute = value.default_throttle ?? 60; markClean() }
  if (initialAudienceResolved) return
  initialAudienceResolved = true
  if (draft.segment_uuid || draft.filter?.all?.length) return
  const requestedPreset = route.query.audience
  const requestedSegment = route.query.segment
  if (requestedPreset && requestedSegment) { initialAudienceProblem.value = true; return }
  if (requestedPreset) {
    const preset = value.presets?.find(item => item.key === requestedPreset)
    if (preset) { draft.filter = cloneDeep(preset.filter); presetChoice.value = preset.key }
    else initialAudienceProblem.value = true
  } else if (requestedSegment) {
    if (value.segments?.some(segment => segment.uuid === requestedSegment)) draft.segment_uuid = requestedSegment
    else initialAudienceProblem.value = true
  }
}, { immediate: true })
watch(() => JSON.stringify(draft.filter), value => {
  const preset = options.value?.presets?.find(item => item.key === presetChoice.value)
  if (preset && JSON.stringify(preset.filter) !== value) presetChoice.value = '__custom__'
})
watch(broadcast, value => {
  if (!scheduleTouched.value && value?.scheduled_at) scheduledAt.value = emailLocalDateTime(value.scheduled_at)
}, { immediate: true })
watch(uuid, () => {
  reviewOpen.value = false
  confirmingStop.value = false
  previousAudience.value = null
  initialAudienceResolved = false
  scheduleTouched.value = false
  scheduledAt.value = ''
  testGeneration++
  testEmail.value = ''
  testResult.value = null
  testRepeatAcknowledged.value = false
  testing.value = false
})
onBeforeUnmount(() => { testGeneration++ })
let handledIntent = ''
watch([readyToReview, () => route.query.action, uuid], ([ready, action, id]) => {
  const key = `${id}:${action}`
  if (!ready || !['send', 'resume', 'stop'].includes(action) || handledIntent === key) return
  handledIntent = key
  if (availableActions.value.includes(action)) onAction(action)
}, { immediate: true })

function applyPreset(key) {
  if (key === '__custom__') { draft.segment_uuid = ''; initialAudienceProblem.value = false; return }
  const preset = options.value?.presets?.find(item => item.key === key)
  if (!preset) { alert.error(t('admin.backoffice.email_workbench.audience_link_unavailable')); return }
  previousAudience.value = cloneDeep({ filter: draft.filter, segment_uuid: draft.segment_uuid })
  draft.filter = cloneDeep(preset.filter)
  draft.segment_uuid = ''
  presetChoice.value = key
  initialAudienceProblem.value = false
}
function undoAudience() {
  if (!previousAudience.value) return
  Object.assign(draft, cloneDeep(previousAudience.value))
  presetChoice.value = '__custom__'
  previousAudience.value = null
}
function save() {
  if (!canSave.value) { alert.error(t('admin.backoffice.email_workbench.save_requirements')); return }
  const submitted = signature()
  const payload = cloneDeep({
    name: draft.name.trim(), description: draft.description || null, template_key: draft.template_key,
    segment_uuid: draft.segment_uuid || null, audience_filter: draft.segment_uuid ? null : { all: draft.filter?.all || [] },
    throttle_per_minute: draft.throttle_per_minute,
  })
  saving.value = true
  const request = isNew.value ? mutations.create.mutateAsync(payload) : mutations.update.mutateAsync({ uuid: uuid.value, payload })
  return request.then(saved => {
    commit(saved, submitted)
    alert.success(t('admin.backoffice.email_broadcasts.saved'))
    if (isNew.value && saved?.uuid) return router.replace(`/admin/emails/broadcasts/${saved.uuid}`)
  }).catch(error => alert.error(error?.data?.message || t('admin.backoffice.email_broadcasts.save_failed')))
    .finally(() => { saving.value = false })
}
function sendTest() {
  if (!canSendTest.value) return
  const requested = ++testGeneration
  const email = testEmail.value.trim()
  const attempted_at = new Date().toISOString()
  testing.value = true
  testResult.value = null
  testRepeatAcknowledged.value = false
  return mutations.sendTest.mutateAsync({ uuid: uuid.value, email })
    .then(readEmailTestResult)
    .then(result => {
      if (requested !== testGeneration) return
      testResult.value = { ...result, email, attempted_at }
      if (result.outcome === 'accepted') alert.success(t('admin.backoffice.email_workbench.test_result_title.accepted'))
      else alert.warning(t(`admin.backoffice.email_workbench.test_result_title.${result.outcome}`))
    })
    .catch(error => {
      if (requested !== testGeneration) return
      const outcome = emailTestFailureOutcome(error)
      testResult.value = {
        outcome, email, attempted_at, message_uuid: null,
        error: outcome === 'refused' ? error?.data?.message || t('admin.backoffice.email_workbench.test_refused') : null,
      }
      alert.error(t(`admin.backoffice.email_workbench.test_result_title.${outcome}`))
    })
    .finally(() => { if (requested === testGeneration) testing.value = false })
}
function onAction(action) {
  if (['send', 'schedule', 'resume'].includes(action)) {
    if (!readyToReview.value) { alert.error(t('admin.backoffice.email_editor.save_before_sending')); return }
    const instant = action === 'schedule' ? emailScheduleInstant(scheduledAt.value) : null
    if (action === 'schedule' && !instant) { alert.error(t('admin.backoffice.email_editor.invalid_schedule')); return }
    reviewAction.value = action
    reviewScheduledAt.value = instant
    reviewOpen.value = true
  } else if (action === 'stop') confirmingStop.value = true
  else return transition(action)
}
function transition(action) {
  if (transitioning.value || loadError.value || !availableActions.value.includes(action)) return
  transitioning.value = action
  return mutations.transition.mutateAsync({ uuid: uuid.value, action })
    .then(() => { confirmingStop.value = false; alert.success(t(`admin.backoffice.email_broadcasts.transitioned.${action}`)) })
    .catch(error => alert.error(error?.data?.message || t('admin.backoffice.email_broadcasts.transition_failed')))
    .finally(() => { transitioning.value = null })
}
function onReviewed({ action }) {
  alert.success(t(`admin.backoffice.email_broadcasts.transitioned.${action}`))
}
function actionIcon(action) {
  return { send: 'i-heroicons-paper-airplane', pause: 'i-heroicons-pause-circle', resume: 'i-heroicons-play-circle', stop: 'i-heroicons-stop-circle', unschedule: 'i-heroicons-calendar-days' }[action]
}
useChildBreadcrumbs(() => [
  { label: t('admin.backoffice.email_broadcasts.title'), to: '/admin/emails/broadcasts' },
  { label: isNew.value ? t('admin.backoffice.email_broadcasts.add') : broadcast.value?.name || '' },
])
useHead({ title: () => broadcast.value?.name || t('admin.backoffice.email_broadcasts.add') })
</script>
