<template>
  <div>
    <UButton
      size="sm"
      color="neutral"
      variant="ghost"
      icon="i-heroicons-arrow-down-tray"
      :label="t('editor.export.button')"
      :disabled="triggerDisabled"
      data-testid="submission-export-trigger"
      @click="openChooser"
    />

    <UModal
      v-model:open="isOpen"
      :title="t(context?.submission ? 'editor.export.single_title' : 'editor.export.title')"
      :description="t('editor.export.description')"
      :content="{ 'data-testid': 'submission-export-modal', onEscapeKeyDown: handleEscape }"
      :ui="{ content: 'sm:max-w-xl' }"
    >
      <template #body>
        <div v-if="state === 'config' && context" class="space-y-6">
          <URadioGroup
            v-model="scope"
            :legend="t('editor.export.scope')"
            :items="scopeOptions"
            :disabled="busy"
            data-testid="submission-export-scope"
          />

          <URadioGroup
            v-model="format"
            :legend="t('editor.export.format')"
            :items="formatOptions"
            variant="table"
            data-testid="submission-export-format"
          />

          <section v-if="isDataFormat" class="space-y-4 rounded-lg border border-default px-4 py-3" data-testid="submission-export-fields">
            <URadioGroup
              v-model="columnMode"
              :legend="t('editor.export.columns_summary')"
              :items="columnOptions"
              data-testid="submission-export-column-mode"
            />
            <p class="text-sm text-muted">{{ t('editor.export.columns_help') }}</p>
            <div v-if="columnMode === 'custom'" class="space-y-3">
              <UInput
                v-model="fieldSearch"
                :dir="fieldDir(fieldSearch)"
                icon="i-heroicons-magnifying-glass"
                :placeholder="t('editor.export.search_fields')"
                :aria-label="t('editor.export.search_fields')"
                class="w-full"
                data-testid="submission-export-field-search"
              />
              <div class="flex flex-wrap gap-1">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :label="t('editor.export.select_all_fields')"
                  data-testid="submission-export-select-all-fields"
                  @click="customColumns = fieldOptions.map(field => field.value)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :label="t('editor.export.clear_all_fields')"
                  data-testid="submission-export-clear-fields"
                  @click="customColumns = []"
                />
              </div>
              <UCheckboxGroup
                v-model="customColumns"
                :legend="t('editor.export.custom_columns')"
                :items="filteredFieldOptions"
                class="max-h-52 overflow-y-auto"
                data-testid="submission-export-custom-columns"
              />
              <p v-if="!filteredFieldOptions.length" role="status" class="text-sm text-muted">
                {{ t('editor.export.no_matching_fields') }}
              </p>
            </div>
          </section>
          <section
            v-if="rowLayoutOptions.length"
            class="space-y-3 rounded-lg border border-default px-4 py-3"
            data-testid="submission-export-rows"
          >
            <URadioGroup
              v-model="itemGroupId"
              :legend="t('editor.export.rows_summary')"
              :items="rowLayoutOptions"
              data-testid="submission-export-row-mode"
            />
            <p class="text-sm text-muted">{{ t('editor.export.rows_help') }}</p>
          </section>
          <p v-if="!isDataFormat" class="text-sm text-muted">
            {{ t(format === 'attachments_zip' ? 'editor.export.attachments_help' : 'editor.export.documents_help') }}
          </p>
          <p v-if="scopeCount === 0" role="status" class="text-sm text-muted">{{ t('editor.export.empty') }}</p>
          <p v-if="!hasColumns" role="status" class="text-sm text-error">{{ t('editor.export.no_columns') }}</p>
        </div>

        <div v-else-if="busy" class="space-y-4" role="status" aria-live="polite" data-testid="submission-export-progress">
          <p class="font-medium text-highlighted">
            {{ t(`editor.export.${state}_title`) }}
          </p>
          <p class="text-sm text-muted">{{ frozenSummary }}</p>
          <UProgress :model-value="progress ?? undefined" :aria-label="t('editor.export.progress')" />
          <p v-if="progress !== null" class="text-sm tabular-nums text-muted">{{ Math.round(progress) }}%</p>
          <p class="text-sm text-muted">{{ t('editor.export.background_help') }}</p>
        </div>

        <div v-else-if="state === 'failed'" class="space-y-3" role="alert" data-testid="submission-export-error">
          <p class="font-medium text-error">{{ t('editor.export.failed_title') }}</p>
          <p class="text-sm text-muted">{{ errorMessage }}</p>
        </div>

        <div v-else class="space-y-3" role="status" aria-live="polite" data-testid="submission-export-result">
          <p class="font-medium text-highlighted">
            {{ t(state === 'completed' ? 'editor.export.completed_title' : 'editor.export.pdf_title') }}
          </p>
          <p class="text-sm text-muted">
            {{ t(state === 'completed' ? 'editor.export.completed_help' : 'editor.export.pdf_help') }}
          </p>
          <a
            v-if="download"
            :href="download.url"
            :download="download.filename"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="submission-export-download"
            class="inline-flex rounded-sm text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            {{ t('editor.export.download_again') }}
          </a>
        </div>
      </template>

      <template #footer>
        <div class="flex w-full flex-wrap items-center justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            :label="t('editor.export.close')"
            data-testid="submission-export-close"
            @click="isOpen = false"
          />
          <UButton
            v-if="state === 'config'"
            :label="actionLabel"
            :disabled="!canExport"
            data-testid="submission-export-submit"
            @click="startExport"
          />
          <UButton
            v-else-if="state === 'failed'"
            :label="t('editor.export.retry')"
            data-testid="submission-export-retry"
            @click="retry()"
          />
          <UButton
            v-else-if="state === 'pdf' || state === 'print'"
            :label="t('editor.export.pdf_again')"
            @click="start()"
          />
          <UButton
            v-if="!busy && state !== 'config'"
            color="neutral"
            variant="outline"
            :label="t('editor.export.change_options')"
            data-testid="submission-export-change-options"
            @click="reset()"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { useSubmissionPdf } from '~/composables/useSubmissionPdf'
import { useSubmissionExport } from '~/composables/useSubmissionExport'
import {
  EXPORT_FORMATS,
  availableExportFormats,
  buildExportPayload,
  canSplitByItem,
  itemRowGroups,
  createExportContext,
  defaultExportScope,
  exportFields,
  exportScopes,
  hasVisibleExportColumns,
} from '~/lib/forms/submissionExport'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  form: { type: Object, required: true },
  columns: { type: Object, default: () => ({}) },
  selectedIds: { type: Array, default: () => [] },
  totalCount: { type: Number, default: null },
  filteredCount: { type: Number, default: null },
  search: { type: String, default: '' },
  status: { type: String, default: 'all' },
  paymentStatus: { type: String, default: 'all' },
  loading: { type: Boolean, default: false },
  submission: { type: Object, default: null },
})
const emit = defineEmits(['update:open'])
const { t, locale } = useI18n()
const { logEvent } = useAmplitude()
const pdf = useSubmissionPdf()
const { state, progress, error, download, request, busy, start, retry, reset } = useSubmissionExport({ downloadPdf: pdf.download })
const isOpen = ref(false)
const hasUnseenResult = ref(false)
const context = shallowRef(null)
const scope = ref('all')
const format = ref('xlsx')
const columnMode = ref('all')
const customColumns = ref([])
const fieldSearch = ref('')
// '' is one row per response — the shape every existing export already has.
const itemGroupId = ref('')
const triggerDisabled = computed(() => !busy.value && !hasUnseenResult.value && !props.submission?.id &&
  (props.loading || (props.totalCount === 0 && !props.selectedIds.length)))
const scopeOptions = computed(() => context.value ? exportScopes(context.value).map(item => ({
  ...item,
  label: t(`editor.export.scope_${item.value}`),
  description: countLabel(item.count),
  disabled: item.count === 0,
})) : [])
const scopeCount = computed(() => scopeOptions.value.find(item => item.value === scope.value)?.count ?? null)
const formatOptions = computed(() => context.value ? availableExportFormats(context.value).map(value => ({
  value,
  label: t(`editor.export.formats.${value}`),
  description: t(`editor.export.format_help.${value}`),
})) : [])
const isDataFormat = computed(() => !!EXPORT_FORMATS[format.value]?.data)
const rowLayoutOptions = computed(() => canSplitByItem(context.value, format.value)
  ? [
    { value: '', label: t('editor.export.rows_response') },
    ...itemRowGroups(context.value.form).map(group => ({
      value: group.id,
      label: t('editor.export.rows_items', { group: group.name || t('editor.export.unnamed_field') }),
    })),
  ]
  : [])
const fieldOptions = computed(() => context.value ? exportFields(context.value.form, context.value.columns).map(field => ({
  value: field.id,
  label: field.labelKey ? t(field.labelKey) : field.name || t('editor.export.unnamed_field'),
  description: field.removed ? t('editor.export.removed_field') : field.hidden ? t('editor.export.hidden_field') :
    field.attribution ? t('editor.export.attribution_field') : undefined,
})) : [])
const filteredFieldOptions = computed(() => {
  const query = fieldSearch.value.trim().toLocaleLowerCase()
  return fieldOptions.value.filter(field => field.label.toLocaleLowerCase().includes(query))
})
const columnOptions = computed(() => ['all', 'visible', 'custom'].map(value => ({
  value,
  label: t(`editor.export.columns_${value}`),
  disabled: value === 'visible' && !hasVisibleExportColumns(context.value),
  description: value === 'visible' && !hasVisibleExportColumns(context.value)
    ? t('editor.export.columns_visible_unavailable') : undefined,
})))
const hasColumns = computed(() => !isDataFormat.value || (context.value && exportFields(context.value.form, context.value.columns).some(field =>
  columnMode.value === 'custom' ? customColumns.value.includes(field.id) : columnMode.value === 'visible'
    ? !field.removed && context.value.columns[field.id] === true : field.default,
)))
const canExport = computed(() => !!context.value && scopeCount.value !== 0 && hasColumns.value &&
  (!props.loading || !!context.value.submission))
const actionLabel = computed(() => scopeCount.value === null
  ? t('editor.export.action_unknown')
  : t(scopeCount.value === 1 ? 'editor.export.action_one' : 'editor.export.action', { count: scopeCount.value }))
const frozenSummary = computed(() => countLabel(request.value?.count))
const errorMessage = computed(() => readableServerMessage(error.value, { locale: locale.value }) ??
  t(request.value?.format === 'xlsx' && (error.value?.status === 422 || error.value?.message === 'export_job_failed')
    ? 'editor.export.failed_xlsx' : 'editor.export.failed_default'))

function countLabel(count) {
  return count == null ? t('editor.export.count_unknown') :
    t(count === 1 ? 'editor.export.count_one' : 'editor.export.count', { count })
}

function openChooser() {
  if (busy.value || hasUnseenResult.value) {
    hasUnseenResult.value = false
    isOpen.value = true
    return
  }
  openForSubmission(props.submission)
}

function openForSubmission(submission) {
  if (busy.value) {
    isOpen.value = true
    return
  }
  reset()
  hasUnseenResult.value = false
  context.value = createExportContext(props, submission)
  scope.value = defaultExportScope(context.value)
  format.value = context.value.submission ? 'pdf' : 'xlsx'
  columnMode.value = 'all'
  fieldSearch.value = ''
  itemGroupId.value = ''
  customColumns.value = exportFields(context.value.form, context.value.columns).filter(field => field.default).map(field => field.id)
  isOpen.value = true
}

function openForSelection() {
  if (busy.value || props.loading || !props.selectedIds.length) return
  openForSubmission(null)
}

function handleEscape(event) {
  event.preventDefault()
  event.stopPropagation()
  if (!event.isComposing) isOpen.value = false
}

function startExport() {
  if (!canExport.value) return
  const payload = format.value === 'pdf' ? null : buildExportPayload(context.value, {
    scope: scope.value,
    format: format.value,
    columnMode: columnMode.value,
    customColumns: customColumns.value,
    itemGroupId: itemGroupId.value || null,
  })
  // Whether owners find the per-item layout at all. A flag and a format, never
  // the group, the columns or anything from a response.
  if (payload?.row_mode) logEvent('export_row_mode_used', { format: format.value })
  return start({ context: context.value, format: format.value, payload, count: scopeCount.value })
}

// Closing hides the chooser but keeps this one frozen job alive. Reopening
// shows its status; unmounting aborts requests and releases its download URL.
watch(isOpen, value => {
  if (!value && busy.value) hasUnseenResult.value = true
  emit('update:open', value)
})
defineExpose({ openForSubmission, openForSelection, isOpen })
</script>
