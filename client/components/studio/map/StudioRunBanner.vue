<template>
  <div class="run-banner" :class="{ 'is-compact': compact }" :data-finished="finished ? 'true' : 'false'" :data-in-answer="inAnswer ? 'true' : 'false'" data-testid="studio-run-banner">
    <UIcon
      :name="finished ? 'i-heroicons-check-circle' : 'i-heroicons-arrow-path'"
      class="h-4 w-4 shrink-0"
      :class="finished ? 'text-emerald-600' : 'text-brand-600 motion-safe:animate-spin'"
      aria-hidden="true"
    />
    <!-- Another request's run says what it is; the one in the answer line
         already does there, so here it is only the colours' legend. -->
    <p v-if="!inAnswer" class="min-w-0 flex-1 truncate text-sm text-ink-800" :title="requestText(run.instruction)">
      <!-- Only the phase is announced (once, when the run ends), not every count. -->
      <span class="font-semibold text-ink-900" role="status">{{ finished ? t('studio.run_banner.finished') : t('studio.run_banner.running') }}</span>
      <span class="text-ink-500"> · </span>
      <span dir="auto">{{ requestText(run.instruction) }}</span>
    </p>
    <p class="flex shrink-0 items-center gap-3 text-sm tabular-nums text-ink-700" :class="{ 'flex-1': inAnswer }">
      <span v-if="!finished">{{ t('studio.run_banner.done', { done: formatCount(counts?.done ?? 0), total: formatCount(counts?.total ?? 0) }) }}</span>
      <span v-for="grade in ['green', 'yellow', 'red']" :key="grade" class="inline-flex items-center gap-1">
        <UIcon :name="GRADE_META[grade].icon" class="h-4 w-4" :class="tone[grade]" aria-hidden="true" />
        <span class="sr-only">{{ t(`studio.grades.${grade}.label`) }}:</span>
        {{ formatCount(counts?.[grade] ?? 0) }}
      </span>
    </p>
    <UButton
      v-if="!inAnswer"
      :to="{ name: 'studio-runs-id', params: { id: run.id } }"
      color="neutral"
      variant="outline"
      size="xs"
      trailing-icon="i-heroicons-arrow-left"
      :ui="{ trailingIcon: 'ltr:-scale-x-100' }"
      :label="finished ? t('studio.run_banner.review') : t('studio.run_banner.open')"
    />
    <UButton
      v-if="finished"
      color="neutral"
      variant="ghost"
      size="xs"
      icon="i-heroicons-x-mark"
      :aria-label="t('studio.run_banner.dismiss')"
      @click="emit('dismiss')"
    />
  </div>
</template>

<script setup>
/**
 * The request running over the library, in one line above the map, while
 * its forms turn to their grades. The counts are the legend for the colours.
 * When the answer line shows the same request, it owns the request's status
 * and its way on, and this line keeps only the counts.
 */
import { GRADE_META } from '~/lib/studio/run'
import { count as formatNumberLocal, requestText } from '~/lib/studio/format'

defineProps({
  run: { type: Object, required: true },
  counts: { type: Object, default: null },
  finished: { type: Boolean, default: false },
  /** The answer line shows this run. */
  inAnswer: { type: Boolean, default: false },
  /** Inside the answer line, under the request's own status: the counts alone, without a frame. */
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['dismiss'])

const { t, locale } = useI18n()
const tone = { green: 'text-emerald-600', yellow: 'text-amber-600', red: 'text-red-600' }

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>

<style scoped>
.run-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.875rem;
  border: 1px solid var(--color-brand-200);
  border-radius: var(--radius-lg, 12px);
  background: var(--color-brand-50);
  padding: 0.5rem 0.75rem;
}

.run-banner[data-finished='true'] {
  border-color: var(--color-ink-200);
  background: var(--color-white, #fff);
}

.run-banner.is-compact {
  border: 0;
  background: transparent;
  padding: 0;
}
</style>
