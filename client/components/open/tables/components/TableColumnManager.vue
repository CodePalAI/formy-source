<template>
  <UPopover v-model:open="isOpen" :content="popoverContent">
    <UButton
      size="sm"
      variant="ghost"
      color="neutral"
      icon="i-lucide-columns-3"
      :label="$t('forms.submissions.fields.button')"
      data-testid="submissions-fields-button"
    />
    <template #content>
      <div class="w-[min(24rem,calc(100vw-2rem))] p-3" data-testid="submissions-fields-panel">
        <div class="mb-3 flex items-center justify-between gap-2">
          <p class="text-sm font-semibold">{{ $t('forms.submissions.fields.title') }}</p>
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            :label="$t('forms.submissions.fields.reset')"
            @click="tableState.resetPreferences()"
          />
        </div>
        <UInput
          v-model="search"
          :dir="fieldDir(search)"
          class="w-full"
          icon="i-lucide-search"
          :placeholder="$t('forms.submissions.fields.search')"
          :aria-label="$t('forms.submissions.fields.search')"
        />
        <p class="my-3 text-xs leading-relaxed text-muted">{{ $t('forms.submissions.fields.hint') }}</p>
        <div class="max-h-[45dvh] space-y-1 overflow-y-auto">
          <div
            v-for="column in filteredColumns"
            :key="column.id"
            class="flex items-center gap-2 rounded-md p-2 hover:bg-elevated/50"
          >
            <button
              v-if="column.locked"
              type="button"
              class="flex min-h-11 w-full items-center gap-2 rounded-md text-start text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              :data-testid="`submissions-locked-column-${column.id}`"
              @click="tableState.requestColumnUpgrade(column.id)"
            >
              <UIcon name="i-lucide-square" class="size-4 shrink-0 text-muted" aria-hidden="true" />
              <span class="min-w-0 flex-1 break-words">{{ column.header }}</span>
              <ProTag
                :feature="column.feature"
                :allowed="false"
                :workspace="tableState.planWorkspace.value"
                :interactive="false"
              />
            </button>
            <UCheckbox
              v-else
              :model-value="visibility[column.id] !== false"
              :label="column.header || column.id"
              class="min-w-0 flex-1"
              :ui="{ root: 'items-center', wrapper: 'min-w-0 flex-1', label: 'flex min-h-11 items-center break-words text-sm' }"
              @update:model-value="tableState.toggleColumnVisibility(column.id)"
            />
            <span v-if="previewIds.has(column.id)" class="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">
              {{ $t('forms.submissions.views.overview') }}
            </span>
            <UIcon v-if="column.isRemoved" name="i-lucide-archive" class="size-3.5 shrink-0 text-muted" :title="$t('forms.submissions.detail.removed')" />
            <UDropdownMenu v-if="!column.locked" :items="columnActions(column)" :content="{ align: 'end' }">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-ellipsis"
                :aria-label="$t('forms.submissions.fields.options_for', { field: column.header || column.id })"
              />
            </UDropdownMenu>
          </div>
          <p v-if="filteredColumns.length === 0" class="p-4 text-center text-sm text-muted" role="status">
            {{ $t('forms.submissions.detail.no_fields') }}
          </p>
        </div>
        <div class="mt-3 flex items-center justify-between border-t border-default pt-3">
          <span class="text-xs text-muted">
            {{ $t('forms.submissions.fields.visible_count', { count: visibleColumns.length, total: columns.length }) }}
          </span>
          <UButton size="xs" variant="link" :label="$t('forms.submissions.fields.show_all')" @click="showAll" />
        </div>
      </div>
    </template>
  </UPopover>
</template>

<script setup>
import { submissionPreviewColumns } from '~/lib/forms/submissionPresentation'
import { fieldDir } from '~/lib/bidi.js'
import ProTag from '~/components/app/ProTag.vue'

const props = defineProps({
  tableState: { type: Object, required: true },
  popoverContent: { type: Object, default: () => ({ align: 'end', side: 'bottom' }) },
})
const { t } = useI18n()
const isOpen = ref(false)
const search = ref('')
const columns = computed(() => (props.tableState.availableColumns ?? props.tableState.orderedColumns).value)
const visibility = computed(() => props.tableState.columnVisibility.value)
const visibleColumns = computed(() => columns.value.filter(column => visibility.value[column.id] !== false))
const previewIds = computed(() => new Set(submissionPreviewColumns(visibleColumns.value).map(column => column.id)))
const filteredColumns = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return columns.value.filter(column => String(column.header || column.id).toLocaleLowerCase().includes(query))
})

function moveColumn(column, offset) {
  const index = props.tableState.columnOrder.value.indexOf(column.id)
  props.tableState.setColumnOrder(column.id, index + offset)
}

function columnActions(column) {
  const editableColumns = props.tableState.orderedColumns.value
  const index = editableColumns.findIndex(item => item.id === column.id)
  const pinned = props.tableState.columnPinning.value.left.includes(column.id)
  return [[
    {
      label: t('forms.submissions.fields.move_first'),
      icon: 'i-lucide-arrow-up-to-line',
      disabled: index === 0,
      onSelect: () => {
        props.tableState.columnVisibility.value = { ...visibility.value, [column.id]: true }
        props.tableState.setColumnOrder(column.id, 1)
      },
    },
    { label: t('forms.submissions.fields.move_up'), icon: 'i-lucide-arrow-up', disabled: index === 0, onSelect: () => moveColumn(column, -1) },
    { label: t('forms.submissions.fields.move_down'), icon: 'i-lucide-arrow-down', disabled: index === editableColumns.length - 1, onSelect: () => moveColumn(column, 1) },
  ], [
    {
      label: t(pinned ? 'forms.submissions.fields.pinned' : 'forms.submissions.fields.pin'),
      icon: 'i-lucide-pin',
      disabled: pinned,
      onSelect: () => props.tableState.toggleColumnPin(column.id),
    },
    {
      label: t(props.tableState.columnWrapping.value[column.id] ? 'forms.submissions.fields.unwrap' : 'forms.submissions.fields.wrap'),
      icon: 'i-lucide-wrap-text',
      onSelect: () => props.tableState.toggleColumnWrapping(column.id),
    },
  ]]
}

function showAll() {
  props.tableState.columnVisibility.value = Object.fromEntries(columns.value.map(column => [
    column.id, !column.locked && !column.isRemoved && !column.hiddenByDefault,
  ]))
  props.tableState.viewMode.value = 'table'
  isOpen.value = false
}
</script>
