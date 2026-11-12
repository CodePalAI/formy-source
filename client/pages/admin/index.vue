<template>
  <section
    class="space-y-6"
    :aria-label="t('admin.backoffice.overview.title')"
    :aria-busy="isFetching ? 'true' : 'false'"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.overview.title') }}
        </h2>
        <p class="mt-0.5 text-sm text-neutral-500">
          {{ t('admin.backoffice.overview.subtitle') }}
        </p>
      </div>
      <div class="flex items-center gap-3">
        <p
          v-if="generatedAt"
          class="hidden text-xs text-neutral-500 sm:block"
          data-testid="overview-generated-at"
        >
          {{ t('admin.backoffice.overview.updated_at', { value: generatedAt }) }}
        </p>
        <UTooltip :text="t('admin.backoffice.overview.export')">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-down-tray"
            :disabled="!overview"
            :aria-label="t('admin.backoffice.overview.export')"
            data-testid="overview-export"
            @click="exportSnapshot"
          />
        </UTooltip>
        <UTooltip :text="t('admin.backoffice.list.refresh')">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-path"
            :loading="isFetching"
            :aria-label="t('admin.backoffice.list.refresh')"
            data-testid="overview-refresh"
            @click="refresh"
          />
        </UTooltip>
      </div>
    </div>

    <!--
      Total failure only when there is nothing to show. A refresh that fails
      over a page that already has numbers gets the quiet notice below instead:
      blanking a working screen because a background poll timed out costs the
      operator more than the staleness does.
    -->
    <div
      v-if="error && !overview"
      class="rounded-lg border border-rose-200 bg-rose-50 p-5 dark:border-rose-900 dark:bg-rose-950/30"
      role="alert"
      data-testid="overview-error"
    >
      <div class="flex items-start gap-3">
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400"
          aria-hidden="true"
        />
        <div class="space-y-2">
          <h3 class="font-semibold text-rose-900 dark:text-rose-100">
            {{ t('admin.backoffice.overview.error_title') }}
          </h3>
          <p class="text-sm text-rose-800 dark:text-rose-200">
            {{ errorMessage || t('admin.backoffice.list.error_description') }}
          </p>
          <UButton
            size="sm"
            color="error"
            icon="i-heroicons-arrow-path"
            :loading="isFetching"
            data-testid="overview-error-retry"
            @click="refresh"
          >
            {{ t('admin.backoffice.list.retry') }}
          </UButton>
        </div>
      </div>
    </div>

    <template v-else>
      <div
        v-if="error"
        class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
        role="status"
        data-testid="overview-stale"
      >
        <UIcon
          name="i-heroicons-exclamation-circle"
          class="size-5 shrink-0"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          {{ t('admin.backoffice.overview.refresh_failed', { value: generatedAt }) }}
        </span>
        <UButton
          size="xs"
          color="warning"
          variant="soft"
          :loading="isFetching"
          data-testid="overview-stale-retry"
          @click="refresh"
        >
          {{ t('admin.backoffice.list.retry') }}
        </UButton>
      </div>

      <div
        v-if="unavailableSections.length"
        class="rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm dark:border-neutral-800 dark:bg-neutral-900/50"
        role="status"
        data-testid="overview-partial"
      >
        <p class="font-medium text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.overview.partial_title') }}
        </p>
        <p class="mt-0.5 text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.overview.partial_description', { sections: unavailableSections.join(', ') }) }}
        </p>
      </div>

      <!--
        The one thing on this screen that is on fire for customers right now:
        while OpenAI refuses the account, every author who asks for AI is
        turned away. Read live, past the overview's cache.
      -->
      <div
        v-if="aiProvider.unavailable"
        class="rounded-lg border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/30"
        role="alert"
        data-testid="overview-ai-down"
      >
        <div class="flex items-start gap-3">
          <UIcon
            name="i-heroicons-exclamation-triangle"
            class="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400"
            aria-hidden="true"
          />
          <div class="min-w-0 space-y-2">
            <h3 class="font-semibold text-rose-900 dark:text-rose-100">
              {{ t('admin.backoffice.overview.ai_down_title') }}
            </h3>
            <p class="max-w-3xl text-sm text-rose-800 dark:text-rose-200">
              <template v-if="aiDownSince">
                {{ t('admin.backoffice.overview.ai_down_since', { value: aiDownSince }) }}
              </template>
              {{ t('admin.backoffice.overview.ai_down_description') }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                size="sm"
                color="error"
                icon="i-heroicons-arrow-top-right-on-square"
                to="https://platform.openai.com/settings/organization/billing"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="overview-ai-down-billing"
              >
                {{ t('admin.backoffice.overview.ai_down_billing') }}
                <span class="sr-only">{{ t('admin.backoffice.overview.opens_new_tab') }}</span>
              </UButton>
              <UButton
                size="sm"
                color="error"
                variant="outline"
                to="/admin/analytics"
                data-testid="overview-ai-down-health"
              >
                {{ t('admin.backoffice.overview.ai_down_health') }}
              </UButton>
            </div>
          </div>
        </div>
      </div>

      <!--
        A vendor Formy pays is out of money or about to be (/admin/costs).
        Read from the same cheap summary the Costs tab's badge polls.
      -->
      <div
        v-if="costsCritical.length"
        class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100"
        role="alert"
        data-testid="overview-costs-critical"
      >
        <UIcon
          name="i-heroicons-banknotes"
          class="size-5 shrink-0"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          {{ t('admin.backoffice.costs.overview_banner', { names: costsCritical.join(', ') }, costsCritical.length) }}
        </span>
        <UButton
          size="xs"
          color="error"
          to="/admin/costs"
          data-testid="overview-costs-open"
        >
          {{ t('admin.backoffice.costs.overview_banner_action') }}
        </UButton>
      </div>

      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <BackofficeStatCard
          icon="i-heroicons-users"
          :label="t('admin.backoffice.overview.users_total')"
          :value="stat(users.total)"
          :hint="users.total ? t('admin.backoffice.overview.hint_verified_share', { percent: share(users.verified, users.total) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/users"
        />
        <BackofficeStatCard
          icon="i-heroicons-user-plus"
          :label="t('admin.backoffice.overview.users_new_7d_label')"
          :value="stat(users.new_7d)"
          :comparison-label="signupComparison.label"
          :comparison-tone="signupComparison.tone"
          :sparkline="sparkline"
          :hint="data?.users ? t('admin.backoffice.overview.hint_24h', { count: formatNumber(users.new_24h || 0) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/users?sort=newest"
        />
        <BackofficeStatCard
          icon="i-heroicons-envelope"
          :label="t('admin.backoffice.overview.users_unverified_label')"
          :value="stat(users.unverified)"
          :hint="users.total ? t('admin.backoffice.overview.hint_share_of_users', { percent: share(users.unverified, users.total) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/users?status=unverified"
        />
        <BackofficeStatCard
          icon="i-heroicons-rectangle-stack"
          :label="t('admin.backoffice.overview.workspaces_total')"
          :value="stat(workspaces.total)"
          :loading="showSkeleton"
          wrap
          to="/admin/workspaces"
        />
        <BackofficeStatCard
          icon="i-heroicons-document-text"
          :label="t('admin.backoffice.overview.forms_active_card')"
          :value="stat(forms.active)"
          :hint="forms.trashed ? t('admin.backoffice.overview.hint_forms_trashed', { count: formatNumber(forms.trashed) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/forms"
        />
        <BackofficeStatCard
          icon="i-heroicons-eye"
          :label="t('admin.backoffice.overview.views_7d_label')"
          :value="stat(engagement.views_7d)"
          :hint="data?.engagement ? t('admin.backoffice.overview.hint_views_total', { count: formatNumber(engagement.views_total || 0) }) : ''"
          :loading="showSkeleton"
          wrap
        />
        <BackofficeStatCard
          icon="i-heroicons-inbox-arrow-down"
          :label="t('admin.backoffice.overview.submissions_7d_label')"
          :value="stat(submissions.last_7d)"
          :comparison-label="submissionComparison.label"
          :comparison-tone="submissionComparison.tone"
          :hint="data?.submissions ? t('admin.backoffice.overview.hint_total', { count: formatNumber(submissions.total || 0) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/forms?sort=submissions"
        />
        <!--
          The one number on this page that is a *ratio* rather than a count.
          Response volume alone cannot separate "traffic dried up" from "the
          form started rejecting people", and those need opposite responses.
        -->
        <BackofficeStatCard
          icon="i-heroicons-funnel"
          :label="t('admin.backoffice.overview.completion_rate_label')"
          :value="completionRate"
          :hint="completionHint"
          :loading="showSkeleton"
          wrap
        />
        <BackofficeStatCard
          icon="i-heroicons-arrow-uturn-left"
          :label="t('admin.backoffice.overview.abandoned_7d_label')"
          :value="stat(engagement.partial_7d)"
          :hint="abandonHint"
          :loading="showSkeleton"
          wrap
        />
        <!--
          Revenue, so only subscriptions someone pays for. Trials of both kinds
          and staff grants are live plans too; trials are the hint below and
          every kind is in the state breakdown, but none of them is revenue.
        -->
        <BackofficeStatCard
          icon="i-heroicons-credit-card"
          :label="t('admin.backoffice.overview.subscriptions_paying_card')"
          :value="stat(subscriptions.paying)"
          :hint="subscriptions.trialing ? t('admin.backoffice.overview.hint_trialing_short', { count: formatNumber(subscriptions.trialing) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/subscriptions?status=active&source=paid"
        />
        <!--
          A queue somebody has to work, so it is coloured by whether it is
          empty rather than by how big it is.
        -->
        <BackofficeStatCard
          icon="i-heroicons-flag"
          :label="t('admin.backoffice.overview.alerts_open_label')"
          :color="alerts.unacknowledged ? 'warning' : 'neutral'"
          :value="stat(alerts.unacknowledged)"
          :hint="alertsHint"
          :loading="showSkeleton"
          wrap
          to="/admin/alerts?status=open"
        />
        <BackofficeStatCard
          icon="i-heroicons-shield-exclamation"
          :label="t('admin.backoffice.overview.audit_failures_label')"
          :color="audit.failures_24h ? 'warning' : 'neutral'"
          :value="stat(audit.failures_24h)"
          :hint="data?.audit ? t('admin.backoffice.overview.hint_audit_total', { count: formatNumber(audit.last_24h || 0) }) : ''"
          :loading="showSkeleton"
          wrap
          to="/admin/audit?status=failure"
        />
      </div>

      <div class="grid gap-4 lg:grid-cols-3">
        <BackofficeOverviewAttention
          :signals="signals"
          :loading="showSkeleton"
        />

        <div class="lg:col-span-2">
          <BackofficeOverviewChartCard
            :title="t('admin.backoffice.overview.signups_trend')"
            :rows="signupRows"
            :label-header="t('admin.backoffice.overview.col_day')"
            :value-header="t('admin.backoffice.overview.col_signups')"
            :table-caption="t('admin.backoffice.overview.signups_caption')"
            :summary="signupSummary"
            :empty-label="t('admin.backoffice.overview.empty')"
            :loading="showSkeleton"
            :unavailable="!showSkeleton && !data?.users"
          >
            <template #action>
              <UButton
                to="/admin/analytics"
                variant="link"
                color="primary"
                trailing-icon="i-heroicons-arrow-small-left"
                size="sm"
                class="-my-1"
              >
                {{ t('admin.backoffice.overview.view_all_trends') }}
              </UButton>
            </template>
            <ClientOnly>
              <BackofficeLineChart
                :labels="signupLabels"
                :tooltip-titles="signupTooltips"
                :series="signupSeries"
                :height="220"
                :empty-label="t('admin.backoffice.overview.empty')"
              />
              <template #fallback>
                <USkeleton class="h-[220px] w-full" />
              </template>
            </ClientOnly>
          </BackofficeOverviewChartCard>
        </div>
      </div>

      <div class="grid gap-4 lg:grid-cols-3">
        <BackofficeOverviewActivity
          :events="activityEvents"
          :loading="!activityPolledAt"
        />

        <BackofficeOverviewBreakdown
          :title="t('admin.backoffice.overview.subscriptions_by_state')"
          :caption="t('admin.backoffice.overview.subscriptions_caption')"
          :items="subscriptionStates"
          :loading="showSkeleton"
          :unavailable="!showSkeleton && !data?.subscriptions"
        />

        <BackofficeOverviewChartCard
          :title="t('admin.backoffice.overview.acquisition_mix')"
          :rows="channelRows"
          :label-header="t('admin.backoffice.overview.col_channel')"
          :value-header="t('admin.backoffice.overview.col_users')"
          :table-caption="t('admin.backoffice.overview.acquisition_caption')"
          :summary="acquisitionSummary"
          :empty-label="acquisitionEmptyLabel"
          :loading="showSkeleton"
          :unavailable="!showSkeleton && !data?.acquisition"
          :height="200"
        >
          <ClientOnly>
            <BackofficeDonutChart
              :items="channelRows"
              :height="200"
              :empty-label="acquisitionEmptyLabel"
            />
            <template #fallback>
              <USkeleton class="h-[200px] w-full" />
            </template>
          </ClientOnly>
        </BackofficeOverviewChartCard>
      </div>
    </template>
  </section>
</template>

<script setup>
import { formatCalendarDate } from '~/lib/timestamps.js'
import { formatDateTime } from '~/lib/utils.js'
import { computed, ref } from 'vue'
import { useBackofficeCostsSummary, useBackofficeOverview } from '~/composables/query/useBackoffice.js'
import { useBackofficeActivityFeed } from '~/composables/useBackofficeActivityFeed.js'
import { toCsv, downloadCsv, exportTimestamp } from '~/composables/useBackofficeExport.js'
import BackofficeLineChart from '~/components/backoffice/charts/BackofficeLineChart.vue'
import BackofficeDonutChart from '~/components/backoffice/charts/BackofficeDonutChart.vue'
import BackofficeOverviewActivity from '~/components/backoffice/overview/BackofficeOverviewActivity.vue'
import BackofficeOverviewAttention from '~/components/backoffice/overview/BackofficeOverviewAttention.vue'
import BackofficeOverviewBreakdown from '~/components/backoffice/overview/BackofficeOverviewBreakdown.vue'
import BackofficeOverviewChartCard from '~/components/backoffice/overview/BackofficeOverviewChartCard.vue'
import { buildOverviewSignals } from '~/components/backoffice/overview/signals.js'
import { compareMetric } from '~/lib/analytics/admin-analytics.js'
import { translateEnum } from '~/lib/backoffice/labels.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

const { t } = useI18n()
const { data, isLoading, isFetching, error, refresh } = useBackofficeOverview()
const { data: costsSummary } = useBackofficeCostsSummary()
const costsCritical = computed(() => (costsSummary.value?.providers || [])
  .filter(provider => provider?.status === 'critical')
  .map(provider => provider.name))

const overview = computed(() => data.value || null)
const showSkeleton = computed(() => !overview.value && (isLoading.value || isFetching.value))

// Each block defaults to `{}` rather than to zeroes: a section the server
// could not produce must render as "unavailable", never as a confident 0.
const users = computed(() => overview.value?.users || {})
const workspaces = computed(() => overview.value?.workspaces || {})
const forms = computed(() => overview.value?.forms || {})
const submissions = computed(() => overview.value?.submissions || {})
const engagement = computed(() => overview.value?.engagement || {})
const subscriptions = computed(() => overview.value?.subscriptions || {})
const audit = computed(() => overview.value?.audit || {})
const alerts = computed(() => overview.value?.alerts || {})
const acquisition = computed(() => overview.value?.acquisition || {})
const aiProvider = computed(() => overview.value?.ai_provider || {})
const aiDownSince = computed(() => {
  const raw = aiProvider.value.unavailable_since
  if (!raw) return ''

  return formatDateTime(raw, 'he-IL', {
    dateStyle: 'short', timeStyle: 'short', timeZone: overview.value?.timezone || 'Asia/Jerusalem',
  })
})

/**
 * The ticker under the fold. Seeded an hour back so the panel arrives with
 * something in it — an empty "live activity" list on load reads as broken,
 * and the server clamps how far a cursor may reach anyway.
 */
const activityEvents = ref([])
const { lastPolledAt: activityPolledAt } = useBackofficeActivityFeed(true, {
  initialSince: new Date(Date.now() - 55 * 60 * 1000).toISOString(),
  onEvents: (events) => {
    // Newest kept at a bounded length; the panel only ever shows a handful and
    // an unbounded array on a console left open all day is a slow leak.
    activityEvents.value = [...events, ...activityEvents.value].slice(0, 40)
  },
})

const errorMessage = computed(() => error.value?.data?.message || error.value?.response?.data?.message || '')

const SECTION_LABELS = {
  users: 'admin.backoffice.overview.section_users',
  workspaces: 'admin.backoffice.overview.section_workspaces',
  forms: 'admin.backoffice.overview.section_forms',
  submissions: 'admin.backoffice.overview.section_submissions',
  engagement: 'admin.backoffice.overview.section_engagement',
  subscriptions: 'admin.backoffice.overview.section_subscriptions',
  audit: 'admin.backoffice.overview.section_audit',
  alerts: 'admin.backoffice.overview.section_alerts',
  acquisition: 'admin.backoffice.overview.section_acquisition',
}

const unavailableSections = computed(() =>
  (overview.value?.unavailable || []).map((key) => (SECTION_LABELS[key] ? t(SECTION_LABELS[key]) : key)),
)

const generatedAt = computed(() => {
  const raw = overview.value?.generated_at
  if (!raw) return ''

  return formatDateTime(raw, 'he-IL', {
    dateStyle: 'short', timeStyle: 'short', timeZone: overview.value.timezone || 'Asia/Jerusalem',
  })
})

function formatNumber(value) {
  const count = Number(value)
  return Number.isFinite(count) ? new Intl.NumberFormat('he-IL').format(count) : '—'
}

/**
 * A missing section shows an em dash, not a zero. The distinction is the whole
 * point of the partial-failure handling: "no subscriptions" and "we could not
 * count the subscriptions" are different answers.
 */
function stat(value) {
  return Number.isFinite(Number(value)) && value !== null && value !== undefined ? Number(value) : '—'
}

function share(part, total) {
  const numerator = Number(part)
  const denominator = Number(total)
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0

  return Math.round((numerator / denominator) * 100)
}

/**
 * Movement against the immediately preceding window of the same length, using
 * the same helper (and therefore the same rounding and the same treatment of a
 * zero baseline) as the trends tab.
 */
function comparison(current, previous, available) {
  if (!available) return { label: '', tone: 'neutral' }

  const result = compareMetric(current, previous)

  if (result.status === 'new') {
    return { label: t('admin.backoffice.overview.comparison_new'), tone: 'positive' }
  }

  if (result.status === 'flat') {
    // Nothing happened in either window: saying "0% change" about two zeroes
    // is noise dressed up as a measurement.
    if (!Number(current) && !Number(previous)) return { label: '', tone: 'neutral' }

    return { label: t('admin.backoffice.overview.comparison_flat'), tone: 'neutral' }
  }

  if (result.status === 'unavailable') return { label: '', tone: 'neutral' }

  const value = `${result.percent > 0 ? '+' : ''}${result.percent}%`

  return {
    label: t('admin.backoffice.overview.comparison_previous', { value }),
    tone: result.status === 'up' ? 'positive' : 'negative',
  }
}

const signupComparison = computed(() =>
  comparison(users.value.new_7d, users.value.previous_7d, Boolean(overview.value?.users)),
)

const submissionComparison = computed(() =>
  comparison(submissions.value.last_7d, submissions.value.previous_7d, Boolean(overview.value?.submissions)),
)

const timeseries = computed(() => users.value.timeseries || [])

// Two weeks is as much history as 64 pixels can carry legibly.
const sparkline = computed(() => timeseries.value.slice(-14).map((point) => Number(point.count) || 0))

function formatSignupDate(value, options) {
  return formatDateTime(value, 'he-IL', { ...options, timeZone: overview.value.timezone || 'Asia/Jerusalem' })
    || formatCalendarDate(value, 'he-IL', options)
}

const signupLabels = computed(() =>
  timeseries.value.map((point) =>
    formatSignupDate(point.date, { day: '2-digit', month: '2-digit' }),
  ),
)

const signupTooltips = computed(() =>
  timeseries.value.map((point) =>
    formatSignupDate(point.date, { dateStyle: 'full' }),
  ),
)

const signupSeries = computed(() => [{
  label: t('admin.backoffice.overview.col_signups'),
  values: timeseries.value.map((point) => Number(point.count) || 0),
  colorIndex: 0,
  fill: true,
  // Today is still filling up; drawn dashed so its dip does not read as a
  // collapse in demand.
  partialFromIndex: Math.max(timeseries.value.length - 1, 0),
}])

const signupRows = computed(() =>
  timeseries.value.map((point) => ({
    label: formatSignupDate(point.date, { dateStyle: 'medium' }),
    value: formatNumber(point.count),
    rawValue: Number(point.count) || 0,
  })),
)

const signupSummary = computed(() => {
  if (!timeseries.value.length) return ''

  const total = timeseries.value.reduce((sum, point) => sum + (Number(point.count) || 0), 0)
  if (total === 0) return ''

  const peak = timeseries.value.reduce((best, point) =>
    (Number(point.count) || 0) > (Number(best.count) || 0) ? point : best,
  )

  return t('admin.backoffice.overview.signups_summary', {
    total: formatNumber(total),
    peak: formatNumber(peak.count),
    date: formatSignupDate(peak.date, { dateStyle: 'medium' }),
  })
})

/**
 * Only channels that were actually attributed. Folding the untracked rows in
 * as a slice would draw one enormous wedge labelled "unknown" on an instance
 * that simply has not started collecting attribution — a decoration that looks
 * like a finding. The coverage is stated in words underneath instead.
 */
const channelRows = computed(() =>
  (acquisition.value.by_channel || []).map((row) => ({
    label: translateEnum(t, 'admin.backoffice.channels.', row.key),
    value: Number(row.count) || 0,
  })),
)

const acquisitionSummary = computed(() => {
  const total = Number(acquisition.value.total) || 0
  const tracked = Number(acquisition.value.tracked) || 0
  if (!total || !tracked) return ''

  return t('admin.backoffice.overview.acquisition_summary', {
    tracked: formatNumber(tracked),
    total: formatNumber(total),
  })
})

const acquisitionEmptyLabel = computed(() =>
  Number(acquisition.value.total) > 0
    ? t('admin.backoffice.overview.acquisition_none')
    : t('admin.backoffice.overview.empty'),
)

const subscriptionStates = computed(() =>
  Object.entries(subscriptions.value.by_state || {}).map(([state, count]) => ({
    key: state,
    label: translateEnum(t, 'admin.backoffice.overview.state_', state),
    value: count,
    to: `/admin/subscriptions?status=${encodeURIComponent(state)}`,
  })),
)

const signals = computed(() => (overview.value ? buildOverviewSignals(overview.value) : []))

/**
 * A ratio is only meaningful next to the traffic it was measured over, and the
 * server withholds it entirely when no views were observed — "we cannot say"
 * and "nobody converted" are different answers and must not share a rendering.
 */
const completionRate = computed(() => {
  const rate = engagement.value.completion_rate_7d
  if (rate === null || rate === undefined) return '—'

  return `${Math.round(Number(rate) * 100)}%`
})

const completionHint = computed(() => {
  if (!overview.value?.engagement) return ''

  const views = Number(engagement.value.views_7d) || 0
  if (!views) return t('admin.backoffice.overview.hint_completion_no_views')

  return t('admin.backoffice.overview.hint_completion', {
    submissions: formatNumber(engagement.value.submissions_7d || 0),
    views: formatNumber(views),
  })
})

const abandonHint = computed(() => {
  const rate = engagement.value.abandon_rate_7d
  if (rate === null || rate === undefined) return ''

  return t('admin.backoffice.overview.hint_abandon', { percent: Math.round(Number(rate) * 100) })
})

const alertsHint = computed(() => {
  if (!overview.value?.alerts) return ''

  const critical = Number(alerts.value.critical) || 0
  if (critical > 0) {
    return t('admin.backoffice.overview.hint_alerts_critical', { count: formatNumber(critical) })
  }

  return t('admin.backoffice.overview.hint_alerts_total', {
    count: formatNumber(alerts.value.total || 0),
  })
})

/**
 * The snapshot as a spreadsheet.
 *
 * Every list tab can already export what it is showing; the page the numbers
 * actually get copied *out of* — into a board deck, a weekly update, a
 * back-of-envelope check — could not. This writes one row per metric rather
 * than one wide row, because that is the shape somebody pastes into a sheet
 * and charts.
 *
 * Missing sections export as an empty value, never as a zero, for exactly the
 * reason the cards render an em dash.
 */
function exportSnapshot() {
  const payload = overview.value
  if (!payload) return

  const value = (raw) => (Number.isFinite(Number(raw)) && raw !== null && raw !== undefined ? Number(raw) : '')

  const rows = [
    ['overview.users_total', users.value.total],
    ['overview.users_verified', users.value.verified],
    ['overview.users_unverified', users.value.unverified],
    ['overview.users_new_24h', users.value.new_24h],
    ['overview.users_new_7d', users.value.new_7d],
    ['overview.users_previous_7d', users.value.previous_7d],
    ['overview.workspaces_total', workspaces.value.total],
    ['overview.forms_active', forms.value.active],
    ['overview.forms_trashed', forms.value.trashed],
    ['overview.views_total', engagement.value.views_total],
    ['overview.views_7d', engagement.value.views_7d],
    ['overview.submissions_total', submissions.value.total],
    ['overview.submissions_7d', submissions.value.last_7d],
    ['overview.partial_7d', engagement.value.partial_7d],
    ['overview.completion_rate_7d', engagement.value.completion_rate_7d],
    ['overview.subscriptions_paying', subscriptions.value.paying],
    ['overview.subscriptions_active', subscriptions.value.active],
    ['overview.subscriptions_trialing', subscriptions.value.trialing],
    ['overview.subscriptions_past_due', subscriptions.value.past_due],
    ['overview.alerts_open', alerts.value.unacknowledged],
    ['overview.alerts_critical', alerts.value.critical],
    ['overview.audit_failures_24h', audit.value.failures_24h],
  ].map(([key, raw]) => ({ key, value: value(raw) }))

  const csv = toCsv(
    [
      { label: t('admin.backoffice.overview.export_col_metric'), value: (row) => row.key },
      { label: t('admin.backoffice.overview.export_col_value'), value: (row) => row.value },
    ],
    [
      { key: 'generated_at', value: payload.generated_at || '' },
      ...rows,
      // The sign-up series, so the export can be charted rather than just read.
      ...timeseries.value.map((point) => ({
        key: `signups.${point.date}`,
        value: Number(point.count) || 0,
      })),
    ],
  )

  downloadCsv(csv, `formy-overview-${exportTimestamp()}.csv`)
}
</script>
