<template>
  <div class="flex flex-col gap-4">
    <BackofficeEmailsSectionNav />

    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_automations.title') }}
          <UBadge
            v-if="total !== null"
            color="neutral"
            variant="subtle"
            size="sm"
            class="font-mono"
          >
            {{ total }}
          </UBadge>
        </h2>
        <p class="mt-0.5 text-sm text-neutral-500">
          {{ t('admin.backoffice.email_automations.description') }}
        </p>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          :icon="backIcon"
          to="/admin/emails"
        >
          {{ t('admin.backoffice.email_templates.back_to_log') }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-path"
          :loading="isFetching"
          :aria-label="t('admin.backoffice.list.refresh')"
          data-testid="automations-refresh"
          @click="refetch()"
        />
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          to="/admin/emails/automations/new"
          data-testid="automations-new"
        >
          {{ t('admin.backoffice.email_automations.add') }}
        </UButton>
      </div>
    </div>

    <!--
      Work in flight, above the list. "How many people are mid-journey" and
      "how many are overdue" are the two numbers that say whether the scheduler
      is running at all, and neither is visible from a list of journeys.
    -->
    <div
      v-if="summary"
      class="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      <div
        v-for="stat in stats"
        :key="stat.key"
        class="rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900"
        :data-testid="`automations-stat-${stat.key}`"
      >
        <p class="text-xs text-neutral-500">
          {{ stat.label }}
        </p>
        <p
          class="mt-1 font-mono text-xl font-semibold"
          :class="stat.tone"
        >
          {{ stat.value }}
        </p>
      </div>
    </div>

    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="tab in statusTabs"
        :key="tab.value"
        size="xs"
        :color="filters.status === tab.value ? 'primary' : 'neutral'"
        :variant="filters.status === tab.value ? 'soft' : 'ghost'"
        :data-testid="`automations-status-${tab.value}`"
        @click="filters.status = tab.value"
      >
        {{ tab.label }}
        <UBadge
          color="neutral"
          variant="subtle"
          size="sm"
          class="ms-1 font-mono"
        >
          {{ tab.count }}
        </UBadge>
      </UButton>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="filters.q"
        :dir="fieldDir(filters.q)"
        icon="i-heroicons-magnifying-glass"
        size="sm"
        class="w-full sm:w-64"
        :placeholder="t('admin.backoffice.email_automations.search_placeholder')"
        data-testid="automations-search"
      />
      <USelect
        v-model="selectedTrigger"
        size="sm"
        class="w-64"
        :items="triggerOptions"
        data-testid="automations-trigger"
      />
      <UButton
        v-if="isFiltered"
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-heroicons-x-mark"
        @click="reset"
      >
        {{ t('admin.backoffice.list.clear_filters') }}
      </UButton>
    </div>

    <div
      v-if="error"
      class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
    >
      {{ t('admin.backoffice.list.error_title') }}
    </div>

    <div
      v-else-if="isLoading"
      class="space-y-2"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="h-20 w-full"
      />
    </div>

    <div
      v-else-if="!rows.length"
      class="rounded-lg border border-dashed border-neutral-300 p-10 text-center dark:border-neutral-700"
      data-testid="automations-empty"
    >
      <UIcon
        name="i-heroicons-rectangle-stack"
        class="mx-auto size-8 text-neutral-400"
      />
      <p class="mt-2 text-sm text-neutral-500">
        {{ t('admin.backoffice.email_automations.empty') }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
      data-testid="automations-list"
    >
      <li
        v-for="row in rows"
        :key="row.uuid"
        class="bg-white px-4 py-3 dark:bg-neutral-900"
        :data-testid="`automation-row-${row.key}`"
      >
        <div class="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 sm:flex sm:items-center">
          <UIcon
            :name="emailAutomationStatusIcon(row.status)"
            class="size-5 shrink-0"
            :class="statusIconClass(row.status)"
          />

          <div class="min-w-0 sm:flex-1">
            <NuxtLink
              :to="`/admin/emails/automations/${row.uuid}`"
              class="block truncate text-sm font-medium text-neutral-900 hover:underline dark:text-neutral-100"
              :title="row.name"
              data-testid="email-row-title"
            >
              {{ row.name }}
            </NuxtLink>
            <p class="truncate text-xs text-neutral-500">
              {{ row.trigger_label }}
              <span
                v-if="filterSummary(row)"
                class="font-mono"
              >· {{ filterSummary(row) }}</span>
            </p>
          </div>

          <!--
            Shadow gets its own colour. A badge reading "shadow" next to an
            active-looking row is the most misreadable state on this screen:
            it enrols people and decides what it would have sent them, and
            sends nothing.
          -->
          <div class="col-span-2 col-start-2 row-start-2 flex flex-wrap items-center gap-2 sm:contents">
            <UBadge
              :color="emailAutomationStatusColor(row.status)"
              variant="subtle"
              size="sm"
              class="shrink-0"
              :data-testid="`automation-status-${row.key}`"
            >
              {{ t(`admin.backoffice.email_automations.status.${row.status}`) }}
            </UBadge>

            <UBadge
              v-if="row.is_system"
              color="neutral"
              variant="subtle"
              size="sm"
              class="shrink-0"
            >
              {{ t('admin.backoffice.email_automations.system') }}
            </UBadge>

            <div class="ms-auto flex shrink-0 items-baseline gap-1 text-end sm:ms-0 sm:block sm:w-32">
              <p class="font-mono text-sm text-neutral-700 dark:text-neutral-300">
                {{ row.active_runs_count ?? 0 }}
              </p>
              <p class="text-xs text-neutral-400">
                {{ t('admin.backoffice.email_automations.in_flight') }}
              </p>
            </div>
          </div>

          <div class="col-start-3 row-start-1">
            <UDropdownMenu :items="rowMenu(row)">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-ellipsis-horizontal"
                :aria-label="t('admin.backoffice.email_automations.actions')"
                :data-testid="`automation-menu-${row.key}`"
              />
            </UDropdownMenu>
          </div>
        </div>

        <!-- The journey itself, at a glance. -->
        <div
          v-if="row.steps?.length"
          class="mt-2 flex flex-wrap items-center gap-1.5 ps-8"
        >
          <template
            v-for="(step, index) in row.steps"
            :key="step.id"
          >
            <UIcon
              v-if="index > 0"
              name="i-heroicons-chevron-right"
              class="size-3 shrink-0 text-neutral-300 rtl:rotate-180"
            />
            <span
              class="inline-flex max-w-full min-w-0 items-center gap-1 rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
            >
              <UIcon
                :name="emailAutomationStepIcon(step.type)"
                class="size-3 shrink-0"
              />
              <span class="min-w-0 break-words">{{ step.summary }}</span>
            </span>
          </template>
        </div>
      </li>
    </ul>

    <div
      v-if="lastPage > 1"
      class="flex justify-center"
    >
      <UPagination
        v-model:page="filters.page"
        :total="total || 0"
        :items-per-page="filters.per_page"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import { useBackofficeEmailAutomations, useBackofficeEmailAutomationsSummary, useBackofficeEmailAutomationOptions, useBackofficeEmailAutomationMutations } from '~/composables/query/useBackoffice.js'
import {
  emailAutomationStatusColor,
  emailAutomationStatusIcon,
  emailAutomationStepIcon,
} from '~/lib/backoffice/emails.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
const { backIcon } = useAppDirection()
const alert = useAlert()

useChildBreadcrumbs(() => [{ label: t('admin.backoffice.email_automations.title') }])

const STATUSES = ['draft', 'shadow', 'active', 'paused']

const { filters, params, isFiltered, reset } = useBackofficeFilters({
  q: '',
  status: 'all',
  trigger: '',
  sort: 'newest',
  page: 1,
  per_page: 25,
})

const { data, isLoading, isFetching, error, refetch } = useBackofficeEmailAutomations(params)
const { data: summary } = useBackofficeEmailAutomationsSummary()
const { data: options } = useBackofficeEmailAutomationOptions()
const mutations = useBackofficeEmailAutomationMutations()

const selectedTrigger = computed({
  get: () => filters.trigger || '__all__',
  set: (value) => { filters.trigger = value === '__all__' ? '' : value },
})

const rows = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? null)
const lastPage = computed(() => data.value?.meta?.last_page || 1)

const statusTabs = computed(() => [
  {
    value: 'all',
    label: t('admin.backoffice.email_automations.status_all'),
    count: summary.value?.total ?? 0,
  },
  ...STATUSES.map((value) => ({
    value,
    label: t(`admin.backoffice.email_automations.status.${value}`),
    count: summary.value?.by_status?.[value] ?? 0,
  })),
])

const stats = computed(() => [
  {
    key: 'active',
    label: t('admin.backoffice.email_automations.status.active'),
    value: summary.value?.by_status?.active ?? 0,
    tone: 'text-neutral-900 dark:text-neutral-100',
  },
  {
    key: 'shadow',
    label: t('admin.backoffice.email_automations.status.shadow'),
    value: summary.value?.by_status?.shadow ?? 0,
    tone: 'text-neutral-900 dark:text-neutral-100',
  },
  {
    key: 'runs',
    label: t('admin.backoffice.email_automations.active_runs'),
    value: summary.value?.active_runs ?? 0,
    tone: 'text-neutral-900 dark:text-neutral-100',
  },
  {
    // Non-zero here for more than a minute means the scheduler is not running.
    // Nothing else on this screen would show that.
    key: 'due',
    label: t('admin.backoffice.email_automations.due_now'),
    value: summary.value?.due_now ?? 0,
    tone:
      (summary.value?.due_now ?? 0) > 0
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-neutral-900 dark:text-neutral-100',
  },
])

const triggerOptions = computed(() => [
  { label: t('admin.backoffice.email_automations.trigger_all'), value: '__all__' },
  ...(options.value?.triggers || []).map((trigger) => ({
    label: trigger.label,
    value: trigger.key,
  })),
])

const statusIconClass = (status) =>
  ({
    active: 'text-green-500',
    shadow: 'text-blue-500',
    paused: 'text-amber-500',
    draft: 'text-neutral-400',
  })[status] || 'text-neutral-400'

const filterSummary = (row) => {
  const entries = Object.entries(row.trigger_filters || {})
  if (!entries.length) return ''
  return entries.map(([key, value]) => `${key}=${value}`).join(', ')
}

// Same gate as the detail page: promoting from the row menu is one click away
// from mailing every future trigger, and it must not be a silent one.
// `shadow` is intentionally absent — it enrols but never sends, so there is
// nothing to warn about.
const confirmStatus = (row, status) => {
  const key = { active: 'activate', paused: 'deactivate', draft: 'deactivate' }[status]
  if (!key) return true

  return window.confirm(
    t(`admin.backoffice.email_automations.confirm.${key}`, { name: row.name }),
  )
}

const setStatus = (row, status) => {
  if (!confirmStatus(row, status)) return Promise.resolve()

  return mutations.updateStatus
    .mutateAsync({ uuid: row.uuid, status })
    .then(() => alert.success(t('admin.backoffice.email_automations.status_changed')))
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_automations.status_failed')),
    )
}

const remove = (row) => {
  if (!window.confirm(t('admin.backoffice.email_automations.confirm.remove', { name: row.name })))
    return Promise.resolve()

  return mutations.remove
    .mutateAsync(row.uuid)
    .then(() => alert.success(t('admin.backoffice.email_automations.removed')))
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_automations.remove_failed')),
    )
}

const rowMenu = (row) => [
  [
    {
      label: t('admin.backoffice.email_automations.open'),
      icon: 'i-heroicons-arrow-top-right-on-square',
      to: `/admin/emails/automations/${row.uuid}`,
    },
  ],
  STATUSES.filter((status) => status !== row.status).map((status) => ({
    label: t('admin.backoffice.email_automations.move_to', {
      status: t(`admin.backoffice.email_automations.status.${status}`),
    }),
    icon: emailAutomationStatusIcon(status),
    onSelect: () => setStatus(row, status),
  })),
  row.is_system
    ? []
    : [
        {
          label: t('admin.backoffice.email_automations.remove'),
          icon: 'i-heroicons-trash',
          color: 'error',
          onSelect: () => remove(row),
        },
      ],
]
</script>
