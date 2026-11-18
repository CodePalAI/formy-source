<template>
  <div class="space-y-5" data-testid="employees-summary">
    <!-- Actions: never printed. -->
    <div class="emp-summary-actions flex flex-wrap items-center gap-2">
      <UButton
        color="neutral"
        variant="ghost"
        :icon="isRtl ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'"
        :label="t('employees.summary.back_to_file')"
        :to="{ name: 'employees-id', params: { id: caseId } }"
      />
      <div class="ms-auto flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-printer"
          :label="t('employees.summary.print')"
          :disabled="!summary"
          @click="print"
        />
        <UButton
          icon="i-heroicons-arrow-down-tray"
          :label="t('employees.summary.download_pdf')"
          :disabled="!summary"
          data-testid="employees-summary-pdf"
          @click="downloadPdf"
        />
      </div>
    </div>

    <div v-if="query.isPending.value" class="mx-auto max-w-3xl space-y-4 rounded-2xl border border-ink-200 bg-white p-8" aria-busy="true">
      <span class="sr-only" role="status">{{ t('common.loading') }}</span>
      <span class="block h-7 w-48 animate-pulse rounded bg-ink-100" aria-hidden="true" />
      <span v-for="n in 6" :key="n" class="block h-4 animate-pulse rounded bg-ink-100" :style="{ width: `${50 + (n % 3) * 15}%` }" aria-hidden="true" />
    </div>

    <DashboardErrorState
      v-else-if="query.isError.value"
      :title="t('employees.summary.load_error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <article v-else-if="summary" class="emp-summary-sheet mx-auto max-w-3xl rounded-2xl border border-ink-200 bg-white px-5 py-7 shadow-sm sm:px-10 sm:py-10">
      <header class="flex items-start gap-4 border-b border-ink-200 pb-6">
        <div class="min-w-0 flex-1">
          <p v-if="summary.org?.name" class="text-sm font-medium text-ink-600">{{ summary.org.name }}</p>
          <h1 class="emp-summary-title mt-1 text-2xl font-semibold text-ink-900 sm:text-3xl">{{ t('employees.summary.title', { name: summary.employee?.full_name ?? '' }) }}</h1>
          <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-600">
            <EmployeesStatusBadge :status="summary.status" />
            <span v-if="summary.completed_at" class="tabular-nums">{{ t('employees.summary.completed_on', { date: formatDate(summary.completed_at, locale) }) }}</span>
            <span class="tabular-nums">{{ t('employees.summary.progress', progress) }}</span>
          </p>
        </div>
        <img v-if="summary.org?.logo_url" :src="summary.org.logo_url" :alt="summary.org?.name || ''" class="max-h-14 max-w-[8rem] shrink-0 object-contain">
      </header>

      <!-- The employee. -->
      <section class="emp-summary-section" :aria-labelledby="`${uid}-employee`">
        <h2 :id="`${uid}-employee`" class="emp-summary-h2">{{ t('employees.summary.employee') }}</h2>
        <dl class="emp-summary-dl">
          <div v-for="row in employeeRows" :key="row.key">
            <dt>{{ row.label }}</dt>
            <dd :class="row.ltr ? 'tabular-nums' : ''">
              <bdi v-if="row.ltr" dir="ltr">{{ row.value }}</bdi>
              <template v-else>{{ row.value }}</template>
            </dd>
          </div>
          <div v-for="field in extraFields" :key="`extra-${field.key}`">
            <dt>{{ field.label }}</dt>
            <dd>{{ field.value }}</dd>
          </div>
        </dl>
      </section>

      <!-- Pension and bank: what payroll needs. -->
      <section v-if="hasPension || hasBank" class="emp-summary-section grid gap-8 sm:grid-cols-2">
        <div v-if="hasPension">
          <h2 class="emp-summary-h2">{{ t('employees.summary.pension') }}</h2>
          <dl class="emp-summary-dl emp-summary-dl--single">
            <div>
              <dt>{{ t('employees.file.pension_mode') }}</dt>
              <dd>{{ summary.pension.mode ? t(`employees.file.pension_modes.${summary.pension.mode}`) : t('employees.summary.not_chosen') }}</dd>
            </div>
            <div v-if="summary.pension.fund_name">
              <dt>{{ t('employees.file.pension_fund') }}</dt>
              <dd>{{ summary.pension.fund_name }}</dd>
            </div>
            <div v-if="summary.pension.due_date">
              <dt>{{ t('employees.file.pension_due') }}</dt>
              <dd class="tabular-nums">{{ formatDate(summary.pension.due_date, locale) }}</dd>
            </div>
            <div v-if="summary.pension.state">
              <dt>{{ t('employees.summary.state') }}</dt>
              <dd>{{ t(`employees.item_state.${summary.pension.state}`) }}</dd>
            </div>
          </dl>
        </div>
        <div v-if="hasBank">
          <h2 class="emp-summary-h2">{{ t('employees.summary.bank') }}</h2>
          <dl class="emp-summary-dl emp-summary-dl--single">
            <div v-if="summary.bank.bank">
              <dt>{{ t('employees.file.extracted_field.bank') }}</dt>
              <dd class="tabular-nums"><bdi dir="ltr">{{ summary.bank.bank }}</bdi></dd>
            </div>
            <div v-if="summary.bank.branch">
              <dt>{{ t('employees.file.extracted_field.branch') }}</dt>
              <dd class="tabular-nums"><bdi dir="ltr">{{ summary.bank.branch }}</bdi></dd>
            </div>
            <div v-if="summary.bank.account">
              <dt>{{ t('employees.file.extracted_field.account') }}</dt>
              <dd class="tabular-nums"><bdi dir="ltr">{{ summary.bank.account }}</bdi></dd>
            </div>
          </dl>
        </div>
      </section>

      <!-- The contract. -->
      <section v-if="summary.contract" class="emp-summary-section">
        <h2 class="emp-summary-h2">{{ t('employees.summary.contract') }}</h2>
        <p class="text-sm text-ink-800">
          {{ t(`employees.item_state.${summary.contract.state ?? 'missing'}`) }}
          <template v-if="summary.contract.confirmed_at">
            <span class="text-ink-300" aria-hidden="true"> · </span>
            <span class="tabular-nums">{{ t('employees.summary.contract_confirmed', { date: formatDateTime(summary.contract.confirmed_at, locale) }) }}</span>
          </template>
          <template v-if="summary.contract.signature_mode && summary.contract.signature_mode !== 'none'">
            <span class="text-ink-300" aria-hidden="true"> · </span>
            {{ t(`employees.signature_mode.${summary.contract.signature_mode}`) }}
          </template>
        </p>
      </section>

      <!-- The checklist, station by station. -->
      <section class="emp-summary-section" :aria-labelledby="`${uid}-checklist`">
        <h2 :id="`${uid}-checklist`" class="emp-summary-h2">{{ t('employees.summary.checklist') }}</h2>
        <ul class="divide-y divide-ink-100">
          <li v-for="row in summary.checklist ?? []" :key="row.item_id" class="flex items-center gap-3 py-2.5">
            <EmployeesStation :index="row.index" :state="row.state" size="sm" />
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-ink-900">
                <span class="tabular-nums text-ink-500">{{ row.index }}</span>
                <span class="text-ink-300" aria-hidden="true"> · </span>
                {{ row.name }}
                <span v-if="!row.required" class="ms-1 text-xs font-normal text-ink-500">{{ t('employees.file.optional') }}</span>
              </p>
              <p class="text-xs text-ink-500 tabular-nums">
                {{ t(`employees.item_state.${row.state}`) }}
                <template v-if="row.submitted_at"> · {{ t('employees.summary.submitted', { date: formatDate(row.submitted_at, locale) }) }}</template>
                <template v-if="row.reviewed_at">
                  · {{ row.reviewer
                    ? t('employees.summary.reviewed_by', { date: formatDate(row.reviewed_at, locale), name: row.reviewer })
                    : t('employees.summary.reviewed', { date: formatDate(row.reviewed_at, locale) }) }}
                </template>
              </p>
            </div>
            <UButton
              v-if="row.has_file && can('files')"
              class="emp-summary-actions"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-heroicons-arrow-down-tray"
              :aria-label="t('employees.summary.download_item', { name: row.name })"
              @click="downloadItem(row)"
            />
          </li>
        </ul>
      </section>

      <footer class="mt-8 border-t border-ink-200 pt-4 text-xs text-ink-500 tabular-nums">
        {{ t('employees.summary.generated', { date: formatDateTime(summary.generated_at, locale) }) }}
      </footer>
    </article>
  </div>
</template>

<script setup>
/**
 * סיכום קליטה: one sheet with everything payroll and the file need — the
 * employee, pension and bank, the contract, and every station's state. It
 * prints as the sheet alone, and downloads as the server-made PDF.
 */
import { computed, useId } from 'vue'
import { useRoute } from 'vue-router'
import { employeesApi } from '~/api/employees'
import { formatDate, formatDateTime, formatMoney, formatPhone } from '~/lib/employees/format'
import { routeProgress } from '~/lib/employees/status'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesStatusBadge from '~/components/employees/console/EmployeesStatusBadge.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeeSummary } from '~/composables/employees/useEmployeesQueries'
import { useEmployeesFiles } from '~/composables/employees/useEmployeesFiles'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const route = useRoute()
const { isRtl } = useAppDirection()
const { workspaceId, can } = useEmployeesGate()
const files = useEmployeesFiles()
const uid = `emp-summary-${useId()}`

const caseId = computed(() => route.params.id)
const query = useEmployeeSummary(caseId)
const summary = computed(() => query.data.value ?? null)

useChildBreadcrumbs(() => [
  { label: summary.value?.employee?.full_name || t('employees.file.crumb'), to: { name: 'employees-id', params: { id: caseId.value } } },
  { label: t('employees.summary.title_short') },
])
useOpnSeoMeta({ title: () => `${t('employees.summary.title_short')} · ${t('employees.product_name')}` })
useHead({ bodyAttrs: { class: 'emp-print-summary' } })

const employeeRows = computed(() => {
  const employee = summary.value?.employee ?? {}
  return [
    { key: 'full_name', label: t('employees.new.full_name'), value: employee.full_name },
    { key: 'id_number', label: t('employees.new.id_number'), value: employee.id_number, ltr: true },
    { key: 'role', label: t('employees.new.role'), value: employee.role },
    { key: 'contract_type', label: t('employees.new.contract_legend'), value: employee.contract_type },
    { key: 'hourly_rate', label: t('employees.new.hourly_rate'), value: employee.hourly_rate != null ? formatMoney(employee.hourly_rate, locale.value) : null, ltr: true },
    { key: 'start_date', label: t('employees.new.start_date'), value: employee.start_date ? formatDate(employee.start_date, locale.value) : null, ltr: true },
    { key: 'site', label: t('employees.new.site'), value: employee.site },
    { key: 'phone', label: t('employees.new.phone'), value: employee.phone ? formatPhone(employee.phone) : null, ltr: true },
    { key: 'email', label: t('employees.new.email'), value: employee.email, ltr: true },
  ].filter((row) => row.value != null && String(row.value).trim() !== '')
})

const extraFields = computed(() => (summary.value?.extra_fields ?? []).filter((field) => String(field.value ?? '').trim() !== ''))
const hasPension = computed(() => !!summary.value?.pension && (summary.value.pension.mode || summary.value.pension.due_date))
const hasBank = computed(() => !!summary.value?.bank && Object.values(summary.value.bank).some(Boolean))
const progress = computed(() => routeProgress(summary.value?.checklist ?? []))

function print() {
  window.print()
}

function downloadPdf() {
  files.download(() => employeesApi.cases.summaryPdf(workspaceId.value, caseId.value))
}

function downloadItem(row) {
  files.download(() => employeesApi.items.download(workspaceId.value, caseId.value, row.item_id))
}
</script>

<style scoped>
.emp-summary-title {
  line-height: 1.2;
}

.emp-summary-section {
  margin-top: 1.75rem;
}

.emp-summary-h2 {
  margin-bottom: 0.75rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-ink-700);
}

.emp-summary-dl {
  display: grid;
  gap: 0.75rem 2rem;
  grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
}

.emp-summary-dl--single {
  grid-template-columns: 1fr;
}

.emp-summary-dl dt {
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.emp-summary-dl dd {
  margin-top: 0.125rem;
  font-size: var(--text-base);
  color: var(--color-ink-900);
  overflow-wrap: anywhere;
}
</style>

<style>
/* Printing the summary prints the sheet alone, without the dashboard. */
@media print {
  body.emp-print-summary * {
    visibility: hidden;
  }

  body.emp-print-summary .emp-summary-sheet,
  body.emp-print-summary .emp-summary-sheet * {
    visibility: visible;
  }

  body.emp-print-summary .emp-summary-sheet .emp-summary-actions {
    display: none;
  }

  body.emp-print-summary .emp-summary-sheet {
    position: absolute;
    inset-inline: 0;
    top: 0;
    max-width: none;
    margin: 0;
    border: 0;
    box-shadow: none;
    padding: 0;
  }

  body.emp-print-summary .emp-summary-sheet section,
  body.emp-print-summary .emp-summary-sheet li {
    break-inside: avoid;
  }
}
</style>
