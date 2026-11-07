<template>
  <div
    class="space-y-4"
    :data-testid="`enterprise-usage-panel-${metric}`"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />

    <template v-else>
      <UAlert
        v-if="usageError && !usage"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
        :data-testid="`enterprise-${metric}-usage-error`"
      />
      <div class="grid gap-3 lg:grid-cols-3">
        <UCard
          class="lg:col-span-2"
          :ui="{ body: 'p-4 sm:p-4' }"
        >
          <EnterpriseUsageMeter
            :meter="meter"
            :metric="metric"
            :label="metric === 'ai_units' ? t('admin.backoffice.enterprise.overview.ai') : t('admin.backoffice.enterprise.overview.messages')"
            :test-id="`enterprise-${metric}-meter`"
          />
          <p
            v-if="!poolOpen"
            class="mt-4 text-sm text-neutral-600 dark:text-neutral-400"
            :data-testid="`enterprise-${metric}-pool-closed`"
          >
            {{ t(poolNoteKey(contract, customer.current_contract?.id)) }}
          </p>
          <div
            v-else
            class="mt-4 flex flex-wrap gap-2"
          >
            <UButton
              v-if="metric === 'ai_units' && limited"
              size="sm"
              icon="i-heroicons-plus-circle"
              data-testid="enterprise-ai-add-pack"
              @click="openGrant"
            >
              {{ t('admin.backoffice.enterprise.ai.add_pack') }}
            </UButton>
            <UButton
              v-if="limited"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-heroicons-adjustments-vertical"
              :data-testid="`enterprise-${metric}-adjust`"
              @click="openAdjustment"
            >
              {{ metric === 'messages' ? t('admin.backoffice.enterprise.messaging.raise_cap') : t('admin.backoffice.enterprise.grants.kind_adjustment') }}
            </UButton>
            <EnterpriseAiPauseButton
              v-if="metric === 'ai_units'"
              :contract="contract"
              :summary="usage"
            />
          </div>
        </UCard>

        <UCard :ui="{ body: 'p-4 sm:p-4' }">
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.forecast.title') }}
          </h3>
          <div
            v-if="usageLoading"
            class="mt-2 space-y-2"
          >
            <USkeleton
              v-for="index in 3"
              :key="index"
              class="h-5 w-full"
            />
          </div>
          <p
            v-else-if="!usage"
            class="mt-2 text-sm text-neutral-500"
          >
            —
          </p>
          <p
            v-else-if="!forecast"
            class="mt-2 text-sm text-neutral-500"
          >
            {{ t('admin.backoffice.enterprise.forecast.unlimited') }}
          </p>
          <dl
            v-else
            class="mt-2 space-y-1.5 text-sm"
          >
            <div class="flex justify-between gap-2">
              <dt class="text-neutral-600 dark:text-neutral-400">
                {{ t('admin.backoffice.enterprise.forecast.per_month') }}
              </dt>
              <dd class="tabular-nums">
                {{ number(forecast.per_month, locale) }}
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-neutral-600 dark:text-neutral-400">
                {{ forecast.ended ? t('admin.backoffice.enterprise.forecast.year_total') : t('admin.backoffice.enterprise.forecast.projected') }}
              </dt>
              <dd
                class="tabular-nums"
                :class="forecast.limit !== null && forecast.projected > forecast.limit ? 'font-semibold text-red-700 dark:text-red-400' : ''"
              >
                {{ t('admin.backoffice.enterprise.forecast.projected_of', { projected: number(forecast.projected, locale), limit: number(forecast.limit, locale) }) }}
              </dd>
            </div>
            <div
              v-if="!forecast.ended"
              class="flex justify-between gap-2"
            >
              <dt class="text-neutral-600 dark:text-neutral-400">
                {{ t('admin.backoffice.enterprise.forecast.exhausts') }}
              </dt>
              <dd :class="forecast.exhausts_at ? 'font-semibold text-amber-700 dark:text-amber-400' : ''">
                {{ forecast.exhausts_at ? date(forecast.exhausts_at, locale) : t('admin.backoffice.enterprise.forecast.not_in_term') }}
              </dd>
            </div>
            <div class="flex justify-between gap-2 text-xs text-neutral-500">
              <dt>{{ t('admin.backoffice.enterprise.forecast.elapsed') }}</dt>
              <dd class="tabular-nums">
                {{ t('admin.backoffice.enterprise.forecast.days_of', { elapsed: forecast.elapsed_days, total: forecast.period_days }) }}
              </dd>
            </div>
            <div
              v-if="metric === 'ai_units' && usage?.cost"
              class="flex justify-between gap-2 border-t border-neutral-100 pt-1.5 dark:border-neutral-800"
            >
              <dt class="text-neutral-600 dark:text-neutral-400">
                {{ t('admin.backoffice.enterprise.forecast.model_cost') }}
              </dt>
              <dd class="tabular-nums">
                {{ money(usage.cost.cost_agorot, locale) }}
              </dd>
            </div>
          </dl>
        </UCard>
      </div>

      <UCard v-if="series">
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.chart.title') }}
          </h3>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.chart.description') }}
          </p>
        </template>
        <EnterpriseUsageChart
          :series="series"
          :metric="metric"
          :test-id="`enterprise-${metric}-chart`"
        />
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.breakdown.title') }}
            </h3>
            <div class="flex flex-wrap items-center gap-3">
              <USwitch
                v-model="allPeriods"
                size="sm"
                :label="t('admin.backoffice.enterprise.breakdown.all_periods')"
              />
              <SegmentedControl
                v-model="by"
                :options="byItems"
                size="xs"
                :aria-label="t('admin.backoffice.enterprise.breakdown.group_label')"
              />
              <EnterpriseCsvButton
                :columns="breakdownCsvColumns"
                :rows="breakdown || []"
                :filename="csvFilename(customer.slug, `${metric}-by-${by}`)"
                :test-id="`enterprise-${metric}-breakdown-csv`"
              />
            </div>
          </div>
        </template>
        <UAlert
          v-if="breakdownError && !breakdown"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="t('admin.backoffice.enterprise.errors.load')"
        />
        <EnterpriseBreakdownList
          v-else
          :rows="breakdown || []"
          :loading="breakdownLoading"
          :test-id="`enterprise-${metric}-breakdown`"
        />
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.ledger.title') }}
            </h3>
            <div class="flex flex-wrap items-center gap-2">
              <USelect
                v-model="status"
                :items="statusItems"
                size="xs"
                class="w-32"
                :aria-label="t('admin.backoffice.enterprise.ledger.status_filter')"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-down-tray"
                :loading="exporting"
                :data-testid="`enterprise-${metric}-export`"
                @click="exportCsv"
              >
                {{ t('admin.backoffice.enterprise.ledger.export') }}
              </UButton>
            </div>
          </div>
        </template>
        <div
          v-if="ledgerLoading"
          class="space-y-2"
        >
          <USkeleton
            v-for="index in 3"
            :key="index"
            class="h-8 w-full"
          />
        </div>
        <UAlert
          v-else-if="ledgerError && !ledger"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="t('admin.backoffice.enterprise.errors.load')"
        />
        <EnterpriseLedgerList
          v-else
          :entries="ledger?.data || []"
        />
        <div
          v-if="(ledger?.meta?.last_page || 1) > 1"
          class="mt-3 flex justify-center"
        >
          <UPagination
            v-model:page="page"
            :total="ledger.meta.total"
            :items-per-page="ledger.meta.per_page"
            size="sm"
          />
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.grants.history') }}
            </h3>
            <EnterpriseCsvButton
              :columns="grantCsvColumns"
              :rows="metricGrants"
              :filename="csvFilename(customer.slug, `${metric}-grants`)"
              :test-id="`enterprise-${metric}-grants-csv`"
            />
          </div>
        </template>
        <div
          v-if="grantsLoading"
          class="space-y-2"
        >
          <USkeleton
            v-for="index in 2"
            :key="index"
            class="h-8 w-full"
          />
        </div>
        <UAlert
          v-else-if="grantsError && !grants"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="t('admin.backoffice.enterprise.errors.load')"
        />
        <p
          v-else-if="!metricGrants.length"
          class="text-sm text-neutral-500"
        >
          {{ t('admin.backoffice.enterprise.grants.empty') }}
        </p>
        <ul
          v-else
          class="divide-y divide-neutral-100 dark:divide-neutral-800"
        >
          <li
            v-for="grant in metricGrants"
            :key="grant.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
          >
            <span class="flex min-w-0 items-center gap-2">
              <UBadge
                :color="grant.kind === 'pack' ? 'primary' : 'neutral'"
                variant="subtle"
                size="sm"
              >
                {{ grant.kind === 'pack' ? t('admin.backoffice.enterprise.grants.kind_pack') : t('admin.backoffice.enterprise.grants.kind_adjustment') }}
              </UBadge>
              <span
                class="tabular-nums font-medium"
                dir="ltr"
              >{{ grant.units > 0 ? '+' : '' }}{{ number(grant.units, locale) }}</span>
              <span
                v-if="grant.price_agorot"
                class="text-neutral-600 dark:text-neutral-400"
              >· {{ money(grant.price_agorot, locale) }}</span>
              <span
                v-if="grant.reason"
                class="truncate text-xs text-neutral-500"
              >· {{ grant.reason }}</span>
            </span>
            <span class="text-xs text-neutral-500">
              {{ dateTime(grant.created_at, locale) }}
              <template v-if="grant.created_by">· <bdi>{{ grant.created_by.name }}</bdi></template>
            </span>
          </li>
        </ul>
      </UCard>

      <EnterpriseGrantModal
        :key="grantKey"
        v-model:open="grantOpen"
        :contract="contract"
        :step-up-required="stepUpRequired"
        :metric="metric"
        :initial-kind="grantKind"
      />
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { downloadCsv } from '~/composables/useBackofficeExport'
import {
  useBackofficeEnterpriseBreakdown,
  useBackofficeEnterpriseGrants,
  useBackofficeEnterpriseLedger,
  useBackofficeEnterpriseUsage,
} from '~/composables/query/useBackofficeEnterprise.js'
import { csvText, date, dateTime, money, number, poolNoteKey } from '~/lib/backoffice/enterprise.js'
import EnterpriseUsageMeter from '~/components/enterprise/EnterpriseUsageMeter.vue'
import EnterpriseBreakdownList from '~/components/enterprise/EnterpriseBreakdownList.vue'
import EnterpriseNoContract from './EnterpriseNoContract.vue'
import EnterpriseAiPauseButton from './EnterpriseAiPauseButton.vue'
import EnterpriseGrantModal from './EnterpriseGrantModal.vue'
import EnterpriseLedgerList from './EnterpriseLedgerList.vue'
import EnterpriseCsvButton from './EnterpriseCsvButton.vue'
import EnterpriseUsageChart from './EnterpriseUsageChart.vue'
import { breakdownColumns, csvFilename, grantColumns } from '~/lib/backoffice/enterprise-csv.js'

/** One pooled quota (AI requests or SMS/WhatsApp messages) in full: meter, forecast, breakdown, ledger and grants. */
const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
  metric: { type: String, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const contractId = computed(() => props.contract?.id || null)
/** Past its grace, or taken over by a newer contract: the pools are history. */
const poolOpen = computed(() => props.contract?.pool_open !== false)

const { data: usage, isLoading: usageLoading, isError: usageError } = useBackofficeEnterpriseUsage(contractId)
const meter = computed(() => (props.metric === 'ai_units' ? usage.value?.ai : usage.value?.messages) || null)
/** Packs and adjustments change a limit; an unlimited quota has none, and the server refuses them. */
const limited = computed(() => meter.value?.limited === true)
const forecast = computed(() => usage.value?.forecast?.[props.metric] || null)
const series = computed(() => usage.value?.series?.[props.metric] || null)

const by = ref(props.metric === 'messages' ? 'operation' : 'user')
const allPeriods = ref(false)
const byItems = computed(() => ['user', 'workspace', 'operation', 'month'].map((value) => ({
  value,
  label: t(`admin.backoffice.enterprise.breakdown.by_${value}`),
})))
const breakdownParams = computed(() => ({ metric: props.metric, by: by.value, all_periods: allPeriods.value ? 1 : 0 }))
const { data: breakdown, isLoading: breakdownLoading, isError: breakdownError } = useBackofficeEnterpriseBreakdown(contractId, breakdownParams)
const breakdownCsvColumns = computed(() => breakdownColumns(t, by.value))

const page = ref(1)
const status = ref('all')
const statusItems = computed(() => [
  { value: 'all', label: t('admin.backoffice.enterprise.ledger.status_all') },
  { value: 'charged', label: t('admin.backoffice.enterprise.ledger.status_charged') },
  { value: 'refunded', label: t('admin.backoffice.enterprise.ledger.status_refunded') },
])
watch([status, allPeriods], () => {
  page.value = 1
})
const ledgerParams = computed(() => ({
  metric: props.metric,
  page: page.value,
  per_page: 25,
  all_periods: allPeriods.value ? 1 : 0,
  ...(status.value === 'all' ? {} : { status: status.value }),
}))
const { data: ledger, isLoading: ledgerLoading, isError: ledgerError } = useBackofficeEnterpriseLedger(contractId, ledgerParams)

const { data: grants, isLoading: grantsLoading, isError: grantsError } = useBackofficeEnterpriseGrants(contractId)
const metricGrants = computed(() => (grants.value || []).filter((grant) => grant.metric === props.metric))
const grantCsvColumns = computed(() => grantColumns(t))

const grantOpen = ref(false)
const grantKind = ref('pack')
const grantKey = ref(0)
function openGrant() {
  grantKind.value = 'pack'
  grantKey.value += 1
  grantOpen.value = true
}
function openAdjustment() {
  grantKind.value = 'adjustment'
  grantKey.value += 1
  grantOpen.value = true
}

const exporting = ref(false)
function exportCsv() {
  exporting.value = true
  backofficeApi.enterprise.ledgerCsv(props.contract.id, { metric: props.metric, all_periods: allPeriods.value ? 1 : 0 })
    .then((body) => downloadCsv(csvText(body), `${props.customer.slug}-${props.metric}-ledger.csv`))
    .catch(() => alert.error(t('admin.backoffice.enterprise.errors.export')))
    .finally(() => {
      exporting.value = false
    })
}
</script>
