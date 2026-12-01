<template>
  <div class="space-y-3">
    <EmployeesDropZone
      :label="t('employees.settings.contracts_drop_label')"
      :hint="t('employees.settings.contracts_drop_hint')"
      accept=".pdf,.doc,.docx,application/pdf"
      multiple
      :busy="working"
      :compact="compact"
      icon="i-heroicons-document-duplicate"
      testid="employees-contract-drop"
      @files="start"
    />

    <ul v-if="entries.length" class="divide-y divide-ink-100 rounded-xl border border-ink-200/80 bg-white" aria-live="polite">
      <li v-for="entry in entries" :key="entry.key" class="flex items-center gap-3 px-3 py-2 text-sm">
        <UIcon :name="entryIcon(entry)" class="h-4 w-4 shrink-0" :class="entryTone(entry)" aria-hidden="true" />
        <bdi class="min-w-0 flex-1 truncate text-ink-800">{{ entry.name }}</bdi>
        <span class="shrink-0 text-xs text-ink-500">{{ t(`employees.settings.contract_file_state.${entry.state}`) }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
/**
 * Many contract files at once. Each PDF is read in the browser first (page
 * images, its text and proposed spots for the hire's details), so the server
 * gets everything it needs to propose a contract type per file without a PDF
 * renderer of its own. Word files go as they are; the server reads their text.
 */
import { computed, ref } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import EmployeesDropZone from '~/components/employees/console/EmployeesDropZone.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import {
  CONTRACT_MAX_BYTES as MAX_BYTES,
  CONTRACT_MAX_FILES as MAX_FILES,
  appendContractParts,
  prepareContractFile,
} from '~/composables/employees/contractPrep'

defineProps({
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['uploaded'])

const { t, locale } = useI18n()
const alert = useAlert()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()

const entries = ref([])
const working = computed(() => entries.value.some((entry) => ['preparing', 'uploading'].includes(entry.state)))

function entryIcon(entry) {
  return {
    preparing: 'i-heroicons-arrow-path',
    uploading: 'i-heroicons-arrow-up-tray',
    done: 'i-heroicons-check-circle',
    failed: 'i-heroicons-exclamation-circle',
    skipped: 'i-heroicons-minus-circle',
  }[entry.state] ?? 'i-heroicons-document'
}

function entryTone(entry) {
  if (entry.state === 'done') return 'text-[var(--color-state-done)]'
  if (entry.state === 'failed') return 'text-[var(--color-state-danger)]'
  if (entry.state === 'preparing' || entry.state === 'uploading') return 'text-brand-500 motion-safe:animate-pulse'
  return 'text-ink-400'
}

function start(files) {
  if (files.length > MAX_FILES) alert.warning(t('employees.settings.contracts_too_many', { count: MAX_FILES }))
  const accepted = files.slice(0, MAX_FILES)
  entries.value = accepted.map((file, index) => ({
    key: `${Date.now()}-${index}`,
    name: file.name,
    file,
    state: file.size > MAX_BYTES ? 'skipped' : 'preparing',
  }))
  const usable = entries.value.filter((entry) => entry.state === 'preparing')
  if (!usable.length) return

  // One file at a time in the browser: pdf.js renders are memory-hungry.
  const prepared = []
  let chain = Promise.resolve()
  usable.forEach((entry) => {
    chain = chain.then(() => prepareContractFile(entry.file).then((prep) => {
      prepared.push({ entry, prep })
      entry.state = 'uploading'
    }))
  })

  chain
    .then(() => {
      const body = new FormData()
      prepared.forEach(({ prep }, i) => appendContractParts(body, prep, i))
      return employeesApi.contractTypes.bulk(workspaceId.value, body)
    })
    .then((response) => {
      usable.forEach((entry) => {
        entry.state = 'done'
      })
      cache.contractTypesChanged()
      emit('uploaded', response?.data ?? [])
    })
    .catch((error) => {
      usable.forEach((entry) => {
        if (entry.state !== 'done') entry.state = 'failed'
      })
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.contracts_upload_error'))
    })
}
</script>
