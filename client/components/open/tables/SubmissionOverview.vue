<template>
  <div data-testid="submissions-overview">
    <div class="overview-row border-b border-default bg-neutral-50 px-3 py-2 dark:bg-neutral-900">
      <UCheckbox
        :model-value="selectionState"
        :disabled="loading || data.length === 0"
        :aria-label="$t('forms.submissions.actions.select_all')"
        @update:model-value="togglePage"
      />
      <span class="truncate text-xs font-medium text-muted" :title="primaryColumn?.header">
        {{ primaryColumn?.header || $t('forms.submissions.overview.response') }}
      </span>
      <span
        v-for="column in secondaryColumns"
        :key="column.id"
        class="hidden truncate text-xs font-medium text-muted lg:block"
        :title="column.header"
      >
        {{ column.header }}
      </span>
      <span v-for="n in 2 - secondaryColumns.length" :key="`space-${n}`" class="hidden lg:block" />
      <span class="text-center text-xs font-medium text-muted">{{ $t('forms.submissions.actions.title') }}</span>
    </div>
    <ul class="divide-y divide-default">
      <li
        v-for="submission in data"
        :key="submission.id"
        class="overview-row px-3 py-3 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
        :class="{ 'bg-brand-50/60 dark:bg-brand-950/30': selection[submission.id] }"
        data-testid="submission-overview-row"
        :data-submission-id="submission.id"
      >
        <UCheckbox
          :model-value="Boolean(selection[submission.id])"
          :disabled="loading"
          :aria-label="$t('forms.submissions.actions.select_row')"
          @update:model-value="toggleSubmission(submission.id)"
        />
        <div class="min-w-0 space-y-1">
          <button
            type="button"
            data-testid="submission-summary-button"
            class="block w-full rounded text-start text-sm font-semibold text-highlighted hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
            :aria-label="`${$t('forms.submissions.overview.open_response', { id: submission.id })}: ${title(submission)}`"
            @click="$emit('open', submission)"
          >
            <!--
              Only the title is isolated, on an inline span as OpenDate.vue
              isolates a date. With `dir` on the clamped block, an email or an
              English name turned the whole block left-to-right, so in a Hebrew
              list it sat flush left while every other title sat flush right.
            -->
            <span class="line-clamp-2 break-words"><span dir="auto">{{ title(submission) }}</span></span>
          </button>
          <p class="text-xs text-muted"><span dir="auto">{{ submittedAt(submission) }}</span></p>
          <OpenSigningStatus v-if="submission.signing_status" :value="submission.signing_status" />
          <OpenSubmissionStatus
            v-else-if="statusColumn"
            :property="statusColumn"
            :value="submission.status"
          />
        </div>
        <div
          v-for="column in secondaryColumns"
          :key="column.id"
          class="hidden min-w-0 lg:block"
        >
          <span class="sr-only">{{ column.header }}:</span>
          <div v-if="hasSubmissionValue(submissionCellValue(submission, column))" class="line-clamp-2 break-words text-sm">
            <component
              :is="resolveSubmissionFieldComponent(column)"
              :property="column"
              :value="submission[column.id]"
              v-bind="extraCellProps(column, submission, form)"
            />
          </div>
          <span v-else class="text-xs text-muted">{{ $t('forms.submissions.detail.unanswered') }}</span>
        </div>
        <span v-for="n in 2 - secondaryColumns.length" :key="`space-${n}`" class="hidden lg:block" />
        <RecordOperations
          :form="form"
          :submission-id="submission.id"
          :data="data"
          :can-modify="canModify"
          :disabled="loading"
          @view="$emit('open', $event)"
          @edit="$emit('edit', $event)"
          @export="$emit('export', $event)"
        />
      </li>
    </ul>
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import RecordOperations from '~/components/open/components/RecordOperations.vue'
import OpenSigningStatus from './components/OpenSigningStatus.vue'
import OpenSubmissionStatus from './components/OpenSubmissionStatus.vue'
import { extraCellProps, resolveSubmissionFieldComponent } from './submissionFieldComponents'
import { hasSubmissionValue, submissionCellValue, submissionPreviewColumns, submissionTitle } from '~/lib/forms/submissionPresentation'

const props = defineProps({
  data: { type: Array, default: () => [] },
  columns: { type: Array, default: () => [] },
  form: { type: Object, required: true },
  selection: { type: Object, default: () => ({}) },
  canModify: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'edit', 'export', 'update:selection'])
const { t, locale } = useI18n()
const previewColumns = computed(() => submissionPreviewColumns(props.columns))
const primaryColumn = computed(() => previewColumns.value.find(column => (
  ['text', 'email', 'phone_number', 'number', 'barcode'].includes(column.type)
)))
const secondaryColumns = computed(() => previewColumns.value.filter(column => column.id !== primaryColumn.value?.id).slice(0, 2))
const statusColumn = computed(() => props.columns.find(column => column.id === 'status'))
const selectionState = computed(() => {
  const selected = props.data.filter(row => props.selection[row.id]).length
  return selected > 0 && selected < props.data.length ? 'indeterminate' : selected > 0
})

function title(submission) {
  return submissionTitle(submission, primaryColumn.value, t('forms.submissions.overview.reference', { id: submission.id }))
}

function submittedAt(submission) {
  return formatDateTime(submission.created_at, locale.value === 'he' ? 'he-IL' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function toggleSubmission(id) {
  const next = { ...props.selection }
  if (next[id]) delete next[id]
  else next[id] = true
  emit('update:selection', next)
}

function togglePage() {
  const next = { ...props.selection }
  const select = selectionState.value !== true
  for (const row of props.data) {
    if (select) next[row.id] = true
    else delete next[row.id]
  }
  emit('update:selection', next)
}
</script>

<style scoped>
.overview-row {
  display: grid;
  grid-template-columns: 2rem minmax(0, 1fr) 136px;
  align-items: center;
  gap: 1rem;
}

@media (min-width: 1024px) {
  .overview-row {
    grid-template-columns: 2rem minmax(0, 1.3fr) repeat(2, minmax(0, 1fr)) 136px;
  }
}
</style>
