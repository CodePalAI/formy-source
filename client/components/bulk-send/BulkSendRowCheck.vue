<template>
  <section
    class="overflow-hidden rounded-xl border border-ink-200 bg-white"
    aria-labelledby="bulk-row-check-title"
    data-testid="bulk-row-check"
  >
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 bg-ink-50/60 px-4 py-3">
      <div class="min-w-0">
        <h3
          id="bulk-row-check-title"
          ref="heading"
          tabindex="-1"
          class="text-sm font-semibold text-ink-900 focus:outline-none"
        >
          {{ $t('bulk_send.row_check.title') }}
        </h3>
        <p class="mt-0.5 text-xs text-ink-500">
          <template v-if="grouped">
            {{ $t('bulk_send.import.grouping.preview_documents', { count: summary.documents }, summary.documents) }}
            ·
            {{ $t('bulk_send.import.grouping.preview_signers', { count: summary.signers }, summary.signers) }}
          </template>
          <template v-else>
            {{ $t('bulk_send.row_check.intro') }}
          </template>
        </p>
      </div>

      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="summary.error"
          color="neutral"
          variant="ghost"
          size="md"
          class="min-h-11"
          icon="i-heroicons-arrow-down-circle"
          :label="$t('bulk_send.row_check.first_problem')"
          data-testid="bulk-row-check-first"
          @click="focusFirstError"
        />
        <UButton
          v-if="canDownload"
          color="neutral"
          variant="subtle"
          size="md"
          class="min-h-11"
          icon="i-heroicons-arrow-down-tray"
          :label="$t('bulk_send.row_check.download')"
          data-testid="bulk-row-check-download"
          @click="downloadFixes"
        />
      </div>
    </div>

    <!--
      Said once, politely, each time the check comes back: a screen reader
      user hears what the batch holds without walking the list.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ liveText }}
    </p>

    <div class="space-y-3 px-4 pt-3">
      <!--
        Toggles rather than tabs: each narrows the one list below, and
        pressing the pressed one again shows everything. Every chip carries
        an icon and a word as well as its colour.
      -->
      <div
        class="flex flex-wrap gap-2"
        role="group"
        :aria-label="$t('bulk_send.row_check.filter_label')"
      >
        <button
          v-for="chip in chips"
          :key="chip.key"
          type="button"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :class="filter === chip.key
            ? 'border-ink-900 bg-ink-900 text-white'
            : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-50'"
          :aria-pressed="filter === chip.key ? 'true' : 'false'"
          :data-testid="`bulk-row-check-chip-${chip.key}`"
          @click="toggle(chip.key)"
        >
          <UIcon
            :name="chip.icon"
            class="h-4 w-4 shrink-0"
            :class="filter === chip.key ? 'text-white' : chip.tone"
            aria-hidden="true"
          />
          <span>{{ $t(`bulk_send.row_check.chip.${chip.key}`) }}</span>
          <span class="font-semibold tabular-nums">{{ chip.count }}</span>
        </button>
      </div>

      <p
        v-if="allReady"
        class="flex items-center gap-1.5 text-sm text-ink-700"
        data-testid="bulk-row-check-all-ready"
      >
        <UIcon
          name="i-heroicons-check-circle"
          class="h-4 w-4 shrink-0 text-emerald-600"
          aria-hidden="true"
        />
        {{ $t('bulk_send.row_check.all_ready', { count: summary.documents }, summary.documents) }}
      </p>

      <!-- Notes about the batch as a whole rather than any one document. -->
      <ul
        v-if="batchIssues.length"
        class="space-y-2"
      >
        <li
          v-for="(issue, index) in batchIssues"
          :key="`${issue.code}-${index}`"
          class="flex items-start gap-2 rounded-lg border border-ink-200 bg-ink-50/70 px-3 py-2 text-xs text-ink-700"
          :data-testid="`bulk-row-check-batch-${issue.code}`"
        >
          <UIcon
            :name="severityIcon(issue.severity)"
            class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>
            <span class="sr-only">{{ $t(`bulk_send.row_check.severity.${issue.severity}`) }}: </span>{{ issueText(issue) }}
          </span>
        </li>
      </ul>

      <UInput
        v-if="documents.length > 8"
        v-model="search"
        :dir="fieldDir(search)"
        size="md"
        icon="i-heroicons-magnifying-glass"
        :placeholder="$t('bulk_send.step_review.filter')"
        :aria-label="$t('bulk_send.step_review.filter')"
        class="w-full sm:w-64"
      />
    </div>

    <p
      v-if="!filtered.length"
      class="px-4 py-8 text-center text-sm text-ink-500"
    >
      {{ search.trim() ? $t('bulk_send.step_review.no_matches') : $t('bulk_send.row_check.empty_filter') }}
    </p>

    <ol
      v-else
      class="mt-3 divide-y divide-ink-100 border-t border-ink-100"
      data-testid="bulk-review-list"
    >
      <li
        v-for="document in shown"
        :key="document.key"
        :ref="(el) => setItemRef(el, document.key)"
        tabindex="-1"
        class="px-4 py-3 focus:outline-none focus-visible:bg-brand-50/60"
        :data-status="document.status"
        :data-testid="`bulk-row-check-document-${document.key}`"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div class="min-w-0">
            <p class="truncate text-sm font-medium text-ink-900">
              <bdi>{{ documentTitle(document) }}</bdi>
            </p>
            <p
              v-if="singleEmail(document)"
              class="truncate text-xs text-ink-500"
              dir="ltr"
              :style="{ textAlign: isRtl ? 'right' : 'left' }"
            >
              {{ singleEmail(document) }}
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-3 text-xs">
            <span
              v-if="rowsLabel(document)"
              class="text-ink-500"
            >{{ rowsLabel(document) }}</span>
            <span
              class="inline-flex items-center gap-1 font-medium"
              :class="statusTone(document.status)"
            >
              <UIcon
                :name="statusIcon(document.status)"
                class="h-4 w-4"
                aria-hidden="true"
              />
              {{ $t(`bulk_send.row_check.status.${document.status}`) }}
            </span>
          </div>
        </div>

        <!--
          The round this document will run, in order. Only for a document
          with more than one step: a single signer is the title above.
        -->
        <ol
          v-if="document.signers.length > 1"
          class="mt-2 space-y-1"
          :aria-label="$t('bulk_send.row_check.chain_label')"
        >
          <li
            v-for="(signer, index) in document.signers"
            :key="index"
            class="flex flex-wrap items-baseline gap-x-1.5 text-xs"
            :class="signer.status === 'skipped' ? 'text-ink-400' : 'text-ink-700'"
          >
            <span class="tabular-nums text-ink-500">{{ signer.order ?? index + 1 }}.</span>
            <span
              v-if="signer.label"
              class="text-ink-500"
            >
              <bdi>{{ signer.label }}</bdi><template v-if="signer.optional">&nbsp;{{ $t('editor.signing.optional_suffix') }}</template>:
            </span>
            <span v-if="signer.status === 'skipped'">{{ $t('signing.timeline.detail.skipped') }}</span>
            <template v-else>
              <bdi
                v-if="signer.name"
                class="font-medium text-ink-800"
              >{{ signer.name }}</bdi>
              <span
                v-if="signer.name && signer.email"
                aria-hidden="true"
              >·</span>
              <bdi
                v-if="signer.email"
                dir="ltr"
              >{{ signer.email }}</bdi>
              <span v-if="!signer.name && !signer.email">—</span>
              <span
                v-if="signer.fixed"
                class="rounded bg-ink-100 px-1.5 text-xs text-ink-600"
              >{{ $t('bulk_send.row_check.fixed') }}</span>
              <span
                v-if="signer.action === 'cc'"
                class="text-ink-500"
              >({{ $t('editor.signing.action_cc') }})</span>
              <span
                v-if="signer.channel === 'sms'"
                class="text-ink-500"
              >{{ $t('bulk_send.row_check.by_sms') }}</span>
            </template>
          </li>
        </ol>

        <!--
          The values this document's copy will carry, against the people who
          sign it. A column that shifted by one looks exactly like a column
          that did not until it is read back here.
        -->
        <span
          v-if="valuesFor(document).length"
          class="mt-2 flex flex-wrap items-center gap-1"
          data-testid="bulk-review-recipient-values"
        >
          <span
            v-for="value in valuesFor(document)"
            :key="value.id"
            class="inline-flex max-w-full items-baseline gap-1 rounded-md bg-ink-50 px-1.5 py-0.5 text-xs text-ink-600"
          >
            <span class="shrink-0 text-ink-500">{{ value.label }}</span>
            <span class="truncate font-medium text-ink-800">{{ value.value }}</span>
          </span>
        </span>

        <ul
          v-if="document.issues?.length"
          class="mt-2 space-y-1"
        >
          <li
            v-for="(issue, index) in document.issues"
            :key="`${issue.code}-${index}`"
            class="flex items-start gap-1.5 text-xs"
            :class="severityTone(issue.severity)"
            :data-testid="`bulk-row-check-issue-${issue.code}`"
          >
            <UIcon
              :name="severityIcon(issue.severity)"
              class="mt-0.5 h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>
              <span class="sr-only">{{ $t(`bulk_send.row_check.severity.${issue.severity}`) }}: </span>{{ issueText(issue) }}
              <ULink
                v-if="issue.code === 'too_many_signers' && formSlug"
                :to="{ name: 'forms-slug-edit', params: { slug: formSlug } }"
                target="_blank"
                class="font-medium underline underline-offset-2"
              >{{ $t('bulk_send.step_form.configure_chain') }}</ULink>
            </span>
          </li>
        </ul>
      </li>
    </ol>

    <div
      v-if="filtered.length > shown.length"
      class="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-4 py-2"
    >
      <span class="text-xs text-ink-500">
        {{ $t('bulk_send.row_check.showing', { shown: shown.length, total: filtered.length }) }}
      </span>
      <UButton
        color="neutral"
        variant="ghost"
        size="md"
        class="min-h-11"
        :label="$t('bulk_send.row_check.show_more', { count: Math.min(PAGE, filtered.length - shown.length) })"
        data-testid="bulk-row-check-more"
        @click="limit += PAGE"
      />
    </div>

    <p
      v-if="preflight.documents_truncated"
      class="border-t border-ink-100 bg-ink-50/60 px-4 py-2 text-xs text-ink-500"
    >
      {{ $t('bulk_send.row_check.truncated', { count: documents.length }) }}
      <template v-if="canDownload">
        {{ $t('bulk_send.row_check.truncated_file') }}
      </template>
    </p>
  </section>
</template>

<script setup>
/**
 * The row check: what will happen to each document before anything is sent.
 *
 * Everything here is the server's verdict. The estimate runs the same check
 * the send does, so a document listed as ready is one the send accepts and a
 * document listed as not going out is never sent and never charged. The
 * screen only arranges it: counts to filter by, each document with its round
 * and its notes, and the rows to fix as a file the sender can open next to
 * their own.
 */
import { ref, computed, watch, nextTick } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import { rowsToFixCsv } from '~/lib/bulk-send/recipients'

const props = defineProps({
  preflight: { type: Object, required: true },
  // The form fields an uploaded sheet carries values for, to name each value
  // with its question.
  valueColumns: { type: Array, default: () => [] },
  // The import exactly as it was checked, for the file of rows to fix.
  sourceText: { type: String, default: '' },
  // Where the form's signing round is set up, for "add a signing step".
  formSlug: { type: String, default: null },
})

const { t } = useI18n()
const { isRtl } = useAppDirection()

const PAGE = 25

// The issue codes this screen has words for. Anything newer falls back to
// the server's own sentence rather than printing a key.
const KNOWN_ISSUES = new Set([
  'invalid_email',
  'duplicate_email',
  'signer_email_missing',
  'too_many_signers',
  'missing_group_value',
  'routes_nowhere',
  'phone_unparseable',
  'phone_missing_for_sms',
  'shared_email',
  'duplicate_signer',
  'group_values_conflict',
  'optional_signer_skipped',
  'otp_sms_for_shared_email',
  'same_address_all_steps',
])

const filter = ref(null)
const search = ref('')
const limit = ref(PAGE)

const summary = computed(() => ({
  documents: 0,
  signers: 0,
  ready: 0,
  warning: 0,
  error: 0,
  ...(props.preflight?.summary ?? {}),
}))

const grouped = computed(() => !!props.preflight?.grouping?.enabled)
const documents = computed(() => props.preflight?.documents ?? [])
const batchIssues = computed(() => (props.preflight?.issues ?? []).filter((issue) => !issue.document))
const rowProblems = computed(() => props.preflight?.row_problems ?? [])

const canDownload = computed(() => rowProblems.value.length > 0 && props.sourceText.trim() !== '')

const allReady = computed(() =>
  summary.value.documents > 0 && summary.value.warning === 0 && summary.value.error === 0,
)

const chips = computed(() => [
  { key: 'ready', count: summary.value.ready, icon: 'i-heroicons-check-circle', tone: 'text-emerald-600' },
  { key: 'warning', count: summary.value.warning, icon: 'i-heroicons-exclamation-triangle', tone: 'text-amber-600' },
  { key: 'error', count: summary.value.error, icon: 'i-heroicons-x-circle', tone: 'text-red-600' },
])

const liveText = computed(() => t('bulk_send.row_check.live', {
  ready: summary.value.ready,
  warning: summary.value.warning,
  error: summary.value.error,
}))

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()

  return documents.value.filter((document) => {
    if (filter.value && document.status !== filter.value) return false
    if (!term) return true

    const haystack = [
      document.title,
      document.group,
      ...(document.signers ?? []).flatMap((signer) => [signer.name, signer.email]),
    ].filter(Boolean).join(' ').toLowerCase()

    return haystack.includes(term)
  })
})

const shown = computed(() => filtered.value.slice(0, limit.value))

watch([filter, search, () => props.preflight], () => {
  limit.value = PAGE
})

const toggle = (key) => {
  filter.value = filter.value === key ? null : key
}

const isolate = (value) => `\u2068${value}\u2069`

const issueParams = (issue) => {
  const params = { ...(issue.params ?? {}) }

  // Labels and headings are the sender's own words, in either direction.
  if (params.step !== undefined && params.step !== null) params.step = isolate(params.step)
  if (params.column !== undefined && params.column !== null) params.column = isolate(params.column)

  return params
}

const issueText = (issue) => {
  if (!KNOWN_ISSUES.has(issue.code)) return issue.message || issue.code

  const params = issueParams(issue)
  const text = t(`bulk_send.row_check.issue.${issue.code}`, params)

  if (issue.code !== 'too_many_signers') return text

  // Where the fix is: more signing steps on the form, as far as the plan
  // allows. The same three cases the server words.
  const planMax = params.plan_max ?? null
  const hint = planMax === null
    ? t('bulk_send.row_check.issue.too_many_signers_hint_unlimited')
    : planMax > (params.steps ?? 0)
      ? t('bulk_send.row_check.issue.too_many_signers_hint', { plan_max: planMax })
      : t('bulk_send.row_check.issue.too_many_signers_hint_plan_full', { plan_max: planMax })

  return `${text} ${hint}`
}

const documentTitle = (document) => {
  if (document.kind === 'group' && props.preflight?.grouping?.column_label && document.group) {
    return t('bulk_send.detail.group_value', {
      column: props.preflight.grouping.column_label,
      value: document.group,
    })
  }

  return document.title || t('bulk_send.row_check.untitled', { number: String(document.key ?? '').replace(/^d/, '') })
}

// The address under the title of a one-person document, unless the title
// already is the address.
const singleEmail = (document) => {
  if ((document.signers ?? []).length > 1) return null

  const email = document.signers?.[0]?.email ?? null

  return email && email !== document.title ? email : null
}

const rowsLabel = (document) => {
  const rows = [...(document.rows ?? [])].sort((a, b) => a - b)

  if (!rows.length) return document.kind === 'contact' ? t('bulk_send.row_check.from_contacts') : ''
  if (rows.length === 1) return t('bulk_send.row_check.rows_one', { row: rows[0] })

  const contiguous = rows.every((row, index) => index === 0 || row === rows[index - 1] + 1)

  return contiguous
    ? t('bulk_send.row_check.rows_range', { from: rows[0], to: rows[rows.length - 1] })
    : t('bulk_send.row_check.rows_list', { rows: rows.join(', ') })
}

const STATUS_ICONS = {
  ready: 'i-heroicons-check-circle',
  warning: 'i-heroicons-exclamation-triangle',
  error: 'i-heroicons-x-circle',
}

const STATUS_TONES = {
  ready: 'text-emerald-700',
  warning: 'text-amber-700',
  error: 'text-red-700',
}

const SEVERITY_ICONS = {
  error: 'i-heroicons-x-circle',
  warning: 'i-heroicons-exclamation-triangle',
  info: 'i-heroicons-information-circle',
}

const SEVERITY_TONES = {
  error: 'text-red-700',
  warning: 'text-amber-800',
  info: 'text-ink-600',
}

const statusIcon = (status) => STATUS_ICONS[status] ?? STATUS_ICONS.ready
const statusTone = (status) => STATUS_TONES[status] ?? STATUS_TONES.ready
const severityIcon = (severity) => SEVERITY_ICONS[severity] ?? SEVERITY_ICONS.info
const severityTone = (severity) => SEVERITY_TONES[severity] ?? SEVERITY_TONES.info

const valueLabels = computed(() => {
  const labels = new Map()

  props.valueColumns.forEach((field) => {
    if (field?.id) labels.set(field.id, field.name || field.id)
  })

  return labels
})

const valuesFor = (document) =>
  Object.entries(document?.prefill ?? {})
    .filter(([, value]) => value !== null && value !== undefined && `${value}` !== '')
    .map(([id, value]) => ({
      id,
      label: valueLabels.value.get(id) ?? id,
      value: Array.isArray(value) ? value.join(', ') : `${value}`,
    }))

const heading = ref(null)
const items = new Map()

const setItemRef = (el, key) => {
  if (el) items.set(key, el)
  else items.delete(key)
}

/**
 * Narrow to the documents that will not be sent and move focus to the first
 * one, so a keyboard or screen reader user lands on the problem rather than
 * hunting for it.
 */
const focusFirstError = () => {
  filter.value = 'error'
  search.value = ''

  return nextTick().then(() => {
    const first = shown.value[0]
    const target = first ? items.get(first.key) : null

    ;(target ?? heading.value)?.focus?.()
  })
}

defineExpose({ focusFirstError })

const downloadFixes = () => {
  const csv = rowsToFixCsv(props.sourceText, rowProblems.value, {
    rowHeading: t('bulk_send.row_check.column_row'),
    problemHeading: t('bulk_send.row_check.column_problem'),
    lineHeading: t('bulk_send.row_check.column_line'),
    describe: (problem) => (problem.issues ?? []).map((issue) => issueText(issue)).join('; '),
  })
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = t('bulk_send.row_check.download_file')
  link.click()

  // Deferred: revoking in the same tick races the browser's own read of the
  // blob and some engines cancel the download outright.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>
