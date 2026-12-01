<template>
  <section
    class="min-w-0 max-w-full space-y-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950"
    aria-labelledby="analytics-creator-return-title"
    data-testid="creator-return"
  >
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="max-w-3xl space-y-1">
        <h3
          id="analytics-creator-return-title"
          class="font-semibold text-neutral-950 dark:text-neutral-50"
        >
          {{ t('admin.backoffice.creator_return.title') }}
        </h3>
        <p class="text-sm leading-6 text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.creator_return.description') }}
        </p>
      </div>
      <UButton
        type="button"
        color="neutral"
        variant="outline"
        :disabled="isBusy"
        :aria-expanded="isOpen"
        :aria-controls="`${id}-panel`"
        data-testid="return-toggle"
        @click="toggleOpen"
      >
        {{ t(`admin.backoffice.creator_return.${isOpen ? 'close' : 'open'}`) }}
      </UButton>
    </header>
    <div
      v-if="isOpen"
      :id="`${id}-panel`"
      class="min-w-0 space-y-4"
    >
      <p
        :id="`${id}-timezone`"
        class="text-xs leading-6 text-neutral-500"
      >
        {{ t('admin.backoffice.creator_return.timezone_note', { timezone: RETURN_TIME_ZONE }) }}
      </p>
      <VForm
        size="sm"
        form-class="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        :aria-describedby="`${id}-timezone`"
        novalidate
        data-testid="return-form"
        @submit.prevent="apply"
      >
        <BackofficeReportDateFields
          :draft="draft"
          :id-prefix="id"
          test-prefix="return"
          label-prefix="admin.backoffice.creator_return."
          with-history
          @change="Object.assign(draft, $event)"
        />
        <div class="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-4">
          <UButton
            type="submit"
            color="neutral"
            :loading="isBusy"
            :disabled="isBusy"
            data-testid="return-apply"
          >
            {{ t('admin.backoffice.creator_return.apply') }}
          </UButton>
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-path"
            :disabled="!appliedBounds || hasPendingEdits || isBusy"
            data-testid="return-refresh"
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
            data-testid="return-export"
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
            data-testid="return-restore"
            @click="Object.assign(draft, appliedDraft)"
          >
            {{ t('admin.backoffice.creator_activation.restore') }}
          </UButton>
        </div>
      </VForm>
      <p class="text-xs leading-6 text-neutral-500">
        {{ t('admin.backoffice.creator_return.apply_note') }}
      </p>
      <UAlert
        v-if="validationError"
        color="error"
        variant="subtle"
        :title="t('admin.backoffice.creator_activation.invalid_selection')"
        :description="t(`admin.backoffice.creator_return.validation_${validationError}`)"
        role="alert"
        data-testid="return-validation"
      />
      <p
        v-if="hasPendingEdits"
        class="border-s-2 border-neutral-300 ps-3 text-xs leading-6 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
        role="status"
        data-testid="return-pending-edits"
      >
        {{ t('admin.backoffice.creator_return.pending_edits') }}
      </p>
      <dl
        v-if="appliedBounds"
        class="grid min-w-0 gap-3 border-y border-neutral-200 py-3 text-xs sm:grid-cols-2 xl:grid-cols-4 dark:border-neutral-800"
        data-testid="return-snapshot-bounds"
      >
        <div
          v-for="field in boundFields"
          :key="field"
          class="min-w-0 space-y-1"
        >
          <dt class="text-neutral-500">
            {{ t(`admin.backoffice.creator_return.applied_${field}`) }}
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
        data-testid="return-loading"
      >
        <p class="text-sm text-neutral-500">
          {{ t('admin.backoffice.creator_return.loading') }}
        </p>
        <USkeleton class="h-36 w-full rounded-lg" />
      </div>
      <UAlert
        v-else-if="displayedError"
        color="error"
        variant="subtle"
        :title="t(`admin.backoffice.creator_return.error_${errorKind}_title`)"
        :description="t(`admin.backoffice.creator_return.error_${errorKind}`)"
        role="alert"
        data-testid="return-error"
      />
      <BackofficeCreatorReturnResults
        v-else-if="report"
        :report="report"
        :locale="locale"
      />
      <p
        v-else
        class="border-t border-neutral-200 py-4 text-sm text-neutral-500 dark:border-neutral-800"
        data-testid="return-idle"
      >
        {{ t('admin.backoffice.creator_return.idle') }}
      </p>
      <UAlert
        v-if="exportError"
        color="error"
        variant="subtle"
        :title="t('admin.backoffice.creator_activation.export_error')"
        role="alert"
        data-testid="return-export-error"
      />
    </div>
  </section>
</template>

<script setup>
import { useBackofficeCreatorReturn } from '~/composables/query/useBackoffice.js'
import { RETURN_TIME_ZONE, creatorReturnDraftBounds, defaultCreatorReturnDraft, sameCreatorReturnBounds } from '~/lib/backoffice/creator-return-range.js'
import { creatorActivationError } from '~/lib/backoffice/creator-activation.js'
import { downloadCreatorReturn } from '~/lib/backoffice/creator-return.js'
import VForm from '~/components/forms/core/VForm.vue'
import BackofficeReportDateFields from './BackofficeReportDateFields.vue'
import BackofficeCreatorReturnResults from './BackofficeCreatorReturnResults.vue'

const { t, locale } = useI18n()
const id = useId()
const isOpen = ref(false)
let openedOnce = false
const boundFields = ['history_from', 'from', 'to', 'as_of']
const draft = reactive(defaultCreatorReturnDraft())
const appliedDraft = ref(null)
const appliedBounds = ref(null)
const validationError = ref('')
const requestError = ref(null)
const exportError = ref(false)
const requesting = ref(false)
const { data, error, isError, isFetching, refetch } = useBackofficeCreatorReturn(appliedBounds)
const isBusy = computed(() => requesting.value || isFetching.value)
const hasPendingEdits = computed(() => appliedDraft.value !== null
  && boundFields.some((field) => draft[field] !== appliedDraft.value[field]))
const displayedError = computed(() => requestError.value || (isError.value ? error.value : null))
const errorKind = computed(() => creatorActivationError(displayedError.value))
const report = computed(() => {
  if (!isOpen.value || isBusy.value || displayedError.value || !data.value) return null
  return sameCreatorReturnBounds(appliedBounds.value, {
    from: data.value.activation_from, to: data.value.activation_to_exclusive,
    as_of: data.value.observed_at, history_from: data.value.history_from,
  }) ? data.value : null
})
const canExport = computed(() => Boolean(report.value && !hasPendingEdits.value && !validationError.value))

watch(draft, () => {
  validationError.value = ''
  exportError.value = false
})

function toggleOpen() {
  if (isBusy.value) return
  if (!openedOnce) {
    Object.assign(draft, defaultCreatorReturnDraft())
    openedOnce = true
  }
  isOpen.value = !isOpen.value
}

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
  if (!isOpen.value || isBusy.value) return
  const result = creatorReturnDraftBounds(draft)
  validationError.value = result.error
  if (!result.bounds) return
  return requestSnapshot(result.bounds, draft)
}

function refresh() {
  if (!isOpen.value || isBusy.value || hasPendingEdits.value || !appliedBounds.value) return
  return requestSnapshot(appliedBounds.value, appliedDraft.value)
}

function exportReport() {
  if (!canExport.value) return
  exportError.value = false
  const snapshot = report.value
  const bounds = { ...appliedBounds.value }
  return Promise.resolve()
    .then(() => downloadCreatorReturn(snapshot, bounds))
    .catch(() => { exportError.value = true })
}
</script>
