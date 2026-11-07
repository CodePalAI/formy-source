<template>
  <div class="mt-5">
    <div
      v-if="metric?.status === 'published' && rows.length"
      class="overflow-x-auto rounded-2xl border border-ink-100 bg-white"
      tabindex="0"
      role="region"
      :aria-label="caption"
    >
      <table class="w-full min-w-[420px] border-collapse text-start text-sm">
        <caption class="px-4 pt-4 text-start text-sm font-semibold text-ink-900">
          {{ caption }}
        </caption>
        <thead>
          <tr class="text-ink-600">
            <th scope="col" class="p-3 text-start font-semibold">
              {{ keyHeading }}
            </th>
            <th scope="col" class="p-3 text-start font-semibold">
              {{ countHeading }}
            </th>
            <th scope="col" class="p-3 text-start font-semibold">
              {{ shareHeading }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.key"
            class="border-t border-ink-100 text-ink-800"
          >
            <th scope="row" class="p-3 text-start font-medium">
              <NuxtLink
                v-if="row.to"
                :to="row.to"
                class="text-brand-700 underline-offset-4 hover:underline"
              >
                {{ row.label }}
              </NuxtLink>
              <template v-else>
                {{ row.label }}
              </template>
            </th>
            <td class="p-3 tabular-nums">
              {{ row.count }}
            </td>
            <td class="p-3 tabular-nums">
              {{ row.share }}
            </td>
          </tr>
        </tbody>
      </table>
      <p class="px-4 pb-4 text-xs leading-6 text-ink-600">
        {{ footnote }}
      </p>
    </div>
    <p
      v-else
      class="rounded-2xl border border-dashed border-ink-200 bg-surface-sunken/60 p-4 text-sm leading-7 text-ink-700"
    >
      {{ caption }}: הנתון לא פורסם ({{ suppressedReason }}).
    </p>
  </div>
</template>

<script setup>
// One published figure of a data report as a table: a row per cell, its count
// and its share, plus the combined remainder of the suppressed cells. A
// suppressed figure renders the reason instead, never a number.
import { computed } from 'vue'
import { COHORT_FLOORS, SUPPRESSION_REASON_LABELS, formatCount, formatShare } from '~/lib/reports/signing-report.js'

const props = defineProps({
  metric: { type: Object, default: null },
  caption: { type: String, required: true },
  keyHeading: { type: String, required: true },
  labels: { type: Object, default: () => ({}) },
  labelFor: { type: Function, default: null },
  linkFor: { type: Function, default: null },
  countHeading: { type: String, default: 'מספר' },
  shareHeading: { type: String, default: 'שיעור' },
  // The dataset's own floor, for the note under an overlapping table.
  minWorkspaces: { type: Number, default: COHORT_FLOORS.minWorkspaces },
})

const labelOf = (key) => props.labelFor?.(key) ?? props.labels[key] ?? key

const rows = computed(() => {
  const metric = props.metric
  if (metric?.status !== 'published' || !Array.isArray(metric.cells)) return []
  const cells = metric.cells.map((cell) => ({
    key: cell.key,
    label: labelOf(cell.key),
    to: props.linkFor?.(cell.key) ?? null,
    count: formatCount(cell.n ?? cell.workspaces),
    share: formatShare(cell.share),
  }))
  if (metric.remainder) {
    cells.push({
      key: '__remainder',
      label: `אחר, מאוחד (${metric.remainder.keys.map(labelOf).join(', ')})`,
      to: null,
      count: formatCount(metric.remainder.n),
      share: formatShare(metric.remainder.share),
    })
  }
  return cells
})

const footnote = computed(() => {
  const metric = props.metric
  if (!metric) return ''
  if (metric.overlapping) {
    return `מתוך ${formatCount(metric.workspaces)} סביבות עבודה. סביבת עבודה אחת יכולה להופיע ביותר משורה אחת, ולכן הסכום יכול לעלות על 100%. מוצגות רק שורות של ${formatCount(props.minWorkspaces)} סביבות עבודה ומעלה.`
  }
  return `מתוך ${formatCount(metric.n)}, ב-${formatCount(metric.workspaces)} סביבות עבודה. השיעורים מעוגלים לעשירית האחוז.`
})

const suppressedReason = computed(() => SUPPRESSION_REASON_LABELS[props.metric?.reason] ?? 'לא עמד בכללי הפרסום')
</script>
