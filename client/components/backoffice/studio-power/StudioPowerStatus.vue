<template>
  <section
    class="flex flex-col gap-5 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900"
    :aria-labelledby="headingId"
    data-testid="studio-power-status"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3
        :id="headingId"
        class="flex flex-wrap items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100"
      >
        {{ t('admin.backoffice.studio_power.status.title') }}
        <UBadge
          :color="engineStateColor(status?.engine_state)"
          variant="subtle"
          size="sm"
          data-testid="studio-power-engine-state"
        >
          {{ t(engineStateKey(status?.engine_state)) }}
        </UBadge>
      </h3>
      <p class="text-xs text-neutral-500 dark:text-neutral-400">
        {{ t('admin.backoffice.studio_power.status.observed') }}
        <BackofficeTimeAgo
          :value="status?.observed_at"
          :empty-text="t('admin.backoffice.studio_power.status.not_observed')"
        />
      </p>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full min-w-[34rem] text-sm">
        <caption class="sr-only">
          {{ t('admin.backoffice.studio_power.capacity.caption') }}
        </caption>
        <thead>
          <tr class="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <th
              scope="col"
              class="py-2 pe-3 text-start font-medium"
            >
              {{ t('admin.backoffice.studio_power.capacity.service') }}
            </th>
            <th
              v-for="column in COUNT_COLUMNS"
              :key="column"
              scope="col"
              class="px-3 py-2 text-end font-medium"
            >
              {{ t(`admin.backoffice.studio_power.capacity.${column}`) }}
            </th>
            <th
              scope="col"
              class="py-2 ps-3 text-start font-medium"
            >
              {{ t('admin.backoffice.studio_power.capacity.size') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.key"
            class="border-b border-neutral-100 last:border-0 dark:border-neutral-800"
            :data-testid="`studio-power-row-${row.key}`"
          >
            <th
              scope="row"
              class="py-2 pe-3 text-start font-medium text-neutral-800 dark:text-neutral-100"
            >
              {{ t(`admin.backoffice.studio_power.capacity.${row.key}`) }}
            </th>
            <td
              v-for="column in COUNT_COLUMNS"
              :key="column"
              class="px-3 py-2 text-end tabular-nums text-neutral-900 dark:text-neutral-100"
              :data-testid="`studio-power-${row.key}-${column}`"
            >
              <template v-if="row.counts[column] !== null">
                {{ row.counts[column] }}
              </template>
              <template v-else>
                <span aria-hidden="true">—</span>
                <span class="sr-only">{{ t('admin.backoffice.studio_power.unknown') }}</span>
              </template>
            </td>
            <td
              class="py-2 ps-3 text-neutral-700 dark:text-neutral-200"
              :data-testid="`studio-power-${row.key}-size`"
            >
              <span
                v-if="row.size"
                dir="ltr"
                class="whitespace-nowrap tabular-nums"
              >{{ t('admin.backoffice.studio_power.capacity.size_value', row.size) }}</span>
              <template v-else>
                <span aria-hidden="true">—</span>
                <span class="sr-only">{{ t('admin.backoffice.studio_power.unknown') }}</span>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="grid gap-5 lg:grid-cols-2">
      <div
        class="space-y-2"
        data-testid="studio-power-decision"
      >
        <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.studio_power.decision.title') }}
        </h4>
        <p
          v-if="!decision"
          class="text-sm text-neutral-500 dark:text-neutral-400"
        >
          {{ t('admin.backoffice.studio_power.decision.none') }}
        </p>
        <dl
          v-else
          class="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm"
        >
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.decision.target') }}
          </dt>
          <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
            {{ t('admin.backoffice.studio_power.counts', capacityPair(decision)) }}
          </dd>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.reason') }}
          </dt>
          <dd
            class="text-neutral-900 dark:text-neutral-100"
            data-testid="studio-power-decision-reason"
          >
            {{ reasonText(decision.reason) }}
          </dd>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.decision.hours') }}
          </dt>
          <dd class="text-neutral-900 dark:text-neutral-100">
            {{ decision.in_hours ? t('admin.backoffice.studio_power.decision.in_hours') : t('admin.backoffice.studio_power.decision.out_of_hours') }}
          </dd>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.when') }}
          </dt>
          <dd class="text-neutral-900 dark:text-neutral-100">
            <BackofficeTimeAgo :value="decision.at" />
          </dd>
        </dl>
      </div>

      <div
        class="space-y-2"
        data-testid="studio-power-last-change"
      >
        <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.studio_power.change.title') }}
        </h4>
        <p
          v-if="!lastChange"
          class="text-sm text-neutral-500 dark:text-neutral-400"
        >
          {{ t('admin.backoffice.studio_power.change.none') }}
        </p>
        <dl
          v-else
          class="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm"
        >
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.capacity.engines') }}
          </dt>
          <dd
            class="tabular-nums text-neutral-900 dark:text-neutral-100"
            data-testid="studio-power-change-engines"
          >
            {{ t('admin.backoffice.studio_power.change.pair', { from: changeFrom.engines, to: changeTo.engines }) }}
          </dd>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.capacity.workers') }}
          </dt>
          <dd
            class="tabular-nums text-neutral-900 dark:text-neutral-100"
            data-testid="studio-power-change-workers"
          >
            {{ t('admin.backoffice.studio_power.change.pair', { from: changeFrom.workers, to: changeTo.workers }) }}
          </dd>
          <template v-if="lastChange.mode">
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('admin.backoffice.studio_power.change.mode') }}
            </dt>
            <dd class="text-neutral-900 dark:text-neutral-100">
              {{ modeLabel(lastChange.mode) }}
            </dd>
          </template>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.reason') }}
          </dt>
          <dd class="text-neutral-900 dark:text-neutral-100">
            {{ reasonText(lastChange.reason) }}
          </dd>
          <template v-if="source">
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('admin.backoffice.studio_power.change.source') }}
            </dt>
            <dd
              class="min-w-0 text-neutral-900 dark:text-neutral-100"
              data-testid="studio-power-change-source"
            >
              {{ t(source.key) }}
              <bdi
                v-if="source.detail"
                dir="ltr"
                class="break-all font-mono text-xs text-neutral-600 dark:text-neutral-300"
              >{{ source.detail }}</bdi>
            </dd>
          </template>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.when') }}
          </dt>
          <dd class="text-neutral-900 dark:text-neutral-100">
            <BackofficeTimeAgo :value="lastChange.at" />
          </dd>
        </dl>
      </div>

      <div
        class="space-y-3"
        data-testid="studio-power-demand"
      >
        <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.studio_power.demand.title') }}
        </h4>
        <p
          v-if="!demand"
          class="text-sm text-neutral-500 dark:text-neutral-400"
        >
          {{ t('admin.backoffice.studio_power.demand.none') }}
        </p>
        <dl
          v-else
          class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4"
        >
          <div
            v-for="item in demand"
            :key="item.key"
            class="min-w-0"
            :data-testid="`studio-power-demand-${item.key}`"
          >
            <dt class="text-xs text-neutral-500 dark:text-neutral-400">
              {{ t(`admin.backoffice.studio_power.demand.${item.key}`) }}
            </dt>
            <dd class="font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">
              {{ item.value ?? '—' }}
            </dd>
          </div>
        </dl>
        <dl class="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.activity.last') }}
          </dt>
          <dd class="text-neutral-900 dark:text-neutral-100">
            <BackofficeTimeAgo
              :value="status?.last_activity_at"
              :empty-text="t('admin.backoffice.studio_power.activity.none')"
            />
          </dd>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.activity.heartbeat') }}
          </dt>
          <dd
            class="flex flex-wrap items-center gap-2 text-neutral-900 dark:text-neutral-100"
            data-testid="studio-power-heartbeat"
          >
            <BackofficeTimeAgo
              :value="status?.heartbeat_at"
              :empty-text="t('admin.backoffice.studio_power.activity.never')"
            />
            <UBadge
              v-if="stale"
              color="warning"
              variant="subtle"
              size="sm"
              data-testid="studio-power-heartbeat-late"
            >
              {{ t('admin.backoffice.studio_power.activity.late') }}
            </UBadge>
          </dd>
        </dl>
      </div>

      <div
        class="space-y-2"
        data-testid="studio-power-hours"
      >
        <h4 class="flex flex-wrap items-center gap-2 text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.studio_power.hours.title') }}
          <UBadge
            v-if="hours"
            :color="hours.open_now ? 'success' : 'neutral'"
            variant="subtle"
            size="sm"
            data-testid="studio-power-open-now"
          >
            {{ hours.open_now ? t('admin.backoffice.studio_power.hours.open_now') : t('admin.backoffice.studio_power.hours.closed_now') }}
          </UBadge>
        </h4>
        <dl class="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          <template v-if="hours">
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('admin.backoffice.studio_power.hours.days') }}
            </dt>
            <dd
              class="text-neutral-900 dark:text-neutral-100"
              data-testid="studio-power-days"
            >
              {{ days || '—' }}
            </dd>
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('admin.backoffice.studio_power.hours.window') }}
            </dt>
            <dd class="text-neutral-900 dark:text-neutral-100">
              <span
                dir="ltr"
                class="tabular-nums"
              >{{ hours.open }}–{{ hours.close }}</span>
              <span
                v-if="hours.timezone"
                class="ms-1 text-xs text-neutral-500 dark:text-neutral-400"
              >(<bdi dir="ltr">{{ hours.timezone }}</bdi>)</span>
            </dd>
          </template>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.hours.cool_down') }}
          </dt>
          <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
            {{ minutes(status?.cool_down_minutes) }}
          </dd>
          <dt class="text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.hours.sleep_after') }}
          </dt>
          <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
            {{ minutes(status?.sleep_after_minutes) }}
          </dd>
        </dl>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, unref, useId } from 'vue'
import {
  businessDays,
  capacityPair,
  changeSource,
  engineStateColor,
  engineStateKey,
  heartbeatStale,
  modeKey,
  reasonKey,
  taskCount,
  taskSize,
} from '~/lib/backoffice/studio-power.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'

/**
 * What Document Studio runs right now and why: the engines' and workers'
 * counts and sizes, the controller's last decision and change, the demand it
 * read, its heartbeat, and the business hours `auto` keeps.
 */
const props = defineProps({
  status: { type: Object, default: null },
})

const COUNT_COLUMNS = ['desired', 'running', 'pending', 'fixed', 'max']
const DEMAND_KEYS = ['backlog', 'reserved', 'in_flight', 'active_runs']

const { t, locale } = useI18n()
const headingId = useId()
const now = useBackofficeClock()

const rows = computed(() => ['engines', 'workers'].map((key) => {
  const group = props.status?.[key] || {}
  return {
    key,
    counts: Object.fromEntries(COUNT_COLUMNS.map(column => [column, taskCount(group[column])])),
    size: taskSize(group),
  }
}))

const decision = computed(() => props.status?.decision || null)
const lastChange = computed(() => props.status?.last_change || null)
const changeFrom = computed(() => capacityPair(lastChange.value?.from))
const changeTo = computed(() => capacityPair(lastChange.value?.to))
const source = computed(() => changeSource(lastChange.value?.source))

const demand = computed(() => {
  const value = props.status?.demand
  if (!value) return null
  return DEMAND_KEYS.map(key => ({ key, value: taskCount(value[key]) }))
})

const stale = computed(() => heartbeatStale(props.status, now.value || Date.now()))

const hours = computed(() => props.status?.business_hours || null)
const days = computed(() => businessDays(hours.value?.days, unref(locale) || 'he').join(', '))

function reasonText(reason) {
  const key = reasonKey(reason)
  if (key) return t(key)
  return reason || '—'
}

function modeLabel(mode) {
  const key = modeKey(mode, 'label')
  return key ? t(key) : mode
}

function minutes(value) {
  const count = taskCount(value)
  return count === null ? '—' : t('admin.backoffice.studio_power.minutes', { minutes: count })
}
</script>
