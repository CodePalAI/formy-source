<template>
  <div class="lens-banner" :data-rolled-back="rolledBack ? 'true' : 'false'" data-testid="studio-run-lens">
    <UIcon
      :name="loading ? 'i-heroicons-arrow-path' : 'i-heroicons-map'"
      class="h-4 w-4 shrink-0 text-brand-600"
      :class="{ 'motion-safe:animate-spin': loading }"
      aria-hidden="true"
    />

    <!-- Which request is on the map, and when -->
    <p ref="titleEl" class="lens-title text-sm" tabindex="-1">
      <span class="font-semibold text-ink-900">{{ heading }}</span>
      <template v-if="run?.instruction">
        <span class="mx-1.5 text-ink-400" aria-hidden="true">·</span><span class="sr-only">, </span>
        <span class="truncate" dir="auto" :title="requestText(run.instruction)">{{ requestText(run.instruction) }}</span>
      </template>
    </p>

    <UBadge
      v-if="rolledBack"
      color="neutral"
      variant="subtle"
      size="md"
      icon="i-heroicons-arrow-uturn-left"
      class="shrink-0"
      data-testid="studio-run-lens-rolled-back"
    >
      {{ t('studio.lens.rolled_back') }}
    </UBadge>

    <p v-if="loading" class="shrink-0 text-sm text-ink-600">{{ t('studio.lens.loading') }}</p>
    <p v-else-if="gone" class="shrink-0 text-sm text-ink-700" data-testid="studio-run-lens-gone">{{ t('studio.lens.gone') }}</p>
    <p v-else-if="notFound" class="shrink-0 text-sm text-ink-700" role="alert">{{ t('studio.lens.not_found') }}</p>
    <p v-else-if="failed" class="flex shrink-0 items-center gap-2 text-sm text-red-800" role="alert">
      {{ t('studio.lens.error') }}
      <UButton color="neutral" variant="ghost" size="xs" icon="i-heroicons-arrow-path" :label="t('studio.lens.retry')" @click="emit('retry')" />
    </p>

    <!-- The legend: how many of each colour -->
    <p v-else-if="counts" class="lens-counts text-sm" data-testid="studio-run-lens-counts">
      <span v-for="grade in GRADES" :key="grade" class="inline-flex items-center gap-1">
        <UIcon :name="GRADE_META[grade].icon" class="h-4 w-4" :class="tone[grade]" aria-hidden="true" />
        <span class="sr-only">{{ t(`studio.grades.${grade}.label`) }}:</span>
        {{ formatCount(counts[grade] ?? 0) }}
      </span>
    </p>

    <div class="flex shrink-0 items-center gap-1">
      <UButton
        v-if="run?.id && !notFound"
        :to="{ name: 'studio-runs-id', params: { id: run.id } }"
        color="neutral"
        variant="ghost"
        size="xs"
        :label="t('studio.lens.open')"
      />
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-heroicons-x-mark"
        :label="t('studio.lens.exit')"
        data-testid="studio-run-lens-exit"
        @click="emit('exit')"
      />
    </div>

    <p class="sr-only" role="status">{{ announced }}</p>
  </div>
</template>

<script setup>
/**
 * A past request over the library, in one line above the map: which request
 * and when, whether it was undone, and how many of its documents came out in
 * each colour, the legend for the map below it. One button takes the map
 * back to the library as it is now.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { GRADE_META } from '~/lib/studio/run'
import { count as formatNumberLocal, requestText, shortDate } from '~/lib/studio/format'

const props = defineProps({
  /** The normalised run, once read. */
  run: { type: Object, default: null },
  /** `{ green, yellow, red, unchanged }`, once its documents are read. */
  counts: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  failed: { type: Boolean, default: false },
  /** The request is not there: only the way back is offered. */
  notFound: { type: Boolean, default: false },
  /** Its forms are no longer in the library: said, rather than four zeros. */
  gone: { type: Boolean, default: false },
})

const emit = defineEmits(['exit', 'retry'])

const { t, locale } = useI18n()

const GRADES = ['green', 'yellow', 'red', 'unchanged']
const tone = { green: 'text-emerald-600', yellow: 'text-amber-600', red: 'text-red-600', unchanged: 'text-ink-500' }

const rolledBack = computed(() => props.run?.status === 'rolled_back')
const when = computed(() => shortDate(props.run?.created_at, locale.value))

const heading = computed(() => (props.run?.created_at ? t('studio.lens.title', { date: when.value }) : t('studio.lens.title_plain')))

/** Said once the colours are on the map: which request, and how many of each colour. */
const announcement = computed(() => {
  if (!props.counts) return ''
  const parts = GRADES.map(grade => `${t(`studio.grades.${grade}.label`)}: ${formatCount(props.counts[grade] ?? 0)}`)
  const request = props.run?.instruction ? `, ${requestText(props.run.instruction)}` : ''
  const undone = rolledBack.value ? ` (${t('studio.lens.rolled_back')})` : ''
  return `${heading.value}${request}${undone}. ${t('studio.lens.shown')} ${parts.join(', ')}`
})

// Written a moment after the live region is in place, so it is read out also
// when the request's colours were already at hand.
const ANNOUNCE_DELAY_MS = 150
const announced = ref('')
let announceTimer = null
watch(announcement, (value) => {
  clearTimeout(announceTimer)
  announced.value = ''
  if (value) announceTimer = setTimeout(() => { announced.value = value }, ANNOUNCE_DELAY_MS)
}, { immediate: true })

onBeforeUnmount(() => clearTimeout(announceTimer))

const titleEl = ref(null)

/** Takes focus to the request's name as it opens on the map. */
function focusTitle() {
  titleEl.value?.focus()
}

defineExpose({ focusTitle })

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>

<style scoped>
.lens-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.875rem;
  border: 1px solid var(--color-ink-200);
  border-radius: var(--radius-lg, 12px);
  background: var(--color-white, #fff);
  padding: 0.5rem 0.75rem;
}

.lens-title {
  display: flex;
  min-width: 0;
  /* Narrow enough that the legend and the way out stay on its line at 1280. */
  flex: 1 1 9rem;
  align-items: baseline;
  color: var(--color-ink-800);
  white-space: nowrap;
}

.lens-counts {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-700);
}
</style>
