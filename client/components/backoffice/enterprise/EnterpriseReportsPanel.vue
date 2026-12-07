<template>
  <div
    class="space-y-4"
    data-testid="enterprise-reports-panel"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />

    <template v-else>
      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.reports.title') }}
          </h3>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.reports.description') }}
            {{ t('admin.backoffice.enterprise.reports.schedule') }}
          </p>
        </template>

        <p class="text-xs font-medium text-neutral-500">
          {{ t('admin.backoffice.enterprise.reports.recipients') }}
        </p>
        <p
          v-if="!recipients.length"
          class="mt-1 text-sm text-amber-700 dark:text-amber-400"
          data-testid="enterprise-reports-no-recipients"
        >
          {{ t('admin.backoffice.enterprise.reports.no_recipients') }}
        </p>
        <ul
          v-else
          class="mt-1 flex flex-wrap gap-1"
        >
          <li
            v-for="email in recipients"
            :key="email"
            class="min-w-0 max-w-full"
          >
            <UBadge
              color="neutral"
              variant="subtle"
              class="max-w-full"
            >
              <bdi
                dir="ltr"
                class="min-w-0 [overflow-wrap:anywhere]"
              >{{ email }}</bdi>
            </UBadge>
          </li>
        </ul>
        <p class="mt-2 flex flex-wrap gap-x-2 text-xs text-neutral-500">
          <span>{{ t('admin.backoffice.enterprise.reports.recipients_help') }}</span>
          <NuxtLink
            :to="sectionPath(customer.slug, 'workspaces')"
            class="text-primary-700 hover:underline dark:text-primary-300"
          >{{ t('admin.backoffice.enterprise.reports.manage_people') }}</NuxtLink>
          <NuxtLink
            :to="sectionPath(customer.slug, 'notes')"
            class="text-primary-700 hover:underline dark:text-primary-300"
          >{{ t('admin.backoffice.enterprise.reports.manage_contacts') }}</NuxtLink>
        </p>
      </UCard>

      <div
        v-if="isLoading"
        class="space-y-2"
      >
        <USkeleton
          v-for="index in 4"
          :key="index"
          class="h-14 w-full"
        />
      </div>
      <UAlert
        v-else-if="isError"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
      />
      <UCard v-else-if="!years.length">
        <p class="text-sm text-neutral-500">
          {{ t('admin.backoffice.enterprise.reports.no_term') }}
        </p>
      </UCard>

      <template v-else>
        <UCard
          v-for="group in years"
          :key="group.year"
          :data-testid="`enterprise-reports-year-${group.year}`"
        >
          <template #header>
            <h4 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.reports.year', { year: group.year }) }}
            </h4>
            <p class="text-xs text-neutral-500">
              {{ period(group.start, group.end) }}
            </p>
          </template>

          <ul class="divide-y divide-neutral-100 dark:divide-neutral-800">
            <li
              v-for="row in group.quarters"
              :key="row.quarter"
              class="space-y-2 py-3"
              :data-testid="`enterprise-report-${row.year}-${row.quarter}`"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <span>{{ t('admin.backoffice.enterprise.reports.quarter', { quarter: row.quarter }) }}</span>
                    <span class="text-xs font-normal text-neutral-500">{{ period(row.period_start, row.period_end) }}</span>
                    <UBadge
                      :color="reportStateColor(reportState(row))"
                      variant="subtle"
                      size="sm"
                      :data-testid="`enterprise-report-state-${row.year}-${row.quarter}`"
                    >
                      {{ t(`admin.backoffice.enterprise.reports.state.${reportState(row)}`) }}
                    </UBadge>
                  </p>
                  <p class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-neutral-500">
                    <template v-if="reportState(row) === 'open'">
                      <span>{{ t(contract.status === 'active' ? 'admin.backoffice.enterprise.reports.opens_auto' : 'admin.backoffice.enterprise.reports.opens_manual', { date: contractDay(row.period_end, locale) }) }}</span>
                    </template>
                    <template v-else-if="reportState(row) === 'missing'">
                      <span>{{ t('admin.backoffice.enterprise.reports.missing_help') }}</span>
                    </template>
                    <template v-else-if="row.report">
                      <span v-if="row.report.generated_at">
                        {{ row.report.generated_by
                          ? t('admin.backoffice.enterprise.reports.generated_by', { date: dateTime(row.report.generated_at, locale), name: row.report.generated_by.name })
                          : t('admin.backoffice.enterprise.reports.generated', { date: dateTime(row.report.generated_at, locale) }) }}
                      </span>
                      <span v-if="row.report.sent_at">{{ t('admin.backoffice.enterprise.reports.sent', { date: dateTime(row.report.sent_at, locale) }) }}</span>
                      <span v-else-if="row.report.status === 'ready'">{{ t('admin.backoffice.enterprise.reports.not_sent') }}</span>
                    </template>
                  </p>
                </div>

                <div
                  v-if="row.closed"
                  class="flex flex-wrap items-center gap-1.5"
                >
                  <UButton
                    v-for="format in row.report && row.report.status === 'ready' ? row.report.formats : []"
                    :key="format"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-heroicons-arrow-down-tray"
                    :aria-label="t('admin.backoffice.enterprise.reports.download_label', { format: formatLabel(format) })"
                    :loading="downloading === `${row.report.id}:${format}`"
                    :disabled="downloading !== null"
                    :data-testid="`enterprise-report-download-${row.year}-${row.quarter}-${format}`"
                    @click="download(row.report, format)"
                  >
                    {{ formatLabel(format) }}
                  </UButton>
                  <UButton
                    v-if="row.report && row.report.status === 'ready'"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-heroicons-paper-airplane"
                    :data-testid="`enterprise-report-send-${row.year}-${row.quarter}`"
                    @click="openSend(row.report)"
                  >
                    {{ t('admin.backoffice.enterprise.reports.send') }}
                  </UButton>
                  <UButton
                    size="xs"
                    :color="row.report ? 'neutral' : 'primary'"
                    :variant="row.report ? 'ghost' : 'solid'"
                    icon="i-heroicons-arrow-path"
                    :loading="generating === `${row.year}:${row.quarter}`"
                    :disabled="generating !== null"
                    :data-testid="`enterprise-report-generate-${row.year}-${row.quarter}`"
                    @click="generate(row)"
                  >
                    {{ row.report ? t('admin.backoffice.enterprise.reports.regenerate') : t('admin.backoffice.enterprise.reports.generate') }}
                  </UButton>
                </div>
              </div>

              <UAlert
                v-if="row.report && row.report.error"
                :color="row.report.status === 'failed' ? 'error' : 'warning'"
                variant="subtle"
                icon="i-heroicons-exclamation-triangle"
                :title="row.report.status === 'failed'
                  ? t('admin.backoffice.enterprise.reports.failed_help', { error: row.report.error })
                  : t('admin.backoffice.enterprise.reports.pdf_failed', { error: row.report.error })"
              />

              <dl
                v-if="row.report && row.report.summary"
                class="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-5"
                :data-testid="`enterprise-report-summary-${row.year}-${row.quarter}`"
              >
                <div
                  v-for="figure in figures(row.report.summary)"
                  :key="figure.key"
                >
                  <dt class="text-neutral-500">
                    {{ t(`admin.backoffice.enterprise.reports.summary.${figure.key}`) }}
                  </dt>
                  <dd class="font-medium tabular-nums text-neutral-800 dark:text-neutral-200">
                    {{ figure.value }}
                  </dd>
                </div>
              </dl>
            </li>
          </ul>
        </UCard>
      </template>

      <UModal
        v-model:open="sendOpen"
        :title="sendTarget ? t('admin.backoffice.enterprise.reports.send_title', { year: sendTarget.contract_year, quarter: sendTarget.quarter }) : ''"
        :description="t('admin.backoffice.enterprise.reports.send_description')"
      >
        <template #body>
          <form
            class="space-y-4"
            data-testid="enterprise-report-send-form"
            @submit.prevent="send"
          >
            <div>
              <p class="text-sm text-neutral-600 dark:text-neutral-400">
                {{ recipients.length ? t('admin.backoffice.enterprise.reports.send_to_recipients') : t('admin.backoffice.enterprise.reports.send_no_recipients') }}
              </p>
              <ul
                v-if="recipients.length"
                class="mt-1 flex flex-wrap gap-1"
              >
                <li
                  v-for="email in recipients"
                  :key="email"
                  class="min-w-0 max-w-full"
                >
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    class="max-w-full"
                  >
                    <bdi
                      dir="ltr"
                      class="min-w-0 [overflow-wrap:anywhere]"
                    >{{ email }}</bdi>
                  </UBadge>
                </li>
              </ul>
            </div>
            <UFormField
              :label="t('admin.backoffice.enterprise.reports.send_email')"
              :description="t('admin.backoffice.enterprise.reports.send_email_help')"
            >
              <UInput
                v-model="sendEmail"
                type="email"
                dir="ltr"
                class="w-full"
                data-testid="enterprise-report-send-email"
              />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="sendOpen = false"
            >
              {{ t('admin.backoffice.enterprise.actions.back') }}
            </UButton>
            <UButton
              icon="i-heroicons-paper-airplane"
              :loading="sendReport.isPending.value"
              :disabled="!canSend"
              data-testid="enterprise-report-send-confirm"
              @click="send"
            >
              {{ t('admin.backoffice.enterprise.reports.send') }}
            </UButton>
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeEnterpriseMutations, useBackofficeEnterpriseReports } from '~/composables/query/useBackofficeEnterprise.js'
import {
  contractDay,
  contractLastDay,
  dateTime,
  number,
  reportFilename,
  reportState,
  reportStateColor,
  reportYears,
  saveBlob,
  sectionPath,
} from '~/lib/backoffice/enterprise.js'
import EnterpriseNoContract from './EnterpriseNoContract.vue'

/**
 * The contract's quarterly usage reports: each quarter of its contract years,
 * made the morning after it closes and emailed to the customer's report
 * recipients. Staff can make a closed quarter's report again, download it as
 * PDF or Excel, and email it to the recipients or to one other address.
 */
const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const { data, isLoading, isError } = useBackofficeEnterpriseReports(computed(() => props.contract?.id || null))
const { generateReport, sendReport } = useBackofficeEnterpriseMutations()
const { errorMessage } = useEnterpriseStepUp(false)

const years = computed(() => reportYears(data.value?.data))
const recipients = computed(() => data.value?.recipients || [])

function period(start, end) {
  return t('admin.backoffice.enterprise.reports.period', {
    start: contractDay(start, locale.value),
    end: contractLastDay(end, locale.value),
  })
}

function formatLabel(format) {
  return t(`admin.backoffice.enterprise.reports.format.${format}`)
}

function ofLimit(used, total, limit) {
  const year = limit === null || limit === undefined
    ? number(total, locale.value)
    : t('admin.backoffice.enterprise.reports.summary.of', { used: number(total, locale.value), limit: number(limit, locale.value) })
  return t('admin.backoffice.enterprise.reports.summary.quarter_year', { quarter: number(used, locale.value), year })
}

function figures(summary) {
  const rows = [
    { key: 'ai', value: ofLimit(summary.ai_used, summary.ai_used_year, summary.ai_limit) },
  ]
  if (summary.messages_used !== null && summary.messages_used !== undefined) {
    rows.push({ key: 'messages', value: ofLimit(summary.messages_used, summary.messages_used_year, summary.messages_limit) })
  }
  if (summary.support_bank !== null && summary.support_bank !== undefined) {
    rows.push({
      key: 'support',
      value: t('admin.backoffice.enterprise.reports.summary.of', { used: number(summary.support_used, locale.value), limit: number(summary.support_bank, locale.value) }),
    })
  }
  rows.push(
    {
      key: 'hours',
      value: summary.hours_bank === null || summary.hours_bank === undefined
        ? number(summary.hours_used, locale.value)
        : t('admin.backoffice.enterprise.reports.summary.of', { used: number(summary.hours_used, locale.value), limit: number(summary.hours_bank, locale.value) }),
    },
    { key: 'responses', value: number(summary.responses, locale.value) },
    {
      key: 'studio',
      value: t('admin.backoffice.enterprise.reports.summary.studio_value', {
        questions: number(summary.studio_questions, locale.value),
        runs: number(summary.studio_runs, locale.value),
      }),
    },
  )
  return rows
}

const generating = ref(null)
function generate(row) {
  const run = () => {
    generating.value = `${row.year}:${row.quarter}`
    generateReport.mutateAsync({ contractId: props.contract.id, data: { year: row.year, quarter: row.quarter } })
      .then((response) => {
        if (response?.data?.error) alert.warning(t('admin.backoffice.enterprise.reports.generated_partial'))
        else alert.success(t('admin.backoffice.enterprise.reports.generated_ok'))
      })
      .catch((error) => alert.error(errorMessage(error)))
      .finally(() => {
        generating.value = null
      })
  }
  if (row.report?.sent_at) {
    alert.confirm(t('admin.backoffice.enterprise.reports.regenerate_confirm'), run)
  } else {
    run()
  }
}

const downloading = ref(null)
function download(report, format) {
  downloading.value = `${report.id}:${format}`
  backofficeApi.enterprise.downloadReport(report.id, format)
    .then((blob) => saveBlob(blob, reportFilename(report, format)))
    .catch((error) => alert.error(errorMessage(error)))
    .finally(() => {
      downloading.value = null
    })
}

const sendOpen = ref(false)
const sendTarget = ref(null)
const sendEmail = ref('')
const canSend = computed(() => Boolean(sendTarget.value) && (recipients.value.length > 0 || sendEmail.value.trim() !== ''))

function openSend(report) {
  sendTarget.value = report
  sendEmail.value = ''
  sendOpen.value = true
}

function send() {
  if (!canSend.value || sendReport.isPending.value) return
  const email = sendEmail.value.trim()
  sendReport.mutateAsync({ reportId: sendTarget.value.id, data: email ? { email } : {} })
    .then((response) => {
      const sent = response?.sent ?? 0
      if (sent > 0) alert.success(t('admin.backoffice.enterprise.reports.sent_ok', { count: sent }, sent))
      else alert.warning(t('admin.backoffice.enterprise.reports.sent_ok', { count: 0 }, 0))
      sendOpen.value = false
    })
    .catch((error) => alert.error(errorMessage(error)))
}
</script>
