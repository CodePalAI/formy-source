<template>
  <div :dir="isRtl ? 'rtl' : 'ltr'" class="flex flex-col min-h-screen">
    <!--
      Trash (אשפה) — production-grade recycling bin for the Hebrew
      dashboard. Builds on the Phase 5d trash cache with search, sort,
      multi-select bulk restore / delete, restore-all and empty-trash. All
      copy is routed through `$t('dashboard.trash.*')`.
    -->
    <div class="flex-1 px-4 py-6 sm:px-8 md:px-10">
      <div class="mx-auto w-full max-w-6xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <!-- Header -->
        <header class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-3.5 min-w-0">
            <div
              class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-ink-50 to-ink-100/70 ring-1 ring-ink-200/70 text-ink-500"
              aria-hidden="true"
            >
              <UIcon name="i-heroicons-trash" class="h-6 w-6" />
            </div>
            <div class="min-w-0">
              <h1 class="text-2xl sm:text-[1.7rem] font-semibold tracking-tight text-ink-900 leading-tight">
                {{ $t('dashboard.trash.title') }}
              </h1>
              <p class="mt-1 text-sm text-ink-500 max-w-prose">
                {{ hasForms && !isError ? $t('dashboard.trash.count_summary', totalCount, { count: totalCount }) : $t('dashboard.trash.subtitle') }}
              </p>
            </div>
          </div>

          <ClientOnly>
            <div v-if="hasForms && !isError" class="flex items-center gap-2 sm:flex-shrink-0">
              <UButton
                color="neutral"
                variant="outline"
                size="md"
                icon="i-heroicons-arrow-uturn-left"
                :label="$t('dashboard.trash.restore_all')"
                :loading="isBulkRestoring"
                :disabled="isBulkBusy"
                data-testid="trash-restore-all"
                @click="askRestoreAll"
              />
              <UButton
                color="error"
                variant="soft"
                size="md"
                icon="i-heroicons-trash"
                :label="$t('dashboard.trash.empty_trash')"
                :loading="isBulkForceDeleting"
                :disabled="isBulkBusy"
                data-testid="trash-empty"
                @click="askEmptyTrash"
              />
            </div>
          </ClientOnly>
        </header>

        <ClientOnly>
          <!-- An active search must remain editable even when no forms match. -->
          <section
            v-if="hasForms || isSearching"
            class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <UInput
              v-model="search"
              :dir="fieldDir(search)"
              :placeholder="$t('dashboard.trash.search_placeholder')"
              icon="i-heroicons-magnifying-glass"
              size="md"
              :ui="{ root: 'w-full sm:w-72' }"
              data-testid="trash-search-input"
            />
            <div class="flex items-center gap-2 sm:flex-shrink-0">
              <USelect
                v-model="sortBy"
                :items="sortItems"
                value-key="value"
                icon="i-heroicons-bars-arrow-down"
                size="md"
                :ui="{ base: 'min-w-[10.5rem]' }"
                :aria-label="$t('dashboard.forms.sort.label')"
                data-testid="trash-sort-select"
              />
            </div>
          </section>

          <!-- Selection bar: select-all + bulk actions -->
          <section
            v-if="hasForms && !isError"
            class="surface-panel mb-4 flex flex-wrap items-center gap-3 rounded-xl px-4 py-2.5"
            data-testid="trash-selection-bar"
          >
            <UCheckbox
              :model-value="selectAllState"
              :label="$t('dashboard.trash.select_all')"
              data-testid="trash-select-all"
              @update:model-value="toggleSelectAll"
            />
            <span v-if="someSelected" class="text-sm text-ink-500" data-testid="trash-selected-count">
              {{ $t('dashboard.trash.selected_count', selectedSlugs.length, { count: selectedSlugs.length }) }}
            </span>
            <div v-if="someSelected" class="ms-auto flex items-center gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                :label="$t('dashboard.trash.clear_selection')"
                data-testid="trash-clear-selection"
                @click="clearSelection"
              />
              <UButton
                color="primary"
                variant="soft"
                size="sm"
                icon="i-heroicons-arrow-uturn-left"
                :label="$t('dashboard.trash.restore_selected')"
                :loading="isBulkRestoring"
                :disabled="isBulkBusy"
                data-testid="trash-restore-selected"
                @click="restoreSelected"
              />
              <UButton
                color="error"
                variant="soft"
                size="sm"
                icon="i-heroicons-trash"
                :label="$t('dashboard.trash.delete_selected')"
                :loading="isBulkForceDeleting"
                :disabled="isBulkBusy"
                data-testid="trash-delete-selected"
                @click="askDeleteSelected"
              />
            </div>
          </section>

          <DashboardErrorState
            v-if="isError"
            :title="$t('dashboard.trash.load_error')"
            :loading="isFetching"
            data-testid="trash-load-error"
            @retry="refetch"
          />

          <!-- Empty state (no trashed forms at all) -->
          <div
            v-else-if="showEmptyState"
            class="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-ink-200 bg-ink-50/40 py-16 text-center"
            data-testid="trash-empty-state"
          >
            <UIcon name="i-heroicons-trash" class="h-10 w-10 text-ink-300" />
            <h2 class="text-lg font-semibold text-ink-800">
              {{ $t('dashboard.trash.empty_state_title') }}
            </h2>
            <p class="max-w-md text-sm text-ink-500">
              {{ $t('dashboard.trash.empty_state_body') }}
            </p>
          </div>

          <!-- Loading skeletons -->
          <div
            v-else-if="isInitialLoading"
            class="grid grid-cols-1 gap-3"
            data-testid="trash-loading-skeletons"
          >
            <FormCardSkeleton v-for="n in 4" :key="`trash-skeleton-${n}`" />
          </div>

          <!-- No search results -->
          <div
            v-else-if="showNoResults"
            class="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-ink-200 bg-ink-50/40 py-16 text-center"
            data-testid="trash-no-results"
          >
            <UIcon name="i-heroicons-magnifying-glass" class="h-10 w-10 text-ink-300" />
            <h2 class="text-lg font-semibold text-ink-800">
              {{ $t('dashboard.trash.no_results_title') }}
            </h2>
            <p class="max-w-md text-sm text-ink-500">
              {{ $t('dashboard.trash.no_results_body') }}
            </p>
          </div>

          <!-- List -->
          <div
            v-else
            class="flex flex-col gap-3"
            data-testid="trash-list"
          >
            <TrashedFormCard
              v-for="form in forms"
              :key="form.id"
              :form="form"
              :selected="isSelected(form.slug)"
              @update:selected="(value) => setSelected(form.slug, value)"
              @force-delete-requested="askConfirmForceDelete"
            />
          </div>

          <div
            v-if="hasNextPage && !isError"
            class="mt-6 flex justify-center"
          >
            <UButton
              color="neutral"
              variant="outline"
              :loading="isFetchingNextPage"
              :label="$t('dashboard.forms.load_more')"
              data-testid="trash-load-more"
              @click="() => fetchNextPage()"
            />
          </div>
        </ClientOnly>

        <!-- Single permanent-delete confirmation -->
        <UModal
          v-model:open="confirmOpen"
          :title="$t('dashboard.trash.confirm_title')"
          data-testid="trash-confirm-modal"
        >
          <template #content>
            <div class="p-6 flex flex-col gap-4">
              <h2 class="text-lg font-semibold">{{ $t('dashboard.trash.confirm_title') }}</h2>
              <p class="text-sm text-ink-500">
                {{ $t('dashboard.trash.confirm_body', { title: pendingForceDelete?.title }) }}
              </p>
              <div class="flex justify-end gap-2">
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="$t('dashboard.trash.cancel')"
                  data-testid="trash-confirm-cancel"
                  @click="cancelForceDelete"
                />
                <UButton
                  color="error"
                  :loading="isForceDeleting"
                  :label="$t('dashboard.trash.delete_forever')"
                  data-testid="trash-confirm-delete"
                  @click="performForceDelete"
                />
              </div>
            </div>
          </template>
        </UModal>

        <!-- Bulk / global confirmation (delete selected, empty trash, restore all) -->
        <UModal
          v-model:open="bulkConfirmOpen"
          :title="bulkConfirm.title"
          data-testid="trash-bulk-confirm-modal"
        >
          <template #content>
            <div class="p-6 flex flex-col gap-4">
              <h2 class="text-lg font-semibold">{{ bulkConfirm.title }}</h2>
              <p class="text-sm text-ink-500">{{ bulkConfirm.body }}</p>
              <div class="flex justify-end gap-2">
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="$t('dashboard.trash.cancel')"
                  data-testid="trash-bulk-cancel"
                  @click="bulkConfirmOpen = false"
                />
                <UButton
                  :color="bulkConfirm.color"
                  :loading="isBulkBusy"
                  :label="bulkConfirm.confirmLabel"
                  data-testid="trash-bulk-confirm"
                  @click="bulkConfirm.action"
                />
              </div>
            </div>
          </template>
        </UModal>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import TrashedFormCard from '~/components/pages/trash/TrashedFormCard.vue'
import FormCardSkeleton from '~/components/pages/home/FormCardSkeleton.vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'
import { formsApi } from '~/api/forms'
import {
  useTrashedForms,
  useForceDeleteFormMutation,
  useBulkRestoreFormsMutation,
  useBulkForceDeleteFormsMutation,
} from '~/composables/query/forms/useTrashedForms.js'
import { useSignedAllowanceToasts } from '~/composables/useSignedAllowance'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const { isRtl } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('dashboard.trash.title') }])
const alert = useAlert()
const { current: workspace } = useCurrentWorkspace()
const workspaceId = computed(() => workspace.value?.id ?? null)
const { announce: announceSignedAllowance } = useSignedAllowanceToasts()

// Filters
const search = ref('')
const sortBy = ref('recent')
const sortItems = computed(() => [
  { label: t('dashboard.forms.sort.label') + ': ' + t('dashboard.trash.sort_recent'), value: 'recent' },
  { label: t('dashboard.forms.sort.label') + ': ' + t('dashboard.trash.sort_oldest'), value: 'oldest' },
  { label: t('dashboard.forms.sort.label') + ': ' + t('dashboard.trash.sort_name'), value: 'name' },
])

const {
  forms,
  data: trashedData,
  isLoading,
  isFetching,
  isError,
  refetch,
  isFetchingNextPage,
  hasNextPage,
  fetchNextPage,
} = useTrashedForms(workspaceId, { search, sort: sortBy })

const totalCount = computed(() => trashedData.value?.pages?.[0]?.meta?.total ?? forms.value.length)
const hasForms = computed(() => totalCount.value > 0 || forms.value.length > 0)
const isSearching = computed(() => search.value.trim() !== '')
const isInitialLoading = computed(() => isLoading.value && forms.value.length === 0)
const showEmptyState = computed(
  () => !isError.value && !isInitialLoading.value && forms.value.length === 0 && !isSearching.value,
)
const showNoResults = computed(
  () => !isError.value && !isInitialLoading.value && forms.value.length === 0 && isSearching.value,
)

// ---- Selection ----
const selectedSlugs = ref([])
const selectedRecords = ref({})
let selectionGeneration = 0
watch([workspaceId, () => JSON.stringify(selectedSlugs.value)], () => { selectionGeneration += 1 }, { flush: 'sync' })
const isSelected = (slug) => selectedSlugs.value.includes(slug)
const setSelected = (slug, value) => {
  if (value) {
    const form = forms.value.find(form => form.slug === slug)
    selectedRecords.value[slug] = { id: form?.id, definition_revision: form?.definition_revision }
    if (!selectedSlugs.value.includes(slug)) selectedSlugs.value = [...selectedSlugs.value, slug]
  } else {
    selectedSlugs.value = selectedSlugs.value.filter((s) => s !== slug)
    delete selectedRecords.value[slug]
  }
}
const clearSelection = () => {
  selectedSlugs.value = []
  selectedRecords.value = {}
}
const someSelected = computed(() => selectedSlugs.value.length > 0)
const allSelected = computed(
  () => forms.value.length > 0 && forms.value.every((f) => selectedSlugs.value.includes(f.slug)),
)
const selectAllState = computed(() =>
  someSelected.value && !allSelected.value ? 'indeterminate' : allSelected.value,
)
const toggleSelectAll = (value) => {
  if (value) {
    selectedSlugs.value = forms.value.map((f) => f.slug)
    selectedRecords.value = Object.fromEntries(forms.value.map(form => [
      form.slug, { id: form.id, definition_revision: form.definition_revision },
    ]))
  } else {
    clearSelection()
  }
}

// Prune selection when the visible list changes (filters / pagination /
// optimistic removals) so stale slugs never linger in a bulk request.
watch(forms, (list) => {
  const visible = new Set(list.map((f) => f.slug))
  selectedSlugs.value = selectedSlugs.value.filter((slug) => visible.has(slug))
})
// Reset selection outright when the search term changes.
watch(search, () => clearSelection())

// ---- Single permanent-delete confirmation ----
const confirmOpen = ref(false)
const pendingForceDelete = ref(null)
const deleting = ref(false)
const { mutateAsync: forceDeleteMutation, isPending: deletePending } = useForceDeleteFormMutation()
const isForceDeleting = computed(() => deleting.value || deletePending.value)

const askConfirmForceDelete = (form) => {
  pendingForceDelete.value = { ...form }
  confirmOpen.value = true
}
const cancelForceDelete = () => {
  confirmOpen.value = false
  pendingForceDelete.value = null
}
const performForceDelete = async () => {
  if (isForceDeleting.value) return
  const form = pendingForceDelete.value
  if (!form?.slug) {
    cancelForceDelete()
    return
  }
  deleting.value = true
  try {
    await forceDeleteMutation({ slug: form.slug, expectedRevision: form.definition_revision })
    if (pendingForceDelete.value !== form) return
    alert.success(t('dashboard.toasts.force_deleted'))
  } catch (err) {
    if (pendingForceDelete.value !== form) return
    const serverMessage = err?.data?.message || err?.response?._data?.message
    const fallback = t('dashboard.toasts.force_deleted_error')
    alert.error(serverMessage || fallback, 5000)
  } finally {
    deleting.value = false
    if (pendingForceDelete.value === form) cancelForceDelete()
  }
}

// ---- Bulk mutations ----
const { mutateAsync: bulkRestoreMutation, isPending: isBulkRestoring } = useBulkRestoreFormsMutation()
const { mutateAsync: bulkForceDeleteMutation, isPending: isBulkForceDeleting } =
  useBulkForceDeleteFormsMutation()
const selectingAll = ref(false)
const isBulkBusy = computed(() => selectingAll.value || isBulkRestoring.value || isBulkForceDeleting.value)

function selectedTarget() {
  const slugs = [...selectedSlugs.value]
  return {
    workspaceId: workspaceId.value, slugs,
    expectedRevisions: Object.fromEntries(slugs.map(slug => [
      selectedRecords.value[slug]?.id, selectedRecords.value[slug]?.definition_revision,
    ])),
  }
}

const runBulkRestore = async (target, expectedCount) => {
  if (target.workspaceId !== workspaceId.value) return
  const generation = selectionGeneration
  try {
    const result = await bulkRestoreMutation(target)
    if (generation !== selectionGeneration) return
    const count = result?.restored ?? expectedCount
    if (result?.skipped) alert.warning(t('dashboard.bulk.partial', { updated: count, failed: result.skipped }))
    else alert.success(t('dashboard.toasts.restored_bulk', count, { count }))
    // Restored forms that are live and collect signatures: one summary of
    // what the account's signed documents allow, and the next step when low.
    if (result?.signed_allowance) {
      announceSignedAllowance({
        payload: result.signed_allowance,
        workspace: workspace.value,
        publishedCount: count,
        signatureCount: Array.isArray(result.signature_form_ids) ? result.signature_form_ids.length : 1,
        surface: 'trash_bulk_restore',
        action: 'restore',
      })
    }
    clearSelection()
  } catch (error) {
    if (generation !== selectionGeneration) return
    alert.error(error?.data?.message || t('dashboard.toasts.bulk_error'))
  }
}
const runBulkForceDelete = async (target, expectedCount) => {
  if (target.workspaceId !== workspaceId.value) return
  const generation = selectionGeneration
  try {
    const result = await bulkForceDeleteMutation(target)
    if (generation !== selectionGeneration) return
    const count = result?.deleted ?? expectedCount
    if (result?.skipped) alert.warning(t('dashboard.bulk.partial', { updated: count, failed: result.skipped }))
    else alert.success(t('dashboard.toasts.force_deleted_bulk', count, { count }))
    clearSelection()
  } catch (error) {
    if (generation !== selectionGeneration) return
    alert.error(error?.data?.message || t('dashboard.toasts.bulk_error'))
  }
}

// Restore-selected acts immediately (non-destructive); destructive actions
// route through the shared bulk-confirm modal.
const restoreSelected = () => {
  if (!someSelected.value) return
  runBulkRestore(selectedTarget(), selectedSlugs.value.length)
}

const bulkConfirmOpen = ref(false)
const bulkConfirm = reactive({
  title: '',
  body: '',
  confirmLabel: '',
  color: 'error',
  action: () => {},
})

const openBulkConfirm = ({ title, body, confirmLabel, color, action }) => {
  bulkConfirm.title = title
  bulkConfirm.body = body
  bulkConfirm.confirmLabel = confirmLabel
  bulkConfirm.color = color
  let submitting = false
  const confirm = async () => {
    if (submitting || !bulkConfirmOpen.value || bulkConfirm.action !== confirm) return
    submitting = true
    try {
      await action()
      if (bulkConfirm.action === confirm) bulkConfirmOpen.value = false
    } finally {
      submitting = false
    }
  }
  bulkConfirm.action = confirm
  bulkConfirmOpen.value = true
}

const askDeleteSelected = () => {
  const target = selectedTarget()
  const count = selectedSlugs.value.length
  if (count === 0) return
  openBulkConfirm({
    title: t('dashboard.trash.confirm_bulk_delete_title'),
    body: t('dashboard.trash.confirm_bulk_delete_body', count, { count }),
    confirmLabel: t('dashboard.trash.confirm_delete'),
    color: 'error',
    action: () => runBulkForceDelete(target, count),
  })
}

const prepareAll = (confirm) => {
  if (isBulkBusy.value) return
  const selectedWorkspaceId = workspaceId.value
  const generation = selectionGeneration
  selectingAll.value = true
  return formsApi.trashed(selectedWorkspaceId, { query: { selection: true } })
    .then((response) => {
      if (generation !== selectionGeneration) return
      confirm({
        workspaceId: selectedWorkspaceId, slugs: 'all',
        expectedRevisions: response.expected_revisions,
      }, response.total)
    })
    .catch(error => {
      if (generation === selectionGeneration) alert.error(error?.data?.message || t('dashboard.toasts.bulk_error'))
    })
    .finally(() => { selectingAll.value = false })
}

const askEmptyTrash = () => prepareAll((target, count) => {
  openBulkConfirm({
    title: t('dashboard.trash.confirm_empty_title'),
    body: isSearching.value
      ? t('dashboard.trash.confirm_empty_filtered_body')
      : t('dashboard.trash.confirm_empty_body', count, { count }),
    confirmLabel: t('dashboard.trash.confirm_delete'),
    color: 'error',
    action: () => runBulkForceDelete(target, count),
  })
})

const askRestoreAll = () => prepareAll((target, count) => {
  openBulkConfirm({
    title: t('dashboard.trash.confirm_restore_all_title'),
    body: isSearching.value
      ? t('dashboard.trash.confirm_restore_all_filtered_body')
      : t('dashboard.trash.confirm_restore_all_body', count, { count }),
    confirmLabel: t('dashboard.trash.confirm_restore'),
    color: 'primary',
    action: () => runBulkRestore(target, count),
  })
})

watch(workspaceId, () => {
  clearSelection()
  bulkConfirmOpen.value = false
  cancelForceDelete()
}, { flush: 'sync' })
onBeforeUnmount(() => {
  selectionGeneration += 1
  pendingForceDelete.value = null
})

useOpnSeoMeta({
  title: t('dashboard.trash.title'),
})
</script>
