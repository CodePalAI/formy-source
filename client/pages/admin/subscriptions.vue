<template>
  <BackofficeListShell
    :title="t('admin.backoffice.nav.subscriptions')"
    :description="t('admin.backoffice.subscriptions.description')"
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
        :placeholder="t('admin.backoffice.subscriptions.search_placeholder')"
        :aria-label="t('admin.backoffice.subscriptions.search_placeholder')"
        class="min-w-64"
      />
      <USelect
        v-model="filters.status"
        :items="statusOptions"
        :aria-label="t('admin.backoffice.subscriptions.col_status')"
      />
      <USelect
        v-model="filters.plan"
        :items="planOptions"
        :aria-label="t('admin.backoffice.subscriptions.col_plan')"
      />
      <USelect
        v-model="filters.partner"
        :items="partnerOptions"
        aria-label="חיבור שותף"
      />
      <USelect
        v-model="filters.source"
        :items="sourceOptions"
        :aria-label="t('admin.backoffice.subscriptions.col_source')"
        data-testid="subscriptions-source-filter"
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
        :meta="tableMeta"
      >
        <template #user-cell="{ row }">
          <div class="flex min-w-0 flex-col">
            <NuxtLink
              v-if="!customer(row.original).deleted"
              :to="`/admin/lookup?user=${encodeURIComponent(customer(row.original).id)}`"
              class="truncate font-medium text-neutral-900 hover:underline dark:text-neutral-100"
              :title="t('admin.backoffice.subscriptions.view_customer')"
            >
              {{ customer(row.original).name }}
            </NuxtLink>
            <span
              v-else
              class="flex items-center gap-1 font-medium text-neutral-500 dark:text-neutral-400"
              :title="t('admin.backoffice.subscriptions.user_deleted_hint', { id: row.original.billable_id ?? '—' })"
            >
              <UIcon
                name="i-heroicons-user-minus"
                class="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {{ customer(row.original).name }}
            </span>
            <span
              v-if="customer(row.original).email"
              class="truncate text-xs text-neutral-500"
              dir="ltr"
            >{{ customer(row.original).email }}</span>
            <span
              v-else-if="row.original.billable_id"
              class="font-mono text-[11px] text-neutral-400"
              dir="ltr"
            >#{{ row.original.billable_id }}</span>
            <BackofficeUserPhone
              :user="row.original.user"
              text-class="text-xs text-neutral-600 dark:text-neutral-300"
            />
          </div>
        </template>

        <template #status-cell="{ row }">
          <div class="flex flex-col items-start gap-1">
            <UBadge
              :color="stateColor(row.original.state)"
              :icon="stateIcon(row.original.state)"
              variant="subtle"
              size="sm"
            >
              {{ stateLabel(row.original.state) }}
            </UBadge>
            <!--
              Paid is the unmarked case. Everything else says where the plan
              comes from, so a trial or a staff grant never passes for revenue.
            -->
            <span
              v-if="row.original.source && row.original.source !== 'paid'"
              class="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300"
              data-testid="subscriptions-source"
              :data-source="row.original.source"
            >
              <UIcon
                :name="sourceIcon(row.original.source)"
                class="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {{ sourceLabel(row.original.source) }}
            </span>
            <PartnerBadge :connections="row.original.partners" />
            <span
              v-if="row.original.attention"
              class="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"
            >
              <UIcon
                :name="attentionIcon(row.original.attention)"
                class="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {{ attentionLabel(row.original.attention) }}
            </span>
            <span
              v-if="row.original.is_stale"
              class="flex items-center gap-1 text-xs text-neutral-500"
              :title="t('admin.backoffice.subscriptions.stale_hint', { status: statusLabel(row.original.status) })"
            >
              <UIcon
                name="i-heroicons-arrow-path"
                class="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {{ t('admin.backoffice.subscriptions.stale') }}
            </span>
          </div>
        </template>

        <template #amount-cell="{ row }">
          <div
            v-if="amount(row.original)"
            class="flex flex-col"
          >
            <span class="font-medium text-neutral-900 dark:text-neutral-100">
              {{ amount(row.original).amount }}
              <span class="text-xs font-normal text-neutral-500">{{ amount(row.original).interval }}</span>
            </span>
            <span
              v-if="amount(row.original).monthlyEquivalent"
              class="text-xs text-neutral-500"
            >
              {{ t('admin.backoffice.subscriptions.amount_monthly', { amount: amount(row.original).monthlyEquivalent }) }}
            </span>
            <span
              v-if="amount(row.original).quantity"
              class="text-xs text-neutral-500"
            >
              {{ t('admin.backoffice.subscriptions.amount_seats', { count: amount(row.original).quantity }) }}
            </span>
          </div>
          <span
            v-else-if="noChargeLabel(row.original.source)"
            class="flex items-center gap-1 text-xs text-neutral-500"
            data-testid="subscriptions-no-charge"
          >
            <UIcon
              :name="sourceIcon(row.original.source)"
              class="size-3.5 shrink-0"
              aria-hidden="true"
            />
            {{ noChargeLabel(row.original.source) }}
          </span>
          <span
            v-else
            class="flex items-center gap-1 text-xs text-neutral-500"
            :title="t('admin.backoffice.subscriptions.no_price_hint')"
          >
            <UIcon
              name="i-heroicons-question-mark-circle"
              class="size-3.5 shrink-0"
              aria-hidden="true"
            />
            {{ t('admin.backoffice.subscriptions.no_price') }}
          </span>
        </template>

        <template #plan-cell="{ row }">
          <span class="text-sm">{{ planLabel(row.original) }}</span>
        </template>

        <template #next-cell="{ row }">
          <div
            v-if="nextEvent(row.original).iso"
            class="flex min-w-0 flex-col"
            :title="absoluteTime(nextEvent(row.original).iso)"
          >
            <span class="text-xs text-neutral-500">{{ dateLabel(nextEvent(row.original).kind) }}</span>
            <span class="text-sm text-neutral-800 dark:text-neutral-200">
              {{ relative(nextEvent(row.original).iso) }}
            </span>
            <span
              class="font-mono text-[11px] text-neutral-400"
              dir="ltr"
            >{{ absoluteTime(nextEvent(row.original).iso) }}</span>
            <!--
              We email the signature-form trial ourselves: a reminder before it
              ends and a notice once it has. Whether each went out is the first
              thing support is asked.
            -->
            <span
              v-for="line in trialEmails(row.original)"
              :key="line.key"
              class="flex items-center gap-1 text-[11px]"
              :class="line.sent ? 'text-neutral-500' : 'text-neutral-400'"
              :data-testid="`subscriptions-trial-${line.key}`"
              :title="line.sent ? absoluteTime(line.at) : undefined"
            >
              <UIcon
                :name="line.sent ? 'i-heroicons-envelope' : 'i-heroicons-envelope-open'"
                class="size-3 shrink-0"
                aria-hidden="true"
              />
              {{ line.label }}
            </span>
          </div>
          <span
            v-else
            class="text-xs text-neutral-400"
            :title="t('admin.backoffice.subscriptions.date_none_hint')"
          >{{ t('admin.backoffice.subscriptions.date_none') }}</span>
        </template>

        <template #workspace-cell="{ row }">
          <div
            v-if="workspace(row.original).primary"
            class="flex min-w-0 flex-col"
          >
            <NuxtLink
              :to="`/admin/workspaces?q=${encodeURIComponent(workspace(row.original).primary.name || '')}`"
              class="truncate text-sm hover:underline"
            >
              {{ workspace(row.original).primary.name }}
            </NuxtLink>
            <span
              v-if="workspace(row.original).extra"
              class="text-xs text-neutral-500"
            >
              {{ t('admin.backoffice.subscriptions.workspace_more', { count: workspace(row.original).extra }) }}
            </span>
          </div>
          <span
            v-else
            class="text-xs text-neutral-400"
          >{{ t('admin.backoffice.subscriptions.no_workspace') }}</span>
        </template>

        <template #paddle_id-cell="{ row }">
          <span
            v-if="row.original.paddle_id && isLocalGrant(row.original.source)"
            class="font-mono text-xs text-neutral-500"
            dir="ltr"
            :title="t('admin.backoffice.subscriptions.local_grant_hint')"
          >{{ row.original.paddle_id }}</span>
          <NuxtLink
            v-else-if="row.original.paddle_id"
            :to="paddleUrl(row.original.paddle_id)"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 font-mono text-xs hover:underline"
            dir="ltr"
            :title="t('admin.backoffice.subscriptions.open_in_paddle')"
          >
            {{ row.original.paddle_id }}
            <UIcon
              name="i-heroicons-arrow-top-right-on-square"
              class="size-3 shrink-0"
              aria-hidden="true"
            />
          </NuxtLink>
          <span v-else>—</span>
        </template>

        <template #created_at-cell="{ row }">
          <div
            class="flex min-w-0 flex-col"
            :title="absoluteTime(row.original.created_at)"
          >
            <span class="text-xs text-neutral-700 dark:text-neutral-200">
              {{ relative(row.original.created_at) }}
            </span>
            <span
              class="font-mono text-[11px] text-neutral-500"
              dir="ltr"
            >{{ absoluteTime(row.original.created_at) }}</span>
          </div>
        </template>
      </UTable>
    </template>
  </BackofficeListShell>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import { userPhone } from '~/lib/backoffice/phone.js'
import { fieldDir } from '~/lib/bidi.js'
import { computed, onMounted, ref } from 'vue'
import PartnerBadge from '~/components/backoffice/PartnerBadge.vue'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeSubscriptions } from '~/composables/query/useBackoffice.js'
import { withSortableHeaders } from '~/lib/backoffice/columns.js'
import { billingSourceLabel } from '~/lib/backoffice/billing.js'
import {
  isLocalGrantSource,
  paddleSubscriptionUrl,
  relativeDate,
  subscriptionAmount,
  subscriptionAttentionIcon,
  subscriptionAttentionLabel,
  subscriptionCustomer,
  subscriptionDateLabel,
  subscriptionDateTime,
  subscriptionNextEvent,
  subscriptionNoChargeLabel,
  subscriptionPlanLabel,
  subscriptionSourceIcon,
  subscriptionStateColor,
  subscriptionStateIcon,
  subscriptionStateLabel,
  subscriptionStatusLabel,
} from '~/lib/backoffice/subscriptions.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

const { t, locale } = useI18n()

const defaultFilters = {
  q: '',
  status: 'all',
  plan: 'all',
  source: 'all',
  partner: 'all',
  // Trouble first. On a revenue screen the question is rarely "what is the
  // newest subscription?" — it is "which of these is about to cost us money?",
  // and the default ordering should answer that before anyone clicks anything.
  sort: 'urgency',
  page: 1,
  per_page: 25,
}

const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters)

// Declared before the query: the interval is read as the query is created.
const autoRefresh = ref(false)

const { data, isLoading, isFetching, error, refetch } = useBackofficeSubscriptions(params, {
  refetchInterval: computed(() => (autoRefresh.value ? 30000 : false)),
  refetchIntervalInBackground: false,
})

/**
 * Every option is a state the status column can actually display, plus the
 * cross-cutting "needs attention" bucket. The previous list offered Paddle's
 * raw `canceled`, which no badge ever showed — filtering by something you
 * cannot see leaves an operator unable to tell whether the filter worked.
 */
const statusOptions = computed(() => [
  { label: t('admin.backoffice.subscriptions.status_all'), value: 'all' },
  { label: t('admin.backoffice.subscriptions.status_attention'), value: 'attention' },
  { type: 'label', label: t('admin.backoffice.subscriptions.status_group_open') },
  { label: t('admin.backoffice.subscriptions.state_active'), value: 'active' },
  { label: t('admin.backoffice.subscriptions.state_trialing'), value: 'trialing' },
  { label: t('admin.backoffice.subscriptions.state_trial_expired'), value: 'trial_expired' },
  { label: t('admin.backoffice.subscriptions.state_past_due'), value: 'past_due' },
  { label: t('admin.backoffice.subscriptions.state_paused'), value: 'paused' },
  { label: t('admin.backoffice.subscriptions.state_pause_scheduled'), value: 'pause_scheduled' },
  { type: 'label', label: t('admin.backoffice.subscriptions.status_group_over') },
  { label: t('admin.backoffice.subscriptions.state_canceling'), value: 'canceling' },
  { label: t('admin.backoffice.subscriptions.state_ended'), value: 'ended' },
])

/**
 * Plan families, matching the tiers the plan column renders. The previous
 * options were Cashier subscription *names*: `free` could never match anything,
 * because a free account has no subscription row at all.
 */
const planOptions = computed(() => [
  { label: t('admin.backoffice.subscriptions.plan_all'), value: 'all' },
  { label: t('admin.backoffice.subscriptions.family_lite'), value: 'lite' },
  { label: t('admin.backoffice.subscriptions.family_basic'), value: 'basic' },
  { label: t('admin.backoffice.subscriptions.family_pro'), value: 'pro' },
  { label: t('admin.backoffice.subscriptions.family_enterprise'), value: 'enterprise' },
  { label: t('admin.backoffice.subscriptions.plan_custom'), value: 'custom' },
])

/**
 * Where the plan comes from. `trial` is both kinds together; the two kinds
 * are also offered apart because only one of them has a card on file.
 */
const partnerOptions = computed(() => [
  { label: 'כל החיבורים', value: 'all' },
  { label: 'עם חיבור שותף', value: 'any' },
  { label: 'Fireberry', value: 'fireberry' },
  { label: 'CashCow', value: 'cashcow' },
  { label: 'Morning', value: 'morning' },
  { label: 'בלי חיבור שותף', value: 'none' },
])

const sourceOptions = computed(() => [
  { label: t('admin.backoffice.subscriptions.source_all'), value: 'all' },
  { label: billingSourceLabel(t, 'paid'), value: 'paid' },
  { label: t('admin.backoffice.subscriptions.source_trial'), value: 'trial' },
  { label: billingSourceLabel(t, 'paddle_trial'), value: 'paddle_trial' },
  { label: billingSourceLabel(t, 'app_trial'), value: 'app_trial' },
  { label: billingSourceLabel(t, 'staff_grant'), value: 'staff_grant' },
])

const sortOptions = computed(() => [
  { label: t('admin.backoffice.subscriptions.sort_urgency'), value: 'urgency' },
  { label: t('admin.backoffice.list.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.list.sort_oldest'), value: 'oldest' },
  { label: t('admin.backoffice.subscriptions.sort_ending'), value: 'ending' },
  { label: t('admin.backoffice.subscriptions.sort_ending_last'), value: 'ending_last' },
  { label: t('admin.backoffice.subscriptions.sort_amount_high'), value: 'amount_high' },
  { label: t('admin.backoffice.subscriptions.sort_amount_low'), value: 'amount_low' },
  { label: t('admin.backoffice.subscriptions.sort_customer'), value: 'customer' },
  { label: t('admin.backoffice.subscriptions.sort_customer_desc'), value: 'customer_desc' },
])

/**
 * Below its breakpoint a column drops out rather than pushing the table into a
 * horizontal scroll. On a phone, who / what state / how much is the whole
 * answer, so those three stay.
 */
const responsive = (breakpoint) => ({
  class: { th: `hidden ${breakpoint}:table-cell`, td: `hidden ${breakpoint}:table-cell` },
})

const columns = computed(() => [
  { accessorKey: 'user', header: t('admin.backoffice.subscriptions.col_user'), sort: { asc: 'customer', desc: 'customer_desc' }, alwaysVisible: true },
  { accessorKey: 'status', header: t('admin.backoffice.subscriptions.col_status'), sort: { asc: 'urgency' }, alwaysVisible: true },
  { accessorKey: 'amount', header: t('admin.backoffice.subscriptions.col_amount'), sort: { desc: 'amount_high', asc: 'amount_low' } },
  { accessorKey: 'plan', header: t('admin.backoffice.subscriptions.col_plan'), meta: responsive('sm') },
  { accessorKey: 'next', header: t('admin.backoffice.subscriptions.col_next'), sort: { asc: 'ending', desc: 'ending_last' }, meta: responsive('sm') },
  { accessorKey: 'workspace', header: t('admin.backoffice.subscriptions.col_workspace'), meta: responsive('lg') },
  { accessorKey: 'paddle_id', header: t('admin.backoffice.subscriptions.col_paddle_id'), meta: responsive('lg') },
  { accessorKey: 'created_at', header: t('admin.backoffice.subscriptions.col_created'), sort: { asc: 'oldest', desc: 'newest' }, meta: responsive('md') },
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
} = useBackofficeTablePrefs('subscriptions', columns)

onMounted(loadPrefs)

const tableColumns = computed(() => withSortableHeaders(columns.value, {
  current: () => filters.sort,
  onSort: (key) => {
    filters.sort = key || defaultFilters.sort
  },
}))

/**
 * Rows that need an operator get a tint as well as their badge: the badge says
 * what is wrong, the tint makes it findable while scrolling. `UTable` reads
 * `meta` once when it builds its TanStack instance, so this stays a stable
 * object whose function reads the row at render time.
 */
const tableMeta = {
  class: {
    tr: (row) => (row.original?.attention ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''),
  },
}

const segments = computed(() => [
  {
    id: 'attention',
    label: t('admin.backoffice.subscriptions.status_attention'),
    icon: 'i-heroicons-exclamation-triangle',
    patch: { status: 'attention' },
  },
  {
    id: 'active',
    label: t('admin.backoffice.subscriptions.state_active'),
    icon: 'i-heroicons-check-circle',
    patch: { status: 'active' },
  },
  {
    id: 'trialing',
    label: t('admin.backoffice.subscriptions.state_trialing'),
    icon: 'i-heroicons-beaker',
    patch: { status: 'trialing' },
  },
  {
    id: 'canceling',
    label: t('admin.backoffice.subscriptions.state_canceling'),
    icon: 'i-heroicons-arrow-right-on-rectangle',
    patch: { status: 'canceling' },
  },
  {
    id: 'ended',
    label: t('admin.backoffice.subscriptions.state_ended'),
    icon: 'i-heroicons-minus-circle',
    patch: { status: 'ended' },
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
  fetchPage: (query) => backofficeApi.subscriptions(query),
  // The amount goes out as a bare number in major units with its currency and
  // interval in their own columns, so a spreadsheet can sum it. A formatted
  // "₪99 לחודש" is a string, and a column of those sums to zero.
  columns: () => [
    { label: t('admin.backoffice.subscriptions.col_user'), value: (row) => row.user?.name || customer(row).name },
    { label: t('admin.backoffice.users.col_email'), value: (row) => row.user?.email || '' },
    { label: t('admin.backoffice.phone.label'), value: (row) => userPhone(row.user) },
    { label: t('admin.backoffice.subscriptions.col_status'), value: (row) => stateLabel(row.state) },
    { label: t('admin.backoffice.subscriptions.status_attention'), value: (row) => attentionLabel(row.attention) },
    { label: t('admin.backoffice.subscriptions.col_plan'), value: (row) => planLabel(row) },
    { label: t('admin.backoffice.subscriptions.col_source'), value: (row) => sourceLabel(row.source) },
    { label: t('admin.backoffice.subscriptions.col_amount'), value: (row) => (row.price ? row.price.amount / 100 : '') },
    { label: t('admin.backoffice.subscriptions.col_currency'), value: (row) => row.price?.currency || '' },
    { label: t('admin.backoffice.subscriptions.col_interval'), value: (row) => row.price?.interval || '' },
    { label: t('admin.backoffice.subscriptions.col_next'), value: (row) => nextEvent(row).iso || '' },
    { label: t('admin.backoffice.subscriptions.col_trial_reminder'), value: (row) => row.trial?.reminder_sent_at || '' },
    { label: t('admin.backoffice.subscriptions.col_trial_ended_email'), value: (row) => row.trial?.ended_email_sent_at || '' },
    { label: t('admin.backoffice.subscriptions.col_workspace'), value: (row) => row.workspaces?.primary?.name || '' },
    { label: t('admin.backoffice.subscriptions.col_paddle_id'), value: (row) => row.paddle_id || '' },
    { label: t('admin.backoffice.subscriptions.col_created'), value: (row) => row.created_at || '' },
  ],
  filename: 'formy-subscriptions',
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

function stateColor(state) {
  return subscriptionStateColor(state)
}

function stateIcon(state) {
  return subscriptionStateIcon(state)
}

function stateLabel(state) {
  return subscriptionStateLabel(t, state)
}

function statusLabel(status) {
  return subscriptionStatusLabel(t, status)
}

function attentionIcon(attention) {
  return subscriptionAttentionIcon(attention)
}

function attentionLabel(attention) {
  return subscriptionAttentionLabel(t, attention)
}

function planLabel(subscription) {
  return subscriptionPlanLabel(t, subscription)
}

function customer(subscription) {
  return subscriptionCustomer(t, subscription)
}

function amount(subscription) {
  return subscriptionAmount(t, subscription?.price, { locale: locale.value })
}

function nextEvent(subscription) {
  return subscriptionNextEvent(subscription)
}

function dateLabel(kind) {
  return subscriptionDateLabel(t, kind)
}

function relative(iso) {
  return relativeDate(iso, { locale: locale.value })
}

function absoluteTime(iso) {
  return subscriptionDateTime(iso)
}

function paddleUrl(paddleId) {
  return paddleSubscriptionUrl(paddleId)
}

function sourceLabel(source) {
  return source ? billingSourceLabel(t, source) : ''
}

function sourceIcon(source) {
  return subscriptionSourceIcon(source)
}

function isLocalGrant(source) {
  return isLocalGrantSource(source)
}

function noChargeLabel(source) {
  return subscriptionNoChargeLabel(t, source)
}

/**
 * The reminder and "trial ended" emails of a signature-form trial. The
 * reminder is listed as pending only while the trial runs; the ended notice
 * only once it went out, since a revoked trial never gets one.
 */
function trialEmails(subscription) {
  const trial = subscription?.trial
  if (trial?.kind !== 'app_trial') return []

  const lines = []
  if (trial.reminder_sent_at) {
    lines.push({ key: 'reminder', sent: true, at: trial.reminder_sent_at, label: t('admin.backoffice.subscriptions.trial_reminder_sent', { date: relative(trial.reminder_sent_at) }) })
  } else if (subscription.state === 'trialing') {
    lines.push({ key: 'reminder', sent: false, at: null, label: t('admin.backoffice.subscriptions.trial_reminder_pending') })
  }
  if (trial.ended_email_sent_at) {
    lines.push({ key: 'ended-email', sent: true, at: trial.ended_email_sent_at, label: t('admin.backoffice.subscriptions.trial_ended_email_sent', { date: relative(trial.ended_email_sent_at) }) })
  }

  return lines
}

/**
 * Which workspace the money is for. Billing hangs off the user, but the thing
 * an operator opens next is the workspace.
 */
function workspace(subscription) {
  const workspaces = subscription?.workspaces
  const primary = workspaces?.primary || null

  return {
    primary,
    extra: Math.max(0, (workspaces?.total || 0) - (primary ? 1 : 0)),
  }
}
</script>
