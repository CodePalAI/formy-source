<template>
  <div class="space-y-3">
    <!--
      Page components must render a single root ELEMENT (a leading comment also
      makes the root a fragment). nuxt.config.ts enables
      `pageTransition: { mode: 'out-in' }`, and Vue <Transition> cannot animate a
      fragment root: the leave callback never fires, so the next route never
      mounts and operators see a blank tab until they hard-refresh.
    -->
    <BackofficeListShell
      :title="t('admin.backoffice.nav.workspaces')"
      :description="t('admin.backoffice.workspaces.description')"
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
        <UInput
          v-model="filters.q"
          :dir="fieldDir(filters.q)"
          icon="i-heroicons-magnifying-glass"
          :placeholder="t('admin.backoffice.workspaces.search_placeholder')"
          :aria-label="t('admin.backoffice.workspaces.search_placeholder')"
          class="min-w-64 flex-1"
        />
        <!--
          Widths are explicit because the filter bar is a flex-wrap row and an
          unsized USelect claims a whole line to itself; five of them would push
          the table a screenful down.
        -->
        <USelect
          v-model="filters.plan"
          :items="planOptions"
          class="w-40"
          :aria-label="t('admin.backoffice.workspaces.col_plan')"
        />
        <USelect
          v-model="filters.usage"
          :items="usageOptions"
          class="w-40"
          :aria-label="t('admin.backoffice.workspaces.usage_label')"
        />
        <USelect
          v-model="filters.size"
          :items="sizeOptions"
          class="w-36"
          :aria-label="t('admin.backoffice.workspaces.size_label')"
        />
        <USelect
          v-model="filters.partner"
          :items="partnerOptions"
          class="w-44"
          aria-label="חיבור שותף"
        />
        <USelect
          v-model="filters.owner"
          :items="ownerOptions"
          class="w-40"
          :aria-label="t('admin.backoffice.workspaces.owner_label')"
        />
        <USelect
          v-model="filters.sort"
          :items="sortOptions"
          class="w-56"
          :aria-label="t('admin.backoffice.list.sort_label')"
        />
      </template>

      <template #table="{ rows }">
        <UTable
          v-model:column-visibility="columnVisibility"
          :data="rows"
          :columns="tableColumns"
        >
          <template #name-cell="{ row }">
            <!--
              The icon is an emoji and the name is usually Hebrew. Emoji are
              bidi-neutral, so on their own they get absorbed into the
              surrounding RTL run and drift to the wrong side of the name.
              `unicode-bidi: isolate` gives the icon its own embedding level
              (Tailwind's `isolate` utility is CSS `isolation`, a different
              property entirely — hence the inline style).
            -->
            <button
              type="button"
              class="group flex w-full min-w-0 max-w-[13rem] items-center gap-2 rounded text-start sm:max-w-xs focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none"
              :aria-label="t('admin.backoffice.workspaces.open_detail', { name: workspaceName(row.original) })"
              data-testid="workspace-open-detail"
              @click="openDetail(row.original)"
            >
              <span
                v-if="row.original.icon"
                class="shrink-0 text-base leading-none"
                style="unicode-bidi: isolate"
                aria-hidden="true"
              >{{ row.original.icon }}</span>
              <span class="min-w-0">
                <span
                  class="block truncate font-medium text-neutral-900 group-hover:text-primary-600 dark:text-neutral-100"
                  dir="auto"
                  :title="workspaceName(row.original)"
                >{{ workspaceName(row.original) }}</span>
                <span
                  class="block font-mono text-xs text-neutral-400"
                  dir="ltr"
                >{{ t('admin.backoffice.workspaces.workspace_id', { id: row.original.id }) }}</span>
              </span>
            </button>
          </template>

          <template #plan-cell="{ row }">
            <div class="flex flex-wrap items-center gap-1">
              <UBadge
                :color="planColor(row.original.plan)"
                variant="subtle"
                size="sm"
              >
                {{ planLabel(row.original.plan) }}
              </UBadge>
              <UBadge
                v-if="row.original.is_trialing"
                color="warning"
                variant="subtle"
                size="sm"
              >
                {{ t('admin.backoffice.workspaces.trial_badge') }}
              </UBadge>
              <UBadge
                v-if="row.original.is_yearly_plan"
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ t('admin.backoffice.workspaces.yearly_badge') }}
              </UBadge>
              <PartnerBadge :connections="row.original.partners" />
            </div>
          </template>

          <template #members_count-cell="{ row }">
            <button
              type="button"
              class="-mx-1 -my-1 inline-block min-w-6 rounded px-1 py-1 text-center tabular-nums hover:text-primary-600 dark:hover:text-primary-300 hover:underline focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none"
              :class="row.original.members_count ? 'text-neutral-900 dark:text-neutral-100' : 'text-neutral-400'"
              :aria-label="t('admin.backoffice.workspaces.members_aria', {
                count: row.original.members_count ?? 0,
                name: workspaceName(row.original),
              })"
              dir="ltr"
              @click="openDetail(row.original)"
            >
              {{ row.original.members_count ?? 0 }}
            </button>
          </template>

          <template #forms_count-cell="{ row }">
            <NuxtLink
              :to="formsLink(row.original)"
              class="-mx-1 -my-1 inline-block min-w-6 rounded px-1 py-1 text-center tabular-nums hover:text-primary-600 dark:hover:text-primary-300 hover:underline focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none"
              :class="row.original.forms_count ? 'text-neutral-900 dark:text-neutral-100' : 'text-neutral-400'"
              :aria-label="t('admin.backoffice.workspaces.forms_aria', {
                count: row.original.forms_count ?? 0,
                name: workspaceName(row.original),
              })"
              data-testid="workspace-forms-link"
              dir="ltr"
            >
              {{ row.original.forms_count ?? 0 }}
            </NuxtLink>
          </template>

          <template #owners-cell="{ row }">
            <div
              v-if="row.original.owners?.length"
              class="flex min-w-0 max-w-[12rem] flex-col"
            >
              <div
                v-for="owner in row.original.owners"
                :key="owner.id"
                class="flex min-w-0 flex-col"
              >
                <NuxtLink
                  :to="userLink(owner)"
                  class="truncate text-xs text-primary-600 dark:text-primary-400 hover:underline"
                  :aria-label="t('admin.backoffice.workspaces.owner_aria', { name: owner.name || owner.email })"
                  :title="owner.email"
                  dir="ltr"
                >
                  {{ owner.email }}
                </NuxtLink>
                <BackofficeUserPhone
                  :user="owner"
                  text-class="text-xs text-neutral-600 dark:text-neutral-300"
                />
              </div>
              <span
                v-if="hiddenOwners(row.original)"
                class="text-xs text-neutral-400"
              >{{ t('admin.backoffice.workspaces.owners_more', { count: hiddenOwners(row.original) }) }}</span>
            </div>
            <UBadge
              v-else
              color="warning"
              variant="subtle"
              size="sm"
            >
              {{ t('admin.backoffice.workspaces.no_owner') }}
            </UBadge>
          </template>

          <template #last_form_at-cell="{ row }">
            <span
              v-if="row.original.last_form_at"
              class="font-mono text-xs text-neutral-500"
              dir="ltr"
            >{{ formatDate(row.original.last_form_at) }}</span>
            <span
              v-else
              class="text-xs text-neutral-400"
            >{{ t('admin.backoffice.workspaces.never_used') }}</span>
          </template>

          <template #created_at-cell="{ row }">
            <span
              class="font-mono text-xs text-neutral-500"
              dir="ltr"
            >{{ formatDate(row.original.created_at) }}</span>
          </template>
        </UTable>
      </template>
    </BackofficeListShell>

    <UModal
      v-model:open="isDetailOpen"
      :ui="{ content: 'sm:max-w-2xl' }"
    >
      <template #header>
        <div class="flex min-w-0 items-center gap-2">
          <span
            v-if="selectedWorkspace?.icon"
            class="shrink-0 text-lg leading-none"
            style="unicode-bidi: isolate"
            aria-hidden="true"
          >{{ selectedWorkspace.icon }}</span>
          <div class="min-w-0">
            <h2
              class="truncate text-base font-semibold text-neutral-900 dark:text-neutral-100"
              dir="auto"
            >
              {{ selectedWorkspace ? workspaceName(selectedWorkspace) : '' }}
            </h2>
            <p class="text-xs text-neutral-500">
              {{ t('admin.backoffice.workspaces.detail_title') }}
            </p>
          </div>
        </div>
      </template>

      <template #body>
        <div
          v-if="isDetailLoading"
          class="space-y-2"
          data-testid="workspace-detail-loading"
        >
          <p class="sr-only">
            {{ t('admin.backoffice.workspaces.detail_loading') }}
          </p>
          <USkeleton
            v-for="n in 5"
            :key="n"
            class="h-8 w-full"
          />
        </div>

        <div
          v-else-if="detailError"
          class="space-y-3 text-center"
          data-testid="workspace-detail-error"
        >
          <p class="text-sm text-neutral-600 dark:text-neutral-300">
            {{ t('admin.backoffice.workspaces.detail_error') }}
          </p>
          <UButton
            color="neutral"
            variant="subtle"
            icon="i-heroicons-arrow-path"
            @click="refetchDetail()"
          >
            {{ t('admin.backoffice.list.retry') }}
          </UButton>
        </div>

        <div
          v-else-if="detail"
          class="space-y-5"
          data-testid="workspace-detail"
        >
          <section>
            <div class="mb-2 flex items-baseline justify-between gap-2">
              <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {{ t('admin.backoffice.workspaces.detail_members') }}
              </h3>
              <span
                v-if="detail.members?.length"
                class="text-xs text-neutral-500"
              >{{ t('admin.backoffice.workspaces.detail_showing', {
                shown: detail.members.length,
                total: detail.members_count ?? detail.members.length,
              }) }}</span>
            </div>
            <p
              v-if="!detail.members?.length"
              class="text-sm text-neutral-500"
            >
              {{ t('admin.backoffice.workspaces.detail_members_empty') }}
            </p>
            <!--
              Capped and scrollable: a 34-member workspace would otherwise push
              the forms section off the bottom of the drawer entirely.
            -->
            <ul
              v-else
              class="max-h-64 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800"
            >
              <li
                v-for="member in detail.members"
                :key="member.id"
                class="flex items-center justify-between gap-2 py-1.5"
              >
                <div class="flex min-w-0 flex-col">
                  <NuxtLink
                    :to="userLink(member)"
                    class="min-w-0 text-sm text-primary-600 dark:text-primary-400 hover:underline"
                    :aria-label="t('admin.backoffice.workspaces.owner_aria', { name: member.name || member.email })"
                  >
                    <span
                      class="block truncate"
                      dir="auto"
                    >{{ member.name || member.email }}</span>
                    <span
                      class="block truncate text-xs text-neutral-400"
                      dir="ltr"
                    >{{ member.email }}</span>
                  </NuxtLink>
                  <BackofficeUserPhone
                    :user="member"
                    text-class="text-xs text-neutral-600 dark:text-neutral-300"
                  />
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  <UBadge
                    v-if="member.is_blocked"
                    color="error"
                    variant="subtle"
                    size="sm"
                  >
                    {{ t('admin.backoffice.workspaces.member_blocked') }}
                  </UBadge>
                  <UBadge
                    v-else-if="member.is_verified === false"
                    color="warning"
                    variant="subtle"
                    size="sm"
                  >
                    {{ t('admin.backoffice.workspaces.member_unverified') }}
                  </UBadge>
                  <UBadge
                    :color="member.role === 'admin' ? 'primary' : 'neutral'"
                    variant="subtle"
                    size="sm"
                  >
                    {{ roleLabel(member.role) }}
                  </UBadge>
                </div>
              </li>
            </ul>
          </section>

          <section>
            <div class="mb-2 flex items-baseline justify-between gap-2">
              <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {{ t('admin.backoffice.workspaces.detail_forms') }}
              </h3>
              <span
                v-if="detail.forms?.length"
                class="text-xs text-neutral-500"
              >{{ t('admin.backoffice.workspaces.detail_showing', {
                shown: detail.forms.length,
                total: detail.forms_count ?? detail.forms.length,
              }) }}</span>
            </div>
            <p
              v-if="!detail.forms?.length"
              class="text-sm text-neutral-500"
            >
              {{ t('admin.backoffice.workspaces.detail_forms_empty') }}
            </p>
            <ul
              v-else
              class="max-h-64 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800"
            >
              <li
                v-for="form in detail.forms"
                :key="form.id"
                class="flex items-center justify-between gap-2 py-1.5"
              >
                <NuxtLink
                  :to="`/admin/forms/${form.slug}`"
                  class="min-w-0 text-sm text-primary-600 dark:text-primary-400 hover:underline"
                  :aria-label="t('admin.backoffice.workspaces.open_form', { title: form.title })"
                >
                  <span
                    class="block truncate"
                    dir="auto"
                  >{{ form.title }}</span>
                </NuxtLink>
                <div class="flex shrink-0 items-center gap-2">
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  >
                    {{ visibilityLabel(form.visibility) }}
                  </UBadge>
                  <span
                    class="font-mono text-xs text-neutral-400"
                    dir="ltr"
                  >{{ formatDate(form.created_at) }}</span>
                </div>
              </li>
            </ul>
            <!--
              The drawer caps at 100 forms and has no search of its own, so once
              an account is big enough to matter the operator needs the real
              list. The key is `workspace`, not `workspace_id`:
              useCurrentWorkspace (loaded app-wide by the navbar) reads
              `workspace_id` as a request to switch the operator's own
              workspace and strips it from the URL, which would drop the scope a
              few hundred ms after arrival — invisibly, and only for workspaces
              the operator happens to belong to.
            -->
            <NuxtLink
              v-if="detail.forms_count"
              :to="formsLink(detail)"
              class="mt-2 inline-block text-xs text-primary-600 dark:text-primary-400 hover:underline"
              :aria-label="t('admin.backoffice.workspaces.detail_forms_all_aria', { name: workspaceName(detail) })"
              data-testid="workspace-detail-forms-link"
            >
              {{ t('admin.backoffice.workspaces.detail_forms_all') }}
            </NuxtLink>
          </section>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import PartnerBadge from '~/components/backoffice/PartnerBadge.vue'
import { userPhone } from '~/lib/backoffice/phone.js'
import { fieldDir } from '~/lib/bidi.js'
import { parseTimestamp } from '~/lib/timestamps.js'
import { computed, onMounted, ref } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeWorkspace, useBackofficeWorkspaces } from '~/composables/query/useBackoffice.js'
import { withSortableHeaders } from '~/lib/backoffice/columns.js'
import { translateEnum } from '~/lib/backoffice/labels.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

const { t } = useI18n()

const defaultFilters = {
  q: '',
  plan: 'all',
  usage: 'all',
  size: 'all',
  owner: 'all',
  partner: 'all',
  sort: 'newest',
  page: 1,
  per_page: 25,
}

const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters)

// Declared before the query: the interval is read as the query is created.
const autoRefresh = ref(false)

const { data, isLoading, isFetching, error, refetch } = useBackofficeWorkspaces(params, {
  refetchInterval: computed(() => (autoRefresh.value ? 30000 : false)),
  refetchIntervalInBackground: false,
})

const planOptions = computed(() => [
  { label: t('admin.backoffice.workspaces.plan_all'), value: 'all' },
  { label: t('admin.backoffice.workspaces.plan_free'), value: 'free' },
  { label: t('admin.backoffice.workspaces.plan_lite'), value: 'lite' },
  { label: t('admin.backoffice.workspaces.plan_basic'), value: 'basic' },
  { label: t('admin.backoffice.workspaces.plan_pro'), value: 'pro' },
  { label: t('admin.backoffice.workspaces.plan_enterprise'), value: 'enterprise' },
  { label: t('admin.backoffice.workspaces.plan_trialing'), value: 'trialing' },
])

const usageOptions = computed(() => [
  { label: t('admin.backoffice.workspaces.usage_all'), value: 'all' },
  { label: t('admin.backoffice.workspaces.usage_active'), value: 'active' },
  { label: t('admin.backoffice.workspaces.usage_empty'), value: 'empty' },
])

const sizeOptions = computed(() => [
  { label: t('admin.backoffice.workspaces.size_all'), value: 'all' },
  { label: t('admin.backoffice.workspaces.size_solo'), value: 'solo' },
  { label: t('admin.backoffice.workspaces.size_team'), value: 'team' },
])

const partnerOptions = computed(() => [
  { label: 'כל החיבורים', value: 'all' },
  { label: 'עם חיבור שותף', value: 'any' },
  { label: 'Fireberry', value: 'fireberry' },
  { label: 'CashCow', value: 'cashcow' },
  { label: 'Morning', value: 'morning' },
  { label: 'בלי חיבור שותף', value: 'none' },
])

const ownerOptions = computed(() => [
  { label: t('admin.backoffice.workspaces.owner_all'), value: 'all' },
  { label: t('admin.backoffice.workspaces.owner_assigned'), value: 'assigned' },
  { label: t('admin.backoffice.workspaces.owner_unowned'), value: 'unowned' },
])

const sortOptions = computed(() => [
  { label: t('admin.backoffice.list.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.list.sort_oldest'), value: 'oldest' },
  { label: t('admin.backoffice.workspaces.sort_name'), value: 'name' },
  { label: t('admin.backoffice.workspaces.sort_name_desc'), value: 'name_desc' },
  { label: t('admin.backoffice.workspaces.sort_members'), value: 'members' },
  { label: t('admin.backoffice.workspaces.sort_members_asc'), value: 'members_asc' },
  { label: t('admin.backoffice.workspaces.sort_forms'), value: 'forms' },
  { label: t('admin.backoffice.workspaces.sort_forms_asc'), value: 'forms_asc' },
  { label: t('admin.backoffice.workspaces.sort_last_form'), value: 'last_form' },
])

const columns = computed(() => [
  { accessorKey: 'name', header: t('admin.backoffice.workspaces.col_name'), sort: { asc: 'name', desc: 'name_desc' }, alwaysVisible: true },
  { accessorKey: 'plan', header: t('admin.backoffice.workspaces.col_plan') },
  { accessorKey: 'members_count', header: t('admin.backoffice.workspaces.col_users'), sort: { desc: 'members', asc: 'members_asc' } },
  { accessorKey: 'forms_count', header: t('admin.backoffice.workspaces.col_forms'), sort: { desc: 'forms', asc: 'forms_asc' } },
  { accessorKey: 'owners', header: t('admin.backoffice.workspaces.col_owners') },
  { accessorKey: 'last_form_at', header: t('admin.backoffice.workspaces.col_last_form'), sort: { desc: 'last_form' } },
  { accessorKey: 'created_at', header: t('admin.backoffice.workspaces.col_created'), sort: { asc: 'oldest', desc: 'newest' } },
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
} = useBackofficeTablePrefs('workspaces', columns)

onMounted(loadPrefs)

const tableColumns = computed(() => withSortableHeaders(columns.value, {
  current: () => filters.sort,
  onSort: (key) => {
    filters.sort = key || 'newest'
  },
}))

const segments = computed(() => [
  {
    id: 'empty',
    label: t('admin.backoffice.workspaces.segment_empty'),
    icon: 'i-heroicons-inbox',
    patch: { usage: 'empty' },
  },
  {
    id: 'team',
    label: t('admin.backoffice.workspaces.segment_team'),
    icon: 'i-heroicons-user-group',
    patch: { size: 'team' },
  },
  {
    id: 'unowned',
    label: t('admin.backoffice.workspaces.owner_unowned'),
    icon: 'i-heroicons-exclamation-triangle',
    patch: { owner: 'unowned' },
  },
  {
    id: 'largest',
    label: t('admin.backoffice.workspaces.segment_largest'),
    icon: 'i-heroicons-arrows-pointing-out',
    patch: { sort: 'members' },
  },
  {
    id: 'pro',
    label: t('admin.backoffice.workspaces.plan_pro'),
    icon: 'i-heroicons-sparkles',
    patch: { plan: 'pro' },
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
  fetchPage: (query) => backofficeApi.workspaces(query),
  columns: () => [
    { label: t('admin.backoffice.workspaces.col_name'), value: (row) => row.name || '' },
    { label: t('admin.backoffice.workspaces.col_plan'), value: (row) => planLabel(row.plan) },
    { label: t('admin.backoffice.workspaces.col_users'), value: (row) => row.members_count ?? 0 },
    { label: t('admin.backoffice.workspaces.col_forms'), value: (row) => row.forms_count ?? 0 },
    { label: t('admin.backoffice.workspaces.col_owners'), value: (row) => (row.owners || []).map((owner) => owner.email).join(' | ') },
    { label: t('admin.backoffice.workspaces.col_owner_phones'), value: (row) => (row.owners || []).map(userPhone).filter(Boolean).join(' | ') },
    { label: t('admin.backoffice.workspaces.col_last_form'), value: (row) => row.last_form_at || '' },
    { label: t('admin.backoffice.workspaces.col_created'), value: (row) => row.created_at || '' },
  ],
  filename: 'formy-workspaces',
  onWarn: (cap) => useAlert().warning(t('admin.backoffice.table.export_truncated', { count: cap })),
})

function exportCsv() {
  runExport(params.value)
    .then((result) => {
      if (result) useAlert().success(t('admin.backoffice.table.export_done', { count: result.rows }))
    })
    .catch((error) => {
      useAlert().error(error?.data?.message || t('admin.backoffice.table.export_error'))
    })
}

const selectedWorkspace = ref(null)
const isDetailOpen = ref(false)
// Held separately from `isDetailOpen` so the modal's closing transition does not
// tear its own content down halfway through, and so re-opening a row that was
// already viewed is served from the query cache instead of refetched.
const detailId = ref(null)

const {
  data: detail,
  isLoading: isDetailLoading,
  error: detailError,
  refetch: refetchDetail,
} = useBackofficeWorkspace(detailId)

function openDetail(workspace) {
  selectedWorkspace.value = workspace
  detailId.value = workspace.id
  isDetailOpen.value = true
}

function workspaceName(workspace) {
  const name = String(workspace?.name ?? '').trim()
  if (name) return name
  // A workspace may be named with nothing but its emoji, or have no name at
  // all. Falling back to the icon keeps the row identifiable, and the id
  // underneath makes it addressable either way.
  return workspace?.icon || t('admin.backoffice.workspaces.unnamed')
}

function hiddenOwners(workspace) {
  return Math.max(0, (workspace.owners_count ?? 0) - (workspace.owners?.length ?? 0))
}

function userLink(person) {
  // The users tab seeds its filters from the URL and its `q` matches name and
  // email, so this lands the operator on that person, in context.
  return `/admin/users?q=${encodeURIComponent(person.email || person.name || '')}`
}

function formsLink(workspace) {
  // `workspace`, never `workspace_id` — see the note in the drawer above. The
  // forms tab resolves the id to a named, clearable chip, and an id it cannot
  // resolve degrades to an empty list rather than an error, so this is safe
  // even for a workspace deleted between the row rendering and the click.
  return `/admin/forms?workspace=${encodeURIComponent(workspace.id)}`
}

function roleLabel(role) {
  return translateEnum(t, 'admin.backoffice.workspaces.role_', role)
}

function visibilityLabel(visibility) {
  return translateEnum(t, 'admin.backoffice.forms.visibility_', visibility)
}

function planColor(plan) {
  switch (plan) {
    case 'enterprise':
      return 'primary'
    case 'pro':
      return 'success'
    case 'basic':
    case 'lite':
      return 'info'
    case 'trialing':
      return 'warning'
    default:
      return 'neutral'
  }
}

const planLabels = computed(() => ({
  free: t('admin.backoffice.workspaces.plan_free'),
  lite: t('admin.backoffice.workspaces.plan_lite'),
  basic: t('admin.backoffice.workspaces.plan_basic'),
  pro: t('admin.backoffice.workspaces.plan_pro'),
  enterprise: t('admin.backoffice.workspaces.plan_enterprise'),
  trialing: t('admin.backoffice.workspaces.plan_trialing'),
}))

function planLabel(plan) {
  return planLabels.value[plan] || plan
}

function formatDate(iso) {
  const date = parseTimestamp(iso)
  if (!date) return ''
  try {
    // Israel local time (Asia/Jerusalem); 'sv-SE' yields LTR "YYYY-MM-DD HH:MM".
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return iso
  }
}
</script>
