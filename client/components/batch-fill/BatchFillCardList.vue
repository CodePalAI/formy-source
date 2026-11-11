<template>
  <ul
    class="flex flex-col gap-2"
    :aria-label="label"
    data-testid="batch-fill-cards"
  >
    <li
      v-for="row in rows"
      :key="row.key"
      class="batch-fill-card flex items-stretch overflow-hidden rounded-xl border bg-white"
      :class="cardClass(row)"
      :data-row-key="row.key"
    >
      <label
        v-if="mode === 'round'"
        class="batch-fill-press flex w-14 shrink-0 cursor-pointer items-center justify-center"
      >
        <UCheckbox
          :model-value="selected.has(row.key)"
          :aria-label="$t('batch_fill.grid.select_row', { name: rowName(row) })"
          :ui="{ base: 'size-6' }"
          @update:model-value="$emit('toggle', row.key)"
        />
      </label>

      <button
        type="button"
        class="batch-fill-press min-w-0 flex-1 py-3 pe-3 text-start"
        :class="mode === 'round' ? 'ps-0' : 'ps-4'"
        :aria-label="$t('batch_fill.cards.open_row', { name: rowName(row) })"
        :aria-describedby="`batch-fill-card-${row.key}`"
        @click="$emit('open', row.key)"
      >
        <span class="line-clamp-2 block text-[0.9375rem] font-semibold leading-snug text-ink-900">
          <BatchFillValue
            v-if="columns[0]"
            :field="columns[0]"
            :value="effectiveValue(row, columns[0].id)"
            :placeholder="$t('batch_fill.cards.unnamed')"
          />
        </span>
        <span
          :id="`batch-fill-card-${row.key}`"
          class="block"
        >
          <span
            v-if="secondary(row).length"
            class="mt-0.5 block truncate text-sm text-ink-600"
          >
            <template
              v-for="(part, index) in secondary(row)"
              :key="part.field.id"
            >
              <span
                v-if="index > 0"
                aria-hidden="true"
              > · </span>
              <BatchFillValue
                :field="part.field"
                :value="part.value"
                :class="{ 'font-semibold text-ink-900': part.overridden }"
              />
            </template>
          </span>
          <span class="mt-1.5 flex min-h-5 items-center gap-2">
            <BatchFillStatusCell
              class="min-w-0 flex-1"
              :row="row"
              :item="runItems.get(row.key) ?? null"
              :current="currentKey === row.key"
              :expected="expectedNumbers.get(row.key) ?? null"
              :error-count="errorCount(row)"
              :form-slug="formSlug"
              :pdf-pending="pdfPending(runItems.get(row.key))"
              :read-only="true"
              :actions="false"
            />
            <span
              v-if="hasOverrides(row)"
              class="batch-fill-card__override shrink-0 rounded-full px-1.5 py-0.5 text-xs font-medium"
            >{{ $t('batch_fill.grid.this_round_only') }}</span>
          </span>
        </span>
      </button>
    </li>
  </ul>
</template>

<script setup>
import BatchFillStatusCell from './BatchFillStatusCell.vue'
import BatchFillValue from './BatchFillValue.vue'

/**
 * The roster on a phone: one card per row, its first column as the title and
 * the rest on one line, with a whole-height tick at the inline start that is
 * easy to hit with a thumb. Tapping the card opens the row's sheet.
 */
const props = defineProps({
  rows: { type: Array, required: true },
  columns: { type: Array, required: true },
  sharedFields: { type: Array, default: () => [] },
  mode: { type: String, default: 'round' },
  selected: { type: Object, default: () => new Set() },
  effectiveValue: { type: Function, default: (row, id) => row.values?.[id] },
  isOverridden: { type: Function, default: () => false },
  errorsByRow: { type: Object, default: () => new Map() },
  runItems: { type: Object, default: () => new Map() },
  currentKey: { type: String, default: null },
  expectedNumbers: { type: Object, default: () => new Map() },
  formSlug: { type: String, default: '' },
  pdfPendingIds: { type: Object, default: () => new Set() },
  label: { type: String, default: '' },
})

defineEmits(['toggle', 'open'])

function rowName(row) {
  const first = props.columns[0]
  return first ? String(props.effectiveValue(row, first.id) ?? '') : ''
}

function secondary(row) {
  return props.columns.slice(1)
    .map(field => ({ field, value: props.effectiveValue(row, field.id), overridden: props.isOverridden(row.key, field.id) }))
    .filter(part => part.value !== undefined && part.value !== null && part.value !== '')
}

function hasOverrides(row) {
  return [...props.columns, ...props.sharedFields].some(field => props.isOverridden(row.key, field.id))
}

function errorCount(row) {
  return Object.keys(props.errorsByRow.get(row.key) ?? {}).length
}

function pdfPending(item) {
  return !!item?.submission_id && props.pdfPendingIds.has(item.submission_id)
}

function cardClass(row) {
  const item = props.runItems.get(row.key)
  if (item?.status === 'failed' || errorCount(row) > 0) return 'border-red-200'
  if (props.mode === 'round' && props.selected.has(row.key)) return 'batch-fill-card--selected'
  return 'border-ink-100'
}
</script>

<style scoped>
.batch-fill-card {
  transition: background-color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}

.batch-fill-card--selected {
  background: var(--color-brand-50);
  border-color: var(--color-brand-200);
}

.batch-fill-card__override {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

@media (prefers-reduced-motion: reduce) {
  .batch-fill-card {
    transition: none;
  }
}
</style>
