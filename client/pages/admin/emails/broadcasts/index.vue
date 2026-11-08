<template>
  <div class="flex flex-col gap-4">
    <BackofficeEmailsSectionNav />

    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_broadcasts.title') }}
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
          {{ t('admin.backoffice.email_broadcasts.description') }}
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
          data-testid="broadcasts-refresh"
          @click="refetch()"
        />
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          to="/admin/emails/broadcasts/new"
          data-testid="broadcasts-new"
        >
          {{ t('admin.backoffice.email_broadcasts.add') }}
        </UButton>
      </div>
    </div>

    <div v-if="summaryError" class="space-y-2" role="alert">
      <UAlert color="warning" variant="subtle" :title="t('admin.backoffice.email_workbench.campaign_error')" />
      <UButton color="neutral" variant="outline" class="min-h-11" :loading="summaryFetching" @click="refetchSummary()">{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <div
      v-else-if="summary"
      class="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-neutral-200 py-3 sm:grid-cols-4 dark:border-neutral-800"
    >
      <div
        v-for="stat in stats"
        :key="stat.key"
        class="min-w-0"
        :data-testid="`broadcasts-stat-${stat.key}`"
      >
        <p class="text-xs text-neutral-500">
          {{ stat.label }}
        </p>
        <p
          class="mt-1 text-lg font-semibold"
          :class="stat.tone"
        >
          {{ stat.value }}
        </p>
      </div>
    </div>

    <div class="flex gap-2 overflow-x-auto pb-1" role="group" :aria-label="t('admin.backoffice.email_workbench.campaign_status_filter')">
      <UButton
        v-for="tab in statusTabs"
        :key="tab.value"
        size="sm"
        class="min-h-11 shrink-0"
        :color="filters.status === tab.value ? 'primary' : 'neutral'"
        :variant="filters.status === tab.value ? 'soft' : 'ghost'"
        :data-testid="`broadcasts-status-${tab.value}`"
        @click="filters.status = tab.value"
      >
        {{ tab.label }}
        <UBadge
          v-if="summary && !summaryError"
          color="neutral"
          variant="subtle"
          size="sm"
          class="ms-1 font-mono"
        >
          {{ tab.count }}
        </UBadge>
      </UButton>
    </div>

    <div class="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
      <UInput
        v-model="filters.q"
        :dir="fieldDir(filters.q)"
        icon="i-heroicons-magnifying-glass"
        size="sm"
        class="w-full"
        :placeholder="t('admin.backoffice.email_broadcasts.search_placeholder')"
        :aria-label="t('admin.backoffice.email_broadcasts.search_placeholder')"
        data-testid="broadcasts-search"
      />
      <USelect
        v-model="filters.sort"
        size="sm"
        class="w-full"
        :items="sortOptions"
        :aria-label="t('admin.backoffice.email_workbench.sort_campaigns')"
        data-testid="broadcasts-sort"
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
      <p>{{ t('admin.backoffice.list.error_title') }}</p>
      <UButton color="neutral" variant="outline" class="mt-3 min-h-11" :loading="isFetching" @click="refetch()">{{ t('admin.backoffice.list.retry') }}</UButton>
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
      data-testid="broadcasts-empty"
    >
      <UIcon
        name="i-heroicons-megaphone"
        class="mx-auto size-8 text-neutral-400"
      />
      <p class="mt-2 text-sm text-neutral-500">
        {{ t('admin.backoffice.email_broadcasts.empty') }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
      data-testid="broadcasts-list"
    >
      <li
        v-for="row in rows"
        :key="row.uuid"
        class="bg-white px-4 py-3 dark:bg-neutral-900"
        :data-testid="`broadcast-row-${row.uuid}`"
      >
        <div class="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 sm:flex sm:items-center">
          <UIcon
            :name="emailBroadcastStatusIcon(row.status)"
            class="size-5 shrink-0"
            :class="statusIconClass(row.status)"
          />

          <div class="min-w-0 sm:flex-1">
            <NuxtLink
              :to="`/admin/emails/broadcasts/${row.uuid}`"
              class="block truncate text-sm font-medium text-neutral-900 hover:underline dark:text-neutral-100"
              :title="row.name"
              data-testid="email-row-title"
            >
              {{ row.name }}
            </NuxtLink>
            <p class="truncate text-xs text-neutral-500">
              <span class="font-mono">{{ row.template_key }}</span>
              <span v-if="row.segment?.name"> · {{ row.segment.name }}</span>
              <span v-if="row.scheduled_at"> · <span dir="ltr">{{ formatDate(row.scheduled_at) }}</span></span>
            </p>
          </div>

          <div class="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center gap-3 sm:contents">
            <UBadge
              :color="emailBroadcastStatusColor(row.status)"
              variant="subtle"
              size="sm"
              class="shrink-0"
              :data-testid="`broadcast-status-${row.uuid}`"
            >
              {{ t(`admin.backoffice.email_broadcasts.status.${row.status}`) }}
            </UBadge>

            <div class="min-w-0 flex-1 sm:w-40 sm:shrink-0 sm:flex-none">
              <!--
                A progress bar only once there is a denominator. Before the
                audience is locked there is nothing to be a fraction of, and a
                bar sitting at zero reads as a send that has stalled.
              -->
              <template v-if="row.progress !== null">
                <UProgress
                  :model-value="row.progress"
                  size="sm"
                  :color="row.status === 'sending' ? 'primary' : 'neutral'"
                  :aria-label="t('admin.backoffice.email_workbench.dispatch_progress')"
                />
                <p class="mt-1 text-end font-mono text-xs text-neutral-500">
                  {{ t('admin.backoffice.email_workbench.progress_resolved', { resolved: (row.sent_count || 0) + (row.skipped_count || 0) + (row.failed_count || 0) + (row.uncertain_count || 0), total: row.total_recipients }) }}
                </p>
                <p v-if="row.uncertain_count" class="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">{{ t('admin.backoffice.email_workbench.uncertain_recipients', { count: row.uncertain_count }) }}</p>
              </template>
              <p
                v-else
                class="text-end text-xs text-neutral-400"
              >
                {{ t('admin.backoffice.email_broadcasts.not_started') }}
              </p>
            </div>
          </div>

          <div class="col-start-3 row-start-1">
            <UDropdownMenu :items="rowMenu(row)">
              <UButton
                size="sm"
                class="min-h-11 min-w-11 justify-center"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-ellipsis-horizontal"
                :aria-label="t('admin.backoffice.email_broadcasts.actions')"
                :data-testid="`broadcast-menu-${row.uuid}`"
              />
            </UDropdownMenu>
          </div>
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

    <UModal v-model:open="deleting" :title="t('admin.backoffice.email_broadcasts.remove')" :description="t('admin.backoffice.email_workbench.remove_campaign_help')" :dismissible="!mutations.remove.isPending.value" :ui="{ content: 'email-send-review', title: 'pe-10 text-lg leading-snug' }">
      <template #body><p class="break-words text-base font-semibold">{{ deleteTarget?.name }}</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="outline" class="min-h-11" :disabled="mutations.remove.isPending.value" @click="deleting = false">{{ t('admin.backoffice.email_workbench.cancel') }}</UButton>
          <UButton color="error" class="min-h-11" :loading="mutations.remove.isPending.value" :disabled="!deleteTarget" data-testid="broadcast-confirm-delete" @click="remove">{{ t('admin.backoffice.email_broadcasts.remove') }}</UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { formatAbsolute } from '~/lib/backoffice/time.js'
import { fieldDir } from '~/lib/bidi.js'
import { useBackofficeEmailBroadcasts, useBackofficeEmailBroadcastsSummary, useBackofficeEmailBroadcastMutations } from '~/composables/query/useBackoffice.js'
import {
  emailBroadcastActions,
  emailBroadcastStatusColor,
  emailBroadcastStatusIcon,
} from '~/lib/backoffice/emails.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const { backIcon } = useAppDirection()
const alert = useAlert()

useChildBreadcrumbs(() => [{ label: t('admin.backoffice.email_broadcasts.title') }])

const STATUSES = ['draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled']

const { filters, params, isFiltered, reset } = useBackofficeFilters({
  q: '',
  status: 'all',
  sort: 'newest',
  page: 1,
  per_page: 25,
})

const { data, isLoading, isFetching, error, refetch } = useBackofficeEmailBroadcasts(params, {
  // A campaign in flight changes every minute on the server. Polling here is
  // cheaper than an operator refreshing the page to find out whether the send
  // is still moving.
  refetchInterval: 30000,
})
const { data: summary, error: summaryError, isFetching: summaryFetching, refetch: refetchSummary } = useBackofficeEmailBroadcastsSummary({ refetchInterval: 30000 })
const mutations = useBackofficeEmailBroadcastMutations()
const deleting = ref(false)
const deleteTarget = ref(null)

const rows = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? null)
const lastPage = computed(() => data.value?.meta?.last_page || 1)

const statusTabs = computed(() => [
  {
    value: 'all',
    label: t('admin.backoffice.email_broadcasts.status_all'),
    count: summary.value?.total ?? 0,
  },
  ...STATUSES.map((value) => ({
    value,
    label: t(`admin.backoffice.email_broadcasts.status.${value}`),
    count: summary.value?.by_status?.[value] ?? 0,
  })),
])

const sortOptions = computed(() =>
  ['newest', 'oldest', 'name', 'scheduled'].map((value) => ({
    label: t(`admin.backoffice.email_broadcasts.sort.${value}`),
    value,
  })),
)

const stats = computed(() => [
  {
    key: 'in-flight',
    label: t('admin.backoffice.email_broadcasts.in_flight'),
    value: summary.value?.in_flight ?? 0,
    tone:
      (summary.value?.in_flight ?? 0) > 0
        ? 'text-primary-600 dark:text-primary-400'
        : 'text-neutral-900 dark:text-neutral-100',
  },
  {
    key: 'pending',
    label: t('admin.backoffice.email_broadcasts.pending_recipients'),
    value: summary.value?.pending_recipients ?? 0,
    tone: 'text-neutral-900 dark:text-neutral-100',
  },
  {
    key: 'scheduled',
    label: t('admin.backoffice.email_broadcasts.status.scheduled'),
    value: summary.value?.by_status?.scheduled ?? 0,
    tone: 'text-neutral-900 dark:text-neutral-100',
  },
  {
    key: 'overdue',
    label: t('admin.backoffice.email_broadcasts.overdue'),
    value: summary.value?.overdue ?? 0,
    tone:
      (summary.value?.overdue ?? 0) > 0
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-neutral-900 dark:text-neutral-100',
  },
])

const statusIconClass = (status) =>
  ({
    sending: 'text-primary-500',
    scheduled: 'text-blue-500',
    paused: 'text-amber-500',
    sent: 'text-green-500',
    cancelled: 'text-red-500',
    draft: 'text-neutral-400',
  })[status] || 'text-neutral-400'

// The app's locale, not the browser's: an admin on an en-US machine reading
// the Hebrew UI should still see d/m/Y, not m/d/Y. Same formatter the message
// log uses.
const formatDate = (value) => formatAbsolute(value, { locale: locale.value })

const transition = (row, action) => {
  if (!['pause', 'unschedule'].includes(action) || mutations.transition.isPending.value) return
  return mutations.transition
    .mutateAsync({ uuid: row.uuid, action })
    .then(() => alert.success(t(`admin.backoffice.email_broadcasts.transitioned.${action}`)))
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_broadcasts.transition_failed')),
    )
}

const remove = () => {
  const row = deleteTarget.value
  if (!row || mutations.remove.isPending.value) return
  return mutations.remove
    .mutateAsync(row.uuid)
    .then(() => { deleting.value = false; deleteTarget.value = null; alert.success(t('admin.backoffice.email_broadcasts.removed')) })
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_broadcasts.remove_failed')),
    )
}

const rowMenu = (row) => [
  [
    {
      label: t('admin.backoffice.email_broadcasts.open'),
      icon: 'i-heroicons-arrow-top-right-on-square',
      to: `/admin/emails/broadcasts/${row.uuid}`,
    },
  ],
  // Only the transitions this status actually allows. A menu that offers
  // "send" on a finished campaign is a menu that 422s.
  emailBroadcastActions(row.status)
    // Scheduling needs a time, which needs the composer.
    .filter((action) => action !== 'schedule')
    .map((action) => ({
      label: ['send', 'resume'].includes(action) ? t(`admin.backoffice.email_workbench.review_action.${action}`) : t(`admin.backoffice.email_broadcasts.action.${action}`),
      icon: actionIcon(action),
      disabled: mutations.transition.isPending.value,
      ...(['send', 'resume', 'stop'].includes(action)
        ? { to: { path: `/admin/emails/broadcasts/${row.uuid}`, query: { action } } }
        : { onSelect: () => transition(row, action) }),
    })),
  row.status === 'sending'
    ? []
    : [
        {
          label: t('admin.backoffice.email_broadcasts.remove'),
          icon: 'i-heroicons-trash',
          color: 'error',
          onSelect: () => { deleteTarget.value = row; deleting.value = true },
        },
      ],
]

function actionIcon(action) {
  return (
    {
      send: 'i-heroicons-paper-airplane',
      pause: 'i-heroicons-pause-circle',
      resume: 'i-heroicons-play-circle',
      stop: 'i-heroicons-stop-circle',
      unschedule: 'i-heroicons-calendar-days',
    }[action] || 'i-heroicons-bolt'
  )
}
</script>
