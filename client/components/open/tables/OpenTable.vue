<template>
  <div 
    ref="root" 
    :class="[
      'submissions-surface min-w-0 max-w-full flex-1 w-full flex flex-col rounded-xl border border-default bg-default overflow-hidden',
      { 'fixed inset-0 z-[45] rounded-none border-0': isExpanded,
        'mt-4': !isExpanded
       }
    ]"
    data-testid="submissions-table"
    tabindex="-1"
  >
    <!-- Toolbar. Wraps instead of scrolling sideways so every control stays
         reachable on a phone. -->
    <div
      ref="topBar"
      class="flex flex-col gap-2 border-b border-default px-3 py-2.5"
    >
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="hidden shrink-0 items-center rounded-lg bg-neutral-100 p-1 md:flex dark:bg-neutral-800"
          role="group"
          :aria-label="$t('forms.submissions.views.label')"
        >
          <UButton
            v-for="mode in viewModes"
            :key="mode.value"
            size="sm"
            color="neutral"
            :variant="viewMode === mode.value ? 'solid' : 'ghost'"
            :label="mode.label"
            :icon="mode.icon"
            :aria-pressed="viewMode === mode.value"
            :data-testid="`submissions-view-${mode.value}`"
            @click="viewMode = mode.value"
          />
        </div>
        <UInput 
          v-model="searchInput"
          :dir="fieldDir(searchInput)"
          size="sm"
          variant="outline"
          class="w-full min-w-0 sm:w-60 sm:min-w-52 sm:flex-1 sm:max-w-xs"
          :placeholder="$t('forms.submissions.search_placeholder')"
          icon="i-heroicons-magnifying-glass-solid"
          :aria-label="$t('forms.submissions.search_placeholder')"
          data-testid="submissions-search"
          data-tour="submissions-search"
        >
          <template
            v-if="searchInput"
            #trailing
          >
            <UButton
              size="xs"
              color="neutral"
              variant="link"
              icon="i-heroicons-x-mark-20-solid"
              :aria-label="$t('forms.submissions.clear_search')"
              @click="searchInput = ''"
            />
          </template>
        </UInput>

        <USelectMenu
          v-if="hasStatus"
          :key="tableState.canSeePartialSubmissions.value ? 'with-partial' : 'completed-only'"
          :model-value="statusFilter"
          size="sm"
          variant="outline"
          class="w-28 shrink-0"
          value-key="value"
          :items="statusList"
          :search-input="false"
          :aria-label="$t('forms.submissions.columns.status')"
          data-testid="submissions-status-filter"
          @update:model-value="onStatusFilterChange"
        >
          <template #item-label="{ item }">
            <span>{{ item.label }}</span>
            <ProTag
              v-if="item.value === 'partial'"
              feature="partial_submissions"
              :allowed="tableState.canSeePartialSubmissions.value"
              :workspace="tableState.planWorkspace.value"
              :interactive="false"
              class="ms-1"
            />
          </template>
        </USelectMenu>

        <USelectMenu
          v-if="collectsPayments"
          v-model="paymentFilter"
          size="sm"
          variant="outline"
          class="w-36 shrink-0"
          value-key="value"
          :items="paymentFilterList"
          :search-input="false"
          :aria-label="$t('payments.owner.filter.label')"
          data-testid="submissions-payment-filter"
        />

        <div class="ms-auto flex shrink-0 items-center gap-1">
          <TableColumnManager
            :table-state="tableState"
          />

          <FormExportModal 
            ref="exportModal"
            data-tour="submissions-export"
            :form="form"
            :columns="columnVisibility"
            :selected-ids="selectedIds"
            :total-count="unfilteredCount"
            :filtered-count="totalCount"
            :search="debouncedSearch"
            :status="statusFilter"
            :payment-status="paymentFilter"
            :loading="loading || searchInput !== debouncedSearch"
          />

          <UTooltip
            :text="$t('forms.submissions.refresh')"
            arrow
          >
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-heroicons-arrow-path"
              :loading="loading"
              :aria-label="$t('forms.submissions.refresh')"
              @click="$emit('refresh')"
            />
          </UTooltip>

          <UTooltip
            arrow
            :text="isExpanded ? $t('forms.submissions.exit_fullscreen') : $t('forms.submissions.fullscreen')"
          >
            <UButton  
              size="sm"
              color="neutral"
              variant="ghost"
              :class="isExpanded ? 'min-h-11 min-w-11 md:min-h-0 md:min-w-0' : 'hidden md:inline-flex'"
              :icon="isExpanded ? 'i-heroicons-arrows-pointing-in' : 'i-heroicons-arrows-pointing-out'"
              :aria-label="isExpanded ? $t('forms.submissions.exit_fullscreen') : $t('forms.submissions.fullscreen')"
              @click="toggleExpanded"
            />
          </UTooltip>
        </div>
      </div>

      <!-- Result summary. Always visible so "how many submissions do I have"
           never depends on scrolling the toolbar sideways. -->
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted">
        <p role="status" aria-live="polite" data-testid="submissions-count" data-tour="submissions-count">
          {{ resultSummary }}
        </p>
        <p class="hidden md:block" data-testid="submissions-view-hint">
          {{ $t(viewMode === 'overview' ? 'forms.submissions.views.overview_hint' : 'forms.submissions.views.table_hint') }}
        </p>
      </div>
    </div>

    <!-- Bulk-selection bar. Replaces the delete button that used to hide in the
         middle of a horizontally scrolling toolbar. -->
    <div
      v-if="selectedIds.length > 0"
      ref="selectionBar"
      class="flex flex-wrap items-center justify-between gap-2 border-b border-default bg-primary/5 px-3 py-2"
      data-testid="submissions-selection-bar"
    >
      <span class="text-sm font-medium text-primary">
        {{ $t('forms.submissions.selected_count', { count: selectedIds.length }) }}
      </span>
      <div class="flex items-center gap-1">
        <UButton
          size="xs"
          color="primary"
          variant="solid"
          icon="i-lucide-download"
          :label="$t('forms.submissions.export_selected')"
          :disabled="loading || searchInput !== debouncedSearch"
          class="min-h-11 md:min-h-0"
          data-testid="submissions-export-selected"
          @click="exportModal?.openForSelection()"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :label="$t('forms.submissions.clear_selection')"
          class="min-h-11 md:min-h-0"
          @click="clearSelection"
        />
        <UButton
          v-if="canModify"
          size="xs"
          color="error"
          variant="ghost"
          icon="i-heroicons-trash"
          :aria-label="$t('forms.submissions.delete_selected', { count: selectedIds.length })"
          class="min-h-11 min-w-11 md:min-h-0 md:min-w-0"
          :loading="deleteMultiSubmissionsMutation.isPending.value"
          @click="onDeleteMultiClick"
        >
          <span class="hidden sm:inline">{{ $t('forms.submissions.delete_selected', { count: selectedIds.length }) }}</span>
        </UButton>
      </div>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      icon="i-lucide-circle-alert"
      :title="$t('forms.submissions.load_failed')"
      :description="error"
      :actions="[{ label: $t('forms.submissions.retry'), onClick: () => $emit('refresh') }]"
      class="m-3"
      data-testid="submissions-error"
    />

    <div v-if="loading && filteredTableData.length === 0" class="space-y-5 p-5" aria-busy="true">
      <div v-for="n in 5" :key="n" class="flex items-center gap-4">
        <USkeleton class="h-5 w-5 shrink-0" />
        <div class="flex-1 space-y-2">
          <USkeleton class="h-4 w-1/3" />
          <USkeleton class="h-3 w-1/2" />
        </div>
        <USkeleton class="h-8 w-24" />
      </div>
    </div>
    <div
      v-else-if="filteredTableData.length === 0 && !error"
      class="flex min-h-72 flex-col items-center justify-center gap-2 p-8 text-center"
      data-tour="submissions-empty"
      data-testid="submissions-empty"
    >
      <UIcon name="i-lucide-inbox" class="mb-1 h-9 w-9 text-muted" />
      <p class="text-sm font-semibold text-highlighted">{{ emptyTitle }}</p>
      <p class="max-w-sm text-sm text-muted">{{ emptyHint }}</p>
      <UButton
        v-if="hasActiveFilters"
        color="neutral"
        variant="outline"
        :label="$t('forms.submissions.clear_filters')"
        class="mt-2"
        @click="clearFilters"
      />
    </div>

    <!-- Mobile: a card per submission. A 20-column grid is unusable on a
         phone, so the same rows are rendered as scannable cards.

         Carries the same `data-tour` anchor as the desktop grid below: they are
         `md:hidden` / `hidden md:flex` counterparts, so exactly one of them
         ever has a box and the tour step needs no branching of its own. -->
    <div
      v-if="filteredTableData.length > 0"
      class="min-h-0 flex-1 overflow-y-auto md:hidden"
      data-tour="submissions-table"
      :style="{ maxHeight }"
      :aria-busy="loading"
    >
      <SubmissionCards
        v-if="form"
        :data="filteredTableData"
        :columns="cardColumns"
        :form="form"
        :loading="loading"
        :can-modify="canModify"
        :selection="rowSelection"
        :empty-title="emptyTitle"
        :empty-hint="emptyHint"
        :show-clear-filters="hasActiveFilters"
        @open="openViewModal"
        @edit="openEditModal"
        @export="openSubmissionExport"
        @update:selection="rowSelection = $event"
        @clear-filters="clearFilters"
      />
    </div>

    <!-- Desktop: the full data grid. -->
    <div
      v-if="filteredTableData.length > 0"
      class="hidden min-h-0 flex-1 md:flex md:flex-col"
      data-tour="submissions-table"
      :aria-busy="loading"
    >
      <div v-if="viewMode === 'overview'" class="overflow-y-auto" :style="{ maxHeight }">
        <SubmissionOverview
          :form="form"
          :data="filteredTableData"
          :columns="cardColumns"
          :selection="rowSelection"
          :can-modify="canModify"
          :loading="loading"
          @open="openViewModal"
          @edit="openEditModal"
          @export="openSubmissionExport"
          @update:selection="rowSelection = $event"
        />
      </div>
      <UTable
        v-else-if="form"
        ref="table"
        v-model:row-selection="rowSelection"
        v-model:column-order="columnOrder"
        :columns="allColumns"
        :column-visibility="columnVisibility"
        :column-pinning="columnPinning"
        :column-sizing="columnSizing"
        :data="filteredTableData"
        :get-row-id="getRowId"
        :loading="loading"
        sticky
        class="submissions-grid flex-1"
        :caption="$t('forms.submissions.views.table_caption')"
        :empty="$t('forms.submissions.empty_state')"
        :style="{ maxHeight, ...columnSizeVars }"
        :ui="{
          base: 'min-w-full border-separate border-spacing-0 overflow-visible',
          thead: 'z-[3] bg-neutral-50 dark:bg-neutral-900',
          th: 'p-2 overflow-hidden bg-neutral-50 dark:bg-neutral-900 text-xs font-medium text-muted border-b border-default',
          tr: 'hover:bg-neutral-50/60 dark:hover:bg-neutral-800/50',
          td: 'px-3 py-3 overflow-hidden border-b border-default text-default',
          empty: 'py-16 text-sm text-muted',
        }"
      >
        <template #empty>
          <div
            class="sticky start-0 flex flex-col items-center justify-center gap-2 px-4 py-10 text-center"
            data-tour="submissions-empty"
            :style="{ width: emptyViewportWidth ? `${emptyViewportWidth}px` : '100%' }"
          >
            <UIcon name="i-heroicons-inbox" class="h-10 w-10 text-ink-300" />
            <p class="text-sm font-medium text-ink-700">{{ emptyTitle }}</p>
            <p class="max-w-sm text-xs text-ink-500">{{ emptyHint }}</p>
            <UButton
              v-if="hasActiveFilters"
              size="xs"
              color="neutral"
              variant="outline"
              :label="$t('forms.submissions.clear_filters')"
              @click="clearFilters"
            />
          </div>
        </template>
        <template #select-header="{ table }">
          <div class="flex items-center justify-center">
            <UCheckbox
              :model-value="table?.getIsSomeRowsSelected?.() ? 'indeterminate' : (table?.getIsAllRowsSelected?.() || false)"
              :aria-label="$t('forms.submissions.actions.select_all')"
              :disabled="loading || filteredTableData.length === 0"
              @update:model-value="() => table?.toggleAllRowsSelected?.()"
            />
          </div>
        </template>

        <template #select-cell="{ row }">
          <div class="flex items-center justify-center">
            <UCheckbox
              :model-value="row?.getIsSelected?.() || false"
              :aria-label="$t('forms.submissions.actions.select_row')"
              :disabled="loading"
              @update:model-value="() => row?.toggleSelected?.()"
            />
          </div>
        </template>

        <template v-for="col in tableColumns" :key="`${col.id}-header`" #[`${col.id}-header`]="{ column }">
          <TableHeader 
            :column="column"
            :table-state="tableState"
            :is-wrapped="columnWrapping[col.id]"
            @resize="handleColumnResize"
          />
        </template>
      
        <template 
          v-for="col in tableColumns" 
          :key="col.id"
          #[`${col.id}-cell`]="{ row }"
        >
          <div 
            :class="getCellClasses(col.id)"
            :style="{ 
              width: `var(--col-${col.id}-size, auto)`, 
            }"
            class="cursor-pointer"
            @click="onCellClick($event, row.original)"
          >
            <component
              :is="resolveSubmissionFieldComponent(col)"
              class="border-neutral-100 dark:border-neutral-900"
              :property="col"
              :value="row.original[col.id]"
              v-bind="extraCellProps(col, row.original, form)"
            />
          </div>
        </template>

        <template #actions-header>
          <span class="block text-center">{{ $t('forms.submissions.actions.title') }}</span>
        </template>

        <template #actions-cell="{ row }">
          <div class="flex justify-center">
            <RecordOperations
              :form="form"
              :submission-id="row.original.id"
              :data="filteredTableData"
              :can-modify="canModify"
              :disabled="loading"
              @view="openViewModal"
              @edit="openEditModal"
              @export="openSubmissionExport"
            />
          </div>
        </template>
      </UTable>
    </div>

    <!-- Pagination sits below the list on every breakpoint, where you land
         after reading the last row, instead of back up in the toolbar. -->
    <div
      v-if="pagination && pagination.last_page > 1"
      ref="bottomBar"
      class="flex items-center justify-center border-t border-default px-3 py-2"
      data-testid="submissions-pagination"
    >
      <UPagination
        :page="pagination.current_page"
        :items-per-page="pagination.per_page"
        :total="pagination.total"
        size="sm"
        :sibling-count="0"
        :ui="{
          wrapper: 'w-auto',
          list: 'gap-0',
          ellipsis: 'hidden',
          first: 'hidden',
          last: 'hidden'
        }"
        @update:page="$emit('page-change', $event)"
      >
        <template #item="{ page, pageCount }">
          <span class="text-sm font-medium px-2">{{ $t('forms.submissions.page_count', { page, total: pageCount }) }}</span>
        </template>
      </UPagination>
    </div>

    <!-- One modal per surface instead of one per row: the table used to mount a
         read-only form manager for every visible submission. -->
    <ViewSubmissionModal
      v-if="form"
      :show="isViewModalOpen"
      :form="form"
      :data="modalRows"
      :submission-id="activeSubmissionId"
      :can-manage="canModify"
      @close="isViewModalOpen = false"
      @edit="editViewedSubmission"
      @signing-changed="$emit('refresh')"
      @payment-changed="$emit('refresh')"
    />

    <EditSubmissionModal
      v-if="form"
      :show="isEditModalOpen"
      :form="form"
      :submission="activeSubmission"
      @close="isEditModalOpen = false"
    />
  </div>
</template>

<script setup>
import { useEventListener, useResizeObserver, refDebounced } from '@vueuse/core'
import { useTableState } from '~/composables/components/tables/useTableState'
import FormExportModal from '~/components/open/forms/FormExportModal.vue'
import RecordOperations from "../components/RecordOperations.vue"
import ViewSubmissionModal from "../components/ViewSubmissionModal.vue"
import EditSubmissionModal from "../components/EditSubmissionModal.vue"
import TableHeader from "./components/TableHeader.vue"
import TableColumnManager from "./components/TableColumnManager.vue"
import SubmissionCards from "./SubmissionCards.vue"
import SubmissionOverview from "./SubmissionOverview.vue"
import { extraCellProps, resolveSubmissionFieldComponent } from './submissionFieldComponents'
import { useFormSubmissions } from "~/composables/query/forms/useFormSubmissions"
import ProTag from '~/components/app/ProTag.vue'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'
import { reviewedSubmissionSelection, SubmissionVersionError } from '~/lib/forms/submission-revision.js'
import { showsDraftResponses } from '~/lib/forms/save-for-later.js'
import { formCollectsPayments, PAYMENT_FILTERS } from '~/lib/forms/payments/owner-payment.js'
import { toSubmissionRow } from '~/lib/forms/submission-row.js'
import { formsApi } from '~/api/forms'

const props = defineProps({
  data: {
    type: Array,
    default: () => [],
  },
  loading: {
    type: Boolean,
    default: false,
  },
  form: {
    type: Object,
    default: () => null,
  },
  pagination: {
    type: Object,
    default: () => null,
  },
  error: { type: String, default: '' },
})

const emit = defineEmits(["search", "filter", "page-change", "refresh"])

const { t } = useI18n()
const route = useRoute()

// Get workspace for table state
const { current: workspace } = useCurrentWorkspace()

// `workspace` is a ref, so the previous `!workspace.is_readonly` read undefined
// and every viewer — including read-only members — got edit and delete.
const canModify = computed(() => Boolean(workspace.value && !workspace.value.is_readonly))

// Always `true`: the actions column carries view and export, which a
// read-only member is entitled to. Destructive actions are gated on
// `canModify` at the point of use instead.
const tableState = useTableState(
  computed(() => props.form),
  true,
  // Rows drive which campaign-attribution columns are worth offering. Passed as
  // its own computed rather than `filteredTableData`, which is declared further
  // down and would be in its temporal dead zone here.
  computed(() => props.data || []),
)

const { tableColumns: allColumns, columnVisibility, columnPinning, columnSizing, columnWrapping, columnOrder, viewMode, handleColumnResize: handleColumnResizeState } = tableState

const viewModes = computed(() => [
  { value: 'overview', label: t('forms.submissions.views.overview'), icon: 'i-lucide-list' },
  { value: 'table', label: t('forms.submissions.views.table'), icon: 'i-lucide-table-2' },
])

const tableColumns = computed(() => {
  return allColumns.value.filter(column => !['actions', 'select'].includes(column.id))
})

// Card previews follow the same order and visibility the user configured for
// the table, so hiding a column hides it on mobile too.
const cardColumns = computed(() => tableColumns.value.filter(column => columnVisibility.value?.[column.id] !== false))

const table = ref(null)
const exportModal = ref(null)
const root = ref(null)
const topBar = ref(null)
const bottomBar = ref(null)
const selectionBar = ref(null)
const isExpanded = ref(false)
const maxHeight = ref('800px') // fallback default
// Visible width of the table's scroll viewport. Used to keep the empty-state
// message centered within the visible area (not the full, possibly-overflowing
// table width) when the table has many columns and scrolls horizontally.
const emptyViewportWidth = ref(0)
const searchInput = ref("")
const debouncedSearch = refDebounced(searchInput, 300)
const statusFilter = ref('all')
const paymentFilter = ref('all')
const alert = useAlert()

// Use form submissions composable for multi-delete
const { deleteMultiSubmissions } = useFormSubmissions()
const deleteMultiSubmissionsMutation = deleteMultiSubmissions()

const getRowId = (row) => String(row.id)
const rowSelection = ref({})

const clearSelection = () => {
  rowSelection.value = {}
}

// Watch and emit instead of filtering locally:
watch(debouncedSearch, (newSearch) => {
  emit('search', newSearch)
  clearSelection()
})

const onStatusFilterChange = (value) => {
  if (value === 'partial' && !tableState.canSeePartialSubmissions.value) {
    tableState.requestPartialSubmissionsUpgrade()
    return
  }
  statusFilter.value = value
}

watch(statusFilter, (newStatus) => {
  emit('filter', { status: newStatus })
  clearSelection()
})

watch(paymentFilter, (paymentStatus) => {
  emit('filter', { payment_status: paymentStatus })
  clearSelection()
})

const visibleRows = rows => rows
  .filter(row => tableState.canSeePartialSubmissions.value || row.status !== 'partial')
  .map((row) => {
    if (tableState.canSeeIpTracking.value && props.form?.enable_ip_tracking) return row
    const visible = { ...row }
    delete visible.ip_address
    return visible
  })

const filteredTableData = computed(() => visibleRows(props.data || []))

watch(tableState.canSeePartialSubmissions, (allowed) => {
  if (!allowed && statusFilter.value === 'partial') statusFilter.value = 'all'
})

watch([() => props.form?.id, () => props.pagination?.current_page], clearSelection)

watch(() => filteredTableData.value.map(getRowId), (ids) => {
  const availableIds = new Set(ids)
  const next = Object.fromEntries(
    Object.entries(rowSelection.value).filter(([id]) => availableIds.has(id))
  )
  if (Object.keys(next).length !== Object.keys(rowSelection.value).length) {
    rowSelection.value = next
  }
})

const selectedIds = computed(() => filteredTableData.value
  .filter(row => rowSelection.value[getRowId(row)] === true)
  .map(row => row.id))

const onDeleteMultiClick = () => {
  try {
    const deletion = reviewedSubmissionSelection(
      props.form, filteredTableData.value.filter(row => selectedIds.value.includes(row.id)),
    )
    alert.confirm(
      t('forms.submissions.delete_selected_confirm', { count: deletion.submissionIds.length }),
      () => deleteMultiRecord(deletion),
    )
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    alert.error(t('forms.response_revision.conflict'))
  }
}
const deleteMultiRecord = (deletion) => {
  const { formId, submissionIds: ids } = deletion
  deleteMultiSubmissionsMutation.mutateAsync(deletion).then((data) => {
    if (data.type === "success") {
      if (props.form.id === formId) {
        rowSelection.value = Object.fromEntries(Object.entries(rowSelection.value)
          .filter(([id]) => !ids.includes(Number(id))))
      }
      alert.success(data.message)
    } else {
      alert.error(t('forms.submissions.delete_failed'))
    }
  }).catch((error) => {
    alert.error(readableServerMessage(error) || t('forms.submissions.delete_failed'))
  })
}

const statusList = computed(() => [
  { label: t('forms.submissions.status.all'), value: 'all' },
  { label: t('forms.submissions.status.completed'), value: 'completed' },
  { label: t('forms.submissions.status.partial'), value: 'partial' },
])

const collectsPayments = computed(() => formCollectsPayments(props.form))

const paymentFilterList = computed(() => PAYMENT_FILTERS.map(value => ({
  label: t(`payments.owner.filter.${value}`),
  value,
})))

const totalCount = computed(() => props.pagination?.total ?? filteredTableData.value.length)

const hasActiveFilters = computed(() => searchInput.value !== ''
  || statusFilter.value !== 'all'
  || paymentFilter.value !== 'all')
// The form's submissions_count excludes partial responses, so it is not an all-status total.
const unfilteredCount = computed(() => hasActiveFilters.value ? null : totalCount.value)

const clearFilters = () => {
  searchInput.value = ''
  statusFilter.value = 'all'
  paymentFilter.value = 'all'
}

const resultSummary = computed(() => (
  hasActiveFilters.value
    ? t('forms.submissions.filtered_count', { count: totalCount.value })
    : t('forms.submissions.total_count', { count: totalCount.value })
))

const emptyTitle = computed(() => (
  hasActiveFilters.value ? t('forms.submissions.empty_filtered') : t('forms.submissions.empty_state')
))

const emptyHint = computed(() => (
  hasActiveFilters.value ? t('forms.submissions.empty_filtered_hint') : t('forms.submissions.empty_hint')
))

/* -------------------------------------------------------------------------- */
/*                          View / edit submission modals                      */
/* -------------------------------------------------------------------------- */

const activeSubmissionId = ref(0)
const isViewModalOpen = ref(false)
const isEditModalOpen = ref(false)
// A response opened from a link that is not on the loaded page (see the deep
// link below). It is shown on its own, so the panel's previous/next stay
// within the page the owner can see.
const linkedSubmission = shallowRef(null)

const modalRows = computed(() => {
  const linked = linkedSubmission.value
  if (!linked || linked.id !== activeSubmissionId.value
    || filteredTableData.value.some(row => row.id === linked.id)) return filteredTableData.value
  return [linked]
})

const activeSubmission = computed(() => modalRows.value.find(s => s.id === activeSubmissionId.value) || null)

const openViewModal = (submission) => {
  if (!submission?.id) return
  activeSubmissionId.value = submission.id
  isViewModalOpen.value = true
}

const openEditModal = (submission) => {
  if (!submission?.id) return
  activeSubmissionId.value = submission.id
  isEditModalOpen.value = true
}

const openSubmissionExport = (submission) => exportModal.value?.openForSubmission(submission)

const editViewedSubmission = (submission) => {
  isViewModalOpen.value = false
  openEditModal(submission)
}

// Clicking a row opens the submission, the way every other data grid behaves.
// Cells can render their own controls (a file-preview trigger, a link); those
// own their click.
const onCellClick = (event, submission) => {
  if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return
  if (window.getSelection?.()?.toString()) return
  openViewModal(submission)
}

// Deep link: `?view=<id>` opens that submission. The owner's response emails
// link here, so a response that is not on the first page (a busy form, an old
// email) is fetched on its own once the list has loaded. One that is gone or
// belongs to another form leaves the list as it is.
const autoOpenedFromUrl = ref(false)
watch([filteredTableData, () => props.loading], ([rows, loading]) => {
  if (autoOpenedFromUrl.value) return
  const requested = Number(route.query.view)
  if (!Number.isSafeInteger(requested) || requested <= 0) return
  const match = rows.find(row => row.id === requested)
  if (match) {
    autoOpenedFromUrl.value = true
    nextTick(() => openViewModal(match))
    return
  }
  if (loading || !props.form?.id) return
  autoOpenedFromUrl.value = true
  formsApi.submissions.fetch(props.form.id, requested)
    .then((response) => {
      const [row] = visibleRows([toSubmissionRow(response?.data)])
      if (row?.id !== requested || isViewModalOpen.value || isEditModalOpen.value) return
      linkedSubmission.value = row
      openViewModal(row)
    })
    .catch(() => {})
}, { immediate: true })

const hasStatus = computed(() => {
  return !tableState.canSeePartialSubmissions.value || showsDraftResponses(props.form)
})

// Since UTable only renders when form exists, no need for safe wrappers

// Cell styling based on wrapping preferences
const getCellClasses = (columnId) => {
  const isWrapped = columnWrapping.value?.[columnId] || false
  return {
    'text-truncate whitespace-nowrap': !isWrapped,
    'whitespace-normal': isWrapped,
  }
}

// Column size CSS variables - similar to TanStack Table React example
const columnSizeVars = computed(() => {
  // Ensure reactivity to columnSizing changes
  const sizing = columnSizing.value

  if (!sizing) return {}

  const colSizes = {}

  for (const [colId, size] of Object.entries(sizing)) {
    colSizes[`--header-${colId}-size`] = `${size}px`
    colSizes[`--col-${colId}-size`] = `${size}px`
  }

  return colSizes
})

const measureViewportWidth = () => {
  const scroller = root.value?.querySelector('table')?.parentElement
  const width = scroller?.clientWidth
  if (width) emptyViewportWidth.value = width
}

const computeMaxHeight = () => {
  measureViewportWidth()

  if (!root.value || !topBar.value) return

  const topBarHeight = topBar.value.offsetHeight
  const chromeHeight = topBarHeight + (bottomBar.value?.offsetHeight ?? 0) + (selectionBar.value?.offsetHeight ?? 0)

  if (isExpanded.value) {
    maxHeight.value = `${window.innerHeight - chromeHeight}px`
  } else {
    const rootRect = root.value.getBoundingClientRect()
    // Reserve 48px under the table so it doesn't butt against the chrome's bottom edge.
    const available = window.innerHeight - rootRect.top - chromeHeight - 48
    maxHeight.value = `${Math.max(available, 320)}px`
  }
}

const toggleExpanded = () => {
  isExpanded.value = !isExpanded.value
  nextTick(() => {
    computeMaxHeight()
  })
}

// Capture before dismissable layers close, so Escape only dismisses one layer.
useEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !isExpanded.value) return
  if (isViewModalOpen.value || isEditModalOpen.value) return
  if (exportModal.value?.isOpen) return
  if (document.querySelector('[data-state="open"]:is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])')) return
  event.preventDefault()
  toggleExpanded()
}, { capture: true })

const handleColumnResize = (columnId, newSize) => {
  handleColumnResizeState(columnId, newSize)
}

onMounted(() => {
  nextTick(computeMaxHeight)
})

useEventListener('resize', computeMaxHeight)
useResizeObserver(topBar, computeMaxHeight)
useResizeObserver(selectionBar, computeMaxHeight)
watch(viewMode, () => nextTick(computeMaxHeight))
</script> 

<style scoped>
/* Nuxt UI 3 pins physical left/right at zero. The table's groups are logical
   start/end, and its identity column needs the selection column's width. */
.submissions-grid :deep([data-pinned="left"]),
.submissions-grid :deep([data-pinned="right"]) {
  position: sticky;
  left: auto !important;
  right: auto !important;
  z-index: 2;
  background: var(--ui-bg);
}

.submissions-grid :deep([data-pinned="left"]) {
  inset-inline-start: 44px !important;
  border-inline-end: 1px solid var(--ui-border);
}

.submissions-grid :deep(.submission-selection-column) {
  inset-inline-start: 0 !important;
  width: 44px;
  min-width: 44px;
  max-width: 44px;
  padding-inline: 0;
  border-inline-end: 0;
}

.submissions-grid :deep(.submission-actions-column) {
  inset-inline-end: 0 !important;
  width: 152px;
  min-width: 152px;
  max-width: 152px;
  padding-inline: 8px;
  border-inline-start: 1px solid var(--ui-border);
}

.submissions-grid :deep(thead [data-pinned]) {
  background: var(--ui-bg-elevated);
}
</style>
