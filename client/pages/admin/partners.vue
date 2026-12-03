<template>
  <div
    class="flex flex-col gap-5"
    data-testid="partner-statement-page"
  >
    <header class="min-w-0">
      <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.partners.title') }}
      </h2>
      <p class="mt-0.5 max-w-prose text-sm leading-6 text-neutral-600 dark:text-neutral-300">
        {{ t('admin.backoffice.partners.description') }}
      </p>
    </header>

    <VForm
      size="sm"
      form-class="flex flex-wrap items-end gap-3"
      novalidate
      data-testid="partner-statement-form"
      @submit.prevent="load"
    >
      <TextInput
        :id="`${id}-month`"
        :model-value="month"
        name="partner_statement_month"
        native-type="month"
        :label="t('admin.backoffice.partners.month')"
        :help="t('admin.backoffice.partners.month_help')"
        :prevent-enter="false"
        placeholder="2026-10"
        required
        dir="ltr"
        class="w-56"
        data-testid="partner-statement-month"
        @update:model-value="month = String($event ?? '')"
      />
      <div class="flex flex-wrap items-center gap-2 pb-6">
        <UButton
          type="submit"
          color="neutral"
          :loading="loading"
          :disabled="loading"
          data-testid="partner-statement-load"
        >
          {{ t('admin.backoffice.partners.load') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-down-tray"
          :loading="downloading"
          :disabled="!report || loading || downloading"
          data-testid="partner-statement-csv"
          @click="downloadStatementCsv"
        >
          {{ t('admin.backoffice.partners.download_csv') }}
        </UButton>
      </div>
    </VForm>

    <UAlert
      v-if="invalidMonth"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.partners.invalid_month')"
      role="alert"
      data-testid="partner-statement-invalid"
    />
    <UAlert
      v-if="csvFailed"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.partners.csv_failed')"
      role="alert"
      data-testid="partner-statement-csv-error"
    />

    <div
      v-if="loading"
      class="space-y-3"
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="partner-statement-loading"
    >
      <p class="text-sm text-neutral-500">
        {{ t('admin.backoffice.partners.loading') }}
      </p>
      <USkeleton class="h-40 w-full rounded-lg" />
    </div>
    <UAlert
      v-else-if="loadFailed"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.partners.error_title')"
      :description="t('admin.backoffice.partners.error_description')"
      role="alert"
      data-testid="partner-statement-error"
    />
    <section
      v-else-if="report"
      class="flex min-w-0 flex-col gap-4"
      :aria-label="t('admin.backoffice.partners.table_caption', { month: report.month })"
      data-testid="partner-statement-report"
    >
      <UAlert
        v-if="!report.month_complete"
        color="info"
        variant="subtle"
        icon="i-heroicons-clock"
        :title="t('admin.backoffice.partners.incomplete', { time: observedUntil })"
        data-testid="partner-statement-incomplete"
      />
      <UAlert
        v-if="report.refunds.status !== 'checked'"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.partners.refunds_unavailable_title')"
        :description="t('admin.backoffice.partners.refunds_unavailable', { reason: report.refunds.reason || '—' })"
        role="alert"
        data-testid="partner-statement-refunds-unavailable"
      />

      <dl
        class="grid grid-cols-2 overflow-hidden rounded-lg border border-neutral-200 sm:grid-cols-4 dark:border-neutral-800"
        :aria-label="t('admin.backoffice.partners.summary_label')"
        data-testid="partner-statement-summary"
      >
        <div
          v-for="item in summary"
          :key="item.key"
          class="border-neutral-200 p-4 even:border-s sm:border-s sm:first:border-s-0 dark:border-neutral-800"
        >
          <dt class="text-xs text-neutral-500">
            {{ item.label }}
          </dt>
          <dd
            class="mt-1 text-lg font-semibold tabular-nums text-neutral-900 dark:text-neutral-100"
            :data-testid="`partner-statement-summary-${item.key}`"
          >
            {{ item.value }}
          </dd>
        </div>
      </dl>

      <p
        v-if="!report.partners.length"
        class="border-t border-neutral-200 py-4 text-sm text-neutral-500 dark:border-neutral-800"
        data-testid="partner-statement-empty"
      >
        {{ t('admin.backoffice.partners.empty') }}
      </p>
      <div
        v-else
        class="min-w-0 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800"
      >
        <table
          class="min-w-full text-sm"
          data-testid="partner-statement-table"
        >
          <caption class="sr-only">
            {{ t('admin.backoffice.partners.table_caption', { month: report.month }) }}
          </caption>
          <thead class="bg-neutral-50 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
            <tr>
              <th
                v-for="column in partnerColumns"
                :key="column.key"
                scope="col"
                class="whitespace-nowrap px-3 py-2 text-start font-medium"
              >
                {{ column.label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <template
              v-for="partner in report.partners"
              :key="partner.partner_code"
            >
              <tr
                class="border-t border-neutral-200 align-top dark:border-neutral-800"
                :data-testid="`partner-row-${partner.partner_code}`"
              >
                <th
                  scope="row"
                  class="px-3 py-2 text-start font-medium"
                >
                  <span
                    dir="ltr"
                    class="font-mono text-[0.8125rem] text-neutral-900 dark:text-neutral-100"
                  >{{ partner.partner_code }}</span>
                  <UButton
                    v-if="partner.accounts.length"
                    type="button"
                    color="neutral"
                    variant="link"
                    size="xs"
                    class="block px-0"
                    :icon="expanded[partner.partner_code] ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
                    :aria-expanded="expanded[partner.partner_code] ? 'true' : 'false'"
                    :aria-controls="`${id}-accounts-${partner.partner_code}`"
                    :data-testid="`partner-accounts-toggle-${partner.partner_code}`"
                    @click="expanded[partner.partner_code] = !expanded[partner.partner_code]"
                  >
                    {{ expanded[partner.partner_code]
                      ? t('admin.backoffice.partners.hide_accounts')
                      : t('admin.backoffice.partners.show_accounts', { count: partner.accounts.length }) }}
                  </UButton>
                </th>
                <td class="whitespace-nowrap px-3 py-2 tabular-nums">
                  <span dir="ltr">{{ partner.signups_in_month }} / {{ partner.signups_to_date }}</span>
                  <span
                    v-if="partner.excluded_accounts"
                    class="block text-xs text-neutral-500"
                  >{{ t('admin.backoffice.partners.excluded', { count: partner.excluded_accounts }) }}</span>
                </td>
                <td class="whitespace-nowrap px-3 py-2 tabular-nums">
                  <span dir="ltr">{{ partner.paying_accounts_in_month }} / {{ partner.paying_accounts_to_date }}</span>
                </td>
                <td
                  v-for="field in MONEY_COLUMNS"
                  :key="field"
                  class="whitespace-nowrap px-3 py-2 tabular-nums"
                  :class="field === 'payable' && partner.payable > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''"
                  :data-testid="`partner-${partner.partner_code}-${field}`"
                >
                  {{ money(partner[field]) }}
                </td>
              </tr>
              <tr
                v-if="expanded[partner.partner_code]"
                :id="`${id}-accounts-${partner.partner_code}`"
                class="bg-neutral-50/60 dark:bg-neutral-900/40"
              >
                <td
                  :colspan="partnerColumns.length"
                  class="px-3 py-3"
                >
                  <table
                    class="min-w-full text-xs"
                    :data-testid="`partner-accounts-${partner.partner_code}`"
                  >
                    <caption class="pb-2 text-start text-xs font-medium text-neutral-600 dark:text-neutral-300">
                      {{ t('admin.backoffice.partners.accounts_caption', { code: partner.partner_code }) }}
                    </caption>
                    <thead class="text-neutral-500">
                      <tr>
                        <th
                          v-for="column in accountColumns"
                          :key="column.key"
                          scope="col"
                          class="whitespace-nowrap px-2 py-1 text-start font-medium"
                        >
                          {{ column.label }}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="account in partner.accounts"
                        :key="account.account_id"
                        class="border-t border-neutral-200 dark:border-neutral-800"
                      >
                        <th
                          scope="row"
                          class="px-2 py-1 text-start font-normal"
                        >
                          <NuxtLink
                            :to="partnerAccountLookupPath(account.account_id)"
                            class="text-primary-700 underline-offset-2 hover:underline dark:text-primary-400"
                          >
                            #{{ account.account_id }}
                          </NuxtLink>
                          <span
                            dir="ltr"
                            class="ms-2 text-neutral-600 dark:text-neutral-400"
                          >{{ account.email }}</span>
                          <span
                            v-if="account.credited_by === 'discount'"
                            class="ms-2 rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                            :data-testid="`partner-account-${account.account_id}-credited-by-discount`"
                          >{{ t('admin.backoffice.partners.credited_by_discount') }}</span>
                        </th>
                        <td class="whitespace-nowrap px-2 py-1 tabular-nums">
                          {{ date(account.signup_at) }}
                        </td>
                        <td class="whitespace-nowrap px-2 py-1 tabular-nums">
                          {{ date(account.commission_until) }}
                        </td>
                        <td
                          v-for="field in ACCOUNT_MONEY_COLUMNS"
                          :key="field"
                          class="whitespace-nowrap px-2 py-1 tabular-nums"
                        >
                          {{ money(account[field]) }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <details class="rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-800">
        <summary class="cursor-pointer font-medium text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.partners.notes_title') }}
        </summary>
        <ul class="mt-3 list-disc space-y-1.5 ps-5 leading-6 text-neutral-600 dark:text-neutral-400">
          <li
            v-for="note in NOTES"
            :key="note"
          >
            {{ t(`admin.backoffice.partners.${note}`) }}
          </li>
        </ul>
      </details>
    </section>
    <p
      v-else
      class="border-t border-neutral-200 py-4 text-sm text-neutral-500 dark:border-neutral-800"
      data-testid="partner-statement-idle"
    >
      {{ t('admin.backoffice.partners.idle') }}
    </p>
  </div>
</template>

<script setup>
import { backofficeApi } from '~/api/backoffice.js'
import { downloadCsv } from '~/composables/useBackofficeExport.js'
import {
  PARTNER_STATEMENT_TIME_ZONE,
  defaultStatementMonth,
  formatAgorot,
  partnerAccountLookupPath,
  partnerStatementFilename,
  readPartnerStatement,
  statementMonthStarted,
} from '~/lib/backoffice/partner-statement.js'
import VForm from '~/components/forms/core/VForm.vue'
import TextInput from '~/components/forms/core/TextInput.vue'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const MONEY_COLUMNS = [
  'payments_in_month',
  'payments_to_date',
  'refunds_in_month',
  'commission_in_month',
  'balance_brought_forward',
  'balance_due',
  'payable',
  'carried_forward',
]
const ACCOUNT_MONEY_COLUMNS = ['payments_in_month', 'payments_to_date', 'refunds_in_month', 'commission_in_month']
const NOTES = ['note_attribution', 'note_payments', 'note_refunds', 'note_balance', 'note_manual']

const { t, locale } = useI18n()
useOpnSeoMeta({ title: t('admin.backoffice.partners.title') })
const id = useId()
const month = ref(defaultStatementMonth())
const report = ref(null)
const loading = ref(false)
const loadFailed = ref(false)
const invalidMonth = ref(false)
const downloading = ref(false)
const csvFailed = ref(false)
const expanded = reactive({})

const partnerColumns = computed(() => [
  { key: 'partner', label: t('admin.backoffice.partners.col_partner') },
  { key: 'signups', label: t('admin.backoffice.partners.col_signups') },
  { key: 'paying', label: t('admin.backoffice.partners.col_paying') },
  ...MONEY_COLUMNS.map((field) => ({ key: field, label: t(`admin.backoffice.partners.col_${field}`) })),
])
const accountColumns = computed(() => [
  { key: 'account', label: t('admin.backoffice.partners.col_account') },
  { key: 'signup', label: t('admin.backoffice.partners.col_signup') },
  { key: 'commission_until', label: t('admin.backoffice.partners.col_commission_until') },
  ...ACCOUNT_MONEY_COLUMNS.map((field) => ({ key: field, label: t(`admin.backoffice.partners.col_${field}`) })),
])
const summary = computed(() => {
  const totals = report.value?.totals || {}
  return [
    { key: 'commission', label: t('admin.backoffice.partners.total_commission'), value: money(totals.commission_in_month) },
    { key: 'payable', label: t('admin.backoffice.partners.total_payable'), value: money(totals.payable) },
    { key: 'carried', label: t('admin.backoffice.partners.total_carried'), value: money(totals.carried_forward) },
    { key: 'codes', label: t('admin.backoffice.partners.partner_codes'), value: String(report.value?.partners.length ?? 0) },
  ]
})
const observedUntil = computed(() => (report.value ? dateTime(report.value.observed_until) : ''))

function money(minor) {
  return formatAgorot(minor, locale.value === 'he' ? 'he-IL' : 'en-IL')
}

function date(value) {
  return new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
    timeZone: PARTNER_STATEMENT_TIME_ZONE,
    dateStyle: 'medium',
  }).format(new Date(value))
}

function dateTime(value) {
  return new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
    timeZone: PARTNER_STATEMENT_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function load() {
  if (loading.value) return
  csvFailed.value = false
  invalidMonth.value = !statementMonthStarted(month.value)
  if (invalidMonth.value) return
  const requested = month.value
  loading.value = true
  loadFailed.value = false
  return backofficeApi.partnerStatement(requested)
    .then((response) => {
      report.value = readPartnerStatement(response)
      Object.keys(expanded).forEach((key) => { delete expanded[key] })
    })
    .catch(() => {
      report.value = null
      loadFailed.value = true
    })
    .finally(() => { loading.value = false })
}

function downloadStatementCsv() {
  if (!report.value || downloading.value) return
  const requested = report.value.month
  downloading.value = true
  csvFailed.value = false
  return backofficeApi.partnerStatementCsv(requested)
    .then((csv) => downloadCsv(String(csv ?? ''), partnerStatementFilename(requested)))
    .catch(() => { csvFailed.value = true })
    .finally(() => { downloading.value = false })
}
</script>
