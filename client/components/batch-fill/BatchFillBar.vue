<template>
  <div
    ref="bar"
    class="batch-fill-bar sticky bottom-4 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-ink-100 bg-white px-3 py-2.5 shadow-[0_8px_24px_-12px_rgb(21_21_28/0.25)]"
    data-testid="batch-fill-bar"
  >
    <!-- Editing the list: what is unsaved, undo, and the one way out each way. -->
    <template v-if="mode === 'edit'">
      <p
        class="min-w-0 flex-1 basis-full text-sm text-ink-700 sm:basis-0"
        role="status"
      >
        {{ dirty ? $t('batch_fill.bar.unsaved') : $t('batch_fill.bar.no_changes') }}
      </p>
      <div class="flex items-center gap-1">
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-uturn-left"
          class="batch-fill-press min-h-11 min-w-11"
          :disabled="!canUndo"
          :aria-label="$t('batch_fill.bar.undo')"
          :title="$t('batch_fill.bar.undo_hint')"
          @click="$emit('undo')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-uturn-right"
          class="batch-fill-press min-h-11 min-w-11"
          :disabled="!canRedo"
          :aria-label="$t('batch_fill.bar.redo')"
          @click="$emit('redo')"
        />
      </div>
      <UButton
        color="neutral"
        variant="outline"
        size="lg"
        class="batch-fill-press"
        :label="$t('batch_fill.bar.discard')"
        @click="$emit('discard')"
      />
      <UButton
        color="primary"
        size="lg"
        class="batch-fill-press flex-1 justify-center sm:flex-none"
        icon="i-heroicons-check"
        :loading="saving"
        :disabled="!dirty"
        :label="$t('batch_fill.bar.save_list')"
        data-testid="batch-fill-save-list"
        @click="$emit('save')"
      />
    </template>

    <!-- A run: how far it has got, and what can still be done about it. -->
    <template v-else-if="mode === 'run'">
      <div
        class="min-w-0 flex-1 basis-full sm:basis-0"
        role="status"
      >
        <p class="text-sm font-medium text-ink-900">
          {{ runLine }}
        </p>
        <p
          v-if="reconnecting"
          class="mt-0.5 flex items-center gap-1.5 text-sm text-ink-600"
          data-testid="batch-fill-reconnecting"
        >
          <UIcon
            name="i-heroicons-signal-slash"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ $t('batch_fill.bar.reconnecting') }}
        </p>
        <div
          class="batch-fill-progress mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-100"
          role="progressbar"
          :aria-valuenow="progress.done"
          aria-valuemin="0"
          :aria-valuemax="progress.total"
          :aria-label="$t('batch_fill.bar.progress_label')"
        >
          <div
            class="batch-fill-progress__fill h-full rounded-full ltr:origin-left rtl:origin-right"
            :class="run?.status === 'paused' ? 'bg-amber-500' : 'bg-brand-500'"
            :style="{ transform: `scaleX(${fraction})` }"
          />
        </div>
      </div>
      <UButton
        v-if="run?.status === 'paused' && run?.pause_reason !== 'invite_cap'"
        color="primary"
        size="lg"
        class="batch-fill-press"
        :label="run?.pause_reason === 'form_changed' ? $t('batch_fill.bar.recheck_and_continue') : $t('batch_fill.bar.continue')"
        @click="$emit('resume-run')"
      />
      <UButton
        v-if="active"
        color="neutral"
        variant="outline"
        size="lg"
        class="batch-fill-press"
        :label="$t('batch_fill.bar.stop_run')"
        data-testid="batch-fill-stop"
        @click="$emit('cancel-run')"
      />
      <UButton
        v-else
        color="primary"
        size="lg"
        class="batch-fill-press flex-1 justify-center sm:flex-none"
        icon="i-heroicons-arrow-path"
        :label="$t('batch_fill.bar.new_round')"
        data-testid="batch-fill-new-round"
        @click="$emit('new-round')"
      />
    </template>

    <!-- A round being set up: what is ticked, what it adds up to, and the check. -->
    <template v-else>
      <div
        class="min-w-0 flex-1 basis-full sm:basis-0"
        role="status"
        aria-live="polite"
      >
        <button
          v-if="errorRows > 0"
          type="button"
          class="batch-fill-press inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-red-700 underline underline-offset-4"
          data-testid="batch-fill-jump-error"
          @click="$emit('jump-error')"
        >
          <UIcon
            name="i-heroicons-exclamation-circle"
            class="size-4"
            aria-hidden="true"
          />
          {{ $t('batch_fill.bar.rows_with_errors', { count: errorRows }, errorRows) }}
          <span class="text-ink-600">· {{ $t('batch_fill.bar.jump_to_first') }}</span>
        </button>
        <p
          v-else-if="selectedCount === 0"
          class="text-sm text-ink-500"
        >
          {{ $t('batch_fill.bar.tick_rows') }}
        </p>
        <dl
          v-else
          class="flex flex-wrap items-baseline gap-x-4 gap-y-0.5"
        >
          <div class="flex items-baseline gap-1.5">
            <dt class="sr-only">
              {{ $t('batch_fill.bar.selected_label') }}
            </dt>
            <dd class="text-sm font-semibold text-ink-900">
              {{ $t('batch_fill.bar.selected', { count: selectedCount }, selectedCount) }}
            </dd>
          </div>
          <div
            v-for="total in totals"
            :key="total.field.id"
            class="flex min-w-0 items-baseline gap-1.5"
          >
            <dt class="truncate text-xs text-ink-500">
              {{ total.field.name }}
            </dt>
            <dd class="text-sm font-semibold text-ink-900">
              <bdi class="tabular-nums">{{ formatNumber(total.sum) }}</bdi>
            </dd>
          </div>
          <div
            v-if="hiddenCount > 0"
            class="text-xs text-ink-500"
          >
            <dt class="sr-only">
              {{ $t('batch_fill.bar.hidden_label') }}
            </dt>
            <dd>{{ $t('batch_fill.bar.hidden', { count: hiddenCount }, hiddenCount) }}</dd>
          </div>
        </dl>
      </div>

      <UButton
        color="neutral"
        variant="outline"
        size="lg"
        class="batch-fill-press"
        icon="i-heroicons-document-magnifying-glass"
        :disabled="selectedCount === 0"
        :label="$t('batch_fill.bar.preview')"
        data-testid="batch-fill-preview"
        @click="$emit('preview')"
      />
      <UButton
        color="primary"
        size="lg"
        class="batch-fill-press flex-1 justify-center sm:flex-none"
        :icon="planLocked ? 'i-heroicons-lock-closed' : 'i-heroicons-check-badge'"
        :loading="checking"
        :disabled="!planLocked && selectedCount === 0"
        :label="planLocked ? $t('batch_fill.bar.upgrade') : $t('batch_fill.bar.check_and_create')"
        data-testid="batch-fill-check"
        @click="$emit(planLocked ? 'upgrade' : 'check')"
      />
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isRunActive, runProgress } from '~/lib/batch-fill/runs.js'

/**
 * The tab's one control surface, always in reach at the bottom: while setting
 * up a round it counts what is ticked and what it adds up to and offers the
 * check; while editing the list it saves or discards; during a run it shows
 * how far the run has got.
 */
const props = defineProps({
  mode: { type: String, default: 'round' },
  selectedCount: { type: Number, default: 0 },
  hiddenCount: { type: Number, default: 0 },
  totals: { type: Array, default: () => [] },
  errorRows: { type: Number, default: 0 },
  checking: { type: Boolean, default: false },
  planLocked: { type: Boolean, default: false },
  dirty: { type: Boolean, default: false },
  canUndo: { type: Boolean, default: false },
  canRedo: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  run: { type: Object, default: null },
  // Polling the run failed; it goes on on the server, and the page keeps trying.
  reconnecting: { type: Boolean, default: false },
})

defineEmits(['preview', 'check', 'upgrade', 'jump-error', 'cancel-run', 'resume-run', 'new-round', 'save', 'discard', 'undo', 'redo'])

const { t, locale } = useI18n()

const progress = computed(() => runProgress(props.run))
const active = computed(() => isRunActive(props.run))
const fraction = computed(() => (progress.value.total ? progress.value.done / progress.value.total : 0))

const runLine = computed(() => {
  const run = props.run
  if (!run) return ''
  const { created, total, failed } = progress.value
  if (run.status === 'paused') {
    if (run.pause_reason === 'invite_cap' && run.resume_at) {
      const time = new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
        hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem',
      }).format(new Date(run.resume_at))
      return t('batch_fill.bar.paused_invite_cap', { created, total, time }, created)
    }
    return t(`batch_fill.bar.paused.${run.pause_reason || 'other'}`, { created, total }, created)
  }
  if (active.value) return t('batch_fill.bar.running', { created, total }, created)
  if (run.status === 'cancelled') return t('batch_fill.bar.cancelled', { created, total }, created)
  return failed > 0
    ? t('batch_fill.bar.done_with_failures', { created, failed })
    : t('batch_fill.bar.done', { created }, created)
})

function formatNumber(value) {
  return new Intl.NumberFormat(locale.value === 'he' ? 'he-IL' : 'en-US', { maximumFractionDigits: 2 }).format(value)
}

// The bar's height is measured and reserved as scroll padding, so a field the
// keyboard scrolls into view never settles underneath it (as on bulk send).
const bar = ref(null)
let observer = null

const applyScrollPadding = () => {
  if (!bar.value) return
  const height = Math.round(bar.value.getBoundingClientRect().height)
  document.documentElement.style.scrollPaddingBottom = `${height + 24}px`
}

onMounted(() => {
  applyScrollPadding()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(applyScrollPadding)
  observer.observe(bar.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  document.documentElement.style.scrollPaddingBottom = ''
})
</script>

<style scoped>
.batch-fill-progress__fill {
  transition: transform var(--dur-slow) var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .batch-fill-progress__fill {
    transition: none;
  }
}
</style>
