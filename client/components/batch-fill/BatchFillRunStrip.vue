<template>
  <section
    v-if="run"
    class="rounded-xl border px-4 py-3"
    :class="tone"
    :aria-label="$t('batch_fill.strip.label')"
    data-testid="batch-fill-run-strip"
  >
    <div class="flex flex-wrap items-start gap-x-4 gap-y-3">
      <UIcon
        :name="icon"
        class="mt-0.5 size-5 shrink-0"
        :class="iconTone"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold text-ink-900">
          {{ headline }}
        </p>
        <p
          v-if="detail"
          class="mt-0.5 text-sm text-ink-600"
        >
          {{ detail }}
        </p>
        <p
          v-if="run.created_by?.name"
          class="mt-0.5 text-xs text-ink-500"
        >
          {{ $t('batch_fill.strip.by', { name: run.created_by.name }) }}
        </p>
      </div>
      <div
        v-if="finished"
        class="flex flex-wrap items-center gap-2"
      >
        <UButton
          v-if="progress.created > 0"
          color="primary"
          variant="solid"
          class="batch-fill-press min-h-11"
          icon="i-heroicons-archive-box-arrow-down"
          :loading="zipBusy"
          :label="$t('batch_fill.strip.download_zip')"
          data-testid="batch-fill-zip"
          @click="$emit('zip')"
        />
        <UButton
          v-if="progress.created > 0"
          color="neutral"
          variant="outline"
          class="batch-fill-press min-h-11"
          icon="i-heroicons-table-cells"
          :to="{ name: 'forms-slug-show-submissions', params: { slug: formSlug } }"
          :label="$t('batch_fill.strip.open_responses')"
        />
        <UButton
          v-if="progress.failed > 0"
          color="error"
          variant="outline"
          class="batch-fill-press min-h-11"
          icon="i-heroicons-arrow-path"
          :loading="retrying"
          :label="$t('batch_fill.strip.retry_failed', { count: progress.failed }, progress.failed)"
          data-testid="batch-fill-retry"
          @click="$emit('retry-failed')"
        />
      </div>
    </div>
    <p
      v-if="zipError"
      class="mt-2 text-sm text-red-700"
      role="alert"
    >
      {{ zipError }}
    </p>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { isRunActive, numberRange, runProgress } from '~/lib/batch-fill/runs.js'

/**
 * Where a run ends up: how many responses were created and which numbers they
 * got, one archive of every PDF, the way to the responses, and the rows that
 * failed with a way to try them again.
 */
const props = defineProps({
  run: { type: Object, default: null },
  formSlug: { type: String, default: '' },
  zipBusy: { type: Boolean, default: false },
  zipError: { type: String, default: '' },
  retrying: { type: Boolean, default: false },
})

defineEmits(['zip', 'retry-failed'])

const { t } = useI18n()

const progress = computed(() => runProgress(props.run))
const range = computed(() => numberRange(props.run))
const finished = computed(() => !isRunActive(props.run))

const headline = computed(() => {
  const { created, failed, total } = progress.value
  if (props.run?.status === 'paused') return t(`batch_fill.strip.paused.${props.run.pause_reason || 'other'}`)
  if (!finished.value) return t('batch_fill.strip.running', { total }, total)
  if (props.run?.status === 'cancelled') return t('batch_fill.strip.cancelled', { created }, created)
  if (failed > 0) return t('batch_fill.strip.partial', { created, failed })
  return t('batch_fill.strip.done', { created }, created)
})

const detail = computed(() => {
  if (!range.value) return ''
  return range.value.from === range.value.to
    ? t('batch_fill.strip.number', { number: range.value.from })
    : t('batch_fill.strip.numbers', { from: range.value.from, to: range.value.to })
})

const tone = computed(() => {
  if (props.run?.status === 'paused') return 'border-amber-200 bg-amber-50'
  if (progress.value.failed > 0 && finished.value) return 'border-red-200 bg-red-50/60'
  if (finished.value && props.run?.status === 'completed') return 'border-green-200 bg-green-50/70'
  return 'border-ink-100 bg-white'
})

const icon = computed(() => {
  if (props.run?.status === 'paused') return 'i-heroicons-pause-circle'
  if (!finished.value) return 'i-heroicons-arrow-path'
  if (progress.value.failed > 0) return 'i-heroicons-exclamation-triangle'
  return 'i-heroicons-check-circle'
})

const iconTone = computed(() => {
  if (props.run?.status === 'paused') return 'text-amber-700'
  if (!finished.value) return 'text-brand-600'
  if (progress.value.failed > 0) return 'text-red-700'
  return 'text-green-700'
})
</script>
