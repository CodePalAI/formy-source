<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('contacts.import.title')"
    :dismissible="!importing"
    :close="!importing"
    :ui="{ content: 'sm:max-w-3xl' }"
  >
    <template #body>
      <!--
        A three-step wizard rather than one screen. Import is the one action
        here that can quietly mangle an entire address book, so the file, the
        mapping and the outcome each get the user's full attention in turn.
      -->
      <ol
        class="mb-5 flex items-center gap-2 text-xs font-medium"
        :aria-label="$t('contacts.import.steps_aria')"
      >
        <li
          v-for="(label, index) in stepLabels"
          :key="label"
          class="flex flex-1 items-center gap-2"
          :aria-current="index === stepIndex ? 'step' : undefined"
        >
          <span
            class="flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors"
            :class="index <= stepIndex
              ? 'border-primary-500 bg-primary-500 text-white'
              : 'border-neutral-300 text-neutral-400 dark:border-neutral-600'"
          >
            <UIcon
              v-if="index < stepIndex"
              name="i-heroicons-check"
              class="size-3.5"
              aria-hidden="true"
            />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <span
            class="truncate"
            :class="index <= stepIndex ? 'text-ink-900' : 'text-ink-500'"
          >{{ label }}</span>
          <span
            v-if="index < stepLabels.length - 1"
            class="hidden h-px flex-1 bg-neutral-200 sm:block dark:bg-neutral-700"
            aria-hidden="true"
          />
        </li>
      </ol>

      <!-- Step 1: the file ------------------------------------------------ -->
      <div v-if="step === 'source'">
        <div
          class="rounded-xl border-2 border-dashed p-6 text-center transition-colors"
          :class="isDragging
            ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/30'
            : 'border-neutral-300 dark:border-neutral-600'"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="onDragLeave"
          @drop.prevent="onDrop"
        >
          <UIcon
            name="i-heroicons-document-arrow-up"
            class="mx-auto size-9 text-ink-300"
            aria-hidden="true"
          />
          <p class="mt-2 text-sm font-medium text-ink-900">
            {{ $t('contacts.import.drop_title') }}
          </p>
          <p class="mt-1 text-xs text-ink-500">
            {{ $t('contacts.import.drop_hint') }}
          </p>

          <input
            ref="fileInput"
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            class="sr-only"
            @change="onFilePicked"
          >

          <UButton
            class="mt-3"
            color="neutral"
            variant="subtle"
            icon="i-heroicons-folder-open"
            :label="$t('contacts.import.choose_file')"
            data-testid="import-choose-file"
            @click="fileInput?.click()"
          />
        </div>

        <!--
          Paste is not a nicety. Plenty of people keep the list in an open
          spreadsheet or an email, and "save as CSV first" is where they give
          up and go back to retyping.
        -->
        <div class="mt-4">
          <UFormField
            :label="$t('contacts.import.paste_label')"
            :help="$t('contacts.import.paste_help')"
          >
            <UTextarea
              v-model="rawText"
              :rows="5"
              class="w-full font-mono text-xs"
              :dir="fieldDir(rawText)"
              :placeholder="pastePlaceholder"
              data-testid="import-paste"
            />
          </UFormField>
        </div>

        <UAlert
          v-if="parseError"
          class="mt-4"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="parseError"
        />

        <div class="mt-4 flex items-center justify-between gap-2">
          <UButton
            color="neutral"
            variant="link"
            size="xs"
            icon="i-heroicons-arrow-down-tray"
            :label="$t('contacts.import.template')"
            @click="downloadTemplate"
          />
        </div>
      </div>

      <!-- Step 2: the mapping ---------------------------------------------- -->
      <div
        v-else-if="step === 'map'"
        class="space-y-5"
      >
        <div class="flex flex-wrap items-center gap-2 text-sm text-ink-600">
          <UIcon
            name="i-heroicons-table-cells"
            class="size-4 text-ink-400"
            aria-hidden="true"
          />
          <span>{{ $t('contacts.import.found_rows', { count: dataRows.length }) }}</span>
          <UBadge
            v-if="fileName"
            color="neutral"
            variant="subtle"
            :label="fileName"
          />
          <!--
            A large file is sent in several requests. Saying so up front stops
            the pause after the button click reading as a hang.
          -->
          <UBadge
            v-if="dataRows.length > CHUNK_ROWS"
            color="neutral"
            variant="subtle"
            :label="$t('contacts.import.batched', { count: Math.ceil(dataRows.length / CHUNK_ROWS) })"
          />
        </div>

        <UFormField :label="$t('contacts.import.has_header')">
          <USwitch
            v-model="hasHeader"
            :label="$t('contacts.import.has_header_hint')"
          />
        </UFormField>

        <div class="space-y-3">
          <p class="text-sm font-medium text-ink-900">
            {{ $t('contacts.import.map_title') }}
          </p>

          <div
            v-for="field in CONTACT_FIELDS"
            :key="field"
            class="grid grid-cols-1 items-center gap-2 sm:grid-cols-[10rem_1fr]"
          >
            <label
              class="text-sm text-ink-600"
              :for="`map-${field}`"
            >
              {{ $t(`contacts.${field}`) }}
              <span
                v-if="field === 'email'"
                class="text-red-600"
              >*</span>
            </label>

            <USelect
              :id="`map-${field}`"
              v-model="mapping[field]"
              :items="columnOptions"
              value-key="value"
              :data-testid="`map-${field}`"
            />
          </div>
        </div>

        <UAlert
          v-if="!emailMapped"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="$t('contacts.import.email_required')"
        />

        <!--
          A preview of the first rows as they will actually be written. The
          mapping is the step people get wrong, and the only reliable way to
          catch it is to show them their own data in our columns.
        -->
        <div
          v-if="emailMapped"
          class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-700"
          tabindex="0"
        >
          <table class="w-full text-xs">
            <thead class="bg-neutral-50 dark:bg-neutral-800">
              <tr>
                <th
                  v-for="field in previewFields"
                  :key="field"
                  class="px-3 py-2 text-start font-medium text-ink-500"
                >
                  {{ $t(`contacts.${field}`) }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
              <tr
                v-for="(row, index) in previewRows"
                :key="index"
              >
                <td
                  v-for="field in previewFields"
                  :key="field"
                  class="max-w-[12rem] truncate px-3 py-2 text-ink-700"
                  :dir="field === 'email' || field === 'phone' ? 'ltr' : undefined"
                  :class="field === 'email' && !isProbablyEmail(row[field]) ? 'text-red-600' : ''"
                >
                  {{ row[field] || '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            :label="$t('contacts.import.duplicates')"
            :help="$t('contacts.import.duplicates_help')"
          >
            <USelect
              v-model="strategy"
              :items="strategyOptions"
              value-key="value"
              data-testid="import-strategy"
            />
          </UFormField>

          <UFormField
            :label="$t('contacts.import.assign_group')"
            :help="$t('contacts.import.assign_group_help')"
          >
            <USelect
              v-model="assignGroupId"
              :items="groupOptions"
              value-key="value"
            />
          </UFormField>
        </div>

        <UAlert
          v-if="invalidPreviewCount"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="$t('contacts.import.invalid_warning', { count: invalidPreviewCount })"
        />
      </div>

      <!-- Step 3: what happened -------------------------------------------- -->
      <div
        v-else
        class="space-y-4"
      >
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div
            v-for="tile in resultTiles"
            :key="tile.key"
            class="rounded-lg border border-neutral-200 p-3 text-center dark:border-neutral-700"
          >
            <p
              class="text-2xl font-semibold"
              :class="tile.tone"
            >
              {{ tile.value }}
            </p>
            <p class="mt-0.5 text-xs text-ink-500">
              {{ tile.label }}
            </p>
          </div>
        </div>

        <UAlert
          v-if="!failedRows.length && !warningRows.length"
          color="success"
          variant="subtle"
          icon="i-heroicons-check-circle"
          :description="$t('contacts.import.all_good')"
        />

        <!--
          Failures come back addressed by the line number in the user's own
          file, and downloadable. A count of rejected rows with no way to find
          out which ones is a dead end.
        -->
        <div
          v-if="failedRows.length || warningRows.length"
          class="rounded-lg border border-neutral-200 dark:border-neutral-700"
        >
          <div class="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
            <p class="text-sm font-medium text-ink-900">
              {{ $t('contacts.import.issues_title') }}
            </p>
            <UButton
              color="neutral"
              variant="subtle"
              size="xs"
              icon="i-heroicons-arrow-down-tray"
              :label="$t('contacts.import.download_issues')"
              @click="downloadIssues"
            />
          </div>

          <ul class="max-h-56 divide-y divide-neutral-100 overflow-y-auto text-xs dark:divide-neutral-800">
            <li
              v-for="(issue, index) in visibleIssues"
              :key="index"
              class="flex items-start gap-2 px-3 py-2"
            >
              <UIcon
                :name="issue.fatal ? 'i-heroicons-x-circle' : 'i-heroicons-exclamation-triangle'"
                class="mt-0.5 size-4 shrink-0"
                :class="issue.fatal ? 'text-red-500' : 'text-amber-500'"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <p class="text-ink-700">
                  {{ $t('contacts.import.line', { line: issue.line }) }}
                  <span
                    v-if="issue.email"
                    dir="ltr"
                    class="text-ink-500"
                  >— {{ issue.email }}</span>
                </p>
                <p class="text-ink-500">
                  {{ $t(`contacts.import.reason.${issue.reason}`) }}
                </p>
              </div>
            </li>

            <li
              v-if="hiddenIssueCount"
              class="px-3 py-2 text-ink-500"
            >
              {{ $t('contacts.import.more_issues', { count: hiddenIssueCount }) }}
            </li>
          </ul>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <UButton
          v-if="step === 'map'"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-uturn-left"
          :disabled="importing"
          :label="$t('contacts.import.back')"
          @click="step = 'source'"
        />
        <span v-else />

        <div class="flex items-center gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            :disabled="importing"
            :label="step === 'done' ? $t('contacts.import.close') : $t('contacts.cancel')"
            @click="isOpen = false"
          />

          <UButton
            v-if="step === 'source'"
            color="primary"
            :disabled="!rawText.trim()"
            :label="$t('contacts.import.continue')"
            data-testid="import-continue"
            @click="parseSource"
          />

          <UButton
            v-else-if="step === 'map'"
            color="primary"
            :loading="importing"
            :disabled="!emailMapped || !dataRows.length"
            :label="chunkCount > 1 && importing
              ? $t('contacts.import.running_batch', { done: chunksDone, total: chunkCount })
              : $t('contacts.import.run', { count: dataRows.length })"
            data-testid="import-run"
            @click="runImport"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Load an address book from a spreadsheet.
 *
 * Modelled on what every CRM does, because the shape is not arbitrary — it is
 * the order in which the user's questions arise. Which file? Which column is
 * which? What happened? Collapsing those into one screen is what produces the
 * imports where three hundred contacts arrive with their names in the company
 * field and nobody notices for a month.
 *
 * Parsing and mapping happen in the browser on purpose. The mapping step is
 * driven by the user looking at their own data, and a round trip per guess
 * would make it unusable.
 */
import { ref, computed, watch } from 'vue'
import {
  CONTACT_FIELDS,
  parseDelimited,
  autoMapHeaders,
  toContactRows,
  toCsv,
  downloadCsv,
  isProbablyEmail,
  looksLikeHeaderRow,
} from '~/lib/contacts/csv'
import { useContacts } from '~/composables/query/useContacts'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  groups: { type: Array, default: () => [] },
  workspaceId: { type: [Number, String], default: null },
})

const emit = defineEmits(['update:modelValue', 'imported'])

const { t } = useI18n()
const alert = useAlert()

const workspaceId = computed(() => props.workspaceId)
const { importContacts } = useContacts(workspaceId)
const importMutation = importContacts()
const importing = computed(() => importMutation.isPending.value)

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => {
    // Closing mid-import would reset every ref out from under the requests
    // still in flight, and the user would never learn how many of their two
    // thousand rows actually landed. The rows keep being written either way —
    // the only thing dismissing the dialog buys is not being told.
    if (!value && importing.value) {
      alert.warning(t('contacts.import.busy_close'))

      return
    }

    emit('update:modelValue', value)
  },
})

// Matches the server's per-request cap. Larger files are sent as several
// requests rather than trimmed.
const CHUNK_ROWS = 1000

const step = ref('source')
const rawText = ref('')
const fileName = ref('')
const parseError = ref('')
const isDragging = ref(false)
const fileInput = ref(null)

const parsedRows = ref([])
const hasHeader = ref(true)
const mapping = ref(Object.fromEntries(CONTACT_FIELDS.map((field) => [field, null])))
const strategy = ref('update')
const assignGroupId = ref(null)

/**
 * How far through a multi-request import we are, for the progress line.
 * Both stay at zero for the ordinary single-request file.
 */
const chunksDone = ref(0)
const chunkCount = ref(0)

const result = ref(null)

// Identifies the import currently entitled to write to this component's state.
// Not a ref: nothing renders from it, and a reopen has to invalidate the old
// run without waiting for a render tick.
let runToken = null

const stepLabels = computed(() => [
  t('contacts.import.step_source'),
  t('contacts.import.step_map'),
  t('contacts.import.step_done'),
])

const stepIndex = computed(() => ['source', 'map', 'done'].indexOf(step.value))

const pastePlaceholder = 'name,email,phone\nDana Cohen,dana@acme.co.il,0522345678'

// Everything resets on open rather than on close, so reopening starts clean
// without the fields flickering empty during the dialog's exit animation.
watch(isOpen, (open) => {
  if (!open) return

  step.value = 'source'
  rawText.value = ''
  fileName.value = ''
  parseError.value = ''
  parsedRows.value = []
  hasHeader.value = true
  strategy.value = 'update'
  assignGroupId.value = null
  result.value = null
  chunksDone.value = 0
  chunkCount.value = 0
  // Anything still in flight from a previous session belongs to that session.
  runToken = null
})

/**
 * What a spreadsheet looks like on the way in.
 *
 * An .xlsx is a zip archive; read as text it produces a page of binary that
 * parses into nonsense columns, and the user's first sight of the problem is a
 * mapping step full of garbage. Naming the format and saying what to do about
 * it is the difference between a dead end and a thirty-second detour. The file
 * picker already filters these out — this is for the drag-and-drop path, which
 * accepts anything the operating system will hand it.
 */
const SPREADSHEET_PATTERN = /\.(xlsx?|xlsm|xlsb|ods|numbers|pages|docx?|pdf)$/i

// Read whole into memory and parsed synchronously, so the ceiling is about the
// tab staying responsive rather than about the server. Well past any plausible
// address book: 20 MB of CSV is roughly two hundred thousand contacts.
const MAX_FILE_MB = 20

const readFile = (file) => {
  if (!file) return

  if (SPREADSHEET_PATTERN.test(file.name)) {
    fileName.value = ''
    parseError.value = t('contacts.import.unsupported_file')

    return
  }

  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    fileName.value = ''
    parseError.value = t('contacts.import.file_too_large', { size: MAX_FILE_MB })

    return
  }

  fileName.value = file.name
  parseError.value = ''

  const reader = new FileReader()

  reader.onload = () => {
    rawText.value = String(reader.result ?? '')
    parseSource()
  }

  reader.onerror = () => {
    parseError.value = t('contacts.import.read_failed')
  }

  // Read as UTF-8. Legacy Windows-1255 files exist, but guessing the encoding
  // wrong silently produces gibberish names, and the preview at least makes
  // that visible before anything is written.
  reader.readAsText(file, 'utf-8')
}

const onFilePicked = (event) => {
  readFile(event.target.files?.[0])
  event.target.value = ''
}

const onDrop = (event) => {
  isDragging.value = false
  readFile(event.dataTransfer?.files?.[0])
}

// `dragleave` also fires every time the pointer crosses into a child of the
// drop zone — the icon, the button, the two lines of text — so the naive
// handler makes the highlight strobe as the user moves across it. Only a leave
// that actually exits the zone counts.
const onDragLeave = (event) => {
  if (event.currentTarget.contains(event.relatedTarget)) return

  isDragging.value = false
}

const parseSource = () => {
  parseError.value = ''

  const rows = parseDelimited(rawText.value)

  if (!rows.length) {
    parseError.value = t('contacts.import.empty_file')

    return
  }

  parsedRows.value = rows

  // A file with no header row at all is common from older systems, and
  // treating its first person as column names silently drops them.
  hasHeader.value = looksLikeHeaderRow(rows[0])

  mapping.value = hasHeader.value
    ? autoMapHeaders(rows[0], rows.slice(1))
    : guessByContent(rows[0])

  step.value = 'map'
}

/**
 * With no header there is nothing to match on but the values themselves.
 * Only the email is worth guessing — it is the one field with a shape.
 */
const guessByContent = (row) => {
  const guess = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, null]))
  const emailIndex = row.findIndex((value) => isProbablyEmail(value))

  if (emailIndex !== -1) {
    guess.email = emailIndex
    guess.name = emailIndex === 0 ? (row.length > 1 ? 1 : null) : 0
  }

  return guess
}

watch(hasHeader, (value) => {
  if (!parsedRows.value.length) return

  mapping.value = value
    ? autoMapHeaders(parsedRows.value[0], parsedRows.value.slice(1))
    : guessByContent(parsedRows.value[0])
})

// Every data row in the file. The server takes CHUNK_ROWS at a time, so this
// is not capped — a truncated import that reports success is worse than a slow
// one, and a spreadsheet with a few thousand rows is an ordinary address book.
const dataRows = computed(() =>
  hasHeader.value ? parsedRows.value.slice(1) : parsedRows.value,
)

const columnOptions = computed(() => {
  const header = parsedRows.value[0] ?? []

  return [
    { value: null, label: t('contacts.import.ignore_column') },
    ...header.map((label, index) => ({
      value: index,
      label: hasHeader.value
        ? `${label || t('contacts.import.column', { index: index + 1 })}`
        : t('contacts.import.column_sample', { index: index + 1, sample: label || '—' }),
    })),
  ]
})

const emailMapped = computed(() => mapping.value.email !== null && mapping.value.email !== undefined)

const previewFields = computed(() =>
  CONTACT_FIELDS.filter((field) => mapping.value[field] !== null && mapping.value[field] !== undefined),
)

const previewRows = computed(() =>
  toContactRows(dataRows.value.slice(0, 5), mapping.value, hasHeader.value ? 2 : 1),
)

// Counted across the whole file rather than the preview: "3 rows have no valid
// address" is only useful if the 3 is the real number.
const invalidPreviewCount = computed(() => {
  if (!emailMapped.value) return 0

  return toContactRows(dataRows.value, mapping.value, 1)
    .filter((row) => !isProbablyEmail(row.email)).length
})

const strategyOptions = computed(() => [
  { value: 'update', label: t('contacts.import.strategy_update') },
  { value: 'fill', label: t('contacts.import.strategy_fill') },
  { value: 'skip', label: t('contacts.import.strategy_skip') },
])

const groupOptions = computed(() => [
  { value: null, label: t('contacts.import.no_group') },
  ...props.groups.map((group) => ({ value: group.id, label: group.name })),
])

const runImport = () => {
  const rows = toContactRows(dataRows.value, mapping.value, hasHeader.value ? 2 : 1)

  const chunks = []

  for (let index = 0; index < rows.length; index += CHUNK_ROWS) {
    chunks.push(rows.slice(index, index + CHUNK_ROWS))
  }

  chunksDone.value = 0
  chunkCount.value = chunks.length

  /**
   * Which run this chain belongs to.
   *
   * Nothing can abort requests already sent, and the component is mounted for
   * the life of the page rather than the life of the dialog — so a chain
   * outliving its dialog is not hypothetical. Without a token, a run whose
   * dialog was closed goes on to set `step` to 'done' underneath whatever the
   * user is doing now, throwing them out of the file they just picked and onto
   * the previous import's report. The rows keep being written either way; the
   * token only decides whose screen gets to hear about it.
   */
  const token = Symbol('import-run')

  runToken = token

  const isCurrent = () => runToken === token

  // Merged as we go rather than at the end, so a request that fails half way
  // through still reports the contacts the earlier ones already committed.
  // They are in the database whether or not we show them.
  const merged = { created: 0, updated: 0, skipped: 0, failed: [], warnings: [] }

  const finish = (partial) => {
    if (!isCurrent()) return

    result.value = merged
    step.value = 'done'
    emit('imported', merged)

    if (partial) alert.error(t('contacts.import.partial'))
  }

  const sendChunk = (chunk) =>
    importMutation
      .mutateAsync({
        rows: chunk,
        strategy: strategy.value,
        group_ids: assignGroupId.value ? [assignGroupId.value] : [],
      })
      .then((data) => {
        merged.created += data?.created ?? 0
        merged.updated += data?.updated ?? 0
        merged.skipped += data?.skipped ?? 0
        merged.failed.push(...(data?.failed ?? []))
        merged.warnings.push(...(data?.warnings ?? []))

        if (isCurrent()) chunksDone.value += 1
      })

  // Sequential on purpose. Firing them together would race two requests that
  // both create the same person from different chunks, and would make the
  // rate limit the user's problem.
  chunks
    .reduce((chain, chunk) => chain.then(() => sendChunk(chunk)), Promise.resolve())
    .then(() => finish(false))
    .catch((error) => {
      if (!isCurrent()) return

      const message = readableServerMessage(error)

      // Something did land. Showing the summary is the only way the user
      // learns which rows to leave out of the retry.
      if (chunksDone.value > 0) {
        finish(true)

        return
      }

      alert.error(message || t('contacts.import.failed'))
    })
}

const failedRows = computed(() => result.value?.failed ?? [])
const warningRows = computed(() => result.value?.warnings ?? [])

const allIssues = computed(() => [
  ...failedRows.value.map((issue) => ({ ...issue, fatal: true })),
  ...warningRows.value.map((issue) => ({ ...issue, fatal: false })),
])

/**
 * Only the first slice is rendered.
 *
 * A file where most rows have something wrong with them — a column mapped to
 * the wrong field, most often — produces thousands of issues, and thousands of
 * list items inside a scroll box are a locked-up tab, not a report. The full
 * set is one button away as a file, which is the form anyone fixing more than
 * a handful of rows wants anyway.
 */
const MAX_VISIBLE_ISSUES = 100

const visibleIssues = computed(() => allIssues.value.slice(0, MAX_VISIBLE_ISSUES))

const hiddenIssueCount = computed(() =>
  Math.max(0, allIssues.value.length - MAX_VISIBLE_ISSUES),
)

/**
 * The outcome, as four numbers that account for every row in the file.
 *
 * `skipped` is here because leaving it out made the arithmetic impossible:
 * under the "skip duplicates" strategy a hundred-row file where forty were
 * already known reported sixty created and nothing else, and the missing forty
 * looked like rows that had silently vanished.
 */
const resultTiles = computed(() => [
  {
    key: 'created',
    value: result.value?.created ?? 0,
    label: t('contacts.import.created'),
    tone: 'text-emerald-600',
  },
  {
    key: 'updated',
    value: result.value?.updated ?? 0,
    label: t('contacts.import.updated'),
    tone: 'text-blue-600',
  },
  {
    key: 'skipped',
    value: result.value?.skipped ?? 0,
    label: t('contacts.import.skipped'),
    tone: 'text-ink-500',
  },
  {
    key: 'failed',
    value: failedRows.value.length,
    label: t('contacts.import.failed_count'),
    tone: failedRows.value.length ? 'text-red-600' : 'text-ink-400',
  },
])

const downloadIssues = () => {
  const rows = [
    ['line', 'email', 'reason'],
    ...allIssues.value.map((issue) => [
      issue.line,
      issue.email ?? '',
      t(`contacts.import.reason.${issue.reason}`),
    ]),
  ]

  downloadCsv('contacts-import-issues.csv', toCsv(rows))
}

const downloadTemplate = () => {
  downloadCsv(
    'contacts-template.csv',
    toCsv([
      CONTACT_FIELDS,
      ['דנה כהן', 'dana@acme.co.il', '0522345678', 'אקמה', '', 'he'],
    ]),
  )
}
</script>
