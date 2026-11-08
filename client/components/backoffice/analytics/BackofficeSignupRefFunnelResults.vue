<template>
  <div
    class="min-w-0 space-y-4"
    data-testid="signup-ref-results"
  >
    <div class="flex flex-wrap items-end justify-between gap-3">
      <dl
        class="grid min-w-0 flex-1 gap-3 text-xs sm:grid-cols-3"
        data-testid="signup-ref-scope"
      >
        <div
          v-for="item in scope"
          :key="item.key"
          class="min-w-0 space-y-1"
        >
          <dt class="text-neutral-500">
            {{ t(`admin.backoffice.signup_ref_funnel.${item.key}`) }}
          </dt>
          <dd
            class="text-lg font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
            :data-testid="`signup-ref-${item.key.replaceAll('_', '-')}`"
          >
            <bdi dir="ltr">{{ item.value }}</bdi>
          </dd>
        </div>
      </dl>
      <fieldset class="min-w-0">
        <legend class="mb-1 text-xs text-neutral-500">
          {{ t('admin.backoffice.signup_ref_funnel.horizon') }}
        </legend>
        <div class="inline-flex flex-wrap gap-1">
          <UButton
            v-for="key in SIGNUP_REF_HORIZONS"
            :key="key"
            type="button"
            size="xs"
            color="neutral"
            :variant="horizon === key ? 'solid' : 'outline'"
            :aria-pressed="horizon === key ? 'true' : 'false'"
            :data-testid="`signup-ref-horizon-${key}`"
            @click="horizon = key"
          >
            {{ t(`admin.backoffice.signup_ref_funnel.horizon_${key}`) }}
          </UButton>
        </div>
      </fieldset>
    </div>

    <dl
      class="grid min-w-0 gap-3 border-y border-neutral-200 py-3 text-xs dark:border-neutral-800"
      :class="windows.length > 1 ? 'sm:grid-cols-2' : ''"
      data-testid="signup-ref-windows"
    >
      <div
        v-for="item in windows"
        :key="item.key"
        class="min-w-0 space-y-1"
        :data-testid="`signup-ref-window-${item.key}`"
      >
        <dt class="font-medium text-neutral-700 dark:text-neutral-300">
          {{ t(`admin.backoffice.signup_ref_funnel.window_${item.key}`) }}
        </dt>
        <dd class="break-all text-neutral-600 dark:text-neutral-400">
          <bdi dir="ltr">[{{ item.window.signup_from }}, {{ item.window.signup_to_exclusive }})</bdi>
          · {{ t('admin.backoffice.signup_ref_funnel.observed_at') }}
          <bdi dir="ltr">{{ item.window.observed_at }}</bdi>
        </dd>
      </div>
    </dl>
    <p
      v-if="report.mode === 'compare'"
      class="text-xs leading-6 text-neutral-600 dark:text-neutral-400"
      data-testid="signup-ref-compare-note"
    >
      {{ t('admin.backoffice.signup_ref_funnel.follow_up_note', { days: days(report.follow_up_seconds) }) }}
      <template v-if="report.window_clipped">
        {{ t('admin.backoffice.signup_ref_funnel.clipped_note', { days: days(report.window_seconds) }) }}
      </template>
    </p>
    <p
      v-if="unknownAccounts > 0"
      class="border-s-2 border-amber-400 ps-3 text-xs leading-6 text-neutral-700 dark:text-neutral-300"
      role="note"
      data-testid="signup-ref-unknown-warning"
    >
      {{ t('admin.backoffice.signup_ref_funnel.unknown_warning', { count: number.format(unknownAccounts), total: number.format(cohortAccounts) }) }}
    </p>

    <div
      class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-neutral-800"
      role="region"
      tabindex="0"
      :aria-label="caption"
      data-testid="signup-ref-table-scroll"
    >
      <table class="w-full min-w-[52rem] text-start text-sm">
        <caption class="sr-only">
          {{ caption }}
        </caption>
        <thead class="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
          <tr>
            <th
              scope="col"
              class="p-3 text-start font-medium"
            >
              {{ t('admin.backoffice.signup_ref_funnel.ref') }}
            </th>
            <th
              scope="col"
              class="p-3 text-start font-medium"
            >
              {{ t('admin.backoffice.signup_ref_funnel.signups') }}
            </th>
            <th
              v-if="report.mode === 'range'"
              scope="col"
              class="p-3 text-start font-medium"
            >
              {{ t('admin.backoffice.signup_ref_funnel.eligible') }}
            </th>
            <th
              v-for="stage in SIGNUP_REF_STAGES"
              :key="stage"
              scope="col"
              class="p-3 text-start font-medium"
            >
              {{ t(`admin.backoffice.signup_ref_funnel.stage_${stage}`) }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
          <tr
            v-for="row in rows"
            :key="row.key"
            :class="row.total ? 'bg-neutral-50 font-medium dark:bg-neutral-900' : ''"
            :data-testid="row.total ? 'signup-ref-row-total' : `signup-ref-row-${row.ref}`"
          >
            <th
              scope="row"
              class="p-3 text-start align-top font-medium text-neutral-900 dark:text-neutral-100"
            >
              <span
                v-if="row.total"
              >{{ t('admin.backoffice.signup_ref_funnel.totals') }}</span>
              <template v-else>
                <bdi
                  dir="ltr"
                  class="font-mono text-xs"
                >{{ row.ref }}</bdi>
                <span
                  v-if="SIGNUP_REF_SPECIAL_LABELS.includes(row.ref)"
                  class="block text-xs font-normal text-neutral-500"
                >{{ t(`admin.backoffice.signup_ref_funnel.label_${row.ref}`) }}</span>
              </template>
              <UBadge
                v-if="row.smallSample"
                color="warning"
                variant="subtle"
                size="sm"
                class="mt-1 block w-fit"
                data-testid="signup-ref-small-sample"
              >
                {{ t('admin.backoffice.signup_ref_funnel.small_sample') }}
              </UBadge>
            </th>
            <template v-if="report.mode === 'range'">
              <td
                class="p-3 align-top tabular-nums"
                data-metric="signups"
              >
                {{ number.format(row.group.signups) }}
              </td>
              <td
                class="p-3 align-top tabular-nums"
                data-metric="eligible"
              >
                {{ number.format(row.group[horizon].eligible_accounts) }}
              </td>
              <td
                v-for="stage in SIGNUP_REF_STAGES"
                :key="stage"
                class="p-3 align-top tabular-nums"
                :data-metric="stage"
              >
                <template v-if="row.group[horizon][stage].status === 'unavailable'">
                  <span class="text-neutral-400">{{ t('admin.backoffice.signup_ref_funnel.unavailable') }}</span>
                </template>
                <template v-else>
                  <span>{{ number.format(row.group[horizon][stage].count) }}</span>
                  <span
                    v-if="row.group[horizon][stage].rate !== null"
                    class="ms-1 text-neutral-600 dark:text-neutral-400"
                  >· <bdi dir="ltr">{{ percent(row.group[horizon][stage].rate) }}</bdi></span>
                  <span
                    v-if="row.group[horizon][stage].interval"
                    class="block text-xs text-neutral-500"
                  >{{ t('admin.backoffice.signup_ref_funnel.interval') }} <bdi dir="ltr">{{ intervalRange(row.group[horizon][stage].interval) }}</bdi></span>
                </template>
              </td>
            </template>
            <template v-else>
              <td
                class="p-3 align-top tabular-nums"
                data-metric="signups"
              >
                <bdi dir="ltr">{{ number.format(row.before.signups) }} → {{ number.format(row.after.signups) }}</bdi>
                <span
                  v-if="row.delta.signups_change !== null"
                  class="block text-xs text-neutral-500"
                ><bdi dir="ltr">{{ signed(signupRefPercent(row.delta.signups_change)) }}%</bdi></span>
              </td>
              <td
                v-for="stage in SIGNUP_REF_STAGES"
                :key="stage"
                class="p-3 align-top tabular-nums"
                :data-metric="stage"
              >
                <template v-if="row.after[horizon][stage].status === 'unavailable'">
                  <span class="text-neutral-400">{{ t('admin.backoffice.signup_ref_funnel.unavailable') }}</span>
                </template>
                <template v-else>
                  <bdi dir="ltr">{{ percent(row.before[horizon][stage].rate) }} → {{ percent(row.after[horizon][stage].rate) }}</bdi>
                  <span
                    class="block text-xs text-neutral-500"
                  ><bdi dir="ltr">{{ fraction(row.before, stage) }} → {{ fraction(row.after, stage) }}</bdi></span>
                  <span
                    v-if="row.delta[horizon][stage].rate_delta !== null"
                    class="block text-xs"
                    :class="row.delta[horizon][stage].comparable ? 'font-semibold text-neutral-900 dark:text-neutral-100' : 'text-neutral-500'"
                    :data-comparable="row.delta[horizon][stage].comparable ? 'true' : 'false'"
                    data-testid="signup-ref-delta"
                  >
                    <bdi dir="ltr">{{ signed(signupRefPoints(row.delta[horizon][stage].rate_delta)) }}</bdi> {{ t('admin.backoffice.signup_ref_funnel.delta_unit') }}
                    <span v-if="!row.delta[horizon][stage].comparable"> · {{ t('admin.backoffice.signup_ref_funnel.not_comparable') }}</span>
                  </span>
                </template>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
    <p
      v-if="rows.length === 1"
      class="text-sm text-neutral-600 dark:text-neutral-400"
      role="status"
      data-testid="signup-ref-empty"
    >
      {{ t('admin.backoffice.signup_ref_funnel.no_rows') }}
    </p>
    <ul class="list-disc space-y-1 ps-5 text-xs leading-6 text-neutral-600 dark:text-neutral-400">
      <li>{{ t('admin.backoffice.signup_ref_funnel.definitions_note') }}</li>
      <li>{{ t('admin.backoffice.signup_ref_funnel.small_sample_note', { threshold: report.small_sample_threshold }) }}</li>
      <li>{{ t('admin.backoffice.signup_ref_funnel.paid_note') }}</li>
      <li>{{ t('admin.backoffice.signup_ref_funnel.labels_note') }}</li>
    </ul>
  </div>
</template>

<script setup>
import {
  SIGNUP_REF_HORIZONS,
  SIGNUP_REF_SPECIAL_LABELS,
  SIGNUP_REF_STAGES,
  signupRefPercent,
  signupRefPoints,
} from '~/lib/backoffice/signup-ref-funnel.js'

const props = defineProps({
  report: { type: Object, required: true },
  locale: { type: String, default: 'he' },
})

const { t } = useI18n()
const horizon = ref('d7')
const number = computed(() => new Intl.NumberFormat(props.locale))
const decimal = computed(() => new Intl.NumberFormat(props.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))

const windows = computed(() => props.report.mode === 'compare'
  ? [{ key: 'before', window: props.report.before }, { key: 'after', window: props.report.after }]
  : [{ key: 'range', window: props.report.window }])
const cohortAccounts = computed(() => windows.value.reduce((sum, item) => sum + item.window.cohort_accounts, 0))
const unknownAccounts = computed(() => windows.value.reduce((sum, item) => sum + item.window.unknown_ref_accounts, 0))
const scope = computed(() => ['cohort_accounts', 'matched_accounts', 'unknown_ref_accounts'].map((key) => ({
  key,
  value: windows.value.map((item) => number.value.format(item.window[key])).join(' → '),
})))
const caption = computed(() => t(
  `admin.backoffice.signup_ref_funnel.caption_${props.report.mode}`,
  { horizon: t(`admin.backoffice.signup_ref_funnel.horizon_${horizon.value}`) },
))

const rows = computed(() => {
  const small = (group) => group[horizon.value].small_sample
  if (props.report.mode === 'compare') {
    const { before, after, comparison } = props.report
    return [
      { key: '__total', total: true, before: before.totals, after: after.totals, delta: comparison.totals, smallSample: small(before.totals) || small(after.totals) },
      ...comparison.rows.map((row) => ({
        key: row.signup_ref, ref: row.signup_ref, before: row.before, after: row.after, delta: row.delta,
        smallSample: small(row.before) || small(row.after),
      })),
    ]
  }
  return [
    { key: '__total', total: true, group: props.report.window.totals, smallSample: small(props.report.window.totals) },
    ...props.report.window.rows.map((row) => ({ key: row.signup_ref, ref: row.signup_ref, group: row, smallSample: small(row) })),
  ]
})

function percent(rate) {
  const value = signupRefPercent(rate)
  return value === null ? '—' : `${decimal.value.format(value)}%`
}

function signed(value) {
  if (value === null) return '—'
  return `${value > 0 ? '+' : value < 0 ? '−' : '±'}${decimal.value.format(Math.abs(value))}`
}

function intervalRange(interval) {
  return `${decimal.value.format(signupRefPercent(interval.low))}–${decimal.value.format(signupRefPercent(interval.high))}%`
}

function fraction(group, stage) {
  const metrics = group[horizon.value]
  return metrics[stage].rate === null ? '—' : `${number.value.format(metrics[stage].count)}/${number.value.format(metrics.eligible_accounts)}`
}

function days(seconds) {
  return decimal.value.format(seconds / 86400)
}
</script>
