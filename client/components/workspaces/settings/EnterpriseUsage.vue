<template>
  <div
    class="space-y-5"
    data-testid="workspace-enterprise-usage"
  >
    <div>
      <h3 class="text-lg font-medium text-neutral-900 dark:text-neutral-100">
        {{ t('enterprise.usage.title') }}
      </h3>
      <p
        v-if="workspace?.enterprise?.customer_name"
        class="mt-1 text-sm text-neutral-500 dark:text-neutral-400"
      >
        {{ t('enterprise.usage.subtitle', { customer: workspace.enterprise.customer_name }) }}
      </p>
    </div>

    <div
      v-if="usageQuery.isPending.value && !usage"
      class="space-y-3"
      aria-busy="true"
    >
      <USkeleton class="h-10 w-full" />
      <USkeleton class="h-10 w-full" />
      <USkeleton class="h-32 w-full" />
    </div>

    <UAlert
      v-else-if="usageQuery.isError.value && !usage"
      icon="i-heroicons-exclamation-triangle"
      color="error"
      variant="soft"
      :description="t('enterprise.usage.load_failed')"
      :actions="[{ label: t('enterprise.usage.retry'), color: 'error', variant: 'outline', onClick: () => usageQuery.refetch() }]"
    />

    <p
      v-else-if="!usage"
      class="text-sm text-neutral-500 dark:text-neutral-400"
    >
      {{ t('enterprise.usage.none') }}
    </p>

    <template v-else>
      <EnterpriseUsageNotice
        :workspace="workspace"
        :subjects="['contract']"
      />

      <EnterpriseUsageDetails :usage="usage" />

      <section
        v-if="usage.is_customer_admin && usage.hours"
        class="space-y-3 border-t border-neutral-200 pt-5"
        data-testid="workspace-enterprise-hours"
      >
        <h4 class="text-sm font-semibold">
          {{ t('admin.backoffice.enterprise.hours.title') }}
        </h4>
        <p class="max-w-prose text-sm text-neutral-600">
          {{ t('admin.backoffice.enterprise.hours.editor_description') }}
        </p>
        <dl class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <div
            v-for="row in hoursRows"
            :key="row.key"
          >
            <dt class="text-sm text-neutral-600">
              {{ row.label }}
            </dt>
            <dd class="font-medium tabular-nums">
              {{ row.value }}
            </dd>
          </div>
        </dl>
      </section>

      <section
        v-if="usage.can_see_breakdown"
        class="space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
        data-testid="workspace-enterprise-breakdown"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('enterprise.usage.breakdown_title') }}
            </h4>
            <p class="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              {{ usage.breakdown_scope === 'customer' ? t('enterprise.usage.scope_customer') : t('enterprise.usage.scope_workspace') }}
            </p>
          </div>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-down-tray"
            :loading="exporting"
            data-testid="workspace-enterprise-export"
            @click="exportCsv"
          >
            {{ t('enterprise.usage.export_csv') }}
          </UButton>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <SegmentedControl
            v-if="metricItems.length > 1"
            v-model="metric"
            :options="metricItems"
            size="xs"
            :aria-label="t('enterprise.usage.metric_label')"
          />
          <SegmentedControl
            v-model="by"
            :options="byItems"
            size="xs"
            :aria-label="t('enterprise.usage.group_label')"
          />
        </div>

        <UAlert
          v-if="breakdownQuery.isError.value"
          icon="i-heroicons-exclamation-triangle"
          color="error"
          variant="soft"
          :description="t('enterprise.usage.load_failed')"
        />
        <EnterpriseBreakdownList
          v-else
          :rows="breakdownQuery.data.value || []"
          :loading="breakdownQuery.isPending.value"
          test-id="workspace-enterprise-breakdown-list"
        />
      </section>

      <section
        v-if="usage.is_customer_admin"
        class="space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
        data-testid="workspace-enterprise-reports"
      >
        <div class="min-w-0">
          <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {{ t('enterprise.usage.reports_title') }}
          </h4>
          <p class="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            {{ t('enterprise.usage.reports_intro') }}
          </p>
        </div>

        <div
          v-if="reportsQuery.isPending.value"
          class="space-y-2"
        >
          <USkeleton class="h-10 w-full" />
          <USkeleton class="h-10 w-full" />
        </div>
        <UAlert
          v-else-if="reportsQuery.isError.value"
          icon="i-heroicons-exclamation-triangle"
          color="error"
          variant="soft"
          :description="t('enterprise.usage.reports_load_failed')"
        />
        <p
          v-else-if="!reports.length"
          class="text-sm text-neutral-500 dark:text-neutral-400"
        >
          {{ t('enterprise.usage.reports_empty') }}
        </p>
        <ul
          v-else
          class="divide-y divide-neutral-200 dark:divide-neutral-800"
          data-testid="workspace-enterprise-reports-list"
        >
          <li
            v-for="report in reports"
            :key="report.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2.5"
            :data-testid="`workspace-enterprise-report-${report.id}`"
          >
            <div class="min-w-0">
              <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                {{ t('enterprise.usage.report_name', { year: report.contract_year, quarter: report.quarter }) }}
              </p>
              <p class="text-xs text-neutral-500 dark:text-neutral-400">
                {{ t('enterprise.usage.report_period', { start: contractDay(report.period_start, locale), end: contractLastDay(report.period_end, locale) }) }}
              </p>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                v-for="format in report.formats"
                :key="format"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-down-tray"
                :aria-label="t('enterprise.usage.report_download', { year: report.contract_year, quarter: report.quarter, format: t(`enterprise.usage.report_format.${format}`) })"
                :loading="downloading === `${report.id}:${format}`"
                :disabled="downloading !== null"
                :data-testid="`workspace-enterprise-report-${report.id}-${format}`"
                @click="downloadReport(report, format)"
              >
                {{ t(`enterprise.usage.report_format.${format}`) }}
              </UButton>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import EnterpriseBreakdownList from '~/components/enterprise/EnterpriseBreakdownList.vue'
import EnterpriseUsageDetails from '~/components/enterprise/EnterpriseUsageDetails.vue'
import EnterpriseUsageNotice from '~/components/enterprise/EnterpriseUsageNotice.vue'
import { useEnterpriseReports, useEnterpriseUsage, useEnterpriseUsageBreakdown } from '~/composables/query/useEnterpriseUsage'
import { workspaceApi } from '~/api/workspace'
import { downloadCsv } from '~/composables/useBackofficeExport'
import { contractDay, contractLastDay, csvText, number, reportFilename, saveBlob } from '~/lib/backoffice/enterprise.js'

/**
 * "שימוש ומכסות": the organisation's pooled meters for every member of a
 * workspace its contract covers, and for its admins where the units went — by
 * member, workspace, kind of request or month — with the ledger as CSV.
 *
 * A workspace admin sees their own workspace; an admin of the organisation's
 * account sees all of it, and its quarterly reports. The server decides
 * which, and says so.
 */
const { t, locale } = useI18n()
const { current: workspace } = useCurrentWorkspace()
const usageQuery = useEnterpriseUsage(workspace)
const usage = computed(() => usageQuery.data.value ?? null)
const hoursRows = computed(() => {
  const hours = usage.value?.hours
  if (!hours) return []
  const rows = [
    ['bank', hours.bank_hours],
    ['used', hours.used_hours],
    ['remaining', hours.remaining_hours],
    ['committed', hours.committed_hours],
    ['free', hours.free_hours],
  ]
  if (hours.support_hours !== null && hours.support_hours !== undefined) {
    rows.push(
      ['support', `${number(hours.support_used_hours, locale.value)} / ${number(hours.support_hours, locale.value)}`],
      ['support_remaining', hours.support_remaining_hours],
      ['support_committed', hours.support_committed_hours],
    )
  }
  return rows.map(([key, value]) => ({
    key,
    label: t(`admin.backoffice.enterprise.hours.summary.${key}`),
    value: typeof value === 'string' ? value : number(value, locale.value),
  }))
})

const metric = ref('ai_units')
const by = ref('user')

const metricItems = computed(() => [
  { label: t('enterprise.usage.metric_ai'), value: 'ai_units' },
  ...(usage.value?.messages ? [{ label: t('enterprise.usage.metric_messages'), value: 'messages' }] : []),
])

const byItems = computed(() => [
  { label: t('enterprise.usage.by_user'), value: 'user' },
  // Across workspaces only for whoever sees more than one.
  ...(usage.value?.breakdown_scope === 'customer' ? [{ label: t('enterprise.usage.by_workspace'), value: 'workspace' }] : []),
  { label: t('enterprise.usage.by_operation'), value: 'operation' },
  { label: t('enterprise.usage.by_month'), value: 'month' },
])

watch(byItems, (items) => {
  if (!items.some(item => item.value === by.value)) by.value = 'user'
})

const breakdownQuery = useEnterpriseUsageBreakdown(
  () => workspace.value?.id ?? null,
  metric,
  by,
  { enabled: () => usage.value?.can_see_breakdown === true },
)

const reportsQuery = useEnterpriseReports(
  () => workspace.value?.id ?? null,
  { enabled: () => usage.value?.is_customer_admin === true },
)
const reports = computed(() => reportsQuery.data.value || [])

const downloading = ref(null)
function downloadReport(report, format) {
  if (!workspace.value?.id) return
  downloading.value = `${report.id}:${format}`
  workspaceApi.enterprise.downloadReport(workspace.value.id, report.id, format)
    .then((blob) => saveBlob(blob, reportFilename(report, format)))
    .catch(() => useAlert().error(t('enterprise.usage.report_failed')))
    .finally(() => {
      downloading.value = null
    })
}

const exporting = ref(false)
function exportCsv() {
  if (!workspace.value?.id) return
  exporting.value = true
  workspaceApi.enterprise.exportCsv(workspace.value.id, { metric: metric.value })
    .then((body) => downloadCsv(csvText(body), `usage-${metric.value}-${workspace.value.id}.csv`))
    .catch(() => useAlert().error(t('enterprise.usage.export_failed')))
    .finally(() => {
      exporting.value = false
    })
}
</script>
