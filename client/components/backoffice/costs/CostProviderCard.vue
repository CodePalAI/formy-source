<template>
  <article
    class="flex flex-col gap-4 rounded-xl border bg-white p-4 sm:p-5 dark:bg-neutral-900"
    :class="borderClass"
    :aria-labelledby="headingId"
    :data-testid="`costs-provider-${provider.id}`"
  >
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 space-y-1">
        <h3
          :id="headingId"
          class="flex flex-wrap items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {{ provider.name }}
          <UBadge
            :color="style.color"
            variant="subtle"
            size="sm"
            :icon="style.icon"
            :data-testid="`costs-status-${provider.id}`"
          >
            {{ t(statusKey(provider.status)) }}
          </UBadge>
          <UBadge
            v-if="billingLabel"
            color="neutral"
            variant="outline"
            size="sm"
          >
            {{ billingLabel }}
          </UBadge>
        </h3>
        <p
          v-if="purpose"
          class="max-w-prose text-sm text-neutral-600 dark:text-neutral-300"
        >
          {{ purpose }}
        </p>
      </div>
      <p
        v-if="provider.in_use && provider.checkable"
        class="text-xs text-neutral-500 dark:text-neutral-400"
      >
        <template v-if="provider.checked_at">
          {{ t('admin.backoffice.costs.card.checked') }}
          <BackofficeTimeAgo :value="provider.checked_at" />
        </template>
        <template v-else>
          {{ t('admin.backoffice.costs.card.never_checked') }}
        </template>
      </p>
    </header>

    <ul
      v-if="reasons.length"
      class="flex flex-col gap-1 text-sm"
      :class="provider.status === 'critical' ? 'text-rose-700 dark:text-rose-300' : 'text-amber-800 dark:text-amber-200'"
      :data-testid="`costs-reasons-${provider.id}`"
    >
      <li
        v-for="reason in reasons"
        :key="reason"
        class="flex items-start gap-1.5"
      >
        <UIcon
          :name="style.icon"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ reason }}</span>
      </li>
    </ul>

    <div
      v-if="errorText"
      class="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      role="status"
      :data-testid="`costs-error-${provider.id}`"
    >
      <UIcon
        name="i-heroicons-x-circle"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      <p>
        {{ errorText }}
        <template v-if="provider.last_success_at">
          {{ t('admin.backoffice.costs.card.last_success') }}
          <BackofficeTimeAgo :value="provider.last_success_at" />
        </template>
      </p>
    </div>

    <div
      v-if="setupText"
      class="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100"
      :data-testid="`costs-setup-${provider.id}`"
    >
      <p class="mb-1 font-medium">
        {{ t('admin.backoffice.costs.card.setup_title') }}
      </p>
      <p class="whitespace-pre-line">
        {{ setupText }}
      </p>
    </div>

    <dl
      v-if="provider.in_use"
      class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-6"
    >
      <div v-if="balanceText !== null">
        <dt class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ provider.balance?.estimated ? t('admin.backoffice.costs.card.balance_estimated') : t('admin.backoffice.costs.card.balance') }}
        </dt>
        <dd
          class="font-semibold tabular-nums text-neutral-900 dark:text-neutral-100"
          :data-testid="`costs-balance-${provider.id}`"
        >
          <bdi>{{ balanceText }}</bdi>
        </dd>
      </div>
      <div v-if="showSpend">
        <dt class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.costs.card.spend_mtd') }}
        </dt>
        <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
          <bdi>{{ spendText ?? '—' }}</bdi>
        </dd>
      </div>
      <div v-if="forecastText">
        <dt class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.costs.card.forecast') }}
        </dt>
        <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
          <bdi>{{ forecastText }}</bdi>
        </dd>
      </div>
      <div v-if="showBurn">
        <dt class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.costs.card.burn') }}
        </dt>
        <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
          <bdi>{{ burnText ?? '—' }}</bdi>
        </dd>
      </div>
      <div v-if="provider.billing === 'prepaid'">
        <dt class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.costs.card.runway') }}
        </dt>
        <dd
          class="tabular-nums text-neutral-900 dark:text-neutral-100"
          :data-testid="`costs-runway-${provider.id}`"
        >
          {{ runwayText ? t('admin.backoffice.costs.card.runway_days', { days: runwayText }) : '—' }}
        </dd>
      </div>
      <div v-if="budgetText">
        <dt class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.costs.card.budget') }}
        </dt>
        <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
          <bdi>{{ budgetText }}</bdi>
        </dd>
      </div>
    </dl>

    <div
      v-if="quota"
      class="space-y-1.5"
      :data-testid="`costs-quota-${provider.id}`"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-300">
        <span>
          {{ t('admin.backoffice.costs.card.quota') }}<template v-if="periodLabel"> · {{ periodLabel }}</template>
        </span>
        <bdi class="tabular-nums">{{ quotaText }}</bdi>
      </div>
      <UProgress
        v-if="bar"
        :model-value="bar.percent"
        :max="100"
        :color="bar.color"
        size="sm"
        :aria-label="t('admin.backoffice.costs.card.quota_used', { percent: bar.raw })"
      />
      <i18n-t
        v-if="provider.quota?.resets_at"
        keypath="admin.backoffice.costs.card.quota_resets"
        tag="p"
        class="text-xs text-neutral-500 dark:text-neutral-400"
      >
        <template #date>
          <span dir="auto">{{ formatDate(provider.quota.resets_at) }}</span>
        </template>
      </i18n-t>
    </div>

    <div
      v-if="breakdown.length"
      class="text-xs text-neutral-600 dark:text-neutral-300"
    >
      <p class="mb-1 font-medium text-neutral-700 dark:text-neutral-200">
        {{ t('admin.backoffice.costs.card.breakdown') }}
      </p>
      <ul class="grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
        <li
          v-for="item in breakdown"
          :key="item.label"
          class="flex justify-between gap-3"
        >
          <bdi class="truncate">{{ item.label }}</bdi>
          <bdi class="tabular-nums">{{ item.amount }}</bdi>
        </li>
      </ul>
    </div>

    <ul
      v-if="notes.length"
      class="space-y-0.5 text-xs text-neutral-500 dark:text-neutral-400"
    >
      <li
        v-for="note in notes"
        :key="note.id"
      >
        <!--
          A note with a date isolates it where it is rendered: "1 בנוב׳ 2026,
          14:05" carries a Hebrew month, so it takes dir="auto" rather than ltr.
        -->
        <i18n-t
          v-if="note.date"
          :keypath="note.keypath"
          tag="span"
        >
          <template #amount>
            <bdi>{{ note.amount }}</bdi>
          </template>
          <template #date>
            <span dir="auto">{{ note.date }}</span>
          </template>
        </i18n-t>
        <template v-else>
          {{ note.text }}
        </template>
      </li>
    </ul>

    <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
      <div class="flex flex-wrap gap-1.5">
        <UButton
          v-for="link in links"
          :key="link.kind"
          :to="link.url"
          target="_blank"
          rel="noopener noreferrer"
          size="xs"
          :color="link.kind === 'top_up' && attention ? (provider.status === 'critical' ? 'error' : 'warning') : 'neutral'"
          :variant="link.kind === 'top_up' && attention ? 'solid' : 'outline'"
          trailing-icon="i-heroicons-arrow-top-right-on-square"
          :data-testid="`costs-link-${provider.id}-${link.kind}`"
        >
          {{ link.kind === 'top_up' ? t(topUpKey(provider.billing)) : t(`admin.backoffice.costs.links.${link.kind}`) }}
          <span class="sr-only">{{ t('admin.backoffice.costs.opens_new_tab') }}</span>
        </UButton>
      </div>
      <div
        v-if="provider.in_use"
        class="flex flex-wrap gap-1.5"
      >
        <UButton
          v-if="provider.manual?.supported"
          size="xs"
          color="primary"
          variant="soft"
          icon="i-heroicons-banknotes"
          :data-testid="`costs-record-${provider.id}`"
          @click="emit('record-balance', provider)"
        >
          {{ t('admin.backoffice.costs.card.record_balance') }}
        </UButton>
        <UButton
          v-if="(provider.threshold_fields || []).length"
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-adjustments-horizontal"
          :data-testid="`costs-thresholds-${provider.id}`"
          @click="emit('edit-thresholds', provider)"
        >
          {{ t('admin.backoffice.costs.card.thresholds') }}
        </UButton>
      </div>
    </footer>
  </article>
</template>

<script setup>
import { computed, unref } from 'vue'
import {
  billingKey,
  errorKey,
  formatAmount,
  formatRunway,
  LINK_KINDS,
  needsAttention,
  periodKey,
  purposeKey,
  quotaBar,
  reasonKey,
  safeLink,
  setupKey,
  statusKey,
  statusStyle,
  topUpKey,
  unitKey,
} from '~/lib/backoffice/costs.js'

/**
 * One vendor on /admin/costs: what it is for, where it stands, the numbers
 * behind that, and the links to act on it. Everything shown comes from the
 * server's stored checks; this only arranges it.
 */
const props = defineProps({
  provider: {
    type: Object,
    required: true,
  },
})

const emit = defineEmits(['record-balance', 'edit-thresholds'])

const { t, locale } = useI18n()
const currentLocale = computed(() => unref(locale) || 'he')

const headingId = computed(() => `costs-provider-${props.provider.id}-heading`)
const style = computed(() => statusStyle(props.provider.status))
const attention = computed(() => needsAttention(props.provider.status))

const borderClass = computed(() => ({
  critical: 'border-rose-300 dark:border-rose-800',
  low: 'border-amber-300 dark:border-amber-800',
  error: 'border-rose-200 dark:border-rose-900',
}[props.provider.status] || 'border-neutral-200 dark:border-neutral-800'))

const purpose = computed(() => {
  const key = purposeKey(props.provider.id)
  return key ? t(key) : ''
})

const billingLabel = computed(() => {
  const key = billingKey(props.provider.billing)
  return key ? t(key) : ''
})

const reasons = computed(() => (props.provider.reasons || [])
  .filter(reason => reason !== 'balance_unknown')
  .map((reason) => {
    const key = reasonKey(reason)
    return key ? t(key) : reason
  }))

const errorText = computed(() => {
  if (props.provider.status !== 'error') return ''
  const key = errorKey(props.provider.error_code)
  return t(key || 'admin.backoffice.costs.errors.check_failed', { code: props.provider.error_code || '' })
})

const setupText = computed(() => {
  const key = setupKey(props.provider)
  return key ? t(key) : ''
})

/** A date and time with the month spelled out; the template isolates it with dir="auto". */
function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(currentLocale.value, { dateStyle: 'medium', timeStyle: 'short' })
    : ''
}

function amount(value, unit) {
  const text = formatAmount(value, unit, currentLocale.value)
  if (text === null) return null
  const key = unitKey(unit)
  return key ? `${text} ${t(key)}` : text
}

const balanceText = computed(() => props.provider.balance
  ? amount(props.provider.balance.amount, props.provider.balance.unit)
  : null)

const currency = computed(() => props.provider.spend?.currency || 'USD')
const spendText = computed(() => amount(props.provider.spend?.mtd, currency.value))
const forecastText = computed(() => amount(props.provider.spend?.forecast, currency.value))

const burnText = computed(() => {
  const spend = props.provider.spend?.per_day
  if (spend !== null && spend !== undefined) return t('admin.backoffice.costs.card.per_day', { amount: amount(spend, currency.value) })
  const burn = props.provider.burn_per_day
  if (burn === null || burn === undefined) return null
  return t('admin.backoffice.costs.card.per_day', { amount: amount(burn, props.provider.balance?.unit || props.provider.unit) })
})

const runwayText = computed(() => formatRunway(props.provider.runway_days))

// A quota-only vendor has no spend or burn to show; a blank pair is noise.
const moneyBilling = computed(() => ['prepaid', 'postpaid'].includes(props.provider.billing))
const showSpend = computed(() => moneyBilling.value || spendText.value !== null)
const showBurn = computed(() => moneyBilling.value || burnText.value !== null)

const budgetText = computed(() => {
  const budget = props.provider.thresholds?.monthly_budget
  return budget ? amount(budget, currency.value) : null
})

const quota = computed(() => props.provider.quota || null)
const bar = computed(() => quotaBar(quota.value, props.provider.thresholds))
const periodLabel = computed(() => {
  const key = periodKey(quota.value?.period)
  return key ? t(key) : ''
})
const quotaText = computed(() => {
  if (!quota.value) return ''
  const used = amount(quota.value.used, quota.value.unit)
  if (quota.value.limit === null || quota.value.limit === undefined) return t('admin.backoffice.costs.card.quota_no_limit', { used })
  return `${used} / ${amount(quota.value.limit, quota.value.unit)}${bar.value ? ` (${bar.value.raw}%)` : ''}`
})

const breakdown = computed(() => (Array.isArray(props.provider.details?.breakdown) ? props.provider.details.breakdown : [])
  .map(item => ({ label: String(item?.label || ''), amount: amount(item?.amount, currency.value) }))
  .filter(item => item.label && item.amount))

/**
 * The small print under a card. A plain note is `{ id, text }`; a note with a
 * date is `{ id, keypath, amount, date }` and is rendered through `<i18n-t>`
 * so the date can be isolated in the markup.
 */
const notes = computed(() => {
  const provider = props.provider
  const details = provider.details || {}
  const list = []
  const add = (id, text) => list.push({ id, text })
  if (!provider.in_use) add('not_in_use', t('admin.backoffice.costs.card.not_in_use', { env: (provider.env || []).join(', ') }))
  if (provider.spend?.source === 'internal') add('spend_internal', t('admin.backoffice.costs.card.spend_internal'))
  if (details.admin_key_error) add('admin_key_failed', t('admin.backoffice.costs.card.admin_key_failed', { code: details.admin_key_error }))
  if (provider.manual?.recorded_at && provider.manual?.balance !== null && provider.manual?.balance !== undefined) {
    list.push({
      id: 'recorded',
      keypath: 'admin.backoffice.costs.card.recorded',
      amount: amount(provider.manual.balance, provider.balance?.unit || provider.unit),
      date: formatDate(provider.manual.recorded_at),
    })
  }
  if (provider.last_exhausted_at) {
    list.push({ id: 'last_exhausted', keypath: 'admin.backoffice.costs.card.last_exhausted', amount: '', date: formatDate(provider.last_exhausted_at) })
  }
  if (details.sent_mtd !== undefined) add('sent_mtd', t('admin.backoffice.costs.card.sent_mtd', { count: details.sent_mtd }))
  if (details.tier) add('tier', t('admin.backoffice.costs.card.tier', { tier: details.tier }))
  if (details.quality) add('quality', t('admin.backoffice.costs.card.quality', { quality: details.quality }))
  if (details.dropped_24h) add('dropped', t('admin.backoffice.costs.card.dropped', { count: details.dropped_24h }))
  if (details.forecast_error) add('forecast_unavailable', t('admin.backoffice.costs.card.forecast_unavailable'))
  if (details.not_monitored) add('not_monitored', t('admin.backoffice.costs.card.not_monitored'))
  if (provider.min_interval_minutes >= 60) add('min_interval', t('admin.backoffice.costs.card.min_interval', { hours: Math.round(provider.min_interval_minutes / 60) }))
  return list.filter(note => note.text || note.date)
})

const links = computed(() => LINK_KINDS
  .map(kind => ({ kind, url: safeLink(props.provider.links?.[kind]) }))
  .filter(link => link.url))
</script>
