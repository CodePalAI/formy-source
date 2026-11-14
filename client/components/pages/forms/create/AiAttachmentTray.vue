<template>
  <div v-if="items.length || refusal" class="ai-attachments">
    <!--
      A refusal belongs above the files, not beside the one that caused it.
      The common case is dropping six files at a three-file tier, where four of
      them failed for the same reason and four copies of that reason is noise.
    -->
    <p
      v-if="refusal"
      class="ai-attachments__refusal flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800"
      role="alert"
      data-testid="ai-attachments-refusal"
    >
      <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{{ refusalMessage }}</span>
      <UButton
        v-if="refusal.key === 'limit' && targetPlan"
        color="warning"
        variant="link"
        size="xs"
        class="-my-1 shrink-0 px-1"
        :label="t('forms.create.ai.attachments.upgrade')"
        data-testid="ai-attachments-upgrade"
        @click="emit('upgrade')"
      />
    </p>

    <ul v-if="items.length" class="ai-attachments__list" :aria-label="t('forms.create.ai.attachments.list_label')">
      <li
        v-for="item in rows"
        :key="item.localId"
        class="ai-attachments__item"
        :class="item.status === 'error'
          ? 'border-red-200 bg-red-50/70'
          : (item.status === 'uploading' ? 'ai-attachments__item--pending' : '')"
        :data-testid="`ai-attachment-${item.status}`"
      >
        <span class="ai-attachments__icon" :class="item.status === 'error' ? 'text-red-700' : ''" aria-hidden="true">
          <UIcon v-if="item.status === 'uploading'" name="i-heroicons-arrow-path" class="size-4 animate-spin" />
          <UIcon v-else-if="item.status === 'error'" name="i-heroicons-exclamation-circle" class="size-4" />
          <UIcon v-else :name="iconFor(item)" class="size-4" />
        </span>

        <span class="ai-attachments__meta">
          <!--
            `dir="auto"` per filename: a Hebrew name and an English one sit in
            the same list, and a shared direction reorders one of them. It
            decides the *base* direction though, which decides alignment too,
            so an English name left its row flush-left under a right-aligned
            size line. The stylesheet pins alignment back to the list's own
            direction and leaves ordering and truncation to the name's.
          -->
          <span class="ai-attachments__name" dir="auto" :title="item.name">
            <span class="ai-attachments__stem">{{ item.stem }}</span>
            <span v-if="item.ext" class="ai-attachments__ext">{{ item.ext }}</span>
          </span>
          <span class="ai-attachments__size" :class="item.status === 'error' ? 'text-red-700' : ''">
            <template v-if="item.status === 'error'">{{ errorFor(item) }}</template>
            <template v-else-if="item.status === 'uploading'">{{ t('forms.create.ai.attachments.uploading') }}</template>
            <template v-else>{{ formatBytes(item.size) }}</template>
          </span>
        </span>

        <!--
          A failed upload the author can only delete is a slot of their tier cap
          spent on a file that never arrived, and a file they have to go and
          find again. The file is still held; this sends it once more.
        -->
        <button
          v-if="item.status === 'error'"
          type="button"
          class="ai-attachments__retry"
          :aria-label="t('forms.create.ai.attachments.retry_file', { name: item.name })"
          data-testid="ai-attachment-retry"
          @click="emit('retry', item.localId)"
        >
          <UIcon name="i-heroicons-arrow-path" class="size-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="ai-attachments__remove"
          :aria-label="t('forms.create.ai.attachments.remove', { name: item.name })"
          data-testid="ai-attachment-remove"
          @click="emit('remove', item.localId)"
        >
          <UIcon name="i-heroicons-x-mark" class="size-4" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <!--
      Only once something is attached. Stated before the first file it would be
      a rule about a thing nobody had done yet; stated after the third, at a
      three-file tier, it is the answer to "can I add more?".
    -->
    <p v-if="items.length" class="ai-attachments__count" data-testid="ai-attachments-count">
      {{ isFull
        ? t('forms.create.ai.attachments.full', { count: limit })
        : t('forms.create.ai.attachments.count', { used: items.length, limit }) }}
    </p>

    <!--
      Everything above reports itself in colour and motion: a spinner, a red
      row, an icon that changes. A screen reader sees none of it, so attaching
      three files announced nothing at all and one that failed announced
      nothing either - the retry button simply appeared.

      The in-flight message is deliberately countless. Phrasing it as "N files
      uploading" rewrites this region every time one lands, and each rewrite is
      another interruption. One line on the way out, one on the way in.
    -->
    <p class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="ai-attachments-live">
      {{ liveMessage }}
    </p>
  </div>
</template>

<script setup>
/**
 * The files riding along with an AI request.
 *
 * Deliberately a list and not a gallery. Thumbnails would be prettier and
 * would answer a question nobody has: the author picked these files seconds
 * ago and knows what is in them. What they cannot see is whether each one
 * arrived, which is what every row here leads with.
 *
 * Shared by the create composer and the editor assistant so a file behaves the
 * same in both.
 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  limit: { type: Number, default: 3 },
  isFull: { type: Boolean, default: false },
  refusal: { type: Object, default: null },
  targetPlan: { type: String, default: null },
})
const emit = defineEmits(['remove', 'retry', 'upgrade'])

const { t } = useI18n()

/**
 * What went wrong with one file, in the most specific terms available.
 *
 * A failure the author can act on - a picture the browser cannot decode - is
 * worth its own sentence. A server error already arrives as prose. Everything
 * else falls back to the generic line, which is better than an error code.
 */
function errorFor(item) {
  if (item.errorKey) return t(`forms.create.ai.attachments.${item.errorKey}`)

  return item.error || t('forms.create.ai.attachments.failed')
}

/**
 * Each row with its name already split, rather than splitting it twice per
 * row inside the template on every render.
 */
const rows = computed(() => props.items.map((item) => {
  const { stem, tail } = splitName(item.name)

  return { ...item, stem, ext: tail }
}))

const refusalMessage = computed(() => (
  props.refusal ? t(`forms.create.ai.attachments.${props.refusal.key}`, props.refusal.params || {}) : ''
))

/**
 * The state of the batch, for anyone who cannot see it.
 *
 * Reports only the two moments that matter - uploads started, uploads
 * finished - and names the failures, since a count of successes hides them.
 * The refusal above carries `role="alert"` and speaks for itself, so it is not
 * repeated here.
 */
const liveMessage = computed(() => {
  if (!props.items.length) return ''
  if (props.items.some(item => item.status === 'uploading')) {
    return t('forms.create.ai.attachments.live_uploading')
  }

  const failed = props.items.filter(item => item.status === 'error')
  const ready = props.items.length - failed.length
  if (failed.length) {
    return t('forms.create.ai.attachments.live_failed', { count: failed.length, names: failed.map(item => item.name).join(', ') })
  }

  return t('forms.create.ai.attachments.live_ready', { count: ready })
})

function iconFor(item) {
  const mimeType = item.mimeType || ''
  if (mimeType.startsWith('image/')) return 'i-heroicons-photo'
  if (mimeType === 'application/pdf') return 'i-heroicons-document-text'
  if (mimeType.includes('spreadsheet') || ['text/csv', 'text/tab-separated-values'].includes(mimeType)) return 'i-heroicons-table-cells'
  if (mimeType.includes('presentation')) return 'i-heroicons-presentation-chart-bar'
  if (['text/plain', 'text/markdown', 'text/html', 'application/rtf'].includes(mimeType)) return 'i-heroicons-document-text'
  return 'i-heroicons-document'
}

/**
 * A filename split so the extension survives truncation.
 *
 * Only a short, alphanumeric final segment counts - `.pdf`, `.docx`, `.jpeg` -
 * so a name whose last dot is part of the title ("דוח רבעוני 2024.3 סופי")
 * keeps its ending in the part that may be trimmed rather than pinning half a
 * sentence open.
 */
function splitName(name) {
  const text = String(name || '')
  const dot = text.lastIndexOf('.')

  if (dot <= 0 || dot === text.length - 1) return { stem: text, tail: '' }

  const tail = text.slice(dot)

  return /^\.[A-Za-z0-9]{1,8}$/.test(tail)
    ? { stem: text.slice(0, dot), tail }
    : { stem: text, tail: '' }
}

/**
 * Rounded to whole units above a megabyte.
 *
 * "2.4MB" and "2MB" carry the same information to someone deciding whether a
 * scan is the heavy one, and the decimal is one more thing to read in a row
 * that is already three things.
 */
function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value >= 1024 * 1024) return `${Math.round(value / (1024 * 1024))}MB`
  return `${Math.max(1, Math.round(value / 1024))}KB`
}
</script>

<style scoped>
.ai-attachments {
  display: grid;
  gap: 0.5rem;
}

.ai-attachments__list {
  display: grid;
  gap: 0.375rem;
}

.ai-attachments__item {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-ink-200);
  background: var(--color-surface-muted);
  padding: 0.5rem 0.625rem;
}

/* Dashed while in flight: the row is a placeholder for a file the server has
   not confirmed, and the border says so without a second label. */
.ai-attachments__item--pending {
  border-style: dashed;
}

.ai-attachments__icon {
  display: flex;
  height: 1.75rem;
  width: 1.75rem;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-ink-500);
}

.ai-attachments__meta {
  display: grid;
  min-width: 0;
  flex: 1 1 auto;
  gap: 0.0625rem;
}

.ai-attachments__name {
  display: flex;
  min-width: 0;
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  line-height: 1.25rem;
  color: var(--color-ink-900);
}

/*
 * The extension never truncates.
 *
 * Trimming the end of `Summer_Camp_Registration_Form_2024_Final_v3_signed.pdf`
 * takes the `.pdf` with it, leaving a row that no longer says what kind of file
 * it is - the one thing the author is checking when they glance at the list.
 * The stem gives way instead, which is how every file manager does it.
 */
.ai-attachments__stem {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.ai-attachments__ext {
  white-space: nowrap;
  flex: none;
}

/* Alignment follows the list; ordering and truncation follow the name. */
[dir='rtl'] .ai-attachments__name {
  text-align: right;
  justify-content: flex-start;
}

[dir='ltr'] .ai-attachments__name {
  text-align: left;
  justify-content: flex-start;
}

.ai-attachments__size {
  font-size: var(--text-xs);
  line-height: 1rem;
  color: var(--color-ink-500);
}

.ai-attachments__remove {
  display: flex;
  /* 36px: a delete control on a phone, not a 16px glyph between two lines of
     text that is easy to hit by accident and hard to hit on purpose. */
  height: 2.25rem;
  width: 2.25rem;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  color: var(--color-ink-400);
  transition: color var(--dur) var(--ease-out), background-color var(--dur) var(--ease-out);
}

.ai-attachments__remove:hover {
  background: var(--color-ink-100);
  color: var(--color-ink-800);
}

.ai-attachments__remove:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

/* Sized and weighted exactly like remove: the two sit side by side, and a pair
   of adjacent controls at different sizes reads as one of them being an
   afterthought. */
.ai-attachments__retry {
  display: flex;
  height: 2.25rem;
  width: 2.25rem;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  color: var(--color-ink-400);
  transition: color var(--dur) var(--ease-out), background-color var(--dur) var(--ease-out);
}

.ai-attachments__retry:hover {
  background: var(--color-ink-100);
  color: var(--color-ink-800);
}

.ai-attachments__retry:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.ai-attachments__refusal {
  text-align: start;
}

.ai-attachments__count {
  font-size: var(--text-xs);
  line-height: 1rem;
  color: var(--color-ink-500);
}
</style>
