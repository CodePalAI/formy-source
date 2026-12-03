<template>
  <UModal
    v-model:open="isOpen"
    :title="title"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div class="space-y-4">
        <div
          v-if="loading && !bulkSend"
          class="space-y-2"
          aria-busy="true"
        >
          <USkeleton class="h-16 w-full rounded-xl" />
          <USkeleton class="h-40 w-full rounded-xl" />
        </div>

        <template v-else-if="bulkSend">
          <dl
            class="grid gap-2"
            :class="cells.length > 3 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'"
          >
            <div
              v-for="cell in cells"
              :key="cell.key"
              class="rounded-xl border border-ink-200 bg-white p-3"
            >
              <dt class="text-xs text-ink-500">
                {{ cell.label }}
              </dt>
              <dd
                class="mt-0.5 text-lg font-semibold tabular-nums"
                :class="cell.tone"
              >
                {{ cell.value }}
              </dd>
            </div>
          </dl>

          <!--
            The failure reason is the whole point of opening a failed batch,
            and it is the one thing a summary count cannot carry.
          -->
          <UAlert
            v-if="failureMessage"
            :color="failureIsPause ? 'warning' : 'error'"
            variant="subtle"
            :icon="failureIsPause ? 'i-heroicons-pause-circle' : 'i-heroicons-exclamation-circle'"
            :title="failureIsPause ? $t('bulk_send.detail.paused_title') : $t('bulk_send.detail.failure_title')"
            :description="failureMessage"
          />

          <div class="flex flex-wrap items-center gap-2">
            <div
              class="flex gap-1 rounded-lg bg-ink-100 p-1"
              role="group"
              :aria-label="$t('bulk_send.detail.filter_label')"
            >
              <button
                v-for="option in filterOptions"
                :key="option.key"
                type="button"
                :aria-pressed="filter === option.key"
                class="rounded-md px-2.5 py-1 text-xs font-medium t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                :class="filter === option.key ? 'bg-white text-ink-900 shadow-xs' : 'text-ink-500 hover:text-ink-700'"
                @click="filter = option.key"
              >
                {{ option.label }}
              </button>
            </div>

            <div class="ms-auto flex items-center gap-1">
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-heroicons-arrow-down-tray"
                :label="$t('bulk_send.detail.export')"
                :disabled="!recipients.length"
                @click="exportCsv"
              />
              <UButton
                v-if="canRetry"
                color="primary"
                variant="subtle"
                size="xs"
                icon="i-heroicons-arrow-path"
                :loading="retrying"
                data-testid="bulk-detail-retry"
                @click="emit('retry', bulkSend)"
              >
                {{ $t('bulk_send.retry') }}
                <ProTag v-if="planLocked" feature="bulk_send" :allowed="false" :interactive="false" />
              </UButton>
            </div>
          </div>

          <ul
            v-if="filtered.length"
            class="max-h-80 divide-y divide-ink-100 overflow-y-auto rounded-xl border border-ink-200 bg-white"
            data-testid="bulk-detail-recipients"
          >
            <li
              v-for="recipient in visible"
              :key="recipient.id"
              class="flex items-start gap-3 px-3 py-2.5"
            >
              <UIcon
                :name="statusIcon(recipient.status)"
                class="mt-0.5 h-4 w-4 shrink-0"
                :class="statusTone(recipient.status)"
                aria-hidden="true"
              />

              <span class="min-w-0 flex-1">
                <!--
                  A grouped document is named by its group, then the rows it
                  was built from, then its people in signing order and where
                  each of them stands. "Sent" alone says nothing about which
                  of three owners has signed.
                -->
                <template v-if="isGroupDocument(recipient)">
                  <span class="block truncate text-sm text-ink-900">
                    <bdi>{{ groupTitle(recipient) }}</bdi>
                  </span>
                  <span
                    v-if="rowsLabel(recipient)"
                    class="block text-xs text-ink-500"
                  >{{ rowsLabel(recipient) }}</span>
                  <ol
                    v-if="chainFor(recipient).length"
                    class="mt-1 space-y-0.5"
                    :aria-label="$t('bulk_send.detail.chain_label')"
                    data-testid="bulk-detail-chain"
                  >
                    <li
                      v-for="(step, index) in chainFor(recipient)"
                      :key="index"
                      class="flex flex-wrap items-baseline gap-x-1.5 text-xs"
                      :class="step.status === 'skipped' ? 'text-ink-400' : 'text-ink-700'"
                    >
                      <span class="tabular-nums text-ink-500">{{ index + 1 }}.</span>
                      <span
                        v-if="step.label"
                        class="text-ink-500"
                      ><bdi>{{ step.label }}</bdi>:</span>
                      <span v-if="step.status === 'skipped'">{{ $t('signing.timeline.detail.skipped') }}</span>
                      <template v-else>
                        <bdi
                          v-if="step.name"
                          class="font-medium text-ink-800"
                        >{{ step.name }}</bdi>
                        <span
                          v-if="step.name && step.email"
                          aria-hidden="true"
                        >·</span>
                        <bdi
                          v-if="step.email"
                          dir="ltr"
                        >{{ step.email }}</bdi>
                        <span
                          v-if="step.shared_email"
                          class="rounded bg-ink-100 px-1.5 text-ink-600"
                          data-testid="bulk-detail-shared-email"
                        >{{ $t('signing.timeline.shared_email') }}</span>
                        <span
                          v-if="chainStatusLabel(step.status)"
                          class="inline-flex items-center gap-0.5 font-medium"
                          :class="chainTone(step.status)"
                        >
                          <UIcon
                            :name="chainIcon(step.status)"
                            class="h-3.5 w-3.5 self-center"
                            aria-hidden="true"
                          />
                          {{ chainStatusLabel(step.status) }}
                        </span>
                      </template>
                    </li>
                  </ol>
                </template>
                <template v-else>
                  <span
                    v-if="recipient.name"
                    class="block truncate text-sm text-ink-900"
                  >{{ recipient.name }}</span>
                  <span
                    class="block truncate text-xs text-ink-500"
                    dir="ltr"
                    :style="{ textAlign: isRtl ? 'right' : 'left' }"
                  >{{ recipient.email }}</span>
                  <span
                    v-if="recipient.status === 'skipped' && rowsLabel(recipient)"
                    class="block text-xs text-ink-500"
                  >{{ rowsLabel(recipient) }}</span>
                </template>
                <!--
                  The per-recipient error, verbatim. "3 failed" tells the owner
                  something went wrong; "mailbox does not exist" tells them
                  which of their addresses to fix. A document the row check
                  kept back says so, with the reason it gave before sending.
                -->
                <span
                  v-if="recipient.status === 'skipped' && notSentReason(recipient)"
                  class="mt-0.5 block break-words text-xs text-ink-700"
                  data-testid="bulk-detail-not-sent"
                >{{ $t('bulk_send.detail.not_sent', { reason: notSentReason(recipient) }) }}</span>
                <span
                  v-else-if="recipient.error && recipient.status !== 'skipped'"
                  class="mt-0.5 block break-words text-xs text-red-600"
                >{{ recipient.error }}</span>
              </span>

              <UBadge
                :color="statusColor(recipient.status)"
                variant="subtle"
                size="sm"
                :label="$t(`bulk_send.detail.status.${recipient.status}`)"
              />
            </li>
          </ul>

          <!--
            Said out loud rather than left as a list that quietly stops. A
            scroller that ends without explanation reads as a batch that was
            smaller than it is.
          -->
          <p
            v-if="hiddenCount"
            class="text-center text-xs text-ink-500"
          >
            {{ $t('bulk_send.detail.truncated', { count: hiddenCount }, hiddenCount) }}
          </p>

          <p
            v-if="!filtered.length"
            class="rounded-xl border border-ink-200 bg-white px-4 py-10 text-center text-sm text-ink-500"
          >
            {{ $t('bulk_send.detail.no_matches') }}
          </p>
        </template>
      </div>
    </template>

    <template #footer>
      <div class="flex justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          :label="$t('bulk_send.detail.close')"
          @click="isOpen = false"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * One batch, recipient by recipient.
 *
 * A batch is almost never opened because it went well. It is opened because
 * some of it did not, and the questions are always the same two: which of my
 * people did not get this, and why. Both are answered per row rather than in
 * aggregate, and the whole thing exports so the chasing can happen outside
 * this screen.
 */
import { ref, computed, watch } from 'vue'
import { recipientsToCsv } from '~/lib/bulk-send/recipients'
import ProTag from '~/components/app/ProTag.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  bulkSend: { type: Object, default: null },
  recipients: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  retrying: { type: Boolean, default: false },
  planLocked: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'retry'])

const { t } = useI18n()
const { isRtl } = useAppDirection()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

/**
 * `failure_reason` carries two different kinds of value: a sentence lifted off
 * a caught exception, and a machine code the server writes for the outcomes it
 * recognises (`invite_cap`, `plan_limit`, `release_failed`). Printed straight
 * into the alert, the second kind reached the owner as the literal word
 * "plan_limit" where the explanation belonged.
 *
 * Known codes are translated; anything else falls through unchanged, because
 * an exception message is still far better than nothing.
 */
const KNOWN_FAILURE_REASONS = ['invite_cap', 'plan_limit', 'release_failed']

const failureMessage = computed(() => {
  const reason = props.bulkSend?.failure_reason
  if (!reason) return ''

  return KNOWN_FAILURE_REASONS.includes(reason)
    ? t(`bulk_send.detail.failure_reason.${reason}`)
    : reason
})

/**
 * A batch paused on the hourly invite cap is not a failure — it resumes on its
 * own. Dressing that up as a red "something went wrong" alert told an owner
 * their send had broken when it was working exactly as designed.
 */
const failureIsPause = computed(() => props.bulkSend?.status === 'paused')

const filter = ref('all')

const title = computed(
  () => props.bulkSend?.name || props.bulkSend?.form?.title || t('bulk_send.untitled'),
)

const grouped = computed(() => !!props.bulkSend?.group_by_label)

const isGroupDocument = (recipient) => grouped.value && !!recipient?.group_key

const groupTitle = (recipient) => t('bulk_send.detail.group_value', {
  column: props.bulkSend.group_by_label,
  value: recipient.group_key,
})

const rowsLabel = (recipient) => {
  const rows = [...(recipient?.source_rows ?? [])].sort((a, b) => a - b)

  if (!rows.length) return ''
  if (rows.length === 1) return t('bulk_send.row_check.rows_one', { row: rows[0] })

  const contiguous = rows.every((row, index) => index === 0 || row === rows[index - 1] + 1)

  return contiguous
    ? t('bulk_send.row_check.rows_range', { from: rows[0], to: rows[rows.length - 1] })
    : t('bulk_send.row_check.rows_list', { rows: rows.join(', ') })
}

// The live round once the document exists; before that (still queued, or
// kept back) the people it was built for, without a standing.
const chainFor = (recipient) => {
  if (Array.isArray(recipient?.chain)) return recipient.chain

  return (recipient?.signers ?? []).map((signer) => ({
    label: null,
    name: signer.name ?? null,
    email: signer.email ?? null,
    status: null,
    shared_email: false,
  }))
}

const CHAIN_STATUSES = ['done', 'next', 'waiting', 'declined', 'expired', 'bounced']

const chainStatusLabel = (status) =>
  CHAIN_STATUSES.includes(status) ? t(`bulk_send.detail.chain_status.${status}`) : ''

const chainIcon = (status) =>
  ({
    done: 'i-heroicons-check-circle',
    next: 'i-heroicons-envelope',
    waiting: 'i-heroicons-clock',
    declined: 'i-heroicons-x-circle',
    expired: 'i-heroicons-clock',
    bounced: 'i-heroicons-exclamation-triangle',
  })[status] ?? 'i-heroicons-clock'

const chainTone = (status) =>
  ({
    done: 'text-green-700',
    next: 'text-brand-700',
    declined: 'text-red-700',
    bounced: 'text-red-700',
  })[status] ?? 'text-ink-500'

// The stored sentence is preferred: it carries the specifics (which row,
// which step) the code alone does not. Without it, only the codes that need
// no specifics can still be put into words.
const PLAIN_NOT_SENT_CODES = ['invalid_email', 'missing_group_value', 'routes_nowhere']

const notSentReason = (recipient) => {
  if (recipient?.error) return recipient.error

  return PLAIN_NOT_SENT_CODES.includes(recipient?.error_code)
    ? t(`bulk_send.row_check.issue.${recipient.error_code}`)
    : ''
}

const cells = computed(() => [
  {
    key: 'total',
    // A grouped batch is counted in documents: one per group, however many
    // people sign it.
    label: grouped.value ? t('bulk_send.documents_stat') : t('bulk_send.recipients'),
    value: props.bulkSend?.total_recipients ?? 0,
    tone: 'text-ink-900',
  },
  {
    key: 'sent',
    label: t('bulk_send.detail.sent'),
    value: props.bulkSend?.sent_count ?? 0,
    tone: 'text-ink-900',
  },
  {
    key: 'failed',
    label: t('bulk_send.detail.failed'),
    value: props.bulkSend?.failed_count ?? 0,
    tone: (props.bulkSend?.failed_count ?? 0) > 0 ? 'text-red-600' : 'text-ink-900',
  },
  ...((props.bulkSend?.skipped_count ?? 0) > 0
    ? [{
        key: 'skipped',
        label: t('bulk_send.detail.filter.skipped'),
        value: props.bulkSend.skipped_count,
        tone: 'text-ink-900',
      }]
    : []),
])

const counts = computed(() => ({
  all: props.recipients.length,
  sent: props.recipients.filter((recipient) => recipient.status === 'sent').length,
  failed: props.recipients.filter((recipient) => recipient.status === 'failed').length,
  pending: props.recipients.filter((recipient) => recipient.status === 'pending').length,
  skipped: props.recipients.filter((recipient) => recipient.status === 'skipped').length,
}))

const filterOptions = computed(() =>
  ['all', 'sent', 'failed', 'pending', 'skipped']
    // A "failed" tab on a batch with no failures is a tab that answers
    // nothing; only "all" is always worth showing.
    .filter((key) => key === 'all' || counts.value[key] > 0)
    .map((key) => ({
      key,
      label: `${t(`bulk_send.detail.filter.${key}`)} (${counts.value[key]})`,
    })),
)

// A filter is only meaningful for the batch it was chosen on. Carried into
// the next one it selects a bucket that no longer has a button, and the
// screen answers "no matches" for a batch where nothing is wrong at all.
watch(
  () => [props.modelValue, props.bulkSend?.id],
  () => {
    filter.value = 'all'
  },
)

const filtered = computed(() =>
  filter.value === 'all'
    ? props.recipients
    : props.recipients.filter((recipient) => recipient.status === filter.value),
)

/**
 * How many rows the list is willing to lay out.
 *
 * A batch can carry five thousand recipients, and five thousand rows inside a
 * scroller costs more to render than the modal is worth. The cap is generous
 * enough that an ordinary batch never meets it, and the full set is one
 * export away — which is where anyone auditing thousands of rows was always
 * going to end up.
 */
const RENDER_LIMIT = 500

const visible = computed(() => filtered.value.slice(0, RENDER_LIMIT))

const hiddenCount = computed(() => Math.max(0, filtered.value.length - RENDER_LIMIT))

const canRetry = computed(
  () => (props.bulkSend?.failed_count ?? 0) > 0 || counts.value.pending > 0,
)

// `opened` and `completed` only exist for fill batches, and they are the two
// the owner opened this modal to find. Left out, vue-i18n renders the key path
// and both fall through to the neutral clock — pixel-identical to `pending`,
// on the one screen whose job is telling them apart.
const statusColor = (status) =>
  ({
    sent: 'success',
    completed: 'success',
    opened: 'info',
    failed: 'error',
    pending: 'neutral',
    skipped: 'neutral',
  })[status] ?? 'neutral'

const statusIcon = (status) =>
  ({
    sent: 'i-heroicons-check-circle',
    completed: 'i-heroicons-check-badge',
    opened: 'i-heroicons-eye',
    failed: 'i-heroicons-x-circle',
    pending: 'i-heroicons-clock',
    skipped: 'i-heroicons-minus-circle',
  })[status] ?? 'i-heroicons-clock'

const statusTone = (status) =>
  ({
    sent: 'text-green-600',
    completed: 'text-green-600',
    opened: 'text-blue-600',
    failed: 'text-red-600',
  })[status] ?? 'text-ink-400'

const exportCsv = () => {
  // A grouped batch exports a line per document, with its group, the rows it
  // came from and everyone it was addressed to, so chasing a document means
  // finding the apartment, not the first owner on it.
  const csv = grouped.value
    ? recipientsToCsv(
        props.recipients.map((recipient) => ({
          group: recipient.group_key,
          rows: (recipient.source_rows ?? []).join(' '),
          signers: chainFor(recipient).map((signer) => signer.email).filter(Boolean).join('; '),
          status: recipient.status,
          error: recipient.error,
        })),
        ['group', 'rows', 'signers', 'status', 'error'],
      )
    : recipientsToCsv(
        props.recipients.map((recipient) => ({
          email: recipient.email,
          name: recipient.name,
          status: recipient.status,
          error: recipient.error,
        })),
      )

  // A BOM so Excel opens Hebrew names as Hebrew rather than as mojibake,
  // which is the default for a UTF-8 CSV on a Hebrew Windows install.
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = `${(title.value || 'bulk-send').replace(/[^\p{L}\p{N}_-]+/gu, '-')}.csv`
  link.click()

  // Deferred: revoking in the same tick races the browser's own read of the
  // blob and some engines cancel the download outright.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>
