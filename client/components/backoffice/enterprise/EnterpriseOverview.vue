<template>
  <div
    class="space-y-4"
    data-testid="enterprise-overview"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />

    <template v-else>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <UCard
          :ui="{ body: 'p-4 sm:p-4' }"
          class="sm:col-span-2 xl:col-span-1"
        >
          <EnterpriseUsageMeter
            :meter="summary?.ai"
            :label="t('admin.backoffice.enterprise.overview.ai')"
            test-id="enterprise-overview-ai"
          />
        </UCard>
        <UCard :ui="{ body: 'p-4 sm:p-4' }">
          <EnterpriseUsageMeter
            :meter="summary?.messages"
            metric="messages"
            :label="t('admin.backoffice.enterprise.overview.messages')"
            test-id="enterprise-overview-messages"
          />
        </UCard>
        <UCard :ui="{ body: 'p-4 sm:p-4' }">
          <EnterpriseUsageMeter
            :meter="hoursMeter"
            metric="hours"
            :label="t('admin.backoffice.enterprise.overview.hours')"
            test-id="enterprise-overview-hours"
          />
        </UCard>
      </div>
      <p
        v-if="poolNote"
        class="text-sm text-neutral-600 dark:text-neutral-400"
        data-testid="enterprise-overview-pool-closed"
      >
        {{ t(poolNote) }}
      </p>

      <dl class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div
          v-for="kpi in kpis"
          :key="kpi.key"
          class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
          :data-testid="`enterprise-kpi-${kpi.key}`"
        >
          <dt class="text-xs text-neutral-500 dark:text-neutral-400">
            {{ kpi.label }}
          </dt>
          <dd
            class="mt-1 text-lg font-semibold tabular-nums"
            :class="kpi.tone"
          >
            {{ kpi.value }}
          </dd>
          <dd
            v-if="kpi.hint"
            class="text-xs"
            :class="kpi.hintTone || 'text-neutral-500 dark:text-neutral-400'"
          >
            {{ kpi.hint }}
          </dd>
        </div>
      </dl>

      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.overview.quick_actions') }}
          </h3>
        </template>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="canSell"
            size="sm"
            icon="i-heroicons-plus-circle"
            data-testid="enterprise-quick-pack"
            @click="grantOpen = true"
          >
            {{ t('admin.backoffice.enterprise.ai.add_pack') }}
          </UButton>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-heroicons-clock"
            :to="sectionPath(customer.slug, 'hours')"
          >
            {{ t('admin.backoffice.enterprise.hours.log') }}
          </UButton>
          <EnterpriseAiPauseButton
            v-if="poolOpen"
            :contract="contract"
            :summary="summary"
          />
          <UButton
            v-if="contract.phase !== 'closed'"
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-heroicons-bell-alert"
            :loading="evaluateAlerts.isPending.value"
            data-testid="enterprise-quick-evaluate"
            @click="evaluate"
          >
            {{ t('admin.backoffice.enterprise.alerts.evaluate') }}
          </UButton>
        </div>
      </UCard>

      <div class="grid gap-4 lg:grid-cols-2">
        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">
                {{ t('admin.backoffice.enterprise.overview.recent_alerts') }}
              </h3>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :to="sectionPath(customer.slug, 'alerts')"
              >
                {{ t('admin.backoffice.enterprise.overview.see_all') }}
              </UButton>
            </div>
          </template>
          <p
            v-if="!customer.recent_alerts?.length"
            class="text-sm text-neutral-500"
          >
            {{ t('admin.backoffice.enterprise.alerts.empty') }}
          </p>
          <ul
            v-else
            class="divide-y divide-neutral-100 dark:divide-neutral-800"
          >
            <li
              v-for="item in customer.recent_alerts"
              :key="item.id"
              class="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span class="flex min-w-0 items-center gap-2">
                <UBadge
                  :color="alertColor(item.level)"
                  variant="subtle"
                  size="sm"
                >
                  {{ t(`admin.backoffice.enterprise.alerts.metric.${item.metric}`) }}
                </UBadge>
                <span class="truncate">{{ alertText(item) }}</span>
              </span>
              <span class="shrink-0 text-xs text-neutral-500">{{ dateTime(item.created_at, locale) }}</span>
            </li>
          </ul>
        </UCard>

        <UCard>
          <template #header>
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.overview.recent_activity') }}
            </h3>
          </template>
          <div
            v-if="activityLoading"
            class="space-y-2"
          >
            <USkeleton
              v-for="index in 4"
              :key="index"
              class="h-6 w-full"
            />
          </div>
          <UAlert
            v-else-if="activityError && !activity"
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="t('admin.backoffice.enterprise.errors.load')"
          />
          <p
            v-else-if="!activity?.length"
            class="text-sm text-neutral-500"
          >
            {{ t('admin.backoffice.enterprise.overview.no_activity') }}
          </p>
          <ul
            v-else
            class="divide-y divide-neutral-100 dark:divide-neutral-800"
          >
            <li
              v-for="item in activity.slice(0, 12)"
              :key="item.id"
              class="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span class="min-w-0 truncate">
                {{ activityLabel(item) }}
                <span
                  v-if="item.actor"
                  class="text-xs text-neutral-500"
                >· <bdi>{{ item.actor.name || item.actor.email }}</bdi></span>
              </span>
              <span class="shrink-0 text-xs text-neutral-500">{{ dateTime(item.created_at, locale) }}</span>
            </li>
          </ul>
        </UCard>
      </div>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.overview.recent_usage') }}
            </h3>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              :to="sectionPath(customer.slug, 'ai')"
            >
              {{ t('admin.backoffice.enterprise.overview.see_all') }}
            </UButton>
          </div>
        </template>
        <EnterpriseLedgerList :entries="customer.recent_ledger || []" />
      </UCard>

      <EnterpriseGrantModal
        v-model:open="grantOpen"
        :contract="contract"
        :step-up-required="stepUpRequired"
        metric="ai_units"
      />
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useBackofficeEnterpriseActivity, useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { activityKey, alertColor, alertMessage, contractLastDay, contractState, date, dateTime, money, number, poolNoteKey, sectionPath, showsDaysLeft } from '~/lib/backoffice/enterprise.js'
import EnterpriseUsageMeter from '~/components/enterprise/EnterpriseUsageMeter.vue'
import EnterpriseNoContract from './EnterpriseNoContract.vue'
import EnterpriseAiPauseButton from './EnterpriseAiPauseButton.vue'
import EnterpriseGrantModal from './EnterpriseGrantModal.vue'
import EnterpriseLedgerList from './EnterpriseLedgerList.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, te, locale } = useI18n()
const alert = useAlert()
const grantOpen = ref(false)

const { data: activity, isLoading: activityLoading, isError: activityError } = useBackofficeEnterpriseActivity(computed(() => props.customer.slug))
const { evaluateAlerts } = useBackofficeEnterpriseMutations()
const { errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))

function activityLabel(item) {
  const key = `admin.backoffice.enterprise.activity.${activityKey(item.action)}`
  return te(key) ? t(key) : item.summary
}

function alertText(item) {
  const message = alertMessage(item, locale.value)
  return message.plural === undefined ? t(message.key, message.params) : t(message.key, message.params, message.plural)
}

const summary = computed(() => props.customer.summary || null)
/** Past its grace, cancelled or taken over: the pools are history, so nothing pauses or tops them up. */
const poolOpen = computed(() => props.contract?.pool_open !== false)
const poolNote = computed(() => poolNoteKey(props.contract, props.customer.current_contract?.id))
/** A pack raises a limit, so it needs a live contract, an open pool and a limited AI quota (the server refuses the rest). */
const canSell = computed(() => ['active', 'grace'].includes(props.contract?.phase)
  && props.contract?.pool_open !== false
  && summary.value?.ai?.limited === true)

/** The hours bank drawn with the same meter as the pooled quotas. */
const hoursMeter = computed(() => {
  const hours = props.customer.hours_summary
  if (!hours) return null
  const percentValue = hours.percent ?? 0
  return {
    metric: 'hours',
    limited: hours.bank_hours !== null,
    limit: hours.bank_hours,
    used: hours.used_hours,
    remaining: hours.remaining_hours,
    percent: percentValue,
    period_end: props.contract?.ends_at,
    level: percentValue >= 100 ? 'full' : (percentValue >= 80 ? 'warn' : 'ok'),
  }
})

const AMBER = 'text-amber-700 dark:text-amber-400'

/**
 * The days-left tile once the term is no longer ahead: no count, and the
 * state the contract is in with the day it ends (or ended).
 */
function termState(contract) {
  switch (contractState(contract)) {
    case 'cancelled':
      return { hint: t('admin.backoffice.enterprise.overview.state_cancelled', { date: date(contract.cancelled_at, locale.value) }) }
    case 'grace':
      return { hint: t('admin.backoffice.enterprise.overview.state_grace', { date: contractLastDay(contract.grace_ends_at, locale.value) }), hintTone: AMBER }
    case 'export_only':
      return { hint: t('admin.backoffice.enterprise.overview.state_export', { date: contractLastDay(contract.export_ends_at, locale.value) }), hintTone: AMBER }
    case 'closed':
      return { hint: t('admin.backoffice.enterprise.overview.state_closed', { date: contractLastDay(contract.ends_at, locale.value) }) }
    default:
      return contract.renewal_due
        ? { hint: t('admin.backoffice.enterprise.overview.renewal_due'), tone: AMBER }
        : { hint: '' }
  }
}

const kpis = computed(() => {
  const contract = props.contract
  const items = [
    {
      key: 'days_left',
      label: t('admin.backoffice.enterprise.overview.days_left'),
      value: showsDaysLeft(contract) ? number(contract.days_left, locale.value) : '—',
      tone: '',
      ...termState(contract),
    },
    {
      key: 'responses',
      label: t('admin.backoffice.enterprise.overview.responses_month'),
      value: props.customer.responses_threshold
        ? t('admin.backoffice.enterprise.overview.responses_of', {
            count: number(props.customer.responses_month, locale.value),
            threshold: number(props.customer.responses_threshold, locale.value),
          })
        : number(props.customer.responses_month, locale.value),
      hint: '',
      tone: props.customer.responses_threshold && props.customer.responses_month >= props.customer.responses_threshold
        ? 'text-red-700 dark:text-red-400'
        : '',
    },
    {
      key: 'workspaces',
      label: t('admin.backoffice.enterprise.overview.workspaces'),
      value: number(props.customer.workspaces_count, locale.value),
      hint: '',
      tone: '',
    },
    {
      key: 'revenue',
      label: t('admin.backoffice.enterprise.overview.revenue'),
      value: money(props.customer.revenue_agorot, locale.value),
      hint: contract.readiness_status?.financial_review_deferred
        ? t('admin.backoffice.enterprise.profit.financial_deferred')
        : props.customer.cost_estimate_complete === false
        ? t('admin.backoffice.enterprise.profit.incomplete')
        : props.customer.margin_agorot === null || props.customer.margin_agorot === undefined
        ? ''
        : t('admin.backoffice.enterprise.overview.margin', { amount: money(props.customer.margin_agorot, locale.value) }),
      tone: '',
    },
  ]
  return items
})

function evaluate() {
  evaluateAlerts.mutateAsync(props.contract.id)
    .then((response) => {
      const raised = response?.raised ?? 0
      alert.success(t('admin.backoffice.enterprise.alerts.evaluated', { count: raised }, raised))
    })
    .catch((error) => alert.error(errorMessage(error)))
}
</script>
