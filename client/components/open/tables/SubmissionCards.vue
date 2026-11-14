<template>
  <div
    class="flex flex-col gap-2 p-3"
    data-testid="submission-cards"
  >
    <template v-if="loading && data.length === 0">
      <div
        v-for="n in 4"
        :key="`skeleton-${n}`"
        class="rounded-lg border border-default p-3"
      >
        <USkeleton class="h-4 w-28" />
        <USkeleton class="mt-3 h-3 w-full" />
        <USkeleton class="mt-2 h-3 w-2/3" />
      </div>
    </template>

    <div
      v-else-if="data.length === 0"
      class="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center"
      data-tour="submissions-empty"
    >
      <UIcon
        name="i-heroicons-inbox"
        class="h-10 w-10 text-ink-300"
      />
      <p class="text-sm font-medium text-ink-700">
        {{ emptyTitle || $t('forms.submissions.empty_state') }}
      </p>
      <p
        v-if="emptyHint"
        class="max-w-xs text-xs text-ink-500"
      >
        {{ emptyHint }}
      </p>
      <UButton
        v-if="showClearFilters"
        size="xs"
        color="neutral"
        variant="outline"
        :label="$t('forms.submissions.clear_filters')"
        @click="$emit('clear-filters')"
      />
    </div>

    <template v-else>
      <article
        v-for="submission in data"
        :key="submission.id"
        class="rounded-lg border border-default bg-default transition-colors"
        :class="isSelected(submission.id) ? 'border-brand-400 bg-brand-50/40 dark:bg-brand-950/30' : 'hover:border-neutral-300'"
        data-testid="submission-card"
        :data-submission-id="submission.id"
      >
        <header class="flex items-center gap-2 border-b border-default px-3 py-2">
          <UCheckbox
            :model-value="isSelected(submission.id)"
            :disabled="loading"
            :aria-label="$t('forms.submissions.actions.select_row')"
            @update:model-value="toggleSelection(submission.id)"
          />
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2 text-start"
            @click="$emit('open', submission)"
          >
            <span class="truncate text-sm font-medium text-highlighted">
              <!-- `dir="auto"` takes the direction from the label's own first
                   strong character, so the `he-IL` timestamp
                   ("23 באוג׳ 2026, 22:04") lays out RTL and `en-GB` LTR.
                   Forcing `ltr` tore the day number off the month and parked it
                   before the time. The isolate stays on an inner span so the
                   outer one keeps the card's alignment. -->
              <span dir="auto">{{ submittedAtLabel(submission) }}</span>
            </span>
          </button>
          <OpenSigningStatus
            v-if="submission.signing_status"
            :value="submission.signing_status"
          />
          <OpenSubmissionStatus
            v-else-if="statusColumn"
            :property="statusColumn"
            :value="submission[statusColumn.id]"
          />
        </header>

        <!-- A plain div, not a button: preview cells can contain their own
             buttons (file preview), and nesting those inside a button is
             invalid markup that swallows their clicks. -->
        <div
          class="flex w-full cursor-pointer flex-col gap-1.5 px-3 py-2 text-start"
          @click="onBodyClick($event, submission)"
        >
          <div
            v-for="column in previewColumns"
            :key="column.id"
            class="flex w-full flex-col gap-0.5"
          >
            <span class="text-xs font-medium text-muted">
              {{ columnLabel(column) }}
            </span>
            <div class="line-clamp-2 min-w-0 text-sm text-default">
              <component
                :is="resolveSubmissionFieldComponent(column)"
                :property="column"
                :value="submission[column.id]"
                v-bind="extraCellProps(column, submission, form)"
              />
            </div>
          </div>
          <p
            v-if="previewColumns.length === 0"
            class="text-xs text-muted"
          >
            {{ $t('forms.submissions.card_no_columns') }}
          </p>
          <button
            v-else
            type="button"
            class="min-h-11 self-start text-sm font-medium text-primary"
            @click="$emit('open', submission)"
          >
            {{ $t('forms.submissions.overview.all_answers') }}
          </button>
        </div>

        <footer class="flex items-center justify-end gap-2 border-t border-default px-2 py-1.5">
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
        </footer>
      </article>
    </template>
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import RecordOperations from '~/components/open/components/RecordOperations.vue'
import OpenSubmissionStatus from './components/OpenSubmissionStatus.vue'
import OpenSigningStatus from './components/OpenSigningStatus.vue'
import { extraCellProps, resolveSubmissionFieldComponent } from './submissionFieldComponents'
import { submissionPreviewColumns } from '~/lib/forms/submissionPresentation'

const props = defineProps({
  data: { type: Array, default: () => [] },
  /** Ordered, visible data columns (same source as the desktop table). */
  columns: { type: Array, default: () => [] },
  form: { type: Object, default: () => null },
  loading: { type: Boolean, default: false },
  canModify: { type: Boolean, default: true },
  /** TanStack row-selection map, keyed by response ID. Shared with the table. */
  selection: { type: Object, default: () => ({}) },
  /** Empty-state copy, resolved by the parent so both surfaces say the same thing. */
  emptyTitle: { type: String, default: '' },
  emptyHint: { type: String, default: '' },
  showClearFilters: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'edit', 'export', 'update:selection', 'clear-filters'])

const { locale } = useI18n()

// A card can't show 30 columns, so it previews the first few meaningful ones
// and defers the rest to the detail modal.
const statusColumn = computed(() => props.columns.find(column => column.id === 'status') || null)

const columnLabel = (column) => column?.header || column?.name || column?.id || ''

const previewColumns = computed(() => submissionPreviewColumns(props.columns))

const submittedAtLabel = (submission) => {
  const raw = submission?.created_at
  if (!raw) return `#${submission?.id ?? ''}`
  return formatDateTime(raw, locale.value === 'he' ? 'he-IL' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }) || `#${submission?.id ?? ''}`
}

const isSelected = (id) => props.selection?.[id] === true

// Cells can render their own controls (a file-preview trigger, a link). Those
// own their click; only "empty" areas of the card open the submission.
const onBodyClick = (event, submission) => {
  if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return
  emit('open', submission)
}

const toggleSelection = (id) => {
  const next = { ...props.selection }
  if (next[id]) delete next[id]
  else next[id] = true
  emit('update:selection', next)
}
</script>
