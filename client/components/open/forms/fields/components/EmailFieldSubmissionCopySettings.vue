<template>
  <section class="edge-clip relative mx-3 mb-4 overflow-hidden rounded-xl border border-ink-200 bg-white">
    <div class="px-3 py-3">
      <div class="flex items-start gap-2.5">
        <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <Icon
            name="i-heroicons-envelope-20-solid"
            class="h-4 w-4"
          />
        </span>
        <div class="min-w-0">
          <h3 class="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink-800">
            {{ t('editor.field_panel.submission_copy.title') }}
            <ProTag
              feature="email_advanced_recipients"
              scenario="email_recipients"
              :allowed="!isLocked"
              :workspace="planWorkspace"
              :upgrade-modal-title="t('editor.field_panel.submission_copy.upgrade_title')"
            />
          </h3>
          <p class="mt-0.5 text-xs leading-5 text-ink-500">
            {{ t('editor.field_panel.submission_copy.description') }}
          </p>
        </div>
      </div>
    </div>

    <div class="border-t border-ink-100 px-3 py-3">
      <div
        v-if="isLoading"
        class="space-y-2"
        data-testid="submission-copy-loading"
      >
        <USkeleton class="h-4 w-4/5" />
        <USkeleton class="h-8 w-full" />
      </div>

      <div
        v-else-if="isQueryError"
        class="space-y-3"
        data-testid="submission-copy-query-error"
      >
        <p class="text-xs leading-5 text-red-700">
          {{ t('editor.field_panel.submission_copy.load_error') }}
        </p>
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path-20-solid"
          :label="t('editor.save.retry')"
          @click="refetchStatus"
        />
      </div>

      <div
        v-else
        class="space-y-3"
      >
        <div
          v-if="isLocked && !presentation.linked"
          class="space-y-2.5 rounded-lg bg-amber-50 px-3 py-2.5"
          data-testid="submission-copy-locked"
        >
          <div class="flex items-start gap-2 text-amber-900">
            <Icon
              name="i-heroicons-lock-closed-20-solid"
              class="mt-0.5 h-4 w-4 shrink-0"
            />
            <p class="text-xs leading-5">
              {{ isPausedByPlan
                ? t('editor.field_panel.submission_copy.paused_by_plan')
                : t('editor.field_panel.submission_copy.locked') }}
            </p>
          </div>
        </div>

        <div
          v-else-if="presentation.linked"
          class="space-y-2"
          :data-testid="`submission-copy-${presentation.panel}`"
        >
          <div
            class="flex items-start gap-2 rounded-lg px-3 py-2.5"
            :class="statusTone.wrapper"
          >
            <Icon
              :name="statusTone.icon"
              class="mt-0.5 h-4 w-4 shrink-0"
            />
            <p class="text-xs leading-5">
              {{ t(`editor.field_panel.submission_copy.${presentation.panel}`) }}
            </p>
          </div>

          <div
            v-if="recipientLines.length"
            class="rounded-lg bg-ink-50 px-3 py-2.5"
            data-testid="submission-copy-recipients"
          >
            <p class="text-xs font-medium text-ink-700">
              {{ t('editor.field_panel.submission_copy.recipients_title') }}
            </p>
            <ul class="mt-1 space-y-0.5">
              <li
                v-for="line in recipientLines"
                :key="line"
                class="truncate text-xs leading-5 text-ink-600"
                :title="line"
              >
                {{ line }}
              </li>
            </ul>
          </div>

          <p
            v-if="presentation.managed"
            class="px-1 text-xs leading-5 text-ink-500"
          >
            {{ t('editor.field_panel.submission_copy.managed_separate') }}
          </p>
        </div>

        <div
          v-if="!presentation.linked && presentation.otherIntegrations.length"
          class="space-y-2 rounded-lg bg-ink-50 px-3 py-2.5"
          data-testid="submission-copy-attach"
        >
          <p class="text-xs font-medium text-ink-700">
            {{ t('editor.field_panel.submission_copy.attach_title') }}
          </p>
          <p class="text-xs leading-5 text-ink-500">
            {{ t('editor.field_panel.submission_copy.attach_description') }}
          </p>
          <div class="space-y-1.5">
            <button
              v-for="candidate in presentation.otherIntegrations"
              :key="candidate.id"
              type="button"
              class="flex w-full items-center gap-2 rounded-lg border border-ink-200 bg-white px-2.5 py-2 text-start hover:border-brand-300 disabled:opacity-60"
              :disabled="isBusy"
              @click="attachToIntegration(candidate)"
            >
              <Icon
                name="i-heroicons-envelope-20-solid"
                class="h-4 w-4 shrink-0 text-ink-400"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-xs font-medium text-ink-700">
                  {{ candidate.subject || t('editor.field_panel.submission_copy.title') }}
                </span>
                <span class="block truncate text-[11px] leading-4 text-ink-500">
                  {{ describeCandidate(candidate) }}
                </span>
              </span>
              <UBadge
                v-if="!candidate.active"
                size="xs"
                color="neutral"
                variant="subtle"
                :label="t('editor.field_panel.submission_copy.notification_paused_badge')"
              />
            </button>
          </div>
        </div>

        <p
          v-if="errorMessage"
          class="text-xs leading-5 text-red-700"
          role="alert"
          data-testid="submission-copy-error"
        >
          {{ errorMessage }}
        </p>
        <UButton
          v-if="revisionFailure"
          size="sm"
          color="neutral"
          variant="outline"
          :label="t('editor.save_errors.review_latest')"
          @click="reviewLatest"
        />

        <div
          v-if="!field.required"
          class="flex items-start justify-between gap-3 rounded-lg bg-ink-50 px-3 py-2.5"
          data-testid="submission-copy-optional-warning"
        >
          <p class="text-xs leading-5 text-ink-600">
            {{ t('editor.field_panel.submission_copy.optional_warning') }}
          </p>
          <UButton
            size="xs"
            color="neutral"
            variant="link"
            class="shrink-0 px-0"
            :label="t('editor.field_panel.submission_copy.make_required')"
            @click="field.required = true"
          />
        </div>

        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="!presentation.linked"
            size="sm"
            :loading="isBusy"
            :disabled="isBusy"
            class="whitespace-nowrap"
            icon="i-heroicons-paper-airplane-20-solid"
            :label="presentation.otherIntegrations.length
              ? t('editor.field_panel.submission_copy.attach_new')
              : t('editor.field_panel.submission_copy.enable')"
            @click="enableSubmissionCopy"
          />
          <UButton
            v-if="presentation.linked && !presentation.paused && status.pdf_ready === false"
            size="sm"
            :loading="isBusy"
            :disabled="isBusy"
            class="whitespace-nowrap"
            icon="i-heroicons-paper-airplane-20-solid"
            :label="t('editor.field_panel.submission_copy.complete')"
            @click="enableSubmissionCopy"
          />
          <UButton
            v-if="presentation.linked && presentation.paused"
            size="sm"
            :loading="isBusy"
            :disabled="isBusy"
            class="whitespace-nowrap"
            icon="i-heroicons-play-20-solid"
            :label="t('editor.field_panel.submission_copy.resume')"
            @click="resumeNotification"
          />
          <UButton
            v-if="status.integration_id"
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-heroicons-pencil-square-20-solid"
            :disabled="isBusy"
            :label="presentation.managed
              ? t('editor.field_panel.submission_copy.edit_template')
              : t('editor.field_panel.submission_copy.manage_notification')"
            @click="openIntegrationEditor"
          />
          <UButton
            v-if="presentation.showPauseAction"
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-pause-20-solid"
            :disabled="isBusy"
            :label="t('editor.field_panel.submission_copy.pause')"
            @click="confirmPause"
          />
          <UButton
            v-if="presentation.showUnlinkAction"
            size="sm"
            color="error"
            variant="ghost"
            :disabled="isBusy"
            :label="t('editor.field_panel.submission_copy.disable')"
            @click="confirmDisable"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import {
  resolveEmailFieldSubmissionCopyUi,
  saveThenConfigureSubmissionCopy,
} from '~/lib/forms/email-field-submission-copy'
import { getEmailRecipientSummary } from '~/lib/integrations/email-recipients'
import { useEmailFieldSubmissionCopy } from '~/composables/query/forms/useEmailFieldSubmissionCopy'
import { readableServerMessage } from '~/lib/server-message.js'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { snapshotFormDefinition, reconcileRelatedDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'

const props = defineProps({
  form: { type: Object, required: true },
  field: { type: Object, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const editorSilentSave = inject('formy:editor:silentSave', null)
const formId = computed(() => props.form?.id)
const fieldId = computed(() => props.field?.id)
const isSavingBeforeAction = ref(false)
const errorMessage = ref('')
const revisionFailure = ref(null)
const configuring = ref(false)
let targetGeneration = 0
watch(fieldId, () => {
  targetGeneration += 1
  errorMessage.value = ''
  revisionFailure.value = null
}, { flush: 'sync' })
watch(formId, (next, previous) => {
  // The first successful save may assign this same draft its permanent ID.
  if (previous != null || next == null) targetGeneration += 1
  errorMessage.value = ''
  revisionFailure.value = null
}, { flush: 'sync' })
onBeforeUnmount(() => { targetGeneration += 1 })
const captureTarget = () => ({
  generation: targetGeneration,
  formId: props.form.id,
  fieldId: props.field.id,
  revision: props.form.definition_revision,
})
const isCurrentTarget = (target) => target.generation === targetGeneration
  && target.fieldId === props.field.id && (target.formId == null || target.formId === props.form.id)

function showRevisionFailure(kind = 'conflict') {
  revisionFailure.value = kind
  errorMessage.value = t(`editor.save_errors.failure_${kind}`)
}

function isReviewedTarget(target) {
  if (!isCurrentTarget(target)) return false
  if (target.revision !== props.form.definition_revision) {
    showRevisionFailure()
    return false
  }
  return true
}
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))

const {
  isAllowed: canUseAdvancedRecipients,
  requestUpgrade: requestRecipientsUpgrade,
} = usePlanFeatureGate(
  'email_advanced_recipients',
  {
    workspace: planWorkspace,
    scenario: 'email_recipients',
    modalTitle: () => t('editor.field_panel.submission_copy.upgrade_title'),
  },
)

const { detail, update } = useEmailFieldSubmissionCopy()
const statusQuery = detail(formId, fieldId, {
  enabled: computed(() => props.field?.type === 'email'),
})
const updateMutation = update()

const status = computed(() => statusQuery.data.value?.submission_copy ?? {
  state: 'off',
  enabled: false,
  integration_id: null,
  field_persisted: false,
  can_enable: canUseAdvancedRecipients.value,
})
const presentation = computed(() => resolveEmailFieldSubmissionCopyUi({
  ...status.value,
  can_enable: canUseAdvancedRecipients.value && status.value.can_enable !== false,
}))
const isLoading = computed(() => statusQuery.isLoading.value && !statusQuery.data.value)
const isQueryError = computed(() => statusQuery.isError.value)
const isBusy = computed(() => (
  !!props.form?.busy
  || isSavingBeforeAction.value
  || configuring.value
  || updateMutation.isPending.value
))
const isLocked = computed(() => presentation.value.locked)
// A downgraded plan does not merely lock the feature: a managed copy that is
// still ACTIVE stops delivering, because its recipient is a field mention that
// no longer resolves. Saying "upgrade to unlock" there would be a lie.
const isPausedByPlan = computed(() => presentation.value.pausedByPlan)

const STATUS_TONES = {
  active: { wrapper: 'bg-green-50 text-green-800', icon: 'i-heroicons-check-circle-20-solid' },
  custom_active: { wrapper: 'bg-brand-50 text-brand-900', icon: 'i-heroicons-information-circle-20-solid' },
  paused: { wrapper: 'bg-amber-50 text-amber-900', icon: 'i-heroicons-pause-circle-20-solid' },
  custom_paused: { wrapper: 'bg-amber-50 text-amber-900', icon: 'i-heroicons-pause-circle-20-solid' },
  needs_pdf: { wrapper: 'bg-brand-50 text-brand-900', icon: 'i-heroicons-information-circle-20-solid' },
  custom_needs_pdf: { wrapper: 'bg-brand-50 text-brand-900', icon: 'i-heroicons-information-circle-20-solid' },
  locked: { wrapper: 'bg-amber-50 text-amber-900', icon: 'i-heroicons-lock-closed-20-solid' },
  paused_by_plan: { wrapper: 'bg-amber-50 text-amber-900', icon: 'i-heroicons-lock-closed-20-solid' },
}
const statusTone = computed(() => STATUS_TONES[presentation.value.panel] ?? STATUS_TONES.custom_active)

/**
 * The panel used to promise a copy goes to "the address in this field" long
 * after the owner had added three more recipients. List what is really there.
 */
const recipientLines = computed(() => {
  const { addresses, fieldNames } = presentation.value.recipients
  return [
    ...fieldNames.map(field => t('editor.field_panel.submission_copy.recipients_field', { field })),
    ...addresses,
  ]
})

function describeCandidate(candidate) {
  const { addresses, fieldNames } = getEmailRecipientSummary(candidate?.send_to ?? '')
  const shown = [...addresses, ...fieldNames].slice(0, 2)
  if (!shown.length) return t('editor.field_panel.submission_copy.no_recipients')

  const hidden = addresses.length + fieldNames.length - shown.length
  return hidden > 0
    ? `${shown.join(', ')} ${t('editor.field_panel.submission_copy.recipients_more', { count: hidden })}`
    : shown.join(', ')
}

function saveBeforeAction(target = captureTarget()) {
  if (typeof editorSilentSave !== 'function') {
    errorMessage.value = t('editor.field_panel.submission_copy.save_error')
    return Promise.resolve(null)
  }

  isSavingBeforeAction.value = true
  return Promise.resolve(editorSilentSave('silent'))
    .then((response) => {
      if (!isCurrentTarget(target)) return null
      if (!response || !props.form?.id) {
        errorMessage.value = t('editor.field_panel.submission_copy.save_error')
        return null
      }
      if (response.form?.id !== props.form.id || response.form.definition_revision !== props.form.definition_revision) {
        showRevisionFailure()
        return null
      }

      return response
    })
    .catch((error) => {
      if (!isCurrentTarget(target)) return null
      if (isFormRevisionFailure(error)) {
        showRevisionFailure()
      } else if (!isPlanLimitError(error)) {
        errorMessage.value = t('editor.field_panel.submission_copy.save_error')
      }
      throw error
    })
    .finally(() => {
      isSavingBeforeAction.value = false
    })
}

function configure(enabled, integrationId = null, intent = null, target = captureTarget()) {
  if (revisionFailure.value || !isReviewedTarget(target)) return Promise.resolve(null)
  if (enabled && isLocked.value) {
    requestRecipientsUpgrade()
    return Promise.resolve(null)
  }
  if (isBusy.value) return Promise.resolve(null)

  errorMessage.value = ''
  configuring.value = true
  let submitted
  return saveThenConfigureSubmissionCopy({
    save: () => saveBeforeAction(target),
    configure: (data) => {
      if (!isCurrentTarget(target)) return null
      if (enabled && isLocked.value) {
        requestRecipientsUpgrade()
        return null
      }
      submitted = snapshotFormDefinition(props.form, ['pdf_settings'])
      return updateMutation.mutateAsync({
        formId: submitted.id, fieldId: target.fieldId,
        data: { ...data, expected_revision: submitted.definition_revision },
      })
    },
    enabled,
    integrationId,
  })
    .then((response) => {
      if (!response || !isCurrentTarget(target)) return
      reconcileRelatedDefinition(props.form, submitted, response.form)
      alert.success(response.message)
    })
    .catch((error) => {
      if (!isCurrentTarget(target)) return
      if (isFormRevisionFailure(error) || error?.message === 'invalid_save_response') {
        showRevisionFailure(isFormRevisionFailure(error) ? 'conflict' : 'unconfirmed')
        return
      }
      if (isPlanLimitError(error)) {
        handlePlanLimitError(error)
        return
      }
      if (!errorMessage.value) {
        errorMessage.value = readableServerMessage(error, { locale: locale.value }) ?? t(fallbackErrorKey(enabled, intent))
      }
    })
    .finally(() => { configuring.value = false })
}

function fallbackErrorKey(enabled, intent) {
  if (intent === 'attach') return 'editor.field_panel.submission_copy.attach_error'

  return enabled
    ? 'editor.field_panel.submission_copy.action_error'
    : 'editor.field_panel.submission_copy.disable_error'
}

function enableSubmissionCopy() {
  if (isLocked.value) {
    requestRecipientsUpgrade()
    return
  }
  configure(true)
}

function reviewLatest() {
  const latest = useRouter().resolve({ name: 'forms-slug-edit', params: { slug: props.form.slug ?? props.form.id } })
  window.open(latest.href, '_blank', 'noopener,noreferrer')
}

function attachToIntegration(candidate) {
  if (isLocked.value) {
    requestRecipientsUpgrade()
    return
  }

  // Attaching resumes the notification, which also resumes delivery to every
  // other recipient already on it.
  if (candidate?.active === false) {
    const target = captureTarget()
    alert.confirm(
      t('editor.field_panel.submission_copy.resume_confirm_others'),
      () => configure(true, candidate.id, 'attach', target),
    )
    return
  }

  configure(true, candidate.id, 'attach')
}

function setPaused(paused, target = captureTarget()) {
  if (revisionFailure.value || !isReviewedTarget(target)) return Promise.resolve(null)
  if (!paused && isLocked.value) {
    requestRecipientsUpgrade()
    return Promise.resolve(null)
  }
  if (isBusy.value) return Promise.resolve(null)

  errorMessage.value = ''
  configuring.value = true
  const submitted = snapshotFormDefinition(props.form, ['pdf_settings'])
  return updateMutation.mutateAsync({
    formId: submitted.id, fieldId: target.fieldId,
    data: { paused, expected_revision: submitted.definition_revision },
  })
    .then((response) => {
      if (!isCurrentTarget(target)) return
      reconcileRelatedDefinition(props.form, submitted, response.form)
      alert.success(response.message)
    })
    .catch((error) => {
      if (!isCurrentTarget(target)) return
      if (isFormRevisionFailure(error) || error?.message === 'invalid_save_response') {
        showRevisionFailure(isFormRevisionFailure(error) ? 'conflict' : 'unconfirmed')
        return
      }
      if (isPlanLimitError(error)) {
        handlePlanLimitError(error)
        return
      }
      errorMessage.value = readableServerMessage(error, { locale: locale.value })
        ?? t('editor.field_panel.submission_copy.pause_error')
    })
    .finally(() => { configuring.value = false })
}

function confirmPause() {
  const target = captureTarget()
  alert.confirm(
    t('editor.field_panel.submission_copy.pause_confirm'),
    () => setPaused(true, target),
  )
}

function resumeNotification() {
  if (isLocked.value) {
    requestRecipientsUpgrade()
    return
  }
  // Resuming a notification the owner built by hand also resumes delivery to
  // everyone else on it.
  if (presentation.value.resumeAffectsOthers) {
    const target = captureTarget()
    alert.confirm(
      t('editor.field_panel.submission_copy.resume_confirm_others'),
      () => setPaused(false, target),
    )
    return
  }

  setPaused(false)
}

function confirmDisable() {
  const target = captureTarget()
  alert.confirm(
    t('editor.field_panel.submission_copy.disable_confirm'),
    () => configure(false, null, null, target),
  )
}

function openIntegrationEditor() {
  if (isBusy.value || revisionFailure.value) return
  const target = captureTarget()
  const integrationId = status.value.integration_id

  errorMessage.value = ''
  saveBeforeAction(target)
    .then((savedForm) => {
      if (!savedForm || !integrationId || !isCurrentTarget(target)) return
      return navigateTo({
        path: `/forms/${savedForm.form.slug}/show/integrations`,
        query: {
          integration: 'email',
          edit: integrationId,
        },
      })
    })
    .catch((error) => {
      if (!isCurrentTarget(target)) return
      if (isPlanLimitError(error)) {
        handlePlanLimitError(error)
      }
    })
}

function refetchStatus() {
  if (revisionFailure.value) return
  errorMessage.value = ''
  statusQuery.refetch()
}
</script>
