<template>
  <div
    class="flex flex-col gap-5"
    data-testid="costs-page"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.costs.title') }}
        </h2>
        <p class="mt-0.5 max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.costs.description') }}
        </p>
      </div>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-arrow-path"
        :loading="mutations.refresh.isPending.value"
        :disabled="cooldown > 0"
        data-testid="costs-refresh"
        data-backoffice-action="refresh"
        @click="refreshNow"
      >
        {{ cooldown > 0 ? t('admin.backoffice.costs.refresh_wait', { seconds: cooldown }) : t('admin.backoffice.costs.refresh') }}
      </UButton>
    </div>

    <div
      v-if="query.error.value && !data"
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      role="alert"
      data-testid="costs-load-failed"
    >
      <span>{{ t('admin.backoffice.costs.load_failed') }}</span>
      <UButton
        size="xs"
        color="error"
        variant="outline"
        icon="i-heroicons-arrow-path"
        @click="query.refetch()"
      >
        {{ t('admin.backoffice.costs.retry') }}
      </UButton>
    </div>

    <div
      v-else-if="!data"
      class="space-y-4"
      aria-hidden="true"
    >
      <USkeleton class="h-20 w-full" />
      <USkeleton class="h-64 w-full" />
    </div>

    <template v-else>
      <!--
        The reason to open this tab: every vendor that needs money or a look,
        worst first, each with the one button that fixes it.
      -->
      <section
        v-if="attention.length"
        class="rounded-xl border border-rose-300 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/30"
        role="alert"
        aria-labelledby="costs-attention-heading"
        data-testid="costs-attention"
      >
        <h3
          id="costs-attention-heading"
          class="mb-3 flex items-center gap-2 font-semibold text-rose-900 dark:text-rose-100"
        >
          <UIcon
            name="i-heroicons-exclamation-triangle"
            class="size-5 shrink-0"
            aria-hidden="true"
          />
          {{ t('admin.backoffice.costs.attention.title', { count: attention.length }, attention.length) }}
        </h3>
        <ul class="flex flex-col gap-2">
          <li
            v-for="item in attention"
            :key="item.id"
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2 dark:bg-neutral-900/60"
            :data-testid="`costs-attention-${item.id}`"
          >
            <div class="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              <UBadge
                :color="statusStyle(item.status).color"
                variant="solid"
                size="sm"
              >
                {{ t(statusKey(item.status)) }}
              </UBadge>
              <span class="font-medium text-neutral-900 dark:text-neutral-100">{{ item.name }}</span>
              <span
                v-if="item.reasonText"
                class="text-neutral-600 dark:text-neutral-300"
              >{{ item.reasonText }}</span>
            </div>
            <div class="flex gap-1.5">
              <UButton
                v-if="item.topUp"
                :to="item.topUp"
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
                :color="item.status === 'critical' ? 'error' : 'warning'"
                trailing-icon="i-heroicons-arrow-top-right-on-square"
                :data-testid="`costs-attention-top-up-${item.id}`"
              >
                {{ item.status === 'error' ? t('admin.backoffice.costs.links.keys_or_billing') : t(topUpKey(item.billing)) }}
                <span class="sr-only">{{ t('admin.backoffice.costs.opens_new_tab') }}</span>
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :to="`#costs-provider-${item.id}-heading`"
              >
                {{ t('admin.backoffice.costs.attention.details') }}
              </UButton>
            </div>
          </li>
        </ul>
      </section>

      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <BackofficeStatCard
          icon="i-heroicons-banknotes"
          :label="t('admin.backoffice.costs.kpis.spend')"
          :value="headline.spend"
          :hint="headline.other.length ? t('admin.backoffice.costs.kpis.other_currencies', { amounts: headline.other.join(', ') }) : t('admin.backoffice.costs.kpis.spend_hint')"
          wrap
        />
        <BackofficeStatCard
          icon="i-heroicons-chart-bar"
          :label="t('admin.backoffice.costs.kpis.forecast')"
          :value="headline.forecast"
          :hint="t('admin.backoffice.costs.kpis.forecast_hint')"
          wrap
        />
        <BackofficeStatCard
          icon="i-heroicons-bell-alert"
          :label="t('admin.backoffice.costs.kpis.attention')"
          :value="headline.attention"
          :color="headline.critical ? 'error' : headline.attention ? 'warning' : 'success'"
          :hint="t('admin.backoffice.costs.kpis.monitored', { count: headline.monitored })"
          wrap
        />
        <BackofficeStatCard
          icon="i-heroicons-clock"
          :label="t('admin.backoffice.costs.kpis.checked')"
          :value="checkedLabel"
          :hint="t('admin.backoffice.costs.kpis.checked_hint', { minutes: data.refresh?.fresh_minutes ?? 15 })"
          wrap
        />
      </div>

      <section
        class="flex flex-col gap-4"
        aria-labelledby="costs-providers-heading"
      >
        <h3
          id="costs-providers-heading"
          class="sr-only"
        >
          {{ t('admin.backoffice.costs.providers_heading') }}
        </h3>
        <CostProviderCard
          v-for="provider in groups.active"
          :key="provider.id"
          :provider="provider"
          @record-balance="openBalance"
          @edit-thresholds="openThresholds"
        />
        <p
          v-if="!groups.active.length"
          class="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-300"
        >
          {{ t('admin.backoffice.costs.none_active') }}
        </p>
      </section>

      <details
        v-if="groups.inactive.length"
        class="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800"
        data-testid="costs-inactive"
      >
        <summary class="cursor-pointer text-sm font-medium text-neutral-700 dark:text-neutral-200">
          {{ t('admin.backoffice.costs.inactive', { count: groups.inactive.length }) }}
        </summary>
        <div class="mt-4 flex flex-col gap-4">
          <CostProviderCard
            v-for="provider in groups.inactive"
            :key="provider.id"
            :provider="provider"
          />
        </div>
      </details>

      <p class="text-xs text-neutral-500 dark:text-neutral-400">
        {{ t('admin.backoffice.costs.footnote') }}
      </p>
    </template>

    <UModal
      v-model:open="balanceOpen"
      :title="balanceProvider ? t('admin.backoffice.costs.balance.title', { name: balanceProvider.name }) : ''"
    >
      <template #body>
        <form
          id="costs-balance-form"
          class="flex flex-col gap-4"
          data-testid="costs-balance-form"
          @submit.prevent="saveBalance"
        >
          <p class="text-sm text-neutral-600 dark:text-neutral-300">
            {{ t('admin.backoffice.costs.balance.help') }}
          </p>
          <URadioGroup
            v-model="balanceForm.mode"
            :items="balanceModes"
            :legend="t('admin.backoffice.costs.balance.mode')"
          />
          <UFormField
            :label="balanceForm.mode === 'top_up' ? t('admin.backoffice.costs.balance.top_up_amount') : t('admin.backoffice.costs.balance.amount')"
            :help="balanceForm.mode === 'top_up' && balanceProvider?.balance ? t('admin.backoffice.costs.balance.top_up_help', { amount: currentBalanceText }) : ''"
            required
          >
            <UInput
              v-model="balanceForm.amount"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              dir="ltr"
              class="w-full"
              data-testid="costs-balance-amount"
            />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="balanceOpen = false"
          >
            {{ t('admin.backoffice.costs.cancel') }}
          </UButton>
          <UButton
            type="submit"
            form="costs-balance-form"
            :loading="mutations.recordBalance.isPending.value"
            :disabled="!validAmount"
            data-testid="costs-balance-save"
          >
            {{ t('admin.backoffice.costs.save') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="thresholdsOpen"
      :title="thresholdProvider ? t('admin.backoffice.costs.thresholds_modal.title', { name: thresholdProvider.name }) : ''"
    >
      <template #body>
        <form
          id="costs-thresholds-form"
          class="grid gap-4 sm:grid-cols-2"
          data-testid="costs-thresholds-form"
          @submit.prevent="saveThresholds"
        >
          <p class="text-sm text-neutral-600 sm:col-span-2 dark:text-neutral-300">
            {{ t('admin.backoffice.costs.thresholds_modal.help') }}
          </p>
          <UFormField
            v-for="field in thresholdFields"
            :key="field"
            :label="t(thresholdKey(field))"
            :hint="customThresholds.includes(field) ? t('admin.backoffice.costs.thresholds_modal.custom') : t('admin.backoffice.costs.thresholds_modal.default')"
          >
            <UInput
              v-model="thresholdForm[field]"
              type="number"
              inputmode="decimal"
              min="0"
              step="any"
              dir="ltr"
              class="w-full"
              :data-testid="`costs-threshold-${field}`"
            />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-between gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-heroicons-arrow-uturn-left"
            :disabled="!customThresholds.length"
            @click="resetThresholds"
          >
            {{ t('admin.backoffice.costs.thresholds_modal.reset') }}
          </UButton>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="thresholdsOpen = false"
            >
              {{ t('admin.backoffice.costs.cancel') }}
            </UButton>
            <UButton
              type="submit"
              form="costs-thresholds-form"
              :loading="mutations.saveThresholds.isPending.value"
              data-testid="costs-thresholds-save"
            >
              {{ t('admin.backoffice.costs.save') }}
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, unref } from 'vue'
import CostProviderCard from '~/components/backoffice/costs/CostProviderCard.vue'
import { useBackofficeCosts, useBackofficeCostsMutations } from '~/composables/query/useBackoffice.js'
import {
  formatAmount,
  kpis,
  reasonKey,
  retryAfterSeconds,
  safeLink,
  splitProviders,
  statusKey,
  statusStyle,
  thresholdKey,
  thresholdPayload,
  topUpKey,
} from '~/lib/backoffice/costs.js'
import { formatRelative } from '~/lib/backoffice/time.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'
import { readableServerMessage } from '~/lib/server-message.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

/**
 * `/admin/costs`: what Formy spends with each vendor it pays, what is left,
 * and when to top up. The numbers are the server's stored checks (refreshed
 * hourly, and whenever this page finds one older than fifteen minutes);
 * "refresh now" re-asks every vendor, at most once a minute. The same states
 * reach the owner as admin alerts. Docs: docs/admin-costs-runbook.md.
 */
const { t, locale } = useI18n()
const alert = useAlert()
const currentLocale = computed(() => unref(locale) || 'he')
const now = useBackofficeClock()

useOpnSeoMeta({ title: t('admin.backoffice.costs.title') })

const query = useBackofficeCosts()
const mutations = useBackofficeCostsMutations()

const data = computed(() => query.data.value || null)
const groups = computed(() => splitProviders(data.value?.providers))
const headline = computed(() => kpis(data.value, currentLocale.value))

const checkedLabel = computed(() => {
  const at = headline.value.checkedAt
  return at
    ? formatRelative(at, { locale: currentLocale.value, now: now.value || Date.now() })
    : t('admin.backoffice.costs.kpis.never')
})

const attention = computed(() => (data.value?.attention || []).map((item) => {
  const first = (item.reasons || []).map(reasonKey).find(Boolean)
  const provider = (data.value?.providers || []).find(row => row.id === item.id)
  return {
    ...item,
    billing: provider?.billing,
    reasonText: first ? t(first) : '',
    topUp: safeLink(item.status === 'error' ? (provider?.links?.keys || item.top_up_url) : item.top_up_url),
  }
}))

/* Refresh, with the server's one-a-minute limit mirrored on the button. */
const cooldown = ref(0)
let cooldownTimer = null

function startCooldown(seconds) {
  cooldown.value = seconds
  clearInterval(cooldownTimer)
  cooldownTimer = setInterval(() => {
    cooldown.value = Math.max(0, cooldown.value - 1)
    if (cooldown.value === 0) clearInterval(cooldownTimer)
  }, 1000)
}

onBeforeUnmount(() => clearInterval(cooldownTimer))

function refreshNow() {
  if (cooldown.value > 0 || mutations.refresh.isPending.value) return
  mutations.refresh.mutateAsync()
    .then((response) => {
      alert.success(t('admin.backoffice.costs.refreshed', { count: (response?.data?.checked || []).length }))
      startCooldown(data.value?.refresh?.cooldown_seconds ?? 60)
    })
    .catch((error) => {
      if (error?.status === 429 || error?.response?.status === 429) {
        startCooldown(retryAfterSeconds(error))
        alert.warning(t('admin.backoffice.costs.refresh_cooldown'))
        return
      }
      alert.error(readableServerMessage(error, { locale: currentLocale.value }) || t('admin.backoffice.costs.refresh_failed'))
    })
}

/* "The balance is X" / "I topped up X", for a vendor with no balance API. */
const balanceOpen = ref(false)
const balanceProvider = ref(null)
const balanceForm = reactive({ mode: 'balance', amount: '' })

const balanceModes = computed(() => [
  { value: 'balance', label: t('admin.backoffice.costs.balance.mode_balance') },
  { value: 'top_up', label: t('admin.backoffice.costs.balance.mode_top_up'), disabled: !balanceProvider.value?.manual?.recorded_at },
])

const validAmount = computed(() => {
  const value = Number(balanceForm.amount)
  return String(balanceForm.amount).trim() !== '' && Number.isFinite(value) && value >= 0
})

const currentBalanceText = computed(() => {
  const balance = balanceProvider.value?.balance
  return balance ? formatAmount(balance.amount, balance.unit, currentLocale.value) : ''
})

function openBalance(provider) {
  balanceProvider.value = provider
  balanceForm.mode = provider?.manual?.recorded_at ? 'top_up' : 'balance'
  balanceForm.amount = ''
  balanceOpen.value = true
}

function saveBalance() {
  if (!balanceProvider.value || !validAmount.value || mutations.recordBalance.isPending.value) return
  mutations.recordBalance.mutateAsync({
    provider: balanceProvider.value.id,
    mode: balanceForm.mode,
    amount: Number(balanceForm.amount),
  })
    .then(() => {
      alert.success(t('admin.backoffice.costs.balance.saved'))
      balanceOpen.value = false
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: currentLocale.value }) || t('admin.backoffice.costs.save_failed'))
    })
}

/* Thresholds and budgets. An emptied field goes back to the default. */
const thresholdsOpen = ref(false)
const thresholdProvider = ref(null)
const thresholdForm = reactive({})

const thresholdFields = computed(() => (thresholdProvider.value?.threshold_fields || []).filter(field => thresholdKey(field)))
const customThresholds = computed(() => thresholdProvider.value?.custom_thresholds || [])

function openThresholds(provider) {
  thresholdProvider.value = provider
  for (const key of Object.keys(thresholdForm)) delete thresholdForm[key]
  for (const field of provider?.threshold_fields || []) {
    const value = provider?.thresholds?.[field]
    thresholdForm[field] = value === null || value === undefined ? '' : String(value)
  }
  thresholdsOpen.value = true
}

function submitThresholds(thresholds) {
  if (!thresholdProvider.value || mutations.saveThresholds.isPending.value) return
  mutations.saveThresholds.mutateAsync({ provider: thresholdProvider.value.id, thresholds })
    .then(() => {
      alert.success(t('admin.backoffice.costs.thresholds_modal.saved'))
      thresholdsOpen.value = false
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: currentLocale.value }) || t('admin.backoffice.costs.save_failed'))
    })
}

function saveThresholds() {
  submitThresholds(thresholdPayload(thresholdFields.value, thresholdForm))
}

function resetThresholds() {
  submitThresholds(Object.fromEntries(thresholdFields.value.map(field => [field, null])))
}
</script>
