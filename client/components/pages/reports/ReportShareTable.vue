<template>
  <figure
    :id="anchor || undefined"
    class="mt-10 scroll-mt-24"
    :aria-labelledby="`${uid}-caption`"
  >
    <figcaption
      :id="`${uid}-caption`"
      class="text-base font-semibold leading-7 text-ink-950"
    >
      {{ caption }}
    </figcaption>

    <template v-if="published">
      <!-- The columns repeat the table below them; the table is what assistive
           technology reads, so the drawing is hidden from it. -->
      <div
        v-if="chart === 'columns'"
        class="mt-4"
        aria-hidden="true"
        data-testid="report-column-chart"
      >
        <div class="flex h-36 items-end gap-0.5 border-b border-ink-300 sm:h-44 sm:gap-1">
          <div
            v-for="column in columns"
            :key="column.key"
            class="flex h-full min-w-0 flex-1 flex-col justify-end"
            :title="column.title"
          >
            <div
              v-if="column.published"
              class="rounded-t-[3px]"
              :class="column.peak ? 'bg-brand-700' : 'bg-brand-500/80'"
              :style="{ height: column.height }"
            />
            <div
              v-else
              class="h-full rounded-t-[3px] border border-b-0 border-dashed border-ink-300 bg-[repeating-linear-gradient(135deg,var(--color-ink-100)_0_2px,transparent_2px_7px)]"
            />
          </div>
        </div>
        <div class="mt-1.5 flex gap-0.5 text-[0.6875rem] leading-4 text-ink-600 tabular-nums sm:gap-1 sm:text-xs">
          <span
            v-for="column in columns"
            :key="column.key"
            class="min-w-0 flex-1 text-center"
          >{{ column.tick }}</span>
        </div>
        <p class="mt-2 text-xs leading-5 text-ink-600">
          העמודה הגבוהה ביותר היא {{ maxShareLabel }}.<template v-if="columns.some((column) => !column.published)">
            עמודה מקווקוות: נתון שהוסתר לפי כללי הפרסום.
          </template>
        </p>
      </div>

      <div
        class="mt-4 overflow-x-auto rounded-lg border border-ink-100 bg-white"
        tabindex="0"
        role="region"
        :aria-label="`${caption}: טבלה`"
      >
        <table class="w-full min-w-[22rem] border-collapse text-start text-sm">
          <thead>
            <tr class="bg-surface-muted text-ink-700">
              <th
                scope="col"
                class="px-4 py-2.5 text-start font-semibold"
              >
                {{ keyHeading }}
              </th>
              <th
                scope="col"
                class="px-4 py-2.5 text-start font-semibold"
              >
                {{ countHeading }}
              </th>
              <th
                scope="col"
                class="w-[38%] px-4 py-2.5 text-start font-semibold"
              >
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
              <th
                scope="row"
                class="px-4 py-2.5 text-start font-medium"
              >
                <NuxtLink
                  v-if="row.to"
                  :to="row.to"
                  class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
                >
                  {{ row.label }}
                </NuxtLink>
                <template v-else>
                  {{ row.label }}
                </template>
              </th>
              <td class="px-4 py-2.5 tabular-nums">
                {{ row.count }}
              </td>
              <td class="px-4 py-2.5">
                <span class="flex items-center gap-3">
                  <span class="w-12 shrink-0 tabular-nums">{{ row.share }}</span>
                  <span
                    class="hidden h-2 flex-1 overflow-hidden rounded-full bg-ink-100 sm:block"
                    aria-hidden="true"
                  >
                    <span
                      class="block h-full rounded-full"
                      :class="row.remainder ? 'bg-ink-400' : 'bg-brand-500'"
                      :style="{ width: row.width }"
                    />
                  </span>
                </span>
              </td>
            </tr>
          </tbody>
          <tfoot v-if="totalRow">
            <tr class="border-t border-ink-200 text-ink-950">
              <th
                scope="row"
                class="px-4 py-2.5 text-start font-semibold"
              >
                {{ overlapping ? 'כל העסקים שהתחילו מתבנית' : 'סך הכול' }}
              </th>
              <td class="px-4 py-2.5 font-semibold tabular-nums">
                {{ totalRow }}
              </td>
              <td class="px-4 py-2.5 tabular-nums">
                {{ overlapping ? '' : '100%' }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p class="mt-2 text-xs leading-5 text-ink-600">
        {{ footnote }}
      </p>
    </template>
    <p
      v-else
      class="mt-3 rounded-lg border border-dashed border-ink-300 bg-surface-muted px-4 py-3 text-sm leading-7 text-ink-700"
      data-testid="report-suppressed"
    >
      הנתון לא פורסם: {{ suppressedReason }}.
    </p>
  </figure>
</template>

<script setup>
// One figure of a data report: an optional column drawing for an ordered
// series (days, hours), and always the table it is drawn from, with a row
// per published cell, its count and share, the combined remainder of the
// suppressed cells and the total. A suppressed figure renders its reason
// instead, never a number; a suppressed cell inside a drawn series is a
// hatched column with no height.
import { computed, useId } from 'vue'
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
  // 'columns' draws an ordered series above the table, in `order`.
  chart: { type: String, default: null },
  order: { type: Array, default: () => [] },
  tickFor: { type: Function, default: null },
  // A stable anchor for the figure, for links from the findings.
  anchor: { type: String, default: null },
  // The dataset's own floor, for the note under an overlapping table.
  minWorkspaces: { type: Number, default: COHORT_FLOORS.minWorkspaces },
})

const uid = `report-figure-${useId()}`
const labelOf = (key) => props.labelFor?.(key) ?? props.labels[key] ?? key
const published = computed(() => props.metric?.status === 'published' && Array.isArray(props.metric.cells) && props.metric.cells.length > 0)
const overlapping = computed(() => props.metric?.overlapping === true)
// Bars are scaled to the table's largest row, whose share is printed beside
// it, so a table of small shares (24 hours) still reads.
const barMax = computed(() => Math.max(0, ...(props.metric?.cells || []).map((cell) => cell.share), props.metric?.remainder?.share ?? 0))
const pct = (share) => (barMax.value > 0 ? `${Math.max(0, Math.min(1, share / barMax.value)) * 100}%` : '0%')

const rows = computed(() => {
  if (!published.value) return []
  const metric = props.metric
  const cells = metric.cells.map((cell) => ({
    key: cell.key,
    label: labelOf(cell.key),
    to: props.linkFor?.(cell.key) ?? null,
    count: formatCount(cell.n ?? cell.workspaces),
    share: formatShare(cell.share),
    width: pct(cell.share),
    remainder: false,
  }))
  if (metric.remainder) {
    cells.push({
      key: '__remainder',
      label: `אחר, מאוחד (${metric.remainder.keys.map(labelOf).join(', ')})`,
      to: null,
      count: formatCount(metric.remainder.n),
      share: formatShare(metric.remainder.share),
      width: pct(metric.remainder.share),
      remainder: true,
    })
  }
  return cells
})

const totalRow = computed(() => {
  if (!published.value) return null
  return formatCount(overlapping.value ? props.metric.workspaces : props.metric.n)
})

// Columns are scaled to the largest published cell, and the note under them
// names that cell's share, so the height is never read as a share itself.
const maxShare = computed(() => Math.max(0, ...(props.metric?.cells || []).map((cell) => cell.share)))
const maxShareLabel = computed(() => formatShare(maxShare.value))
const columns = computed(() => {
  if (props.chart !== 'columns' || !published.value) return []
  const byKey = new Map(props.metric.cells.map((cell) => [cell.key, cell]))
  return props.order.map((key, index) => {
    const cell = byKey.get(key)
    return {
      key,
      published: Boolean(cell),
      peak: Boolean(cell) && cell.share === maxShare.value && maxShare.value > 0,
      height: cell && maxShare.value > 0 ? `${Math.max(cell.share / maxShare.value * 100, cell.n ? 1.5 : 0)}%` : '0%',
      title: cell ? `${labelOf(key)}: ${formatShare(cell.share)}` : `${labelOf(key)}: הוסתר`,
      tick: props.tickFor ? props.tickFor(key, index) : labelOf(key),
    }
  })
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
