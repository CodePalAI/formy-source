<template>
  <BackofficeListShell
    :title="t('admin.backoffice.nav.forms')"
    :description="t('admin.backoffice.forms.description')"
    :data="data"
    :is-loading="isLoading"
    :is-fetching="isFetching"
    :is-filtered="isFiltered"
    :per-page="filters.per_page"
    :error="error"
    :segments="segments"
    :segment-filters="filters"
    :toggleable-columns="toggleableColumns"
    :is-column-visible="isVisible"
    :hidden-count="hiddenCount"
    :density="density"
    exportable
    :is-exporting="isExporting"
    :export-progress="exportProgress"
    :auto-refresh="autoRefresh"
    @update:page="(p) => (filters.page = p)"
    @update:per-page="(size) => (filters.per_page = size)"
    @update:density="setDensity"
    @update:auto-refresh="(value) => (autoRefresh = value)"
    @apply-segment="applySegment"
    @toggle-column="toggle"
    @show-all-columns="showAll"
    @export="exportCsv"
    @refresh="refetch"
    @clear-filters="reset"
  >
    <template #filters>
      <!--
        A scoped list that renders as an unscoped one is worse than no filter
        at all, so the scope leads the filter row and names the workspace
        rather than echoing an opaque id.
      -->
      <UButton
        v-if="workspaceScope"
        data-testid="workspace-scope"
        color="primary"
        variant="soft"
        icon="i-heroicons-building-office-2"
        trailing-icon="i-heroicons-x-mark"
        :aria-label="t('admin.backoffice.forms.scope_clear')"
        :title="t('admin.backoffice.forms.scope_clear')"
        class="max-w-64"
        @click="clearWorkspaceScope"
      >
        <span class="truncate">{{ workspaceScope.label }}</span>
      </UButton>
      <!--
        The same treatment for a creator scope, which is how the users tab
        hands an operator "everything this person built".
      -->
      <UButton
        v-if="creatorScope"
        data-testid="creator-scope"
        color="primary"
        variant="soft"
        icon="i-heroicons-user"
        trailing-icon="i-heroicons-x-mark"
        :aria-label="t('admin.backoffice.forms.scope_clear_creator')"
        :title="t('admin.backoffice.forms.scope_clear_creator')"
        class="max-w-64"
        @click="clearCreatorScope"
      >
        <span class="truncate">{{ creatorScope.label }}</span>
      </UButton>
      <UInput
        v-model="filters.q"
        :dir="fieldDir(filters.q)"
        icon="i-heroicons-magnifying-glass"
        :placeholder="t('admin.backoffice.forms.search_placeholder')"
        :aria-label="t('admin.backoffice.forms.search_placeholder')"
        class="min-w-64"
      />
      <USelect
        v-model="filters.state"
        :items="stateOptions"
        :aria-label="t('admin.backoffice.forms.col_state')"
      />
      <USelect
        v-model="filters.visibility"
        :items="visibilityOptions"
        :aria-label="t('admin.backoffice.forms.col_visibility')"
      />
      <USelect
        v-model="filters.usage"
        :items="usageOptions"
        :aria-label="t('admin.backoffice.forms.usage_filter_label')"
      />
      <USelect
        v-model="filters.sort"
        :items="sortOptions"
        :aria-label="t('admin.backoffice.list.sort_label')"
      />
    </template>

    <template #table="{ rows }">
      <UTable
        v-model:column-visibility="columnVisibility"
        :data="rows"
        :columns="tableColumns"
      >
        <template #title-cell="{ row }">
          <div class="flex min-w-0 max-w-[22rem] flex-col">
            <NuxtLink
              :to="`/admin/forms/${row.original.slug}`"
              data-testid="form-title-link"
              class="truncate font-medium text-primary-600 hover:underline dark:text-primary-400"
              :class="row.original.deleted_at ? 'line-through decoration-1' : ''"
              :title="row.original.title || row.original.slug"
            >
              <span v-if="hasTitle(row.original)">{{ row.original.title }}</span>
              <span
                v-else
                class="italic text-neutral-500 dark:text-neutral-400"
              >{{ t('admin.backoffice.forms.untitled') }}</span>
            </NuxtLink>
            <code
              class="truncate text-xs text-neutral-500"
              dir="ltr"
            >{{ row.original.slug }}</code>
          </div>
        </template>
        <template #workspace-cell="{ row }">
          <NuxtLink
            v-if="row.original.workspace?.name"
            :to="`/admin/workspaces?q=${encodeURIComponent(row.original.workspace.name)}`"
            class="block max-w-[12rem] truncate text-xs text-primary-600 hover:underline dark:text-primary-400"
            :title="row.original.workspace.name"
          >
            {{ row.original.workspace.name }}
          </NuxtLink>
          <span
            v-else
            class="text-xs text-neutral-500"
          >{{ t('admin.backoffice.form_view.meta_missing') }}</span>
        </template>
        <template #creator-cell="{ row }">
          <NuxtLink
            v-if="row.original.creator?.email"
            :to="`/admin/lookup?identifier=${encodeURIComponent(row.original.creator.email)}`"
            class="block max-w-[14rem] truncate text-xs text-primary-600 hover:underline dark:text-primary-400"
            dir="ltr"
            :title="row.original.creator.email"
          >
            {{ row.original.creator.email }}
          </NuxtLink>
          <span
            v-else
            class="text-xs text-neutral-500"
          >{{ t('admin.backoffice.form_view.meta_missing') }}</span>
        </template>
        <template #status-cell="{ row }">
          <div class="flex min-w-0 flex-col gap-1">
            <UBadge
              :color="statusMeta(row.original).color"
              variant="subtle"
              size="sm"
              class="w-fit"
              data-testid="form-status"
            >
              {{ statusMeta(row.original).label }}
            </UBadge>
            <span
              v-if="statusMeta(row.original).hint"
              data-testid="form-status-hint"
              class="max-w-[16rem] truncate text-xs text-neutral-500"
              :title="statusMeta(row.original).hint"
            >{{ statusMeta(row.original).hint }}</span>
          </div>
        </template>
        <template #views-cell="{ row }">
          <span
            data-testid="form-views"
            class="font-mono text-sm tabular-nums"
            :class="row.original.views_count ? 'text-neutral-700 dark:text-neutral-300' : 'text-neutral-400 dark:text-neutral-400'"
            dir="ltr"
          >{{ formatNumber(row.original.views_count) }}</span>
        </template>
        <template #submissions-cell="{ row }">
          <span
            data-testid="form-submissions"
            class="font-mono text-sm tabular-nums"
            :class="row.original.submissions_count ? 'text-neutral-700 dark:text-neutral-300' : 'text-neutral-400 dark:text-neutral-400'"
            dir="ltr"
          >{{ formatNumber(row.original.submissions_count) }}</span>
        </template>
        <template #created_at-cell="{ row }">
          <span
            class="font-mono text-xs text-neutral-500"
            dir="ltr"
          >{{ formatDate(row.original.created_at) }}</span>
        </template>
        <template #updated_at-cell="{ row }">
          <span
            class="font-mono text-xs text-neutral-500"
            dir="ltr"
          >{{ formatDate(row.original.updated_at) }}</span>
        </template>
      </UTable>
    </template>
  </BackofficeListShell>
</template>

<script setup>
import { parseTimestamp } from '~/lib/timestamps.js'
import { fieldDir } from '~/lib/bidi.js'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { computed, onMounted, ref } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeForms } from '~/composables/query/useBackoffice.js'
import { withSortableHeaders } from '~/lib/backoffice/columns.js'
import { formEffectiveState, formStatusColor, formStatusLabel } from '~/lib/backoffice/forms.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

const { t } = useI18n()

const defaultFilters = {
  q: '',
  state: 'active',
  visibility: 'all',
  usage: 'all',
  // Declared here even though no control writes it directly: the deep links
  // from the Workspaces and Overview tabs carry a workspace scope, and
  // `useBackofficeFilters` only round-trips keys it knows about.
  //
  // The key is `workspace`, not `workspace_id`, on purpose. `useCurrentWorkspace`
  // — pulled in app-wide by the global navbar — treats `?workspace_id=` as a
  // request to switch the *customer* workspace and deletes it from the URL as
  // soon as the id matches one the operator belongs to. A scope pinned to that
  // key therefore survives in memory but evaporates from a shared or reloaded
  // link. `?workspace_id=` is still accepted below as a legacy alias.
  workspace: '',
  // Legacy alias, declared only so the mirror-back strips it from the URL: a
  // lingering `?workspace_id=` would resurrect a scope the operator cleared.
  workspace_id: '',
  // Same story for the creator scope the users tab links in with: URL-facing
  // `creator`, mapped to the API's `creator_id` below.
  creator: '',
  sort: 'newest',
  page: 1,
  per_page: 25,
}

const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters)

// Migrated synchronously during setup so the first request already carries the
// scope: `scopedWorkspaceId` reads `filters`, not the deferred `params` copy.
if (filters.workspace_id) {
  if (!filters.workspace) filters.workspace = filters.workspace_id
  filters.workspace_id = ''
}

// A hand-edited or stale workspace scope in the URL should degrade to "no
// scope", not turn the whole page into a 422 error state.
const scopedWorkspaceId = computed(() => {
  const parsed = Number(filters.workspace)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
})

// Same degradation rule as the workspace scope: a junk `?creator=` narrows
// nothing rather than turning the page into a 422.
const scopedCreatorId = computed(() => {
  const parsed = Number(filters.creator)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
})

const queryParams = computed(() => {
  const next = { ...params.value }
  // `workspace` and `creator` are the URL-facing names; the API takes ids.
  delete next.workspace
  delete next.workspace_id
  delete next.creator
  if (scopedWorkspaceId.value !== null) next.workspace_id = scopedWorkspaceId.value
  if (scopedCreatorId.value !== null) next.creator_id = scopedCreatorId.value
  return next
})

// Declared before the query: the interval is read as the query is created.
const autoRefresh = ref(false)

const { data, isLoading, isFetching, error, refetch } = useBackofficeForms(queryParams, {
  refetchInterval: computed(() => (autoRefresh.value ? 30000 : false)),
  refetchIntervalInBackground: false,
})

// The server echoes the scope back because the rows cannot name the workspace
// when the filter matches nothing — which is exactly when the operator most
// needs to know the list is narrowed.
const workspaceScope = computed(() => {
  if (scopedWorkspaceId.value === null) return null

  const name = data.value?.meta?.scope?.workspace?.name

  return {
    id: scopedWorkspaceId.value,
    name: name || null,
    label: name
      ? t('admin.backoffice.forms.scope_workspace', { name })
      : t('admin.backoffice.forms.scope_workspace_unknown', { id: scopedWorkspaceId.value }),
  }
})

function clearWorkspaceScope() {
  filters.workspace = defaultFilters.workspace
}

const creatorScope = computed(() => {
  if (scopedCreatorId.value === null) return null

  const creator = data.value?.meta?.scope?.creator
  const name = creator?.name || creator?.email

  return {
    id: scopedCreatorId.value,
    name: name || null,
    label: name
      ? t('admin.backoffice.forms.scope_creator', { name })
      : t('admin.backoffice.forms.scope_creator_unknown', { id: scopedCreatorId.value }),
  }
})

function clearCreatorScope() {
  filters.creator = defaultFilters.creator
}

const stateOptions = computed(() => [
  { label: t('admin.backoffice.forms.state_active'), value: 'active' },
  { label: t('admin.backoffice.forms.state_trashed'), value: 'trashed' },
  { label: t('admin.backoffice.forms.state_all'), value: 'all' },
])

const visibilityOptions = computed(() => [
  { label: t('admin.backoffice.forms.visibility_all'), value: 'all' },
  { label: t('admin.backoffice.forms.visibility_public'), value: 'public' },
  { label: t('admin.backoffice.forms.visibility_draft'), value: 'draft' },
  { label: t('admin.backoffice.forms.visibility_closed'), value: 'closed' },
])

const usageOptions = computed(() => [
  { label: t('admin.backoffice.forms.usage_all'), value: 'all' },
  { label: t('admin.backoffice.forms.usage_with_submissions'), value: 'with_submissions' },
  { label: t('admin.backoffice.forms.usage_without_submissions'), value: 'without_submissions' },
])

const sortOptions = computed(() => [
  { label: t('admin.backoffice.list.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.list.sort_oldest'), value: 'oldest' },
  { label: t('admin.backoffice.forms.sort_title'), value: 'title' },
  { label: t('admin.backoffice.forms.sort_title_desc'), value: 'title_desc' },
  { label: t('admin.backoffice.forms.sort_updated'), value: 'updated' },
  { label: t('admin.backoffice.forms.sort_updated_oldest'), value: 'updated_oldest' },
  { label: t('admin.backoffice.forms.sort_views'), value: 'views' },
  { label: t('admin.backoffice.forms.sort_views_asc'), value: 'views_asc' },
  { label: t('admin.backoffice.forms.sort_submissions'), value: 'submissions' },
  { label: t('admin.backoffice.forms.sort_submissions_asc'), value: 'submissions_asc' },
])

const columns = computed(() => [
  { accessorKey: 'title', header: t('admin.backoffice.forms.col_title'), sort: { asc: 'title', desc: 'title_desc' }, alwaysVisible: true },
  { accessorKey: 'workspace', header: t('admin.backoffice.forms.col_workspace'), sort: { asc: 'workspace', desc: 'workspace_desc' } },
  { accessorKey: 'creator', header: t('admin.backoffice.forms.col_creator'), sort: { asc: 'creator', desc: 'creator_desc' } },
  { accessorKey: 'status', header: t('admin.backoffice.forms.col_status'), sort: { asc: 'visibility', desc: 'visibility_desc' } },
  { accessorKey: 'views', header: t('admin.backoffice.forms.col_views'), sort: { asc: 'views_asc', desc: 'views' } },
  { accessorKey: 'submissions', header: t('admin.backoffice.forms.col_submissions'), sort: { asc: 'submissions_asc', desc: 'submissions' } },
  { accessorKey: 'created_at', header: t('admin.backoffice.forms.col_created'), sort: { asc: 'oldest', desc: 'newest' } },
  { accessorKey: 'updated_at', header: t('admin.backoffice.forms.col_updated'), sort: { asc: 'updated_oldest', desc: 'updated' } },
])
const {
  density,
  load: loadPrefs,
  columnVisibility,
  toggleableColumns,
  hiddenCount,
  isVisible,
  toggle,
  showAll,
  setDensity,
} = useBackofficeTablePrefs('forms', columns)

onMounted(loadPrefs)

const tableColumns = computed(() => withSortableHeaders(columns.value, {
  current: () => filters.sort,
  onSort: (key) => {
    filters.sort = key || 'newest'
  },
}))

const segments = computed(() => [
  {
    id: 'public',
    label: t('admin.backoffice.forms.visibility_public'),
    icon: 'i-heroicons-globe-alt',
    patch: { visibility: 'public' },
  },
  {
    id: 'draft',
    label: t('admin.backoffice.forms.visibility_draft'),
    icon: 'i-heroicons-pencil-square',
    patch: { visibility: 'draft' },
  },
  {
    id: 'closed',
    label: t('admin.backoffice.forms.visibility_closed'),
    icon: 'i-heroicons-lock-closed',
    patch: { visibility: 'closed' },
  },
  {
    id: 'unused',
    label: t('admin.backoffice.forms.segment_unused'),
    icon: 'i-heroicons-signal-slash',
    patch: { usage: 'without_submissions' },
  },
  {
    id: 'trashed',
    label: t('admin.backoffice.forms.state_trashed'),
    icon: 'i-heroicons-trash',
    patch: { state: 'trashed' },
  },
])

function applySegment(segment) {
  const isActive = Object.entries(segment.patch).every(
    ([key, value]) => String(filters[key] ?? '') === String(value),
  )

  for (const [key, value] of Object.entries(segment.patch)) {
    filters[key] = isActive ? defaultFilters[key] : value
  }
}

const { run: runExport, isExporting, progress: exportProgress } = useBackofficeExport({
  fetchPage: (query) => backofficeApi.forms(query),
  columns: () => [
    { label: t('admin.backoffice.forms.col_title'), value: (row) => (hasTitle(row) ? row.title : '') },
    { label: t('admin.backoffice.forms.col_slug'), value: (row) => row.slug || '' },
    { label: t('admin.backoffice.forms.col_workspace'), value: (row) => row.workspace?.name || '' },
    { label: t('admin.backoffice.forms.col_creator'), value: (row) => row.creator?.email || '' },
    { label: t('admin.backoffice.forms.col_visibility'), value: (row) => visibilityLabel(row.visibility) },
    { label: t('admin.backoffice.forms.col_status'), value: (row) => statusMeta(row).label },
    // Raw integers, not `he-IL` formatted: a thousands separator turns the
    // cell into text the moment the CSV is opened in a spreadsheet.
    { label: t('admin.backoffice.forms.col_views'), value: (row) => Number(row.views_count ?? 0) },
    { label: t('admin.backoffice.forms.col_submissions'), value: (row) => Number(row.submissions_count ?? 0) },
    { label: t('admin.backoffice.forms.col_created'), value: (row) => row.created_at || '' },
    { label: t('admin.backoffice.forms.col_updated'), value: (row) => row.updated_at || '' },
  ],
  filename: 'formy-forms',
  onWarn: (cap) => useAlert().warning(t('admin.backoffice.table.export_truncated', { count: cap })),
})

function exportCsv() {
  runExport(queryParams.value)
    .then((result) => {
      if (result) useAlert().success(t('admin.backoffice.table.export_done', { count: result.rows }))
    })
    .catch((error) => {
      useAlert().error(error?.data?.message || t('admin.backoffice.table.export_error'))
    })
}

/**
 * The badge states the effective state (shared with every other surface that
 * shows one, see `lib/backoffice/forms.js`) and the hint states why it differs
 * from the raw visibility column.
 */
function statusMeta(row) {
  const state = formEffectiveState(row)
  const hints = []

  if (state !== (row.visibility || 'draft')) {
    hints.push(t('admin.backoffice.forms.status_hint_visibility', { value: visibilityLabel(row.visibility) }))
  }
  if (state === 'deleted' && row.deleted_at) {
    hints.push(t('admin.backoffice.forms.status_hint_deleted', { date: formatDay(row.deleted_at) }))
  }
  if (state === 'closed_by_date' && row.closes_at) {
    hints.push(t('admin.backoffice.forms.status_hint_closes_on', { date: formatDay(row.closes_at) }))
  } else if (state !== 'deleted' && row.closes_at) {
    hints.push(t('admin.backoffice.forms.status_hint_closing_on', { date: formatDay(row.closes_at) }))
  }
  if (row.max_submissions_count) {
    hints.push(t('admin.backoffice.forms.status_hint_limit', {
      count: formatNumber(row.submissions_count),
      max: formatNumber(row.max_submissions_count),
    }))
  }

  return {
    label: formStatusLabel(t, state),
    color: formStatusColor(state),
    hint: hints.join(' · '),
  }
}

function hasTitle(row) {
  return Boolean(typeof row?.title === 'string' ? row.title.trim() : row?.title)
}

function visibilityLabel(visibility) {
  return translateEnum(t, 'admin.backoffice.forms.visibility_', visibility)
}

// Zero is a fact worth reading — "no one has opened this form" — so it renders
// as a real 0 rather than the em dash used for genuinely absent values.
function formatNumber(value) {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  return Number.isFinite(parsed) ? new Intl.NumberFormat('he-IL').format(parsed) : '—'
}

function formatDate(iso) {
  return formatWith(iso, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function formatDay(iso) {
  return formatWith(iso, { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function formatWith(iso, options) {
  const date = parseTimestamp(iso)
  if (!date) return ''
  try {
    // Israel local time (Asia/Jerusalem); 'sv-SE' yields LTR "YYYY-MM-DD HH:MM".
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', ...options }).format(date)
  } catch {
    return iso
  }
}
</script>
