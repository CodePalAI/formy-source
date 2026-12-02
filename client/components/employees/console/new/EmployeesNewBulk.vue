<template>
  <div class="space-y-5" data-testid="employees-new-bulk">
    <!-- 1. Bring the list -->
    <section v-if="phase === 'input'" class="grid gap-4 lg:grid-cols-2">
      <div class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5">
        <h2 class="text-base font-semibold text-ink-900">{{ t('employees.new.bulk_paste_title') }}</h2>
        <p :id="pasteHintId" class="mt-0.5 text-sm text-ink-500">{{ t('employees.new.bulk_paste_hint') }}</p>
        <UTextarea
          v-model="pasted"
          class="mt-3 w-full"
          :rows="8"
          :dir="fieldDir(pasted)"
          :placeholder="t('employees.new.bulk_paste_placeholder')"
          :aria-label="t('employees.new.bulk_paste_title')"
          :aria-describedby="pasteHintId"
          :ui="{ base: 'font-mono text-xs leading-5' }"
          data-testid="employees-bulk-paste"
        />
        <div class="mt-3 flex justify-end">
          <UButton :label="t('employees.new.bulk_continue')" :loading="parsing === 'paste'" :disabled="!pasted.trim() || !!parsing" @click="parsePaste" />
        </div>
      </div>
      <div class="flex flex-col rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5">
        <h2 class="text-base font-semibold text-ink-900">{{ t('employees.new.bulk_file_title') }}</h2>
        <p class="mt-0.5 text-sm text-ink-500">{{ t('employees.new.bulk_file_hint') }}</p>
        <EmployeesDropZone
          class="mt-3 flex-1"
          :label="t('employees.new.bulk_drop_label')"
          :hint="t('employees.new.bulk_drop_hint')"
          accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          icon="i-heroicons-table-cells"
          :busy="parsing === 'file'"
          testid="employees-bulk-drop"
          @files="(files) => parseFile(files[0])"
        />
      </div>
      <p v-if="parseError" class="text-sm text-[var(--color-state-danger)] lg:col-span-2" role="alert">{{ parseError }}</p>
    </section>

    <!-- 2. Map, match, check -->
    <template v-else-if="phase === 'map'">
      <section class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5" aria-labelledby="emp-bulk-map">
        <div class="flex flex-wrap items-start gap-3">
          <div class="min-w-0 flex-1">
            <h2 id="emp-bulk-map" class="text-base font-semibold text-ink-900">{{ t('employees.new.bulk_map_title') }}</h2>
            <p class="mt-0.5 text-sm text-ink-500">{{ t('employees.new.bulk_map_hint', { count: sheet.rows.length }, sheet.rows.length) }}</p>
          </div>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-arrow-path" :label="t('employees.new.bulk_start_over')" @click="startOver" />
        </div>
        <div class="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
          <UFormField v-for="field in FIELDS" :key="field" :label="t(`employees.new.bulk_field.${field}`)" :required="REQUIRED.includes(field)">
            <USelect
              :model-value="mappingValue(field)"
              :items="columnItems"
              class="w-full"
              :data-testid="`employees-bulk-map-${field}`"
              @update:model-value="(value) => setMapping(field, value)"
            />
            <template #help>
              <span v-if="mapping[field] != null && sample(field)" class="block truncate text-xs text-ink-500">
                {{ t('employees.new.bulk_sample', { value: sample(field) }) }}
              </span>
            </template>
          </UFormField>
        </div>
      </section>

      <section class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5" aria-labelledby="emp-bulk-contracts">
        <h2 id="emp-bulk-contracts" class="text-base font-semibold text-ink-900">{{ t('employees.new.bulk_contracts_title') }}</h2>
        <p class="mt-0.5 text-sm text-ink-500">
          {{ mapping.contract_type != null ? t('employees.new.bulk_contracts_hint') : t('employees.new.bulk_contracts_single_hint') }}
        </p>
        <div v-if="mapping.contract_type == null" class="mt-3 max-w-sm">
          <USelectMenu
            v-model="defaultContract"
            :items="contractItems"
            value-key="value"
            class="w-full"
            :placeholder="t('employees.new.bulk_contract_pick')"
            :aria-label="t('employees.new.bulk_contracts_title')"
            :search-input="false"
          />
        </div>
        <dl v-else class="mt-3 divide-y divide-ink-100 rounded-xl border border-ink-200/80">
          <div v-for="value in distinctContracts" :key="value" class="grid items-center gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_16rem]">
            <dt class="min-w-0 truncate text-sm text-ink-800">
              <bdi>{{ value || t('employees.new.bulk_empty_value') }}</bdi>
              <span class="ms-1 text-xs tabular-nums text-ink-500">({{ formatNumber(contractValueCount(value), locale) }})</span>
            </dt>
            <dd>
              <USelectMenu
                :model-value="contractMatches[value] ?? NONE"
                :items="contractItemsWithNone"
                value-key="value"
                class="w-full"
                :aria-label="t('employees.new.bulk_contract_for', { value: value || t('employees.new.bulk_empty_value') })"
                :search-input="false"
                @update:model-value="(id) => (contractMatches[value] = id === NONE ? null : id)"
              />
            </dd>
          </div>
        </dl>
      </section>

      <section class="rounded-2xl border border-ink-200/70 bg-white" aria-labelledby="emp-bulk-preview">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-4 sm:px-5">
          <h2 id="emp-bulk-preview" class="text-base font-semibold text-ink-900">{{ t('employees.new.bulk_preview_title') }}</h2>
          <span class="text-sm tabular-nums text-ink-500" aria-live="polite">
            {{ t('employees.new.bulk_ready', { count: validRows.length }, validRows.length) }}<template v-if="invalidCount"> · <span class="text-[var(--color-state-danger)]">{{ t('employees.new.bulk_invalid', { count: invalidCount }, invalidCount) }}</span></template>
          </span>
        </div>
        <div class="mt-3 max-h-[28rem] overflow-auto border-t border-ink-100">
          <table class="w-full min-w-[40rem] text-sm">
            <thead class="sticky top-0 z-10 bg-white/95 text-xs text-ink-500 backdrop-blur">
              <tr class="text-start">
                <th scope="col" class="w-10 px-3 py-2 text-start font-medium">#</th>
                <th scope="col" class="px-3 py-2 text-start font-medium">{{ t('employees.new.bulk_field.full_name') }}</th>
                <th scope="col" class="px-3 py-2 text-start font-medium">{{ t('employees.new.bulk_field.id_number') }}</th>
                <th scope="col" class="px-3 py-2 text-start font-medium">{{ t('employees.new.bulk_field.phone') }}</th>
                <th scope="col" class="px-3 py-2 text-start font-medium">{{ t('employees.new.bulk_field.contract_type') }}</th>
                <th scope="col" class="px-3 py-2 text-start font-medium">{{ t('employees.new.bulk_field.start_date') }}</th>
                <th scope="col" class="px-3 py-2 text-start font-medium">{{ t('employees.new.bulk_row_status') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100">
              <tr v-for="row in preview" :key="row.index" :class="row.errors.length ? 'bg-[var(--color-state-danger-surface)]/40' : ''">
                <td class="px-3 py-2 tabular-nums text-ink-500">{{ row.index + 1 }}</td>
                <td class="max-w-[12rem] truncate px-3 py-2 text-ink-900">{{ row.data.full_name }}</td>
                <td class="px-3 py-2"><bdi dir="ltr" class="tabular-nums">{{ row.data.id_number }}</bdi></td>
                <td class="px-3 py-2"><bdi dir="ltr" class="tabular-nums">{{ row.data.phone }}</bdi></td>
                <td class="max-w-[10rem] truncate px-3 py-2 text-ink-700">{{ contractName(row.data.contract_type_id) }}</td>
                <td class="px-3 py-2 tabular-nums text-ink-700">{{ row.data.start_date ? formatDate(row.data.start_date, locale) : '' }}</td>
                <td class="px-3 py-2">
                  <span v-if="!row.errors.length" class="inline-flex items-center gap-1 text-xs text-[var(--color-state-done)]">
                    <UIcon name="i-heroicons-check" class="h-3.5 w-3.5" aria-hidden="true" />{{ t('employees.new.bulk_row_ok') }}
                  </span>
                  <span v-else class="block text-xs text-[var(--color-state-danger)]">{{ row.errors.join(' · ') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5" aria-labelledby="emp-bulk-send">
        <div class="flex flex-wrap items-center gap-3">
          <h2 id="emp-bulk-send" class="min-w-0 flex-1 text-base font-semibold text-ink-900">{{ t('employees.new.bulk_send_title') }}</h2>
          <USwitch v-if="can('send')" v-model="sendNow" :label="t('employees.new.bulk_send_now')" />
        </div>
        <EmployeesChannelPicker
          v-if="can('send') && sendNow"
          v-model="channel"
          class="mt-3"
          compact
          :channels="['sms', 'whatsapp', 'email', 'copy']"
          :messaging="settings?.messaging ?? {}"
          :legend="t('employees.new.bulk_send_title')"
        />
        <p v-else class="mt-1 text-sm text-ink-500">{{ t('employees.new.bulk_send_later') }}</p>
        <p v-if="createError" class="mt-3 text-sm text-[var(--color-state-danger)]" role="alert">{{ createError }}</p>
        <div class="mt-4 flex flex-wrap gap-2">
          <UButton
            size="lg"
            :label="t('employees.new.bulk_create', { count: validRows.length }, validRows.length)"
            :disabled="!validRows.length || creating"
            :loading="creating"
            data-testid="employees-bulk-create"
            @click="create"
          />
        </div>
      </section>
    </template>

    <!-- 3. What happened -->
    <section
      v-else
      ref="resultPanel"
      tabindex="-1"
      class="mx-auto max-w-2xl rounded-2xl border border-ink-200/70 bg-white p-5 focus:outline-none sm:p-6"
      aria-labelledby="emp-bulk-result"
      data-testid="employees-bulk-result"
    >
      <h2 id="emp-bulk-result" class="text-lg font-semibold text-ink-900">
        {{ t('employees.new.bulk_result_created', { count: result.created.length }, result.created.length) }}
      </h2>
      <ul class="mt-3 space-y-1.5 text-sm text-ink-700">
        <li v-if="result.sent" class="flex items-center gap-2">
          <UIcon name="i-heroicons-paper-airplane" class="h-4 w-4 text-ink-400" aria-hidden="true" />
          {{ t('employees.new.bulk_result_sent', { count: result.sent }, result.sent) }}
        </li>
        <li v-if="result.failed_sends" class="flex items-center gap-2 text-[var(--color-state-danger)]">
          <UIcon name="i-heroicons-exclamation-circle" class="h-4 w-4" aria-hidden="true" />
          {{ t('employees.new.bulk_result_failed_sends', { count: result.failed_sends }, result.failed_sends) }}
        </li>
        <li v-if="skippedRows.length" class="flex items-center gap-2">
          <UIcon name="i-heroicons-minus-circle" class="h-4 w-4 text-ink-400" aria-hidden="true" />
          {{ t('employees.new.bulk_result_skipped', { count: skippedRows.length }, skippedRows.length) }}
        </li>
      </ul>
      <div v-if="skippedRows.length" class="mt-3 max-h-64 overflow-auto rounded-xl border border-ink-200/80">
        <table class="w-full text-sm">
          <tbody class="divide-y divide-ink-100">
            <tr v-for="row in skippedRows" :key="row.index">
              <td class="w-10 px-3 py-2 align-top tabular-nums text-ink-500">{{ row.index + 1 }}</td>
              <td class="px-3 py-2 align-top text-ink-900">{{ row.name }}</td>
              <td class="px-3 py-2 align-top text-xs text-[var(--color-state-danger)]">{{ row.errors.join(' · ') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="mt-5 flex flex-wrap gap-2">
        <UButton :to="{ name: 'employees' }" :label="t('employees.new.bulk_to_overview')" icon="i-heroicons-squares-2x2" />
        <UButton color="neutral" variant="outline" :label="t('employees.new.bulk_again')" @click="startOver" />
      </div>
    </section>
  </div>
</template>

<script setup>
/**
 * Many hires from a sheet: paste the rows straight from Excel or drop the
 * file, confirm which column is which (the server proposes it from the
 * header), match each contract value to a contract type, look at every row
 * with its problems marked, then create. A row the server refuses comes back
 * named with the reason; the good rows are created regardless.
 */
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { isValidIsraeliId, normalizeIsraeliId } from '~/lib/employees/israeli-id'
import { formatDate, formatNumber, isIsraeliMobile, parseIsraeliDay, parseMoney } from '~/lib/employees/format'
import EmployeesDropZone from '~/components/employees/console/EmployeesDropZone.vue'
import EmployeesChannelPicker from '~/components/employees/console/EmployeesChannelPicker.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useContractTypes, useEmployeesCache, useEmployeesSettings } from '~/composables/employees/useEmployeesQueries'
import { pasteToCsvFile } from '~/composables/employees/bulkPaste'
import { fieldErrors } from '~/composables/employees/serverErrors'

const FIELDS = ['full_name', 'id_number', 'phone', 'email', 'contract_type', 'start_date', 'site', 'hourly_rate', 'role']
const REQUIRED = ['full_name', 'id_number']
const NONE = '__none__'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const { t, locale } = useI18n()
const { workspaceId, can } = useEmployeesGate()
const cache = useEmployeesCache()
const { data: contractTypes } = useContractTypes()
const { data: settings } = useEmployeesSettings()

const pasteHintId = `emp-bulk-paste-${useId()}`
const phase = ref('input')
const pasted = ref('')
const parsing = ref(null)
const parseError = ref('')
const batchName = ref('')
const sheet = ref({ columns: [], rows: [] })
const mapping = reactive({})
const contractMatches = reactive({})
const defaultContract = ref(null)
const sendNow = ref(true)
const channel = ref('sms')
// Text messages may not be switched on in this workspace; never preselect what cannot go out.
watch(() => settings.value?.messaging?.sms, (sms) => {
  if (sms === false && channel.value === 'sms') channel.value = 'whatsapp'
}, { immediate: true })
const creating = ref(false)
const createError = ref('')
const result = ref(null)
const resultPanel = ref(null)

const contracts = computed(() => (contractTypes.value ?? []).filter((type) => !type.archived_at))
const contractItems = computed(() => contracts.value.map((type) => ({ label: type.name, value: type.id })))
const contractItemsWithNone = computed(() => [{ label: t('employees.new.bulk_contract_none'), value: NONE }, ...contractItems.value])

const columnItems = computed(() => [
  { label: t('employees.new.bulk_not_in_file'), value: NONE },
  ...sheet.value.columns.map((name, index) => ({ label: name || t('employees.new.bulk_column', { n: index + 1 }), value: String(index) })),
])

function mappingValue(field) {
  return mapping[field] == null ? NONE : String(mapping[field])
}

function setMapping(field, value) {
  mapping[field] = value === NONE ? null : Number(value)
  if (field === 'contract_type') seedContractMatches()
}

function cell(row, field) {
  const index = mapping[field]
  if (index == null) return ''
  return String(row[index] ?? '').trim()
}

function sample(field) {
  const row = sheet.value.rows.find((cells) => cell(cells, field))
  return row ? cell(row, field) : ''
}

const distinctContracts = computed(() => {
  if (mapping.contract_type == null) return []
  return [...new Set(sheet.value.rows.map((row) => cell(row, 'contract_type')))]
})

function contractValueCount(value) {
  return sheet.value.rows.filter((row) => cell(row, 'contract_type') === value).length
}

function seedContractMatches(proposed = {}) {
  distinctContracts.value.forEach((value) => {
    if (contractMatches[value] !== undefined) return
    const known = proposed[value]
    const byName = contracts.value.find((type) => type.name.trim() === value)
    contractMatches[value] = known ?? byName?.id ?? null
  })
}

function contractName(id) {
  return contracts.value.find((type) => String(type.id) === String(id))?.name ?? ''
}

const rows = computed(() => sheet.value.rows.map((cells, index) => {
  const contractValue = cell(cells, 'contract_type')
  const contractId = mapping.contract_type == null ? defaultContract.value : contractMatches[contractValue] ?? null
  const rawDate = cell(cells, 'start_date')
  const data = {
    full_name: cell(cells, 'full_name'),
    id_number: normalizeIsraeliId(cell(cells, 'id_number')),
    phone: cell(cells, 'phone'),
    email: cell(cells, 'email'),
    contract_type_id: contractId,
    start_date: rawDate ? parseIsraeliDay(rawDate) : null,
    site: cell(cells, 'site'),
    hourly_rate: cell(cells, 'hourly_rate') ? parseMoney(cell(cells, 'hourly_rate')) : null,
    role: cell(cells, 'role'),
  }
  const errors = []
  if (!data.full_name) errors.push(t('employees.new.bulk_errors.name'))
  if (!isValidIsraeliId(data.id_number)) errors.push(t('employees.new.bulk_errors.id'))
  if (!data.contract_type_id) errors.push(t('employees.new.bulk_errors.contract'))
  if (data.phone && !isIsraeliMobile(data.phone)) errors.push(t('employees.new.bulk_errors.phone'))
  if (data.email && !EMAIL.test(data.email)) errors.push(t('employees.new.bulk_errors.email'))
  if (rawDate && !data.start_date) errors.push(t('employees.new.bulk_errors.date'))
  if (cell(cells, 'hourly_rate') && data.hourly_rate == null) errors.push(t('employees.new.bulk_errors.rate'))
  return { index, data, errors }
}))

const validRows = computed(() => rows.value.filter((row) => !row.errors.length))
const invalidCount = computed(() => rows.value.length - validRows.value.length)
// Problems first, so nothing that will be skipped hides below the fold.
const preview = computed(() => [...rows.value].sort((a, b) => Number(!a.errors.length) - Number(!b.errors.length) || a.index - b.index))

function accept(response, name) {
  sheet.value = { columns: response?.columns ?? [], rows: response?.rows ?? [] }
  if (!sheet.value.rows.length) {
    parseError.value = t('employees.new.bulk_empty')
    return
  }
  Object.keys(mapping).forEach((key) => delete mapping[key])
  Object.keys(contractMatches).forEach((key) => delete contractMatches[key])
  FIELDS.forEach((field) => {
    const index = response?.mapping?.[field]
    mapping[field] = index == null ? null : Number(index)
  })
  seedContractMatches(response?.contract_type_matches ?? {})
  if (contracts.value.length === 1) defaultContract.value = contracts.value[0].id
  batchName.value = name
  phase.value = 'map'
}

function parse(file, source) {
  parseError.value = ''
  parsing.value = source
  employeesApi.cases.bulkParse(workspaceId.value, file)
    .then((response) => accept(response, source === 'file' ? file.name : ''))
    .catch((error) => {
      parseError.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.new.bulk_parse_error')
    })
    .finally(() => {
      parsing.value = null
    })
}

function parsePaste() {
  const file = pasteToCsvFile(pasted.value)
  if (!file) {
    parseError.value = t('employees.new.bulk_empty')
    return
  }
  parse(file, 'paste')
}

function parseFile(file) {
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    parseError.value = t('employees.new.bulk_too_large')
    return
  }
  parse(file, 'file')
}

function create() {
  const sending = validRows.value
  if (!sending.length) return
  createError.value = ''
  creating.value = true
  const body = {
    rows: sending.map(({ data }) => Object.fromEntries(Object.entries(data).filter(([, value]) => value !== '' && value !== null))),
    send: can('send') && sendNow.value ? channel.value : null,
    batch: batchName.value || undefined,
  }
  employeesApi.cases.bulkCreate(workspaceId.value, body)
    .then((response) => {
      const skipped = (response?.skipped ?? []).map((entry) => {
        const original = sending[entry.row]
        return {
          index: original?.index ?? entry.row,
          name: original?.data.full_name ?? '',
          errors: Object.values(entry.errors ?? {}).flat().map(String),
        }
      })
      const clientSkipped = rows.value.filter((row) => row.errors.length)
        .map((row) => ({ index: row.index, name: row.data.full_name, errors: row.errors }))
      result.value = {
        created: response?.created ?? [],
        sent: Number(response?.sent ?? 0),
        failed_sends: Number(response?.failed_sends ?? 0),
        skipped: [...clientSkipped, ...skipped].sort((a, b) => a.index - b.index),
      }
      phase.value = 'result'
      cache.casesChanged()
      nextTick(() => resultPanel.value?.focus())
    })
    .catch((error) => {
      const bag = fieldErrors(error, { locale: locale.value })
      createError.value = Object.values(bag)[0] ?? readableServerMessage(error, { locale: locale.value }) ?? t('employees.new.bulk_create_error')
    })
    .finally(() => {
      creating.value = false
    })
}

const skippedRows = computed(() => result.value?.skipped ?? [])

function startOver() {
  phase.value = 'input'
  result.value = null
  sheet.value = { columns: [], rows: [] }
  parseError.value = ''
  createError.value = ''
}
</script>
