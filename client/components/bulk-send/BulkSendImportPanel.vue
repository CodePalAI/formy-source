<template>
  <div class="space-y-4">
    <div
      class="rounded-2xl border-2 border-dashed p-5 t-default"
      :class="dragging ? 'border-brand-400 bg-brand-50/60' : 'border-ink-200 bg-ink-50/40'"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="onDragLeave"
      @drop.prevent="onDrop"
    >
      <div class="flex flex-col items-center gap-2 text-center">
        <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-brand-600 shadow-xs">
          <UIcon
            name="i-heroicons-arrow-up-tray"
            class="h-5 w-5"
            aria-hidden="true"
          />
        </span>
        <p class="text-sm font-medium text-ink-900">
          {{ $t('bulk_send.import.drop_title') }}
        </p>
        <p class="max-w-sm text-xs text-ink-500">
          {{ $t('bulk_send.import.drop_body') }}
        </p>

        <div class="mt-1 flex flex-wrap items-center justify-center gap-2">
          <UButton
            color="neutral"
            variant="subtle"
            size="sm"
            icon="i-heroicons-document-arrow-up"
            :label="$t('bulk_send.import.choose_file')"
            @click="fileInput?.click()"
          />
          <!--
            Offered because the alternative is guessing at the column order,
            and a guessed column order is how a batch goes out addressed to a
            column of names.
          -->
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-arrow-down-tray"
            :label="$t('bulk_send.import.download_template')"
            @click="downloadTemplate"
          />
        </div>

        <input
          ref="fileInput"
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          class="sr-only"
          :aria-label="$t('bulk_send.import.choose_file')"
          @change="onFileChange"
        >
      </div>
    </div>

    <UFormField
      :label="$t('bulk_send.import.paste_label')"
      :help="$t('bulk_send.import.paste_help')"
    >
      <!--
        This box holds machine data, not prose: one record per line, columns
        separated by commas. So it is laid out and aligned left-to-right even
        in Hebrew, and wrapping is off. Right-aligning LTR content only makes
        wrapped lines harder to follow, and soft-wrapping a wide CSV row splits
        one recipient across two visual lines - which makes the row count
        impossible to check by eye, on the one screen where counting rows is
        the whole point.
      -->
      <UTextarea
        v-model="text"
        :rows="6"
        dir="ltr"
        wrap="off"
        class="w-full font-mono text-start [&_textarea]:overflow-x-auto [&_textarea]:text-start"
        :placeholder="placeholder"
        data-testid="bulk-import-textarea"
      />
    </UFormField>

    <!--
      Several signers per document. Shown for a signing batch once there is a
      sheet to group, or a form with more than one signer to group for: that is
      when "one document per row" may not be what the sender wants, and when
      they need to know a column can say otherwise.
    -->
    <section
      v-if="groupingShown"
      class="space-y-3 rounded-xl border border-ink-200 bg-white p-4"
      aria-labelledby="bulk-grouping-title"
      data-testid="bulk-grouping"
    >
      <div class="flex items-start gap-2">
        <UIcon
          name="i-heroicons-user-group"
          class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
          aria-hidden="true"
        />
        <div class="min-w-0 space-y-0.5">
          <h3
            id="bulk-grouping-title"
            class="text-sm font-medium text-ink-900"
          >
            {{ $t('bulk_send.import.grouping.title') }}
          </h3>
          <p class="text-xs text-ink-500">
            {{ $t('bulk_send.import.grouping.intro') }}
          </p>
          <p
            v-if="grouping?.slots"
            class="text-xs text-ink-500"
          >
            {{ $t('bulk_send.import.grouping.slots', { count: grouping.slots }, grouping.slots) }}
          </p>
        </div>
      </div>

      <!--
        Offered, never applied. Grouping changes how many documents go out and
        who signs each one, so it is the sender's call even when the column
        is named "apartment".
      -->
      <div
        v-if="suggestion"
        class="flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2"
        data-testid="bulk-grouping-suggestion"
      >
        <p class="min-w-0 flex-1 basis-56 text-sm text-brand-900">
          {{ $t('bulk_send.import.grouping.suggest', { column: isolate(suggestion) }) }}
        </p>
        <div class="flex gap-2">
          <UButton
            color="primary"
            size="md"
            class="min-h-11"
            :label="$t('bulk_send.import.grouping.suggest_accept')"
            data-testid="bulk-grouping-accept"
            @click="chooseColumn(suggestion)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="md"
            class="min-h-11"
            :label="$t('bulk_send.import.grouping.suggest_dismiss')"
            data-testid="bulk-grouping-dismiss"
            @click="dismissed = suggestion"
          />
        </div>
      </div>

      <div>
        <label
          for="bulk-grouping-column"
          class="block text-sm font-medium text-ink-800"
        >
          {{ $t('bulk_send.import.grouping.label') }}
        </label>
        <select
          id="bulk-grouping-column"
          :value="groupColumn ?? ''"
          :disabled="!groupingEnabled"
          aria-describedby="bulk-grouping-help"
          class="mt-1 block min-h-11 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-ink-400"
          data-testid="bulk-grouping-select"
          @change="chooseColumn($event.target.value)"
        >
          <option value="">
            {{ $t('bulk_send.import.grouping.none') }}
          </option>
          <option
            v-for="column in columns"
            :key="column.index"
            :value="column.heading"
          >
            {{ column.heading }}
          </option>
        </select>
        <p
          id="bulk-grouping-help"
          class="mt-1 text-xs text-ink-500"
        >
          {{ groupingHelp }}
        </p>
      </div>

      <div
        v-if="preview"
        class="space-y-2"
      >
        <p
          class="text-sm font-semibold text-ink-900"
          role="status"
          data-testid="bulk-grouping-preview"
        >
          {{ $t('bulk_send.import.grouping.preview_documents', { count: preview.documents }, preview.documents) }}
          ·
          {{ $t('bulk_send.import.grouping.preview_signers', { count: preview.signers }, preview.signers) }}
        </p>

        <!--
          The first few documents as they will be signed: row order is the
          signing order, and this is where a sheet sorted by surname instead
          of by turn shows itself.
        -->
        <div
          v-if="previewDocuments.length"
          class="rounded-lg bg-ink-50/70 px-3 py-2"
        >
          <p class="text-xs text-ink-500">
            {{ $t('bulk_send.import.grouping.preview_label') }}
          </p>
          <dl class="mt-1 space-y-1">
            <div
              v-for="document in previewDocuments"
              :key="document.key"
              class="flex flex-wrap items-baseline gap-x-2 text-xs"
            >
              <dt class="font-medium text-ink-800">
                <bdi>{{ document.group }}</bdi>
              </dt>
              <dd class="min-w-0">
                <ol class="flex flex-wrap gap-x-2 text-ink-600">
                  <li
                    v-for="(signer, index) in document.signers"
                    :key="index"
                  >
                    <span class="tabular-nums">{{ index + 1 }}.</span> <bdi>{{ signer }}</bdi>
                  </li>
                </ol>
              </dd>
            </div>
          </dl>
        </div>

        <div
          v-if="preview.overfull.length"
          class="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/60 p-3"
          data-testid="bulk-grouping-overfull"
        >
          <UIcon
            name="i-heroicons-exclamation-circle"
            class="mt-0.5 h-4 w-4 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <div class="min-w-0 space-y-1.5">
            <p class="text-xs font-medium text-red-800">
              {{ overfullText }}
            </p>
            <p class="text-xs text-red-800">
              {{ $t('bulk_send.import.grouping.overfull_fix') }}
            </p>
            <UButton
              v-if="grouping?.formSlug"
              color="neutral"
              variant="subtle"
              size="md"
              class="min-h-11"
              icon="i-heroicons-arrow-top-right-on-square"
              :to="{ name: 'forms-slug-edit', params: { slug: grouping.formSlug } }"
              target="_blank"
              :label="$t('bulk_send.step_form.configure_chain')"
            />
          </div>
        </div>

        <p
          v-if="preview.missing"
          class="flex items-start gap-1.5 text-xs text-amber-800"
          data-testid="bulk-grouping-missing"
        >
          <UIcon
            name="i-heroicons-exclamation-triangle"
            class="mt-0.5 h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>{{ $t('bulk_send.import.grouping.missing', { count: preview.missing }, preview.missing) }}</span>
        </p>
      </div>
    </section>

    <!--
      Every line the user handed over is accounted for, valid or not. A silent
      drop is the failure this screen exists to prevent: a list that quietly
      loses four rows looks exactly like a list that had four fewer people.
    -->
    <div
      v-if="parsed.total"
      class="space-y-3"
      data-testid="bulk-import-summary"
    >
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          color="success"
          variant="subtle"
          icon="i-heroicons-check-circle"
          :label="$t('bulk_send.import.valid_count', { count: parsed.recipients.length }, parsed.recipients.length)"
        />
        <UBadge
          v-if="parsed.duplicates.length"
          color="neutral"
          variant="subtle"
          icon="i-heroicons-document-duplicate"
          :label="$t('bulk_send.import.duplicate_count', { count: parsed.duplicates.length }, parsed.duplicates.length)"
        />
        <UBadge
          v-if="parsed.invalid.length"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-circle"
          :label="$t('bulk_send.import.invalid_count', { count: parsed.invalid.length }, parsed.invalid.length)"
        />
      </div>

      <div
        v-if="parsed.invalid.length"
        class="rounded-xl border border-red-200 bg-red-50/60 p-3"
      >
        <p class="text-xs font-medium text-red-800">
          {{ grouped ? $t('bulk_send.import.invalid_title_grouped') : $t('bulk_send.import.invalid_title') }}
        </p>
        <ul class="mt-1.5 space-y-0.5">
          <li
            v-for="(row, index) in parsed.invalid.slice(0, 5)"
            :key="`${row.email}-${index}`"
            class="truncate font-mono text-xs text-red-700"
            dir="ltr"
            :style="{ textAlign: isRtl ? 'right' : 'left' }"
          >
            {{ row.email || $t('bulk_send.import.blank_row') }}
          </li>
        </ul>
        <p
          v-if="parsed.invalid.length > 5"
          class="mt-1 text-xs text-red-700"
        >
          {{ $t('bulk_send.import.invalid_more', { count: parsed.invalid.length - 5 }, parsed.invalid.length - 5) }}
        </p>
        <!--
          Not offered while grouped: dropping one owner's row would send their
          apartment's document without them, and nothing would say so.
        -->
        <UButton
          v-if="!grouped"
          class="mt-2"
          color="error"
          variant="subtle"
          size="xs"
          :label="$t('bulk_send.import.remove_invalid')"
          @click="removeInvalid"
        />
      </div>
    </div>

    <!--
      What the value columns will actually do. Said out loud because the whole
      feature is invisible otherwise: a column that was typed and then ignored
      looks exactly like a column that worked, right up until the contracts go
      out blank.
    -->
    <div
      v-if="mapping?.mapped?.length"
      class="rounded-xl border border-brand-200 bg-brand-50/50 p-3"
      data-testid="bulk-import-mapping"
    >
      <div class="flex items-start gap-2">
        <UIcon
          name="i-heroicons-sparkles"
          class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
          aria-hidden="true"
        />
        <div class="min-w-0 space-y-1.5">
          <p class="text-xs font-medium text-brand-900">
            {{ $t('bulk_send.import.mapping_title', { count: mapping.mapped.length }, mapping.mapped.length) }}
          </p>
          <div class="flex flex-wrap gap-1">
            <UBadge
              v-for="field in mapping.mapped"
              :key="field.id"
              color="primary"
              variant="subtle"
              size="sm"
              :label="field.name || field.id"
            />
          </div>
          <p
            v-if="mapping.ignored?.length"
            class="text-xs text-ink-500"
          >
            {{ $t('bulk_send.import.mapping_ignored', { columns: mapping.ignored.join(', ') }) }}
          </p>
        </div>
      </div>
    </div>

    <!--
      A row whose cells do not line up with the header has shifted, and every
      value past the shift is on the wrong question. Its own panel rather than
      a line inside the matched-columns box, because it is a problem and that
      box is a reassurance — and the rows are printed, because "two rows are
      wrong" in a file of eighty is not something anybody can act on.
    -->
    <div
      v-if="mapping?.ragged?.length"
      class="rounded-xl border border-amber-200 bg-amber-50/60 p-3"
      data-testid="bulk-import-ragged"
    >
      <p class="text-xs font-medium text-amber-900">
        {{ $t('bulk_send.import.mapping_ragged', { count: mapping.ragged.length }, mapping.ragged.length) }}
      </p>
      <ul class="mt-1.5 space-y-0.5">
        <li
          v-for="(row, index) in mapping.ragged.slice(0, 3)"
          :key="`${row}-${index}`"
          class="truncate font-mono text-xs text-amber-800"
          dir="ltr"
          :style="{ textAlign: isRtl ? 'right' : 'left' }"
        >
          {{ row }}
        </li>
      </ul>
      <p
        v-if="mapping.ragged.length > 3"
        class="mt-1 text-xs text-amber-800"
      >
        {{ $t('bulk_send.import.invalid_more', { count: mapping.ragged.length - 3 }, mapping.ragged.length - 3) }}
      </p>
      <p class="mt-1.5 text-xs text-amber-800">
        {{ $t('bulk_send.import.mapping_ragged_fix') }}
      </p>
    </div>

    <!--
      The offer, for a form that could carry values but was handed a plain list
      of addresses. This is the answer to "how do I send each client their own
      package and price", which went four paid support messages without one.
    -->
    <p
      v-else-if="fillable.length"
      class="text-xs text-ink-500"
      data-testid="bulk-import-mapping-hint"
    >
      {{ $t('bulk_send.import.mapping_hint', { example: fillable[0].name || fillable[0].id }) }}
    </p>
  </div>
</template>

<script setup>
/**
 * A list that is not in the address book yet.
 *
 * Pasting a column out of a spreadsheet is how most one-off batches are
 * actually addressed, and requiring every address to be saved as a contact
 * first turns a five-minute send into an address-book chore nobody finishes.
 *
 * Parsing happens as the user types rather than on submit, because the whole
 * value of this panel is that a mistyped address is caught while it is still
 * on screen next to the source they copied it from.
 */
import { ref, computed } from 'vue'
import {
  parseRecipientLine,
  splitRecipientsOnLine,
  resolveRecipients,
  recipientCsvTemplate,
  prefillableFields,
  isValidEmail,
  readImport,
  groupingColumns,
  suggestGroupingColumn,
  groupingPreview,
  normalizeGroupValue,
} from '~/lib/bulk-send/recipients'

const props = defineProps({
  modelValue: { type: String, default: '' },
  // The chosen form's blocks. Their titles become the value columns, so the
  // person filling the sheet in never has to be told what a field id is.
  formFields: { type: Array, default: () => [] },
  // What the page made of the text as a table, when it could read one.
  mapping: { type: Object, default: null },
  // The page's own reading of the text: the rows it sends, and the sheet they
  // came from. Read here instead when the page has not passed them.
  rows: { type: Array, default: null },
  sheet: { type: Object, default: null },
  // Several signers per document, for a signing batch: whether rows can be
  // grouped and why not (`reason`), the heading they are grouped by
  // (`column`), how many signers one document takes (`slots`), and the form
  // whose signing round sets that (`formSlug`).
  grouping: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'update:groupColumn'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const alert = useAlert()

// Extension rather than MIME type: browsers report CSV inconsistently
// (text/csv, application/vnd.ms-excel, or nothing at all depending on the OS),
// so the type is the less reliable of the two signals.
const TEXTUAL = /\.(csv|txt|tsv)$/i

const fileInput = ref(null)
const dragging = ref(false)

const text = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

const fillable = computed(() => prefillableFields(props.formFields))

const placeholder = computed(() =>
  ['dana@company.co.il', 'Yossi Levi <yossi@company.co.il>', 'ronit@company.co.il, Ronit Bar, 052-234-5678'].join('\n'),
)

// The rows the page will actually send. Counting with a second, more
// forgiving parser would let this panel report a number the batch does not go
// on to use — and the whole purpose of the counts is that they are the ones
// that count.
const ownRead = computed(() => (props.rows ? null : readImport(text.value, props.formFields)))
const rows = computed(() => props.rows ?? ownRead.value.rows)
const sheet = computed(() => (props.rows ? props.sheet : ownRead.value.sheet))

const groupColumn = computed(() => props.grouping?.column ?? null)
const grouped = computed(() => !!groupColumn.value)

const parsed = computed(() =>
  resolveRecipients(
    rows.value.map((row) => ({ ...row, source: 'import' })),
    { grouped: grouped.value },
  ),
)

defineExpose({ parsed })

const isolate = (value) => `\u2068${value}\u2069`

const groupingShown = computed(() => {
  const grouping = props.grouping

  if (!grouping || grouping.reason === 'fill' || !text.value.trim()) return false

  return !!sheet.value || (grouping.slots ?? 0) > 1
})

const groupingEnabled = computed(() => !!props.grouping?.available && !!sheet.value)

const columns = computed(() => groupingColumns(sheet.value))

// Per heading, so a sheet that is replaced by one with a different likely
// column is asked about again.
const dismissed = ref(null)

const suggestion = computed(() => {
  if (!groupingEnabled.value || grouped.value) return null

  const heading = suggestGroupingColumn(sheet.value)

  return heading && heading !== dismissed.value ? heading : null
})

const groupingHelp = computed(() => {
  if (props.grouping?.reason === 'no_slots') return t('bulk_send.import.grouping.no_slots')
  if (!sheet.value) return t('bulk_send.import.grouping.needs_header')

  return t('bulk_send.import.grouping.help')
})

const chooseColumn = (heading) => emit('update:groupColumn', heading || null)

const preview = computed(() =>
  grouped.value ? groupingPreview(rows.value, props.grouping?.slots || null) : null,
)

const previewDocuments = computed(() => {
  if (!grouped.value) return []

  const documents = new Map()

  for (const row of rows.value) {
    const key = normalizeGroupValue(row.group)

    if (key === '') continue
    if (!documents.has(key)) {
      if (documents.size >= 3) continue
      documents.set(key, { key, group: String(row.group).trim(), signers: [] })
    }

    documents.get(key).signers.push(row.name || row.email || '—')
  }

  return [...documents.values()]
})

const overfullText = computed(() => {
  const overfull = preview.value?.overfull ?? []

  if (!overfull.length) return ''

  const named = overfull.slice(0, 3).map((group) => `${isolate(group.group)} (${group.count})`).join(', ')

  return t('bulk_send.import.grouping.overfull', {
    count: overfull.length,
    max: props.grouping?.slots ?? 0,
    groups: overfull.length > 3 ? `${named}…` : named,
  }, overfull.length)
})

const readFile = (file) =>
  new Promise((resolve) => {
    if (!file) {
      resolve()

      return
    }

    const reader = new FileReader()

    reader.onload = () => {
      const contents = String(reader.result ?? '')

      // Appended rather than replacing. Somebody uploading a second file means
      // "and these too" — replacing would silently discard the first list.
      text.value = text.value.trim() ? `${text.value.trim()}\n${contents}` : contents
      resolve()
    }

    reader.onerror = () => resolve()

    reader.readAsText(file)
  })

// Every dropped file, not just the first. Dropping three exports and being
// given one, with no word about the other two, is the same silent loss the
// rest of this panel is built to rule out.
//
// Strictly one at a time: readers finish out of order, and two of them
// appending to the same snapshot of the textarea would lose whichever list
// resolved first.
const readFiles = async (files) => {
  const all = Array.from(files ?? [])

  // A spreadsheet is the likeliest thing to be dragged here, and `accept` only
  // guards the file picker — a dropped .xlsx would be read as text and paste a
  // screenful of mojibake over the user's list. Refused by name instead, which
  // says what went wrong, rather than parsed into hundreds of invalid rows.
  const readable = all.filter((file) => TEXTUAL.test(file.name || ''))
  const rejected = all.filter((file) => !readable.includes(file))

  if (rejected.length) {
    alert.error(t('bulk_send.import.unsupported_file', {
      names: rejected.map((file) => file.name).join(', '),
    }))
  }

  for (const file of readable) {
    await readFile(file)
  }
}

const onFileChange = (event) => {
  readFiles(event.target?.files)
  // Cleared so re-choosing the same file fires change again.
  if (event.target) event.target.value = ''
}

// `dragleave` also fires when the pointer crosses onto a child of the drop
// zone, which strobes the highlight off and on as the user moves over the
// icon and the buttons inside it. Only a leave that lands outside the zone
// entirely is a real one.
const onDragLeave = (event) => {
  if (event.currentTarget?.contains(event.relatedTarget)) return

  dragging.value = false
}

const onDrop = (event) => {
  dragging.value = false
  readFiles(event.dataTransfer?.files)
}

const downloadTemplate = () => {
  const blob = new Blob(
    [recipientCsvTemplate(['email', 'name', 'phone'], props.formFields)],
    { type: 'text/csv;charset=utf-8;' },
  )
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = t('bulk_send.import.template_filename')
  link.click()

  // Deferred: revoking in the same tick races the browser's own read of the
  // blob and some engines cancel the download outright.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

// Strips exactly what cannot be used and nothing else.
//
// It runs the same parser the summary counts with, rather than a second
// lookalike regex, so the badge really does reach zero. A line carrying both
// a good and a bad address is rewritten rather than dropped — discarding a
// valid recipient to tidy up an invalid one is the silent loss this panel
// exists to prevent.
const removeInvalid = () => {
  // A sheet is judged by the same parser that read it, cell by cell. The
  // forgiving parser below would strip the header, which carries no address —
  // taking the column mapping with it — and would mistake a row for a list of
  // people the moment one of the value columns holds an address of its own,
  // which a form asking for a billing address routinely does.
  if (sheet.value) {
    const lines = text.value.split(/\r?\n/)
    const heading = lines.findIndex((line) => line.trim() !== '')
    const keep = new Set(
      sheet.value.rows.filter((row) => isValidEmail(row.email)).map((row) => row.row),
    )

    text.value = lines
      .filter((_, index) => index === heading || keep.has(index + 1))
      .join('\n')

    return
  }

  const cleaned = text.value
    .split(/\r?\n/)
    .map((line) => {
      if (line.trim() === '') return null

      // Split first: one line can carry several people, and parsing it whole
      // would judge a pasted To: field by its last address alone.
      const rows = splitRecipientsOnLine(line).map(parseRecipientLine).filter(Boolean)
      const kept = rows.filter((row) => isValidEmail(row.email))

      if (!kept.length) return null

      // Untouched when the whole line survives, so formatting the user chose —
      // extra columns, spacing, a phone number — is preserved.
      if (kept.length === rows.length) return line

      return kept
        .map((row) => (row.name ? `${row.name} <${row.email}>` : row.email))
        .join(', ')
    })
    .filter((line) => line !== null)

  text.value = cleaned.join('\n')
}
</script>
