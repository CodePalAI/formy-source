<template>
  <div
    class="space-y-4"
    data-testid="enterprise-profit-panel"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />
    <div
      v-else-if="isLoading"
      class="grid gap-4 lg:grid-cols-2"
    >
      <USkeleton
        v-for="index in 2"
        :key="index"
        class="h-48 w-full"
      />
    </div>
    <UAlert
      v-else-if="!profit"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('admin.backoffice.enterprise.errors.load')"
    />
    <template v-else>
      <UAlert
        v-if="incomplete || financialReviewDeferred"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t(`admin.backoffice.enterprise.profit.${financialReviewDeferred ? 'financial_deferred' : 'incomplete'}`)"
        :description="incomplete ? t('admin.backoffice.enterprise.profit.missing', { inputs: missingInputs }) : t('admin.backoffice.enterprise.readiness.deferral_help')"
        data-testid="enterprise-profit-incomplete"
      />
      <dl class="grid gap-3 sm:grid-cols-3">
        <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <dt class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.profit.revenue') }}
          </dt>
          <dd class="mt-1 text-2xl font-semibold tabular-nums">
            {{ money(profit.revenue.total_agorot, locale) }}
          </dd>
        </div>
        <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <dt class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.profit.costs') }}
          </dt>
          <dd class="mt-1 text-2xl font-semibold tabular-nums">
            {{ amount(profit.costs.total_agorot) }}
          </dd>
        </div>
        <div
          class="rounded-lg border p-4"
          :class="incomplete || financialReviewDeferred ? 'border-neutral-200 dark:border-neutral-800' : (profit.margin_agorot < 0 ? 'border-red-300 dark:border-red-800' : 'border-emerald-300 dark:border-emerald-800')"
          data-testid="enterprise-profit-margin"
        >
          <dt class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.profit.margin') }}
          </dt>
          <dd
            class="mt-1 text-2xl font-semibold tabular-nums"
            :class="incomplete || financialReviewDeferred ? 'text-neutral-600 dark:text-neutral-400' : (profit.margin_agorot < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400')"
          >
            {{ incomplete ? t('admin.backoffice.enterprise.profit.unknown') : money(profit.margin_agorot, locale) }}
            <span
              v-if="!incomplete && profit.margin_percent !== null"
              class="text-sm font-normal"
            >({{ percent(profit.margin_percent, locale) }})</span>
          </dd>
        </div>
      </dl>

      <div class="grid gap-4 lg:grid-cols-2">
        <UCard>
          <template #header>
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.profit.revenue_breakdown') }}
            </h3>
          </template>
          <dl class="divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
            <div
              v-for="row in revenueRows"
              :key="row.key"
              class="flex justify-between gap-2 py-2"
            >
              <dt>{{ row.label }}</dt>
              <dd class="tabular-nums">
                {{ amount(row.value) }}
              </dd>
            </div>
          </dl>
          <p class="mt-2 text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.profit.revenue_note') }}
          </p>
        </UCard>
        <UCard>
          <template #header>
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.profit.cost_breakdown') }}
            </h3>
          </template>
          <dl class="divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
            <div
              v-for="row in costRows"
              :key="row.key"
              class="flex justify-between gap-2 py-2"
            >
              <dt>
                {{ row.label }}
                <span
                  v-if="row.hint"
                  class="block text-xs text-neutral-500"
                >{{ row.hint }}</span>
              </dt>
              <dd class="tabular-nums">
                {{ amount(row.value) }}
              </dd>
            </div>
          </dl>
        </UCard>
      </div>

      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.profit.assumptions') }}
          </h3>
        </template>
        <ul class="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <li>{{ t('admin.backoffice.enterprise.profit.assumption.usd_ils', { rate: number(profit.assumptions.usd_ils, locale) }) }}</li>
          <li>{{ t('admin.backoffice.enterprise.profit.assumption.sms', { price: amount(profit.assumptions.sms_agorot) }) }}</li>
          <li>{{ t('admin.backoffice.enterprise.profit.assumption.whatsapp', { price: amount(profit.assumptions.whatsapp_agorot) }) }}</li>
          <li>{{ t('admin.backoffice.enterprise.profit.assumption.infra', { amount: shekelAmount(profit.assumptions.infra_ils_per_year) }) }}</li>
          <li>{{ t('admin.backoffice.enterprise.profit.assumption.hour', { amount: shekelAmount(profit.assumptions.internal_hour_ils) }) }}</li>
        </ul>
        <p class="mt-2 text-xs text-neutral-500">
          {{ t('admin.backoffice.enterprise.profit.assumptions_note') }}
        </p>
      </UCard>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEnterpriseProfitability } from '~/composables/query/useBackofficeEnterprise.js'
import { money, number, percent } from '~/lib/backoffice/enterprise.js'
import EnterpriseNoContract from './EnterpriseNoContract.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const { data: profit, isLoading } = useBackofficeEnterpriseProfitability(computed(() => props.contract?.id || null))
const incomplete = computed(() => profit.value?.incomplete === true || profit.value?.margin_agorot == null)
const financialReviewDeferred = computed(() => profit.value?.financial_review_deferred === true)
const missingInputs = computed(() => (profit.value?.missing_inputs || []).map((key) => t(`admin.backoffice.enterprise.readiness.items.${key}`)).join(', '))

function amount(value) {
  return value == null ? t('admin.backoffice.enterprise.profit.unknown') : money(value, locale.value)
}

function shekelAmount(value) {
  return amount(value == null ? null : value * 100)
}

const revenueRows = computed(() => {
  const revenue = profit.value?.revenue || {}
  return [
    { key: 'base', label: t('admin.backoffice.enterprise.profit.base'), value: revenue.base_agorot ?? 0 },
    { key: 'packs', label: t('admin.backoffice.enterprise.profit.packs'), value: revenue.packs_agorot ?? 0 },
    { key: 'hours', label: t('admin.backoffice.enterprise.profit.extra_hours'), value: revenue.hours_agorot ?? 0 },
  ]
})

const costRows = computed(() => {
  const value = profit.value || {}
  const costs = value.costs || {}
  const ai = value.ai || {}
  return [
    {
      key: 'ai',
      label: t('admin.backoffice.enterprise.profit.ai_cost'),
      hint: t('admin.backoffice.enterprise.profit.ai_cost_hint', { calls: number(ai.calls ?? 0, locale.value), usd: number(ai.cost_usd ?? 0, locale.value) }),
      value: costs.ai_agorot,
    },
    { key: 'messaging', label: t('admin.backoffice.enterprise.profit.messaging_cost'), hint: '', value: costs.messaging_agorot },
    { key: 'infra', label: t('admin.backoffice.enterprise.profit.infra_cost'), hint: t('admin.backoffice.enterprise.profit.infra_assumption'), value: costs.infra_agorot },
    {
      key: 'hours',
      label: t('admin.backoffice.enterprise.profit.hours_cost'),
      hint: t('admin.backoffice.enterprise.profit.hours_cost_hint', { hours: number(value.worked_hours ?? 0, locale.value) }),
      value: costs.hours_agorot,
    },
  ]
})
</script>
