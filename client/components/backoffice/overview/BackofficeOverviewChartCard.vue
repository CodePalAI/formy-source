<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">
          {{ title }}
        </h3>
        <slot name="action" />
      </div>
    </template>

    <USkeleton
      v-if="loading"
      class="w-full"
      :style="{ height: `${height}px` }"
    />

    <p
      v-else-if="unavailable"
      class="flex items-center justify-center gap-2 text-sm text-neutral-500"
      :style="{ height: `${height}px` }"
      data-testid="overview-chart-unavailable"
    >
      <UIcon
        name="i-heroicons-exclamation-circle"
        class="size-4 shrink-0"
        aria-hidden="true"
      />
      {{ t('admin.backoffice.overview.section_unavailable') }}
    </p>

    <p
      v-else-if="!hasData"
      class="flex items-center justify-center text-center text-sm text-neutral-500"
      :style="{ height: `${height}px` }"
      data-testid="overview-chart-empty"
    >
      {{ emptyLabel }}
    </p>

    <template v-else>
      <!--
        The canvas carries no accessible name and encodes its meaning in
        position and colour alone, so it is hidden from assistive tech and the
        same numbers are exposed as a real table underneath. The visible
        summary line exists for everyone: it answers the question the chart is
        asked most often without having to read the curve.
      -->
      <div aria-hidden="true">
        <slot />
      </div>

      <table class="sr-only">
        <caption>{{ tableCaption || title }}</caption>
        <thead>
          <tr>
            <th scope="col">
              {{ labelHeader }}
            </th>
            <th scope="col">
              {{ valueHeader }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.label"
          >
            <th scope="row">
              {{ row.label }}
            </th>
            <td>{{ row.value }}</td>
          </tr>
        </tbody>
      </table>
    </template>

    <p
      v-if="summary && !loading && !unavailable"
      class="mt-3 text-xs text-neutral-500"
      data-testid="overview-chart-summary"
    >
      {{ summary }}
    </p>
  </UCard>
</template>

<script setup>
import { computed } from 'vue'

/**
 * Frame around one of the overview's two charts. It owns every state the
 * chart itself cannot express — loading, section unavailable, genuinely no
 * data — plus the text alternative, so neither chart component has to know
 * about accessibility and both stay interchangeable.
 */
const props = defineProps({
  title: {
    type: String,
    required: true,
  },
  // [{ label, value }] — the same numbers the chart draws, in reading order.
  rows: {
    type: Array,
    default: () => [],
  },
  labelHeader: {
    type: String,
    default: '',
  },
  valueHeader: {
    type: String,
    default: '',
  },
  tableCaption: {
    type: String,
    default: '',
  },
  summary: {
    type: String,
    default: '',
  },
  emptyLabel: {
    type: String,
    default: '',
  },
  loading: {
    type: Boolean,
    default: false,
  },
  unavailable: {
    type: Boolean,
    default: false,
  },
  height: {
    type: Number,
    default: 220,
  },
})

const { t } = useI18n()

// "Every bucket is zero" is empty, not a flat line at the bottom of a chart.
const hasData = computed(() => props.rows.some((row) => Number(row.rawValue ?? row.value) > 0))
</script>
