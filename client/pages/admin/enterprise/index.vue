<template>
  <div
    class="space-y-4"
    data-testid="enterprise-list"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.enterprise.list.title') }}
        </h2>
        <p class="text-sm text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.enterprise.list.description') }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <EnterpriseCsvButton
          :columns="csvColumns"
          :rows="rows"
          :filename="csvFilename('enterprise', 'customers')"
          size="sm"
          test-id="enterprise-list-csv"
        />
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-path"
          :loading="isFetching"
          :aria-label="t('admin.backoffice.list.refresh')"
          data-backoffice-action="refresh"
          @click="refetch()"
        />
        <UButton
          to="/admin/enterprise/new"
          size="sm"
          icon="i-heroicons-plus"
          data-testid="enterprise-new-customer"
        >
          {{ t('admin.backoffice.enterprise.tabs.new') }}
        </UButton>
      </div>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('admin.backoffice.enterprise.errors.load')"
    >
      <template #actions>
        <UButton
          size="xs"
          color="error"
          variant="soft"
          @click="refetch()"
        >
          {{ t('admin.backoffice.list.retry') }}
        </UButton>
      </template>
    </UAlert>

    <div
      v-else-if="isLoading"
      class="space-y-2"
    >
      <USkeleton
        v-for="index in 3"
        :key="index"
        class="h-14 w-full"
      />
    </div>

    <div
      v-else-if="!rows.length"
      class="rounded-lg border border-dashed border-neutral-300 p-8 text-center dark:border-neutral-700"
      data-testid="enterprise-list-empty"
    >
      <UIcon
        name="i-heroicons-building-office-2"
        class="mx-auto size-8 text-neutral-400"
        aria-hidden="true"
      />
      <p class="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.enterprise.list.empty') }}
      </p>
    </div>

    <div
      v-else
      class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800"
    >
      <UTable
        :data="rows"
        :columns="columns"
        :caption="t('admin.backoffice.enterprise.list.title')"
        data-testid="enterprise-list-table"
      >
        <template #customer-cell="{ row }">
          <NuxtLink
            :to="`/admin/enterprise/${encodeURIComponent(row.original.slug)}`"
            class="flex min-w-0 max-w-64 flex-col font-medium text-primary-700 hover:underline sm:max-w-80 dark:text-primary-300"
            :title="row.original.name"
            :data-testid="`enterprise-row-${row.original.slug}`"
          >
            <span class="truncate">{{ row.original.name }}</span>
            <span class="text-xs font-normal text-neutral-500">
              {{ t(`admin.backoffice.enterprise.customer_status.${row.original.status}`) }}
              <template v-if="row.original.contract?.quote_number">
                · {{ t('admin.backoffice.enterprise.list.quote', { number: row.original.contract.quote_number }) }}
              </template>
            </span>
          </NuxtLink>
        </template>

        <template #term-cell="{ row }">
          <div
            v-if="row.original.contract"
            class="flex flex-col gap-1"
          >
            <UBadge
              :color="phaseColor(contractState(row.original.contract))"
              variant="subtle"
              size="sm"
              class="self-start"
            >
              {{ t(`admin.backoffice.enterprise.phase.${contractState(row.original.contract)}`) }}
            </UBadge>
            <span class="text-xs text-neutral-600 dark:text-neutral-400">
              {{ t('admin.backoffice.enterprise.date_range', { start: contractDay(row.original.contract.starts_at, locale), end: contractLastDay(row.original.contract.ends_at, locale) }) }}
            </span>
          </div>
          <span
            v-else
            class="text-xs text-neutral-500"
          >{{ t('admin.backoffice.enterprise.list.no_contract') }}</span>
        </template>

        <template #renewal-cell="{ row }">
          <span
            v-if="showsDaysLeft(row.original.contract)"
            class="tabular-nums"
            :class="row.original.contract.renewal_due ? 'font-semibold text-amber-700 dark:text-amber-400' : ''"
          >
            {{ t('admin.backoffice.enterprise.list.days', { count: row.original.contract.days_left }, row.original.contract.days_left) }}
          </span>
          <span v-else>—</span>
        </template>

        <template #ai-cell="{ row }">
          <EnterpriseMeterBar :meter="row.original.ai" />
        </template>

        <template #messages-cell="{ row }">
          <EnterpriseMeterBar :meter="row.original.messages" />
        </template>

        <template #hours-cell="{ row }">
          <span
            v-if="row.original.hours"
            class="tabular-nums"
          >
            {{ t('admin.backoffice.enterprise.list.hours_value', { used: number(row.original.hours.used_hours, locale), bank: number(row.original.hours.bank_hours, locale) }) }}
          </span>
          <span v-else>—</span>
        </template>

        <template #responses-cell="{ row }">
          <span
            class="tabular-nums"
            :class="row.original.responses_threshold && row.original.responses_month >= row.original.responses_threshold ? 'font-semibold text-red-700 dark:text-red-400' : ''"
          >
            {{ number(row.original.responses_month, locale) }}
            <template v-if="row.original.responses_threshold">
              / {{ number(row.original.responses_threshold, locale) }}
            </template>
          </span>
        </template>

        <template #alerts-cell="{ row }">
          <UBadge
            v-if="row.original.open_alerts"
            color="error"
            variant="subtle"
            size="sm"
          >
            {{ row.original.open_alerts }}
          </UBadge>
          <span
            v-else
            class="text-neutral-400"
          >0</span>
        </template>

        <template #revenue-cell="{ row }">
          <span class="tabular-nums">{{ money(row.original.revenue_agorot, locale) }}</span>
        </template>

        <template #margin-cell="{ row }">
          <span
            v-if="row.original.margin_agorot !== null && row.original.margin_agorot !== undefined"
            class="tabular-nums"
            :class="row.original.margin_agorot < 0 ? 'text-red-700 dark:text-red-400' : ''"
          >
            {{ money(row.original.margin_agorot, locale) }}
            <span
              v-if="row.original.margin_percent !== null"
              class="text-xs text-neutral-500"
            >({{ percent(row.original.margin_percent, locale) }})</span>
          </span>
          <span v-else>—</span>
        </template>
      </UTable>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEnterpriseCustomers } from '~/composables/query/useBackofficeEnterprise.js'
import { contractDay, contractLastDay, contractState, money, number, percent, phaseColor, showsDaysLeft } from '~/lib/backoffice/enterprise.js'
import { csvFilename, customerColumns } from '~/lib/backoffice/enterprise-csv.js'
import EnterpriseMeterBar from '~/components/enterprise/EnterpriseMeterBar.vue'
import EnterpriseCsvButton from '~/components/backoffice/enterprise/EnterpriseCsvButton.vue'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t, locale } = useI18n()
useOpnSeoMeta({ title: t('admin.backoffice.enterprise.title') })

const { data, isLoading, isFetching, error, refetch } = useBackofficeEnterpriseCustomers()
const rows = computed(() => data.value?.data || [])
const csvColumns = computed(() => customerColumns(t))

const responsive = (breakpoint) => ({
  class: { th: `hidden ${breakpoint}:table-cell`, td: `hidden ${breakpoint}:table-cell` },
})

const columns = computed(() => [
  { accessorKey: 'customer', header: t('admin.backoffice.enterprise.list.col_customer') },
  { accessorKey: 'term', header: t('admin.backoffice.enterprise.list.col_term') },
  { accessorKey: 'renewal', header: t('admin.backoffice.enterprise.list.col_renewal'), meta: responsive('md') },
  { accessorKey: 'ai', header: t('admin.backoffice.enterprise.list.col_ai') },
  { accessorKey: 'messages', header: t('admin.backoffice.enterprise.list.col_messages'), meta: responsive('lg') },
  { accessorKey: 'hours', header: t('admin.backoffice.enterprise.list.col_hours'), meta: responsive('lg') },
  { accessorKey: 'responses', header: t('admin.backoffice.enterprise.list.col_responses'), meta: responsive('xl') },
  { accessorKey: 'alerts', header: t('admin.backoffice.enterprise.list.col_alerts'), meta: responsive('md') },
  { accessorKey: 'revenue', header: t('admin.backoffice.enterprise.list.col_revenue'), meta: responsive('xl') },
  { accessorKey: 'margin', header: t('admin.backoffice.enterprise.list.col_margin'), meta: responsive('xl') },
])
</script>
