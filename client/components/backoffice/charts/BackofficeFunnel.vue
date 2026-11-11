<template>
  <ol
    v-if="hasData"
    class="divide-y divide-neutral-200 dark:divide-neutral-800"
  >
    <li
      v-for="(step, index) in computedSteps"
      :key="index"
      class="py-3 first:pt-0 last:pb-0"
    >
      <div class="flex items-start justify-between gap-3 text-sm">
        <div class="min-w-0">
          <p class="font-medium text-neutral-700 dark:text-neutral-200">
            {{ step.label }}
          </p>
          <p
            v-if="step.stageLabel"
            class="mt-0.5 text-xs text-neutral-500"
          >
            {{ step.stageLabel }}
          </p>
          <p
            v-if="step.hint"
            class="mt-0.5 text-xs text-neutral-400 dark:text-neutral-400"
          >
            {{ step.hint }}
          </p>
        </div>
        <div class="text-end shrink-0">
          <p class="font-mono text-neutral-900 dark:text-neutral-100">
            {{ step.value.toLocaleString('he-IL') }}
            <span class="text-xs text-neutral-500">({{ step.percent }}%)</span>
          </p>
          <p
            v-if="step.comparisonLabel"
            class="mt-0.5 text-xs"
            :class="step.comparisonTone"
          >
            {{ step.comparisonLabel }}
          </p>
        </div>
      </div>
      <div
        class="mt-2 h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden"
        aria-hidden="true"
      >
        <div
          class="h-full rounded-full"
          :style="{ width: `${step.width}%`, backgroundColor: colorAt(index) }"
        />
      </div>
    </li>
  </ol>
  <p
    v-else
    class="py-10 text-center text-sm text-neutral-500"
  >
    {{ emptyLabel }}
  </p>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  // [{ label, value, hint?, comparisonLabel?, comparisonTone? }]
  steps: { type: Array, default: () => [] },
  emptyLabel: { type: String, default: '' },
  // Either a `{percent}` template or a formatter. Prefer the formatter: a
  // translated template loses its placeholder, because vue-i18n interpolates
  // before the string ever reaches this component.
  stageLabel: { type: [String, Function], default: '{percent}%' },
})

const { colorAt } = useChartTheme()
const hasData = computed(() => props.steps.some((step) => Number(step.value || 0) > 0))

const formatStage = (percent) => (
  typeof props.stageLabel === 'function'
    ? props.stageLabel(percent)
    : String(props.stageLabel).replace('{percent}', percent)
)

const computedSteps = computed(() => {
  const first = Number(props.steps[0]?.value || 0)
  const max = Math.max(1, first)

  return props.steps.map((step, index) => {
    const value = Number(step.value || 0)
    const priorStepValue = Number(props.steps[index - 1]?.value || 0)
    // Every ratio is clamped: a stage that is not a strict subset of the one
    // above it would otherwise render "140% of the previous stage" and a bar
    // wider than its track.
    const stagePercent = priorStepValue > 0 ? Math.min(100, Math.round((value / priorStepValue) * 100)) : 0

    return {
      ...step,
      value,
      percent: first > 0 ? Math.min(100, Math.round((value / first) * 100)) : 0,
      // The first stage has no predecessor, so "100% of the previous stage" is
      // noise rather than information.
      stageLabel: index === 0 ? '' : formatStage(stagePercent),
      width: Math.min(100, Math.round((value / max) * 100)),
    }
  })
})
</script>
