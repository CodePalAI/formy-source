<template>
  <ol class="space-y-5">
    <li
      v-for="entry in displayItems"
      :key="entry.id"
      class="relative min-w-0"
      :data-testid="`ai-prompt-${entry.id}`"
    >
      <div class="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <UBadge
          color="neutral"
          variant="subtle"
          size="sm"
        >
          {{ typeLabel(entry.type) }}
        </UBadge>
        <UBadge
          :color="statusColor(entry.status)"
          variant="subtle"
          size="sm"
        >
          {{ statusLabel(entry.status) }}
        </UBadge>

        <!--
          How we know this request belongs to this form. Shown on every row
          rather than only the uncertain ones: a reader who sees the grade only
          when something is wrong learns to skip it, and then reads an
          unlabelled lead as a record.
        -->
        <UBadge
          :color="gradeMeta(entry).color"
          variant="subtle"
          size="sm"
          :class="gradeMeta(entry).class"
          :title="gradeMeta(entry).hint"
          :data-testid="`ai-grade-${entry.id}`"
        >
          <UIcon
            :name="gradeMeta(entry).icon"
            class="size-3"
            aria-hidden="true"
          />
          {{ gradeMeta(entry).label }}
        </UBadge>

        <UBadge
          v-if="entry.refunded"
          color="warning"
          variant="subtle"
          size="sm"
          :data-testid="`ai-refund-${entry.id}`"
        >
          {{ refundLabel(entry.refunded.reason) }}
        </UBadge>
        <UBadge
          v-else-if="entry.charged === false"
          color="neutral"
          variant="subtle"
          size="sm"
          :title="t('admin.backoffice.form_view.ai_uncharged_hint')"
        >
          {{ t('admin.backoffice.form_view.ai_uncharged') }}
        </UBadge>

        <span class="grow" />

        <time
          v-if="entry.created_at"
          :datetime="entry.created_at"
          class="font-mono text-xs text-neutral-500"
          dir="ltr"
        >
          {{ formatRecordDateTime(entry.created_at) }}
        </time>
        <span
          v-if="entry.duration_ms !== null && entry.duration_ms !== undefined"
          class="font-mono text-xs text-neutral-400"
          dir="ltr"
          :title="t('admin.backoffice.form_view.ai_duration_hint')"
        >{{ formatDuration(entry.duration_ms) }}</span>
      </div>

      <div class="space-y-3">
        <div class="flex justify-end">
          <div class="max-w-[92%] rounded-2xl rounded-se-md bg-primary-600 px-4 py-3 text-white shadow-sm shadow-primary-950/10 sm:max-w-[82%]">
            <p class="mb-1 text-xs font-semibold text-primary-100">
              {{ t('admin.backoffice.form_view.ai_conversation_user') }}
            </p>
            <p
              :id="`ai-prompt-text-${entry.id}`"
              class="whitespace-pre-wrap break-words text-sm leading-6"
              :class="!showFull && isLong(entry.prompt) && !isExpanded(entry.id) ? 'line-clamp-4' : ''"
              data-testid="ai-prompt-text"
            >
              {{ entry.prompt }}
            </p>
            <ul
              v-if="entry.attachments?.length"
              class="mt-3 space-y-2 border-t border-white/20 pt-3"
            >
              <li
                v-for="attachment in entry.attachments"
                :key="`${entry.id}-${attachment.id}`"
                class="flex flex-wrap items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-xs text-white/90 ring-1 ring-white/15"
              >
                <UIcon
                  :name="attachmentIcon(attachment.mime_type)"
                  class="size-4 shrink-0 text-white/80"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1 truncate font-medium">{{ attachment.name || t('admin.backoffice.form_view.ai_attachment_unnamed') }}</span>
                <span
                  v-if="attachment.size"
                  class="font-mono text-white/70"
                  dir="ltr"
                >{{ formatAttachmentSize(attachment.size) }}</span>
                <button
                  v-if="attachment.available"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-semibold text-primary-700 transition hover:bg-primary-50 disabled:cursor-wait disabled:opacity-70"
                  :aria-label="t('admin.backoffice.form_view.ai_attachment_open_label', { name: attachment.name })"
                  :disabled="isOpening(entry.id, attachment.id)"
                  @click="openAttachment(entry, attachment)"
                >
                  <UIcon
                    :name="isOpening(entry.id, attachment.id) ? 'i-heroicons-arrow-path' : 'i-heroicons-arrow-down-tray'"
                    class="size-3.5"
                    :class="isOpening(entry.id, attachment.id) ? 'animate-spin' : ''"
                    aria-hidden="true"
                  />
                  {{ t('admin.backoffice.form_view.ai_attachment_open') }}
                </button>
                <span
                  v-else
                  class="w-full text-white/75 sm:w-auto"
                >
                  {{ attachmentUnavailableReason(attachment) }}
                </span>
                <span
                  v-if="attachment.available && attachment.expires_at"
                  class="w-full text-white/70 sm:w-auto"
                >
                  {{ t('admin.backoffice.form_view.ai_attachment_expires_at', { date: formatRecordDateTime(attachment.expires_at) }) }}
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div
          v-if="hasAssistantReply(entry)"
          class="max-w-[94%] rounded-2xl rounded-ss-md border border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900 sm:max-w-[86%]"
          :data-testid="`ai-assistant-${entry.id}`"
        >
          <p class="mb-1 flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
            <UIcon
              name="i-heroicons-sparkles"
              class="size-3.5 text-primary-500"
              aria-hidden="true"
            />
            {{ t('admin.backoffice.form_view.ai_conversation_assistant') }}
          </p>
          <p
            v-if="entry.assistant.summary"
            class="whitespace-pre-wrap break-words text-sm leading-6 text-neutral-800 dark:text-neutral-200"
          >
            {{ entry.assistant.summary }}
          </p>
          <p
            v-if="entry.assistant.answer && entry.assistant.answer !== entry.assistant.summary"
            class="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-neutral-800 dark:text-neutral-200"
          >
            {{ entry.assistant.answer }}
          </p>
          <div
            v-if="entry.assistant.changes?.length"
            class="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-700"
          >
            <p class="text-xs font-semibold text-neutral-500">
              {{ t('admin.backoffice.form_view.ai_conversation_changes') }}
            </p>
            <ul class="mt-1 space-y-1 text-xs leading-5 text-neutral-700 dark:text-neutral-300">
              <li
                v-for="(change, index) in entry.assistant.changes"
                :key="`${entry.id}-change-${index}`"
                class="flex items-start gap-1.5"
              >
                <UIcon
                  :name="changeIcon(change.type)"
                  class="mt-0.5 size-3.5 shrink-0 text-neutral-400"
                  aria-hidden="true"
                />
                <span>{{ changeLabel(change) }}</span>
              </li>
            </ul>
          </div>
          <ul
            v-if="entry.assistant.limitations?.length"
            class="mt-3 space-y-1 border-t border-neutral-200 pt-3 text-xs leading-5 text-amber-800 dark:border-neutral-700 dark:text-amber-300"
          >
            <li
              v-for="limitation in entry.assistant.limitations"
              :key="limitation"
              class="flex items-start gap-1.5"
            >
              <UIcon
                name="i-heroicons-exclamation-circle"
                class="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{{ limitation }}</span>
            </li>
          </ul>
        </div>
      </div>

      <p
        v-if="entry.error"
        class="mt-2 text-xs text-rose-700 dark:text-rose-400"
        :data-testid="`ai-error-${entry.id}`"
      >
        {{ entry.error }}
      </p>

      <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
        <NuxtLink
          v-if="entry.actor?.email"
          :to="`/admin/lookup?identifier=${encodeURIComponent(entry.actor.email)}`"
          class="truncate text-primary-600 hover:underline dark:text-primary-400"
          :title="entry.actor.email"
        >
          {{ actorLabel(entry.actor) }}
        </NuxtLink>
        <span v-else>{{ t('admin.backoffice.form_view.ai_prompts_actor_unknown') }}</span>

        <span
          v-if="execution(entry)"
          :data-testid="`ai-prompt-execution-${entry.id}`"
        >{{ t('admin.backoffice.form_view.ai_prompts_execution_counts', execution(entry).counts) }}</span>

        <span
          v-if="entry.shared_block_ids > 0"
          :data-testid="`ai-shared-${entry.id}`"
        >{{ t(sharedBlocksKey(entry), { count: entry.shared_block_ids }) }}</span>

        <span v-if="entry.source_completion_id">{{ t('admin.backoffice.form_view.ai_from_document', { id: entry.source_completion_id }) }}</span>

        <template v-if="entry.import">
          <span
            v-if="entry.import.questions"
            :data-testid="`ai-import-questions-${entry.id}`"
          >{{ t('admin.backoffice.form_view.ai_import_questions', { count: entry.import.questions }) }}</span>
          <span
            v-if="entry.import.pages_total"
            :data-testid="`ai-import-pages-${entry.id}`"
          >{{ t('admin.backoffice.form_view.ai_import_pages', { read: entry.import.pages_read ?? 0, total: entry.import.pages_total }) }}</span>
          <span
            v-if="entry.import.over_limit"
            class="font-medium text-amber-700 dark:text-amber-400"
            :data-testid="`ai-import-over-limit-${entry.id}`"
          >{{ t('admin.backoffice.form_view.ai_import_over_limit', { fields: entry.import.fields, limit: entry.import.limit }) }}</span>
        </template>

        <span
          v-if="entry.plan_features?.field_limit"
          dir="ltr"
        >{{ t('admin.backoffice.form_view.ai_field_limit', { count: entry.plan_features.field_limit }) }}</span>

        <span
          class="font-mono text-neutral-400"
          dir="ltr"
        >#{{ entry.id }}</span>

        <button
          v-if="!showFull && isLong(entry.prompt)"
          type="button"
          class="font-medium text-primary-600 hover:underline dark:text-primary-400"
          :aria-expanded="isExpanded(entry.id)"
          :aria-controls="`ai-prompt-text-${entry.id}`"
          :data-testid="`ai-prompt-toggle-${entry.id}`"
          @click="toggle(entry.id)"
        >
          {{ t(isExpanded(entry.id)
            ? 'admin.backoffice.form_view.ai_prompts_show_less'
            : 'admin.backoffice.form_view.ai_prompts_show_more') }}
        </button>
      </div>
    </li>
  </ol>
</template>

<script setup>
import { computed, ref } from 'vue'
import { normalizeChatExecution } from '~/lib/forms/ai-chat-result'
import { formatRecordDateTime } from '~/lib/backoffice/forms.js'
import { backofficeApi } from '~/api/backoffice'

const props = defineProps({
  items: {
    type: Array,
    default: () => [],
  },
  showFull: {
    type: Boolean,
    default: false,
  },
  chronological: {
    type: Boolean,
    default: false,
  },
})

const { t } = useI18n()
const alert = useAlert()

const expanded = ref(new Set())
const openingAttachment = ref(null)

const STATUS_COLORS = {
  completed: 'neutral',
  processing: 'warning',
  pending: 'neutral',
  failed: 'error',
}

const TYPES = new Set(['form', 'fields', 'formula', 'form_chat', 'form_document'])
const STATUSES = new Set(['pending', 'processing', 'completed', 'failed'])
const REFUND_REASONS = new Set(['failure', 'no_change'])
const CHANGE_ICONS = {
  added: 'i-heroicons-plus-circle',
  updated: 'i-heroicons-pencil-square',
  removed: 'i-heroicons-minus-circle',
  moved: 'i-heroicons-arrows-up-down',
  logic: 'i-heroicons-share',
  refused: 'i-heroicons-lock-closed',
  settings: 'i-heroicons-adjustments-horizontal',
  notifications: 'i-heroicons-envelope',
}

const FILE_ICONS = [
  { match: mime => mime === 'application/pdf', icon: 'i-heroicons-document-text' },
  { match: mime => mime.startsWith('image/'), icon: 'i-heroicons-photo' },
  { match: mime => mime.includes('word') || mime.includes('officedocument'), icon: 'i-heroicons-document' },
]

const displayItems = computed(() => props.chronological ? [...props.items].reverse() : props.items)

/**
 * The four ways this row can be known to belong to this form, in descending
 * confidence. The middle two are the ones worth keeping apart: `matched` means
 * the form still carries blocks this request *produced*, which is the same
 * identifier rather than a similar one and so carries the weight of a recorded
 * link. `targeted` means the form still carries blocks this request was
 * *shown* — proof it was aimed here, and no evidence at all about what it
 * wrote, which is exactly what a failed generation leaves behind.
 */
const GRADES = {
  linked: { color: 'success', icon: 'i-heroicons-link' },
  matched: { color: 'primary', icon: 'i-heroicons-finger-print' },
  // `targeted` is painted from raw sky tokens rather than the `info` alias,
  // because this app maps `info` to `brand` — the same swatch as `primary`.
  // Through the alias the badge that means "we cannot show it wrote anything"
  // would be pixel-identical to the one that means "it wrote these fields",
  // which is the exact confusion this grade was added to end.
  targeted: {
    color: 'info',
    icon: 'i-heroicons-viewfinder-circle',
    class: 'bg-sky-100 text-sky-700 ring-sky-500/25 dark:bg-sky-900/50 dark:text-sky-300 dark:ring-sky-400/25',
  },
  possible: { color: 'warning', icon: 'i-heroicons-question-mark-circle' },
}

function gradeMeta(entry) {
  const grade = GRADES[entry.grade] ? entry.grade : 'possible'

  return {
    ...GRADES[grade],
    label: t(`admin.backoffice.form_view.ai_grade_${grade}`),
    hint: t(`admin.backoffice.form_view.ai_grade_${grade}_hint`),
  }
}

/**
 * `targeted` shares ids with the form because it was *given* them, every other
 * grade because it *produced* them. One neutral "shared fields" count for both
 * would let a request that demonstrably wrote nothing read as the author of two
 * of the form's fields, so the count names which it is.
 */
function sharedBlocksKey(entry) {
  return entry.grade === 'targeted'
    ? 'admin.backoffice.form_view.ai_shown_blocks'
    : 'admin.backoffice.form_view.ai_shared_blocks'
}

function typeLabel(type) {
  if (!TYPES.has(type)) return type || '—'
  return t(`admin.backoffice.form_view.ai_prompts_type_${type}`)
}

function statusLabel(status) {
  if (!STATUSES.has(status)) return status || '—'
  return t(`admin.backoffice.form_view.ai_prompts_status_${status}`)
}

function statusColor(status) {
  return STATUS_COLORS[status] || 'neutral'
}

function refundLabel(reason) {
  if (!REFUND_REASONS.has(reason)) return t('admin.backoffice.form_view.ai_refunded')
  return t(`admin.backoffice.form_view.ai_refunded_${reason}`)
}

function execution(entry) {
  return normalizeChatExecution(entry.execution || entry.metadata?.execution)
}

function actorLabel(actor) {
  if (actor?.name && actor?.email) return `${actor.name} · ${actor.email}`
  return actor?.name || actor?.email || t('admin.backoffice.form_view.ai_prompts_actor_unknown')
}

/**
 * Sub-second work is reported in milliseconds because that is the resolution
 * the difference lives at; anything longer rounds to seconds, where a reader
 * comparing two turns does not care about the last three digits.
 */
function formatDuration(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value)) return ''
  if (value < 1000) return `${Math.round(value)}ms`
  return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}s`
}

function formatAttachmentSize(size) {
  const bytes = Number(size) || 0
  const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
  if (bytes >= 1_000_000) return `${formatter.format(bytes / 1_000_000)} MB`
  if (bytes >= 1_000) return `${formatter.format(bytes / 1_000)} KB`
  return `${formatter.format(bytes)} B`
}

function attachmentIcon(mimeType) {
  const mime = String(mimeType || '')
  return FILE_ICONS.find(item => item.match(mime))?.icon || 'i-heroicons-paper-clip'
}

function attachmentUnavailableReason(attachment) {
  if (attachment?.purged_at) {
    return t('admin.backoffice.form_view.ai_attachment_purged_at', {
      date: formatRecordDateTime(attachment.purged_at),
    })
  }

  return t('admin.backoffice.form_view.ai_attachment_not_retained')
}

function attachmentKey(entryId, attachmentId) {
  return `${entryId}:${attachmentId}`
}

function isOpening(entryId, attachmentId) {
  return openingAttachment.value === attachmentKey(entryId, attachmentId)
}

function openAttachment(entry, attachment) {
  openingAttachment.value = attachmentKey(entry.id, attachment.id)
  backofficeApi.aiAttachmentLink(entry.id, attachment.id)
    .then((response) => {
      const url = response?.url || response?.data?.url
      if (!url) throw new Error('Missing attachment URL')
      // The file is served as a download. A link click is not a popup, so it
      // survives the blockers that stop `window.open` once a request has run.
      const link = document.createElement('a')
      link.href = url
      link.rel = 'noopener'
      link.download = attachment.name || ''
      document.body.appendChild(link)
      link.click()
      link.remove()
    })
    .catch(() => {
      alert.error(t('admin.backoffice.form_view.ai_attachment_open_failed'))
    })
    .finally(() => {
      openingAttachment.value = null
    })
}

function isLong(prompt) {
  return String(prompt || '').length > 320
}

function hasAssistantReply(entry) {
  return Boolean(
    entry?.assistant?.summary ||
    entry?.assistant?.answer ||
    entry?.assistant?.changes?.length ||
    entry?.assistant?.limitations?.length,
  )
}

function changeLabel(change) {
  const type = CHANGE_ICONS[change?.type] ? change.type : 'updated'
  return t(`admin.backoffice.form_view.ai_change_${type}`, {
    name: change?.name || t('admin.backoffice.form_view.fields_unnamed'),
  })
}

function changeIcon(type) {
  return CHANGE_ICONS[type] || CHANGE_ICONS.updated
}

function isExpanded(id) {
  return expanded.value.has(id)
}

function toggle(id) {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}
</script>
