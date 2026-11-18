<template>
  <component
    :is="isMobile ? UDrawer : UModal"
    :open="open"
    :title="$t('batch_fill.import.title')"
    :description="$t('batch_fill.import.description')"
    :content="{ 'data-testid': 'batch-fill-import' }"
    :ui="isMobile
      ? { title: 'text-lg font-semibold text-ink-900', body: 'px-4 pb-2', footer: 'px-4 pb-4 pt-2' }
      : { content: 'sm:max-w-3xl', body: 'p-5 sm:p-6', footer: 'justify-end gap-2' }"
    @update:open="close"
  >
    <template #body>
      <!-- Where the rows come from. -->
      <div v-if="step === 'source'">
        <div
          role="tablist"
          class="mb-4 flex gap-1 rounded-xl bg-surface-sunken p-1"
          :aria-label="$t('batch_fill.import.sources')"
        >
          <button
            v-for="tab in tabs"
            :id="`${uid}-tab-${tab.key}`"
            :key="tab.key"
            type="button"
            role="tab"
            class="batch-fill-press flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium"
            :class="source === tab.key ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
            :aria-selected="source === tab.key"
            :aria-controls="`${uid}-panel-${tab.key}`"
            :tabindex="source === tab.key ? 0 : -1"
            @click="source = tab.key"
            @keydown="onTabKeydown"
          >
            <UIcon
              :name="tab.icon"
              class="size-4"
              aria-hidden="true"
            />
            {{ tab.label }}
          </button>
        </div>

        <div
          v-if="source === 'paste'"
          :id="`${uid}-panel-paste`"
          role="tabpanel"
          :aria-labelledby="`${uid}-tab-paste`"
        >
          <label
            :for="`${uid}-paste`"
            class="mb-1.5 block text-sm font-medium text-ink-800"
          >{{ $t('batch_fill.import.paste_label') }}</label>
          <textarea
            :id="`${uid}-paste`"
            v-model="pasted"
            rows="8"
            :dir="fieldDir(pasted)"
            class="batch-fill-paste w-full rounded-xl border border-ink-200 bg-white p-3 text-sm text-ink-900 placeholder:text-ink-400"
            :placeholder="$t('batch_fill.import.paste_placeholder')"
            data-testid="batch-fill-paste"
            @paste="onPasteEvent"
          />
          <p class="mt-1.5 text-xs text-ink-500">
            {{ $t('batch_fill.import.paste_hint') }}
          </p>
        </div>

        <div
          v-else-if="source === 'csv'"
          :id="`${uid}-panel-csv`"
          role="tabpanel"
          :aria-labelledby="`${uid}-tab-csv`"
          class="flex flex-col gap-3"
        >
          <label
            class="batch-fill-press flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink-300 bg-surface-muted px-4 py-6 text-center"
            :class="{ 'border-brand-400 bg-brand-50': dragging }"
            @dragover.prevent="dragging = true"
            @dragleave.prevent="dragging = false"
            @drop.prevent="onDrop"
          >
            <UIcon
              name="i-heroicons-arrow-up-tray"
              class="size-6 text-ink-500"
              aria-hidden="true"
            />
            <span class="text-sm font-medium text-ink-800">{{ $t('batch_fill.import.csv_choose') }}</span>
            <span class="text-xs text-ink-500">{{ $t('batch_fill.import.csv_hint') }}</span>
            <input
              type="file"
              class="sr-only"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              @change="onFile"
            >
          </label>
          <p
            v-if="fileError"
            class="text-sm text-red-700"
            role="alert"
          >
            {{ fileError }}
          </p>
          <UButton
            color="neutral"
            variant="ghost"
            class="batch-fill-press self-start"
            icon="i-heroicons-arrow-down-tray"
            :label="$t('batch_fill.import.template')"
            @click="downloadTemplate"
          />
        </div>

        <div
          v-else
          :id="`${uid}-panel-contacts`"
          role="tabpanel"
          :aria-labelledby="`${uid}-tab-contacts`"
          class="flex flex-col gap-3"
        >
          <BulkSendContactPicker
            v-model="pickedContacts"
            :contacts="contacts"
            :loading="contactsLoading"
            :total="contactsTotal"
            :page="contactsPage"
            :last-page="contactsLastPage"
            :per-page="contactsPerPage"
            :search="contactsSearch"
            @update:page="contactsPage = $event"
            @update:search="contactsSearch = $event"
            @switch-tab="source = 'paste'"
          />
        </div>
      </div>

      <!-- What will be added, read the way the form reads it, before anything is. -->
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <label
          v-if="source !== 'contacts'"
          class="flex min-h-11 items-center gap-2 text-sm text-ink-800"
        >
          <UCheckbox v-model="hasHeader" />
          {{ $t('batch_fill.import.has_header') }}
        </label>

        <div class="overflow-auto rounded-xl border border-ink-100">
          <table class="min-w-full border-collapse text-sm">
            <thead class="sticky top-0 bg-surface-muted">
              <tr>
                <th
                  v-for="(target, index) in mapping"
                  :key="index"
                  scope="col"
                  class="min-w-40 border-b border-ink-100 p-2 text-start align-top"
                >
                  <span
                    v-if="hasHeader && source !== 'contacts'"
                    class="mb-1 block truncate text-xs font-normal text-ink-500"
                    :title="table.rows[0]?.[index]"
                  >{{ table.rows[0]?.[index] }}</span>
                  <select
                    class="batch-fill-map min-h-9 w-full rounded-md border border-ink-200 bg-white px-2 text-xs font-medium text-ink-900"
                    :value="target ?? ''"
                    :aria-label="$t('batch_fill.import.map_column', { index: index + 1 })"
                    @change="setTarget(index, $event.target.value || null)"
                  >
                    <option value="">
                      {{ $t('batch_fill.import.skip_column') }}
                    </option>
                    <option
                      v-for="field in fields"
                      :key="field.id"
                      :value="field.id"
                    >
                      {{ field.name }}
                    </option>
                  </select>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(cells, rowIndex) in previewRows"
                :key="rowIndex"
                :class="{ 'bg-amber-50': raggedSet.has(rowIndex + dataOffset) }"
              >
                <td
                  v-for="(cell, colIndex) in mapping"
                  :key="colIndex"
                  class="max-w-56 truncate border-b border-ink-100/70 px-2 py-1.5"
                  :class="{ 'text-ink-500': !mapping[colIndex] }"
                >
                  <span class="inline-flex max-w-full items-center gap-1">
                    <span
                      class="truncate"
                      dir="auto"
                    >{{ cells[colIndex] ?? '' }}</span>
                    <UIcon
                      v-if="problemAt(rowIndex, colIndex)"
                      name="i-heroicons-exclamation-triangle"
                      class="size-4 shrink-0 text-amber-700"
                      :aria-label="$t(`batch_fill.problems.${problemAt(rowIndex, colIndex)}`)"
                      :title="$t(`batch_fill.problems.${problemAt(rowIndex, colIndex)}`)"
                    />
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-if="dataRows.length > previewRows.length"
          class="text-xs text-ink-500"
        >
          {{ $t('batch_fill.import.more_rows', { count: dataRows.length - previewRows.length }, dataRows.length - previewRows.length) }}
        </p>

        <ul class="flex flex-col gap-1.5 text-sm">
          <li class="flex items-center gap-2 text-ink-800">
            <UIcon
              name="i-heroicons-queue-list"
              class="size-4 text-ink-500"
              aria-hidden="true"
            />
            {{ $t('batch_fill.import.rows_found', { count: dataRows.length }, dataRows.length) }}
          </li>
          <li
            v-if="problemRows > 0"
            class="flex items-center gap-2 text-amber-800"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="size-4"
              aria-hidden="true"
            />
            {{ $t('batch_fill.import.problem_rows', { count: problemRows }, problemRows) }}
          </li>
          <li
            v-if="raggedCount > 0"
            class="flex items-center gap-2 text-amber-800"
          >
            <UIcon
              name="i-heroicons-scissors"
              class="size-4"
              aria-hidden="true"
            />
            {{ $t('batch_fill.import.ragged_rows', { count: raggedCount }, raggedCount) }}
          </li>
          <li
            v-if="cardRows > 0"
            class="flex items-center gap-2 text-red-700"
          >
            <UIcon
              name="i-heroicons-credit-card"
              class="size-4"
              aria-hidden="true"
            />
            {{ $t('batch_fill.import.card_rows', { count: cardRows }, cardRows) }}
          </li>
          <li
            v-if="sensitive.length"
            class="flex items-center gap-2 text-amber-800"
          >
            <UIcon
              name="i-heroicons-identification"
              class="size-4"
              aria-hidden="true"
            />
            {{ $t('batch_fill.import.sensitive') }}
          </li>
          <li
            v-if="overLimit > 0"
            class="flex items-center gap-2 text-red-700"
          >
            <UIcon
              name="i-heroicons-no-symbol"
              class="size-4"
              aria-hidden="true"
            />
            {{ $t('batch_fill.import.over_limit', { count: overLimit, max: maxRows }, overLimit) }}
          </li>
        </ul>

        <p
          v-if="normalizeError"
          class="text-sm text-red-700"
          role="alert"
        >
          {{ normalizeError }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center gap-2">
        <UButton
          v-if="step === 'preview'"
          color="neutral"
          variant="ghost"
          size="lg"
          class="batch-fill-press"
          :icon="isRtl ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'"
          :label="$t('batch_fill.import.back')"
          @click="step = 'source'"
        />
        <div class="ms-auto flex flex-wrap gap-2">
          <template v-if="step === 'source'">
            <UButton
              color="primary"
              size="lg"
              class="batch-fill-press"
              :disabled="!canPreview"
              :label="$t('batch_fill.import.next')"
              data-testid="batch-fill-import-next"
              @click="toPreview"
            />
          </template>
          <template v-else>
            <UButton
              v-if="existingRows > 0"
              color="neutral"
              variant="outline"
              size="lg"
              class="batch-fill-press"
              :disabled="!canImport"
              :loading="busy === 'replace'"
              :label="$t('batch_fill.import.replace', { count: importable.length }, importable.length)"
              @click="finish(true)"
            />
            <UButton
              color="primary"
              size="lg"
              class="batch-fill-press"
              :disabled="!canImport"
              :loading="busy === 'add'"
              :label="$t('batch_fill.import.add', { count: importable.length }, importable.length)"
              data-testid="batch-fill-import-add"
              @click="finish(false)"
            />
          </template>
        </div>
      </div>
    </template>
  </component>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { UDrawer, UModal } from '#components'
import BulkSendContactPicker from '~/components/bulk-send/BulkSendContactPicker.vue'
import { useContacts } from '~/composables/query/useContacts'
import { guessMapping, listToCsv, looksLikeHeader, parseTable, raggedRows } from '~/lib/batch-fill/parse.js'
import { fieldDir } from '~/lib/bidi.js'

/**
 * Bringing rows into the list: pasted from Excel or Google Sheets (the main
 * path), a CSV file, or people from the address book. Every column is matched
 * to one of the form's fields by its heading, or by the list's order, and the
 * owner sees the rows read the way the form will read them, with every
 * problem named, before anything is added.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  fields: { type: Array, required: true },
  columns: { type: Array, default: () => [] },
  existingRows: { type: Number, default: 0 },
  maxRows: { type: Number, default: 1000 },
  workspaceId: { type: [Number, String], default: null },
  normalize: { type: Function, required: true },
  isMobile: { type: Boolean, default: false },
  initialText: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'import'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const uid = `batch-fill-import-${useId()}`

const tabs = computed(() => [
  { key: 'paste', label: t('batch_fill.import.paste'), icon: 'i-heroicons-clipboard-document' },
  { key: 'csv', label: t('batch_fill.import.csv'), icon: 'i-heroicons-document-text' },
  { key: 'contacts', label: t('batch_fill.import.contacts'), icon: 'i-heroicons-user-group' },
])

const step = ref('source')
const source = ref('paste')
const pasted = ref('')
const fileText = ref('')
const fileError = ref('')
const dragging = ref(false)
const hasHeader = ref(false)
const mapping = ref([])
const normalized = ref(null)
const normalizeError = ref('')
const busy = ref(null)

watch(() => props.open, (open) => {
  if (!open) return
  step.value = 'source'
  source.value = 'paste'
  pasted.value = props.initialText || ''
  fileText.value = ''
  fileError.value = ''
  pickedContacts.value = []
  normalized.value = null
  normalizeError.value = ''
  if (props.initialText) toPreview()
})

// ---- contacts ----------------------------------------------------------------

const pickedContacts = ref([])
const contactsSearch = ref('')
const contactsPage = ref(1)
const contactsQuery = useContacts(computed(() => (props.open && source.value === 'contacts' ? props.workspaceId : null)), {
  search: contactsSearch,
  page: contactsPage,
})
const contacts = computed(() => contactsQuery.contacts?.value ?? [])
const contactsLoading = computed(() => contactsQuery.query?.isLoading?.value ?? false)
const contactsTotal = computed(() => contactsQuery.total?.value ?? 0)
const contactsLastPage = computed(() => contactsQuery.lastPage?.value ?? 1)
const contactsPerPage = computed(() => contactsQuery.perPage?.value ?? 25)

/** Where a contact's name, email and phone go: the first field of each kind. */
function contactTargets() {
  const byType = type => props.fields.find(field => field.type === type)?.id ?? null
  const nameField = props.columns.find(id => props.fields.find(field => field.id === id)?.type === 'text')
    ?? props.fields.find(field => field.type === 'text')?.id ?? null
  return [nameField, byType('email'), byType('phone_number')]
}

// ---- the table ---------------------------------------------------------------

const table = computed(() => {
  if (source.value === 'contacts') {
    return {
      rows: pickedContacts.value.map(contact => [contact.name ?? '', contact.email ?? '', contact.phone ?? '']),
    }
  }
  return parseTable(source.value === 'csv' ? fileText.value : pasted.value)
})

const dataOffset = computed(() => (hasHeader.value && source.value !== 'contacts' ? 1 : 0))
const dataRows = computed(() => table.value.rows.slice(dataOffset.value))
const previewRows = computed(() => dataRows.value.slice(0, 50))
const raggedSet = computed(() => new Set(source.value === 'contacts' ? [] : raggedRows(table.value.rows)))
const raggedCount = computed(() => [...raggedSet.value].filter(index => index >= dataOffset.value).length)

const canPreview = computed(() => (source.value === 'contacts' ? pickedContacts.value.length > 0 : table.value.rows.length > 0))

function toPreview() {
  if (source.value === 'contacts') {
    hasHeader.value = false
    mapping.value = contactTargets()
  } else {
    hasHeader.value = looksLikeHeader(table.value.rows[0] ?? [], props.fields)
    mapping.value = guessMapping({
      rows: table.value.rows,
      fields: props.fields,
      columns: props.columns,
      hasHeader: hasHeader.value,
    })
  }
  step.value = 'preview'
  runNormalize()
}

watch(hasHeader, (value, previous) => {
  if (step.value !== 'preview' || source.value === 'contacts' || value === previous) return
  mapping.value = guessMapping({ rows: table.value.rows, fields: props.fields, columns: props.columns, hasHeader: value })
  runNormalize()
})

function setTarget(index, fieldId) {
  const next = mapping.value.map((current, position) => {
    if (position === index) return fieldId
    return fieldId && current === fieldId ? null : current
  })
  mapping.value = next
  runNormalize()
}

let normalizeToken = 0
function runNormalize() {
  const token = ++normalizeToken
  normalizeError.value = ''
  const rows = dataRows.value.slice(0, props.maxRows)
  if (!rows.length || !mapping.value.some(Boolean)) {
    normalized.value = { rows: rows.map(() => ({ values: {}, problems: {} })), sensitive: [] }
    return
  }
  props.normalize({ columns: mapping.value, rows })
    .then((response) => {
      if (token === normalizeToken) normalized.value = response
    })
    .catch(() => {
      if (token === normalizeToken) normalizeError.value = t('batch_fill.import.normalize_failed')
    })
}

function problemAt(rowIndex, colIndex) {
  const fieldId = mapping.value[colIndex]
  if (!fieldId) return null
  return normalized.value?.rows?.[rowIndex]?.problems?.[fieldId]?.reason ?? null
}

const problemRows = computed(() => (normalized.value?.rows ?? []).filter(row => Object.keys(row.problems ?? {}).length).length)
const cardRows = computed(() => (normalized.value?.rows ?? [])
  .filter(row => Object.values(row.problems ?? {}).some(problem => problem.reason === 'card_number')).length)
const sensitive = computed(() => normalized.value?.sensitive ?? [])
const overLimit = computed(() => Math.max(0, props.existingRows + dataRows.value.length - props.maxRows))

const importable = computed(() => (normalized.value?.rows ?? [])
  .map((row, index) => ({
    values: { ...(row.values ?? {}) },
    source: source.value === 'contacts' ? 'contacts' : (source.value === 'csv' ? 'csv' : 'paste'),
    contact_id: source.value === 'contacts' ? (pickedContacts.value[index]?.id ?? null) : null,
  }))
  .filter(row => Object.keys(row.values).length > 0))

const canImport = computed(() => importable.value.length > 0 && !busy.value && !normalizeError.value)

function finish(replace) {
  busy.value = replace ? 'replace' : 'add'
  Promise.resolve(emit('import', {
    rows: importable.value,
    columns: mapping.value.filter(Boolean),
    replace,
  })).finally(() => {
    busy.value = null
  })
}

function close(open) {
  if (!open) emit('update:open', false)
}

// ---- files -------------------------------------------------------------------

function readFile(file) {
  fileError.value = ''
  if (!file) return
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) {
    fileError.value = t('batch_fill.import.csv_wrong_type')
    return
  }
  if (file.size > 2 * 1024 * 1024) {
    fileError.value = t('batch_fill.import.csv_too_large')
    return
  }
  file.text().then((text) => {
    fileText.value = text
    if (table.value.rows.length) toPreview()
  }).catch(() => {
    fileError.value = t('batch_fill.import.csv_unreadable')
  })
}

function onFile(event) {
  readFile(event.target.files?.[0])
  event.target.value = ''
}

function onDrop(event) {
  dragging.value = false
  readFile(event.dataTransfer?.files?.[0])
}

function onPasteEvent() {
  // Wait for the textarea to hold the pasted text, then go straight to the
  // preview: a paste is the whole of the owner's intent here.
  setTimeout(() => {
    if (table.value.rows.length) toPreview()
  }, 0)
}

function downloadTemplate() {
  const ordered = props.columns.length
    ? props.columns.map(id => props.fields.find(field => field.id === id)).filter(Boolean)
    : props.fields
  const blob = new Blob([listToCsv(ordered)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = t('batch_fill.import.template_filename')
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function onTabKeydown(event) {
  const keys = tabs.value.map(tab => tab.key)
  const index = keys.indexOf(source.value)
  const forward = isRtl.value ? 'ArrowLeft' : 'ArrowRight'
  const back = isRtl.value ? 'ArrowRight' : 'ArrowLeft'
  let next = null
  if (event.key === forward) next = keys[(index + 1) % keys.length]
  else if (event.key === back) next = keys[(index - 1 + keys.length) % keys.length]
  else if (event.key === 'Home') next = keys[0]
  else if (event.key === 'End') next = keys[keys.length - 1]
  if (!next) return
  event.preventDefault()
  source.value = next
  document.getElementById(`${uid}-tab-${next}`)?.focus()
}
</script>
