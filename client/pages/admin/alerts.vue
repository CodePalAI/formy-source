<template>
  <div class="space-y-3">
    <!--
      Page components must render a single root ELEMENT. nuxt.config.ts enables
      `pageTransition: { mode: 'out-in' }`, and Vue <Transition> cannot animate
      a fragment root: the leave callback never fires, so the next route never
      mounts and operators see a blank tab until they hard-refresh.
    -->
    <BackofficeListShell
      :title="t('admin.backoffice.nav.alerts')"
      :description="t('admin.backoffice.abuse_alerts.description')"
      :data="data"
      :is-loading="isLoading"
      :is-fetching="isFetching"
      :is-filtered="isFiltered"
      :per-page="filters.per_page"
      :error="error"
      :segments="segments"
      :segment-filters="filters"
      :auto-refresh="autoRefresh"
      @update:page="(p) => (filters.page = p)"
      @update:per-page="(size) => (filters.per_page = size)"
      @update:auto-refresh="(value) => (autoRefresh = value)"
      @apply-segment="applySegment"
      @refresh="refetch"
      @clear-filters="reset"
    >
      <template #summary>
        <SpamReviewAlertsSwitch />
      </template>

      <template #actions>
        <UButton
          v-if="matchingOpen > 0"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-check-circle"
          :loading="acknowledgeAll.isPending.value"
          data-testid="alerts-acknowledge-all"
          @click="onAcknowledgeAll"
        >
          {{ t('admin.backoffice.abuse_alerts.acknowledge_all') }}
        </UButton>
      </template>

      <template #filters>
        <UInput
          v-model="filters.q"
          :dir="fieldDir(filters.q)"
          icon="i-heroicons-magnifying-glass"
          :placeholder="t('admin.backoffice.abuse_alerts.search_placeholder')"
          :aria-label="t('admin.backoffice.abuse_alerts.search_placeholder')"
          class="min-w-64"
        />
        <USelect
          v-model="filters.status"
          :items="statusOptions"
          :aria-label="t('admin.backoffice.abuse_alerts.col_status')"
        />
        <USelect
          v-model="filters.severity"
          :items="severityOptions"
          :aria-label="t('admin.backoffice.abuse_alerts.col_severity')"
        />
        <USelect
          v-model="filters.type"
          :items="typeOptions"
          :aria-label="t('admin.backoffice.abuse_alerts.col_type')"
        />
        <USelect
          v-model="filters.sort"
          :items="sortOptions"
          :aria-label="t('admin.backoffice.list.sort_label')"
        />
      </template>

      <template #toolbar>
        <!--
          The counts, stated before the table. An operator opening this tab is
          asking "is there anything waiting for me", and making them count rows
          to find out is the failure mode this whole queue exists to avoid.
        -->
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <UBadge
            :color="stats.unacknowledged ? 'warning' : 'neutral'"
            variant="subtle"
            icon="i-heroicons-inbox-arrow-down"
            data-testid="alerts-open-count"
          >
            {{ t('admin.backoffice.abuse_alerts.stat_open', { count: stats.unacknowledged }, stats.unacknowledged) }}
          </UBadge>
          <UBadge
            v-if="stats.critical"
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
          >
            {{ t('admin.backoffice.abuse_alerts.stat_critical', { count: stats.critical }, stats.critical) }}
          </UBadge>
          <span class="text-xs text-neutral-500">
            {{ t('admin.backoffice.abuse_alerts.auto_block_disabled') }}
          </span>
        </div>
      </template>

      <template #table="{ rows }">
        <UTable
          :data="rows"
          :columns="columns"
          :meta="tableMeta"
        >
          <template #severity-cell="{ row }">
            <UBadge
              :color="severityColor(row.original.severity)"
              :icon="severityIcon(row.original.severity)"
              variant="subtle"
              size="sm"
            >
              {{ severityLabel(row.original.severity) }}
            </UBadge>
          </template>

          <template #account-cell="{ row }">
            <div class="flex min-w-0 flex-col">
              <NuxtLink
                v-if="row.original.user?.id && !row.original.user?.deleted"
                :to="`/admin/lookup?user_id=${row.original.user.id}`"
                class="truncate font-medium text-neutral-900 hover:underline dark:text-neutral-100"
              >
                {{ row.original.user?.name || t('admin.backoffice.abuse_alerts.account_unknown') }}
              </NuxtLink>
              <span
                v-else
                class="flex items-center gap-1 font-medium text-neutral-500"
                :title="t('admin.backoffice.abuse_alerts.account_deleted_hint')"
              >
                <UIcon
                  name="i-heroicons-user-minus"
                  class="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                {{ row.original.user?.name || t('admin.backoffice.abuse_alerts.account_unknown') }}
              </span>
              <span
                v-if="row.original.user?.email"
                class="truncate text-xs text-neutral-500"
                dir="ltr"
              >{{ row.original.user.email }}</span>
              <BackofficeUserPhone
                :user="row.original.user"
                text-class="text-xs text-neutral-600 dark:text-neutral-300"
              />
              <UBadge
                v-if="row.original.user?.is_blocked"
                color="error"
                variant="subtle"
                size="sm"
                class="mt-1 self-start"
              >
                {{ t('admin.backoffice.abuse_alerts.already_blocked') }}
              </UBadge>
            </div>
          </template>

          <template #alert-cell="{ row }">
            <div class="flex min-w-0 flex-col gap-1">
              <span class="truncate font-medium text-neutral-900 dark:text-neutral-100">
                {{ row.original.title }}
              </span>
              <span class="text-xs text-neutral-500">{{ typeLabel(row.original.type) }}</span>
              <a
                v-if="row.original.meta?.form_url"
                :href="row.original.meta.form_url"
                target="_blank"
                rel="noopener"
                class="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline dark:text-primary-400"
              >
                <UIcon
                  name="i-heroicons-arrow-top-right-on-square"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
                {{ t('admin.backoffice.abuse_alerts.open_form') }}
              </a>
              <NuxtLink
                v-if="row.original.meta?.customer_slug"
                :to="`/admin/enterprise/${encodeURIComponent(row.original.meta.customer_slug)}`"
                class="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline dark:text-primary-400"
              >
                <UIcon
                  name="i-heroicons-building-office-2"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
                {{ t('admin.backoffice.abuse_alerts.open_customer') }}
              </NuxtLink>
              <a
                v-if="row.original.type === 'costs.provider' && isHttpsUrl(row.original.meta?.top_up_url)"
                :href="row.original.meta.top_up_url"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline dark:text-primary-400"
              >
                <UIcon
                  name="i-heroicons-arrow-top-right-on-square"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
                {{ t('admin.backoffice.abuse_alerts.open_top_up') }}
              </a>
              <NuxtLink
                v-if="row.original.type === 'costs.provider'"
                to="/admin/costs"
                class="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline dark:text-primary-400"
              >
                <UIcon
                  name="i-heroicons-banknotes"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
                {{ t('admin.backoffice.abuse_alerts.open_costs') }}
              </NuxtLink>
            </div>
          </template>

          <!--
            The reason is the payload of this screen, not a detail behind a
            disclosure: it is the sentence that would have blocked somebody, and
            the operator is being asked to judge exactly it.
          -->
          <template #reason-cell="{ row }">
            <p
              class="max-w-md text-sm whitespace-pre-line text-neutral-700 dark:text-neutral-300"
              :title="row.original.reason || ''"
            >
              {{ row.original.reason || t('admin.backoffice.abuse_alerts.reason_none') }}
            </p>
          </template>

          <template #created_at-cell="{ row }">
            <BackofficeTimeAgo :value="row.original.created_at" />
          </template>

          <template #status-cell="{ row }">
            <div class="flex flex-col gap-1">
              <UBadge
                :color="row.original.acknowledged_at ? 'neutral' : 'warning'"
                variant="subtle"
                size="sm"
              >
                {{ row.original.acknowledged_at
                  ? t('admin.backoffice.abuse_alerts.status_acknowledged')
                  : t('admin.backoffice.abuse_alerts.status_open') }}
              </UBadge>
              <BackofficeTimeAgo
                v-if="row.original.acknowledged_at"
                :value="row.original.acknowledged_at"
                class="text-xs text-neutral-500"
              />
            </div>
          </template>

          <template #actions-cell="{ row }">
            <div class="flex items-center justify-end gap-1">
              <UTooltip
                v-if="canBlock(row.original)"
                :text="t('admin.backoffice.abuse_alerts.block_user')"
              >
                <UButton
                  color="error"
                  variant="ghost"
                  size="xs"
                  icon="i-heroicons-no-symbol-20-solid"
                  :aria-label="t('admin.backoffice.abuse_alerts.block_user')"
                  data-testid="alerts-block-user"
                  @click="openBlock(row.original)"
                />
              </UTooltip>
              <UTooltip
                :text="row.original.acknowledged_at
                  ? t('admin.backoffice.abuse_alerts.reopen')
                  : t('admin.backoffice.abuse_alerts.acknowledge')"
              >
                <UButton
                  :color="row.original.acknowledged_at ? 'neutral' : 'primary'"
                  variant="ghost"
                  size="xs"
                  :icon="row.original.acknowledged_at
                    ? 'i-heroicons-arrow-uturn-left'
                    : 'i-heroicons-check-20-solid'"
                  :loading="pendingId === row.original.id"
                  :aria-label="row.original.acknowledged_at
                    ? t('admin.backoffice.abuse_alerts.reopen')
                    : t('admin.backoffice.abuse_alerts.acknowledge')"
                  data-testid="alerts-acknowledge"
                  @click="onAcknowledge(row.original)"
                />
              </UTooltip>
            </div>
          </template>
        </UTable>
      </template>
    </BackofficeListShell>

    <UModal
      v-model:open="isBlockOpen"
      :title="t('admin.backoffice.abuse_alerts.block_title')"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-neutral-600 dark:text-neutral-300">
            {{ t('admin.backoffice.abuse_alerts.block_consequence', {
              name: blockTarget?.user?.name || blockTarget?.user?.email || '',
            }) }}
          </p>
          <UFormField
            :label="t('admin.backoffice.abuse_alerts.block_reason_label')"
            :help="t('admin.backoffice.abuse_alerts.block_reason_help')"
            required
          >
            <UTextarea
              v-model="blockReason"
              :dir="fieldDir(blockReason)"
              :rows="4"
              class="w-full"
              data-testid="alerts-block-reason"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="isBlockOpen = false"
          >
            {{ t('common.cancel') }}
          </UButton>
          <UButton
            color="error"
            :loading="isBlocking"
            :disabled="!blockReason.trim()"
            data-testid="alerts-block-confirm"
            @click="confirmBlock"
          >
            {{ t('admin.backoffice.abuse_alerts.block_user') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import SpamReviewAlertsSwitch from '~/components/backoffice/alerts/SpamReviewAlertsSwitch.vue'
import { computed, ref } from 'vue'
import { adminApi } from '~/api/admin'
import { fieldDir } from '~/lib/bidi.js'
// One name per line: the nested-query-import guard matches an import
// statement on a single line, and a wrapped list reads as "not imported".
import { useAcknowledgeAlert } from '~/composables/query/useBackoffice.js'
import { useAcknowledgeAllAlerts } from '~/composables/query/useBackoffice.js'
import { useBackofficeAlerts } from '~/composables/query/useBackoffice.js'

/**
 * The moderation queue.
 *
 * Automated abuse detection used to block accounts on its own — silently, with
 * no record an operator could review and no way to catch a false positive
 * before the customer wrote in. Detection now files here instead, and this
 * screen is where a human reads the detector's reason and decides. Blocking is
 * still possible from a row, but it is a deliberate act with its own
 * confirmation and its own audit entry.
 */
definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

const { t } = useI18n()

const defaultFilters = {
  q: '',
  // The open queue is the reason to be here; the history is a click away.
  status: 'open',
  severity: 'all',
  type: 'all',
  sort: 'severity',
  page: 1,
  per_page: 25,
}

const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters)

// Declared before the query: the interval is read as the query is created.
const autoRefresh = ref(false)

const { data, isLoading, isFetching, error, refetch } = useBackofficeAlerts(params, {
  refetchInterval: computed(() => (autoRefresh.value ? 30000 : false)),
  refetchIntervalInBackground: false,
})

const stats = computed(() => data.value?.meta?.stats || {
  total: 0,
  unacknowledged: 0,
  critical: 0,
  last_24h: 0,
  matching_open: 0,
})

/**
 * How many rows "acknowledge all" would actually take under the filters on
 * screen. Sizing the confirmation from the global open count instead would ask
 * the operator to approve one number and then report a different one back.
 */
const matchingOpen = computed(() => Number(stats.value.matching_open ?? stats.value.unacknowledged ?? 0))

const statusOptions = computed(() => [
  { label: t('admin.backoffice.abuse_alerts.status_open'), value: 'open' },
  { label: t('admin.backoffice.abuse_alerts.status_acknowledged'), value: 'acknowledged' },
  { label: t('admin.backoffice.abuse_alerts.status_all'), value: 'all' },
])

const severityOptions = computed(() => [
  { label: t('admin.backoffice.abuse_alerts.severity_all'), value: 'all' },
  { label: t('admin.backoffice.abuse_alerts.severity_critical'), value: 'critical' },
  { label: t('admin.backoffice.abuse_alerts.severity_warning'), value: 'warning' },
  { label: t('admin.backoffice.abuse_alerts.severity_info'), value: 'info' },
])

const typeOptions = computed(() => [
  { label: t('admin.backoffice.abuse_alerts.type_all'), value: 'all' },
  { label: t('admin.backoffice.abuse_alerts.type_spam_form'), value: 'spam.form' },
  { label: t('admin.backoffice.abuse_alerts.type_spam_email_integration'), value: 'spam.email_integration' },
  { label: t('admin.backoffice.abuse_alerts.type_billing_discount_unverified'), value: 'billing.discount_unverified' },
  { label: t('admin.backoffice.abuse_alerts.type_billing_discount_missing'), value: 'billing.discount_missing' },
  { label: t('admin.backoffice.abuse_alerts.type_enterprise_ai_quota'), value: 'enterprise.ai_quota' },
  { label: t('admin.backoffice.abuse_alerts.type_enterprise_messaging_quota'), value: 'enterprise.messaging_quota' },
  { label: t('admin.backoffice.abuse_alerts.type_enterprise_hours_bank'), value: 'enterprise.hours_bank' },
  { label: t('admin.backoffice.abuse_alerts.type_enterprise_responses'), value: 'enterprise.responses' },
  { label: t('admin.backoffice.abuse_alerts.type_enterprise_renewal'), value: 'enterprise.renewal' },
  { label: t('admin.backoffice.abuse_alerts.type_costs_provider'), value: 'costs.provider' },
  { label: t('admin.backoffice.abuse_alerts.type_email_risk_limit'), value: 'email.risk_limit' },
])

const sortOptions = computed(() => [
  { label: t('admin.backoffice.abuse_alerts.sort_severity'), value: 'severity' },
  { label: t('admin.backoffice.list.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.list.sort_oldest'), value: 'oldest' },
])

/**
 * Below its breakpoint a column drops out rather than pushing the table into a
 * horizontal scroll. On a phone, how bad / whose account / what happened is the
 * whole answer, so those stay.
 */
const responsive = (breakpoint) => ({
  class: { th: `hidden ${breakpoint}:table-cell`, td: `hidden ${breakpoint}:table-cell` },
})

const columns = computed(() => [
  { accessorKey: 'severity', header: t('admin.backoffice.abuse_alerts.col_severity') },
  { accessorKey: 'account', header: t('admin.backoffice.abuse_alerts.col_account') },
  { accessorKey: 'alert', header: t('admin.backoffice.abuse_alerts.col_alert') },
  { accessorKey: 'reason', header: t('admin.backoffice.abuse_alerts.col_reason'), meta: responsive('md') },
  { accessorKey: 'created_at', header: t('admin.backoffice.abuse_alerts.col_when'), meta: responsive('sm') },
  { accessorKey: 'status', header: t('admin.backoffice.abuse_alerts.col_status'), meta: responsive('sm') },
  { accessorKey: 'actions', header: '' },
])

/**
 * Open alerts are tinted as well as badged: the badge says what the row is, the
 * tint makes a backlog findable while scrolling. `UTable` reads `meta` once
 * when it builds its TanStack instance, so this stays a stable object whose
 * function reads the row at render time.
 */
const tableMeta = {
  class: {
    tr: (row) => (row.original?.acknowledged_at ? 'opacity-70' : 'bg-amber-50/60 dark:bg-amber-950/20'),
  },
}

const segments = computed(() => [
  {
    id: 'open',
    label: t('admin.backoffice.abuse_alerts.seg_open'),
    icon: 'i-heroicons-inbox-arrow-down',
    patch: { status: 'open', severity: 'all' },
  },
  {
    id: 'critical',
    label: t('admin.backoffice.abuse_alerts.seg_critical'),
    icon: 'i-heroicons-exclamation-triangle',
    patch: { status: 'open', severity: 'critical' },
  },
  {
    id: 'all',
    label: t('admin.backoffice.abuse_alerts.seg_all'),
    icon: 'i-heroicons-clock',
    patch: { status: 'all', severity: 'all' },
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

function severityColor(severity) {
  if (severity === 'critical') return 'error'
  if (severity === 'warning') return 'warning'
  return 'neutral'
}

function severityIcon(severity) {
  if (severity === 'critical') return 'i-heroicons-exclamation-triangle'
  if (severity === 'warning') return 'i-heroicons-eye'
  return 'i-heroicons-information-circle'
}

// A detector added after this build ships would otherwise render its raw key as
// a label; falling back to the key is ugly but honest, and never blank.
function severityLabel(severity) {
  const key = `admin.backoffice.abuse_alerts.severity_${severity}`
  const label = t(key)
  return label === key ? severity : label
}

function isHttpsUrl(value) {
  return typeof value === 'string' && value.startsWith('https://')
}

function typeLabel(type) {
  const key = `admin.backoffice.abuse_alerts.type_${String(type || '').replace(/\./g, '_')}`
  const label = t(key)
  return label === key ? type : label
}

function canBlock(alert) {
  return Boolean(alert.user?.id) && !alert.user?.deleted && !alert.user?.is_blocked
}

const pendingId = ref(null)
const acknowledge = useAcknowledgeAlert()
const acknowledgeAll = useAcknowledgeAllAlerts()

function onAcknowledge(alert) {
  pendingId.value = alert.id
  acknowledge
    .mutateAsync({ id: alert.id, acknowledged: !alert.acknowledged_at })
    .catch((requestError) => {
      useAlert().error(requestError?.data?.message || t('admin.backoffice.abuse_alerts.acknowledge_error'))
    })
    .finally(() => {
      pendingId.value = null
    })
}

function onAcknowledgeAll() {
  const count = matchingOpen.value

  useAlert().confirm(
    t('admin.backoffice.abuse_alerts.acknowledge_all_confirm', { count }, count),
    () => {
      // Every narrowing filter goes with it. Sending only type/severity would
      // acknowledge the rows a search is currently hiding.
      acknowledgeAll
        .mutateAsync({ q: filters.q, type: filters.type, severity: filters.severity })
        .then((response) => {
          const done = response?.acknowledged ?? 0
          useAlert().success(t('admin.backoffice.abuse_alerts.acknowledge_all_done', { count: done }, done))
        })
        .catch((requestError) => {
          useAlert().error(requestError?.data?.message || t('admin.backoffice.abuse_alerts.acknowledge_error'))
        })
    },
    null,
    10000,
    {
      title: t('admin.backoffice.abuse_alerts.acknowledge_all'),
      successLabel: t('admin.backoffice.abuse_alerts.acknowledge_all'),
    },
  )
}

const isBlockOpen = ref(false)
const isBlocking = ref(false)
const blockTarget = ref(null)
const blockReason = ref('')

/**
 * Pre-fills the detector's own reason. It is the sentence the automatic block
 * would have used, and an operator who agrees with the verdict should not have
 * to retype it — but it stays editable, because the record of *why* an account
 * was suspended should be the human's words whenever they differ.
 */
function openBlock(alert) {
  blockTarget.value = alert
  blockReason.value = alert.reason || alert.title || ''
  isBlockOpen.value = true
}

function confirmBlock() {
  const alert = blockTarget.value
  if (!alert?.user?.id || !blockReason.value.trim()) return

  isBlocking.value = true
  adminApi
    .blockUser({
      user_id: alert.user.id,
      reason: blockReason.value.trim(),
      // The reason box is pre-filled with the detector's own words, which are
      // internal, English, and written for an operator weighing a possible
      // false positive. It is what gets recorded; the customer gets the
      // standard Hebrew notice the API holds.
      notice: 'automated',
    })
    .then(() => {
      useAlert().success(t('admin.backoffice.abuse_alerts.block_done'))
      isBlockOpen.value = false
      // Blocking settles the alert, so it leaves the open queue with it.
      return acknowledge.mutateAsync({ id: alert.id, acknowledged: true })
    })
    .catch((requestError) => {
      useAlert().error(requestError?.data?.message || t('admin.backoffice.abuse_alerts.block_error'))
    })
    .finally(() => {
      isBlocking.value = false
    })
}

useOpnSeoMeta({
  title: t('admin.backoffice.nav.alerts')
})
</script>
