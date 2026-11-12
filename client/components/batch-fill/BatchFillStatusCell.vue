<template>
  <div
    class="batch-fill-status flex min-w-0 items-center gap-1.5 text-sm"
    :data-state="state"
  >
    <Transition
      name="batch-fill-check"
      mode="out-in"
    >
      <UIcon
        :key="state"
        :name="icon"
        class="size-4 shrink-0"
        :class="iconClass"
        aria-hidden="true"
      />
    </Transition>

    <template v-if="state === 'created'">
      <span class="font-medium text-ink-900">
        <bdi
          v-if="item.number"
          class="tabular-nums"
        >#{{ item.number }}</bdi>
        <span v-else>{{ $t('batch_fill.status.created') }}</span>
      </span>
      <span
        v-if="actions"
        class="ms-auto flex shrink-0 items-center"
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-document-arrow-down"
          class="batch-fill-press"
          :loading="pdfPending"
          :aria-label="$t('batch_fill.status.download_pdf', { number: item.number || '' })"
          @click.stop="$emit('pdf', item)"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-arrow-top-right-on-square"
          class="batch-fill-press"
          :to="responseLink"
          :aria-label="$t('batch_fill.status.open_response', { number: item.number || '' })"
          @click.stop
        />
      </span>
    </template>

    <template v-else-if="state === 'failed'">
      <span class="min-w-0 truncate text-red-700" :title="failure">{{ failure }}</span>
      <UButton
        v-if="!readOnly && actions"
        color="error"
        variant="ghost"
        size="xs"
        class="batch-fill-press ms-auto shrink-0"
        :label="$t('batch_fill.status.fix')"
        @click.stop="$emit('fix', row)"
      />
    </template>

    <span
      v-else-if="state === 'skipped'"
      class="min-w-0 truncate text-ink-500"
      :title="skippedReason"
    >{{ skippedReason }}</span>

    <span
      v-else-if="state === 'current'"
      class="text-ink-700"
    >{{ $t('batch_fill.status.creating') }}</span>

    <span
      v-else-if="state === 'pending'"
      class="text-ink-500"
    >{{ $t('batch_fill.status.waiting') }}</span>

    <span
      v-else-if="state === 'errors'"
      class="font-medium text-red-700"
    >{{ $t('batch_fill.status.errors', { count: errorCount }, errorCount) }}</span>

    <span
      v-else-if="state === 'expected'"
      class="text-ink-500"
    >
      <bdi class="tabular-nums">#{{ expected }}</bdi>
      {{ $t('batch_fill.status.expected') }}
    </span>

    <span
      v-else-if="state === 'last'"
      class="text-ink-600"
    >
      <bdi class="tabular-nums">{{ last.date }}</bdi>
      <template v-if="last.number">
        <span aria-hidden="true"> · </span>
        <bdi class="tabular-nums">#{{ last.number }}</bdi>
      </template>
    </span>

    <span
      v-else
      class="text-ink-500"
    >{{ $t('batch_fill.status.none_yet') }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { lastResponseLabel } from '~/lib/batch-fill/status.js'

/**
 * The status column, which carries the run: a row's last response, then its
 * expected number once it is ticked, then "waiting", "being created", and at
 * last the created number with its PDF and response, or the reason it failed.
 * Fixed width in the grid, so nothing shifts as rows change state.
 */
const props = defineProps({
  row: { type: Object, required: true },
  item: { type: Object, default: null },
  current: { type: Boolean, default: false },
  expected: { type: String, default: null },
  errorCount: { type: Number, default: 0 },
  formSlug: { type: String, default: '' },
  pdfPending: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  /** False where the cell sits inside another control (a phone card). */
  actions: { type: Boolean, default: true },
})

defineEmits(['pdf', 'fix'])

const { t, locale } = useI18n()

const last = computed(() => lastResponseLabel(props.row, locale.value))

const state = computed(() => {
  const item = props.item
  if (item) {
    if (item.status === 'created') return 'created'
    if (item.status === 'failed') return 'failed'
    if (item.status === 'skipped') return 'skipped'
    return props.current ? 'current' : 'pending'
  }
  if (props.errorCount > 0) return 'errors'
  if (props.expected) return 'expected'
  if (last.value) return 'last'
  return 'none'
})

const icon = computed(() => ({
  created: 'i-heroicons-check-circle-20-solid',
  failed: 'i-heroicons-exclamation-circle-20-solid',
  skipped: 'i-heroicons-minus-circle',
  current: 'i-heroicons-arrow-path',
  pending: 'i-heroicons-clock',
  errors: 'i-heroicons-exclamation-circle',
  expected: 'i-heroicons-hashtag',
  last: 'i-heroicons-document-check',
  none: 'i-heroicons-minus-small',
}[state.value]))

const iconClass = computed(() => ({
  created: 'text-green-700',
  failed: 'text-red-700',
  errors: 'text-red-700',
  skipped: 'text-ink-400',
  current: 'text-brand-600 batch-fill-spin',
  pending: 'text-ink-400',
  expected: 'text-ink-400',
  last: 'text-ink-400',
  none: 'text-ink-300',
}[state.value]))

const failure = computed(() => {
  const errors = props.item?.errors ?? {}
  const first = Object.values(errors).flat()[0]
  return first || t('batch_fill.status.failed')
})

const skippedReason = computed(() => {
  const first = Object.values(props.item?.errors ?? {}).flat()[0]
  return first || t('batch_fill.status.skipped')
})

const responseLink = computed(() => (props.item?.submission_id && props.formSlug
  ? { name: 'forms-slug-show-submissions', params: { slug: props.formSlug }, query: { view: props.item.submission_id } }
  : undefined))
</script>

<style scoped>
.batch-fill-check-enter-active {
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
}
.batch-fill-check-enter-from {
  opacity: 0;
  transform: scale(0.6);
}
.batch-fill-check-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
}
.batch-fill-check-leave-to {
  opacity: 0;
}

.batch-fill-spin {
  animation: batch-fill-spin 1s linear infinite;
}

@keyframes batch-fill-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .batch-fill-check-enter-active,
  .batch-fill-check-leave-active {
    transition: none;
  }
  .batch-fill-check-enter-from {
    transform: none;
  }
  .batch-fill-spin {
    animation-duration: 3s;
  }
}
</style>
