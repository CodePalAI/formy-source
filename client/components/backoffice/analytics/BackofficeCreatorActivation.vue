<template>
  <section
    class="min-w-0 max-w-full space-y-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950"
    aria-labelledby="analytics-creator-activation-title"
    data-testid="creator-activation"
  >
    <header class="space-y-1">
      <h3
        id="analytics-creator-activation-title"
        class="font-semibold text-neutral-950 dark:text-neutral-50"
      >
        {{ t('admin.backoffice.creator_activation.title') }}
      </h3>
      <p class="text-sm leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.creator_activation.description') }}
      </p>
      <p
        :id="`${id}-timezone`"
        class="text-xs leading-6 text-neutral-500"
      >
        {{ t('admin.backoffice.creator_activation.timezone_note', { timezone: ACTIVATION_TIME_ZONE }) }}
      </p>
    </header>

    <VForm
      size="sm"
      form-class="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3"
      :aria-describedby="`${id}-timezone`"
      novalidate
      data-testid="activation-form"
      @submit.prevent="apply"
    >
      <BackofficeReportDateFields
        :draft="draft"
        :id-prefix="id"
        test-prefix="activation"
        label-prefix="admin.backoffice.creator_activation."
        @change="Object.assign(draft, $event)"
      />
      <div class="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-3">
        <UButton
          type="submit"
          color="neutral"
          :loading="isBusy"
          :disabled="isBusy"
          data-testid="activation-apply"
        >
          {{ t('admin.backoffice.creator_activation.apply') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path"
          :disabled="!appliedBounds || hasPendingEdits || isBusy"
          data-testid="activation-refresh"
          @click="refresh"
        >
          {{ t('admin.backoffice.creator_activation.refresh') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-down-tray"
          :disabled="!canExport"
          data-testid="activation-export"
          @click="exportReport"
        >
          {{ t('admin.backoffice.creator_activation.export') }}
        </UButton>
        <UButton
          v-if="hasPendingEdits && appliedDraft"
          type="button"
          color="neutral"
          variant="link"
          :disabled="isBusy"
          data-testid="activation-restore"
          @click="Object.assign(draft, appliedDraft)"
        >
          {{ t('admin.backoffice.creator_activation.restore') }}
        </UButton>
      </div>
    </VForm>
    <p class="text-xs leading-6 text-neutral-500">
      {{ t('admin.backoffice.creator_activation.apply_note') }}
    </p>
    <UAlert
      v-if="validationError"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.creator_activation.invalid_selection')"
      :description="t(`admin.backoffice.creator_activation.validation_${validationError}`)"
      role="alert"
      data-testid="activation-validation"
    />
    <p
      v-if="hasPendingEdits"
      class="border-s-2 border-neutral-300 ps-3 text-xs leading-6 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
      role="status"
      data-testid="activation-pending-edits"
    >
      {{ t('admin.backoffice.creator_activation.pending_edits') }}
    </p>

    <dl
      v-if="appliedBounds"
      class="grid min-w-0 gap-3 border-y border-neutral-200 py-3 text-xs sm:grid-cols-3 dark:border-neutral-800"
      data-testid="activation-snapshot-bounds"
    >
      <div
        v-for="field in ['from', 'to', 'as_of']"
        :key="field"
        class="min-w-0 space-y-1"
      >
        <dt class="text-neutral-500">
          {{ t(`admin.backoffice.creator_activation.applied_${field}`) }}
        </dt>
        <dd class="break-all font-medium">
          <bdi dir="ltr">{{ appliedBounds[field] }}</bdi>
        </dd>
      </div>
    </dl>
    <div
      v-if="isBusy"
      class="space-y-3"
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="activation-loading"
    >
      <p class="text-sm text-neutral-500">
        {{ t('admin.backoffice.creator_activation.loading') }}
      </p>
      <USkeleton class="h-36 w-full rounded-lg" />
    </div>
    <UAlert
      v-else-if="displayedError"
      color="error"
      variant="subtle"
      :title="t(`admin.backoffice.creator_activation.error_${errorKind}_title`)"
      :description="t(`admin.backoffice.creator_activation.error_${errorKind}`)"
      role="alert"
      data-testid="activation-error"
    />
    <BackofficeCreatorActivationResults
      v-else-if="report"
      :report="report"
      :locale="locale"
    />
    <p
      v-else
      class="border-t border-neutral-200 py-4 text-sm text-neutral-500 dark:border-neutral-800"
      data-testid="activation-idle"
    >
      {{ t('admin.backoffice.creator_activation.idle') }}
    </p>
    <UAlert
      v-if="exportError"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.creator_activation.export_error')"
      role="alert"
      data-testid="activation-export-error"
    />
  </section>
</template>

<script setup>
import { useBackofficeCreatorActivation } from '~/composables/query/useBackoffice.js'
import { ACTIVATION_TIME_ZONE, activationDraftBounds, defaultActivationDraft, sameActivationBounds } from '~/lib/backoffice/activation-range.js'
import { creatorActivationError, downloadCreatorActivation } from '~/lib/backoffice/creator-activation.js'
import VForm from '~/components/forms/core/VForm.vue'
import BackofficeReportDateFields from './BackofficeReportDateFields.vue'
import BackofficeCreatorActivationResults from './BackofficeCreatorActivationResults.vue'

const { t, locale } = useI18n()
const id = useId()
const draft = reactive(defaultActivationDraft())
const appliedDraft = ref(null)
const appliedBounds = ref(null)
const validationError = ref('')
const requestError = ref(null)
const exportError = ref(false)
const requesting = ref(false)
const { data, error, isError, isFetching, refetch } = useBackofficeCreatorActivation(appliedBounds)
const isBusy = computed(() => requesting.value || isFetching.value)
const hasPendingEdits = computed(() => appliedDraft.value !== null
  && ['from', 'to', 'as_of'].some((field) => draft[field] !== appliedDraft.value[field]))
const displayedError = computed(() => requestError.value || (isError.value ? error.value : null))
const errorKind = computed(() => creatorActivationError(displayedError.value))
const report = computed(() => {
  if (isBusy.value || displayedError.value || !data.value) return null
  return sameActivationBounds(appliedBounds.value, {
    from: data.value.signup_from, to: data.value.signup_to_exclusive, as_of: data.value.observed_at,
  }) ? data.value : null
})
const canExport = computed(() => Boolean(report.value && !hasPendingEdits.value && !validationError.value))

watch(draft, () => {
  validationError.value = ''
  exportError.value = false
})

function requestSnapshot(bounds, selection) {
  requesting.value = true
  requestError.value = null
  exportError.value = false
  validationError.value = ''
  appliedDraft.value = { ...selection }
  appliedBounds.value = { ...bounds }
  return refetch({ throwOnError: true })
    .catch((failure) => { requestError.value = failure })
    .finally(() => { requesting.value = false })
}

function apply() {
  if (isBusy.value) return
  const result = activationDraftBounds(draft)
  validationError.value = result.error
  if (!result.bounds) return
  return requestSnapshot(result.bounds, draft)
}

function refresh() {
  if (isBusy.value || hasPendingEdits.value || !appliedBounds.value) return
  return requestSnapshot(appliedBounds.value, appliedDraft.value)
}

function exportReport() {
  if (!canExport.value) return
  exportError.value = false
  const snapshot = report.value
  const bounds = { ...appliedBounds.value }
  return Promise.resolve()
    .then(() => downloadCreatorActivation(snapshot, bounds))
    .catch(() => { exportError.value = true })
}
</script>
