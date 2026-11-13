<template>
  <div
    ref="frame"
    class="batch-fill-grid-frame relative overflow-auto rounded-xl border border-ink-100 bg-white"
    data-testid="batch-fill-grid"
  >
    <div
      :id="gridId"
      ref="grid"
      role="grid"
      tabindex="0"
      class="batch-fill-grid min-w-full outline-none"
      :style="{ width: `${totalWidth}px` }"
      :aria-label="label"
      :aria-rowcount="rows.length + 1"
      :aria-colcount="gridColumns.length"
      :aria-activedescendant="activeCellId || undefined"
      :aria-multiselectable="mode === 'round' || undefined"
      @keydown="onKeydown"
      @paste="onPaste"
      @focus="ensureActive"
    >
      <div
        role="row"
        aria-rowindex="1"
        class="batch-fill-grid__head sticky top-0 z-20 grid border-b border-ink-100 bg-surface-muted"
        :style="{ gridTemplateColumns: template }"
      >
        <div
          v-for="(column, index) in gridColumns"
          :key="column.key"
          role="columnheader"
          :aria-colindex="index + 1"
          class="batch-fill-grid__cell flex min-h-11 items-center gap-1 px-3 text-xs font-medium text-ink-600"
          :class="headerClass(column, index)"
          :style="stickyStyle(index)"
        >
          <template v-if="column.kind === 'tick'">
            <UCheckbox
              :model-value="headerChecked"
              :aria-label="$t('batch_fill.grid.select_shown')"
              :ui="{ base: 'size-5' }"
              @update:model-value="$emit('toggle-visible')"
            />
          </template>
          <template v-else-if="column.kind === 'field'">
            <span class="truncate" :title="column.field.name">{{ column.field.name }}</span>
            <span
              v-if="column.field.required"
              class="text-red-700"
              aria-hidden="true"
            >*</span>
            <span
              v-if="column.shared"
              class="sr-only"
            >{{ $t('batch_fill.grid.shared_column') }}</span>
          </template>
          <span v-else-if="column.kind === 'status'">{{ $t('batch_fill.grid.status') }}</span>
          <span
            v-else-if="column.kind === 'actions'"
            class="sr-only"
          >{{ $t('batch_fill.grid.actions') }}</span>
        </div>
      </div>

      <div
        class="relative"
        :style="{ height: `${virtualizer.getTotalSize()}px` }"
      >
        <div
          v-for="virtualRow in virtualizer.getVirtualItems()"
          :key="rows[virtualRow.index]?.key"
          role="row"
          :aria-rowindex="virtualRow.index + 2"
          :aria-selected="mode === 'round' ? selected.has(rows[virtualRow.index]?.key) : undefined"
          class="batch-fill-grid__row absolute inset-x-0 grid border-b border-ink-100/80"
          :class="rowClass(rows[virtualRow.index])"
          :style="{ gridTemplateColumns: template, transform: `translateY(${virtualRow.start}px)`, height: `${ROW_HEIGHT}px` }"
          :data-row-key="rows[virtualRow.index]?.key"
        >
          <div
            v-for="(column, colIndex) in gridColumns"
            :id="cellId(virtualRow.index, colIndex)"
            :key="column.key"
            role="gridcell"
            :aria-colindex="colIndex + 1"
            :aria-invalid="cellError(rows[virtualRow.index], column) ? true : undefined"
            :aria-readonly="!isEditable(column) || undefined"
            class="batch-fill-grid__cell flex min-w-0 items-center px-3"
            :class="cellClass(rows[virtualRow.index], column, virtualRow.index, colIndex)"
            :style="stickyStyle(colIndex)"
            :title="cellError(rows[virtualRow.index], column) || undefined"
            @mousedown="onCellPointer(virtualRow.index, colIndex, $event)"
            @dblclick="beginEdit(virtualRow.index, colIndex)"
          >
            <template v-if="column.kind === 'tick'">
              <UCheckbox
                :model-value="selected.has(rows[virtualRow.index].key)"
                :aria-label="$t('batch_fill.grid.select_row', { name: rowName(rows[virtualRow.index]) })"
                :ui="{ base: 'size-5' }"
                tabindex="-1"
                @update:model-value="$emit('toggle', rows[virtualRow.index].key)"
              />
            </template>

            <template v-else-if="column.kind === 'field'">
              <BatchFillCellEditor
                v-if="isEditingCell(virtualRow.index, colIndex)"
                :field="column.field"
                :model-value="editBuffer"
                :label="column.field.name"
                :seed="editing.seed"
                dense
                autofocus
                @update:model-value="editBuffer = $event"
                @commit="commitEdit({ down: $event.direction })"
                @tab="commitEdit({ across: $event.direction })"
                @cancel="cancelEdit"
                @focusout.capture="onEditorBlur"
              />
              <template v-else>
                <span
                  class="min-w-0 flex-1 truncate"
                  :class="valueClass(rows[virtualRow.index], column)"
                >
                  <BatchFillValue
                    :field="column.field"
                    :value="cellValue(rows[virtualRow.index], column)"
                    truncate
                  />
                </span>
                <span
                  v-if="overridden(rows[virtualRow.index], column)"
                  class="batch-fill-grid__override ms-1 shrink-0 rounded-full px-1.5 py-0.5 text-xs font-medium"
                >{{ $t('batch_fill.grid.this_round_only') }}</span>
                <UIcon
                  v-else-if="problem(rows[virtualRow.index], column)"
                  name="i-heroicons-exclamation-triangle"
                  class="ms-1 size-4 shrink-0 text-amber-700"
                  :aria-label="$t(`batch_fill.problems.${problem(rows[virtualRow.index], column)}`)"
                />
                <!-- Read with the cell when it becomes active: the title alone is not announced. -->
                <span
                  v-if="cellError(rows[virtualRow.index], column)"
                  class="sr-only"
                >{{ cellError(rows[virtualRow.index], column) }}</span>
              </template>
            </template>

            <template v-else-if="column.kind === 'status'">
              <BatchFillStatusCell
                class="w-full"
                :row="rows[virtualRow.index]"
                :item="runItems.get(rows[virtualRow.index].key) ?? null"
                :current="currentKey === rows[virtualRow.index].key"
                :expected="expectedNumbers.get(rows[virtualRow.index].key) ?? null"
                :error-count="errorCount(rows[virtualRow.index])"
                :form-slug="formSlug"
                :pdf-pending="pdfPending(runItems.get(rows[virtualRow.index].key))"
                @pdf="$emit('pdf', $event)"
                @fix="$emit('fix', $event)"
              />
            </template>

            <template v-else-if="column.kind === 'actions'">
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-heroicons-trash"
                class="batch-fill-press"
                tabindex="-1"
                :aria-label="$t('batch_fill.grid.remove_row', { name: rowName(rows[virtualRow.index]) })"
                @click="$emit('remove-row', rows[virtualRow.index].key)"
              />
            </template>
          </div>
        </div>
      </div>
    </div>

    <p
      :id="`${gridId}-help`"
      class="sr-only"
    >
      {{ mode === 'edit' ? $t('batch_fill.grid.help_edit') : $t('batch_fill.grid.help_round') }}
    </p>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import BatchFillCellEditor from './BatchFillCellEditor.vue'
import BatchFillStatusCell from './BatchFillStatusCell.vue'
import BatchFillValue from './BatchFillValue.vue'
import { moveCursor, startsTyping } from '~/lib/batch-fill/grid-model.js'
import { parseTable } from '~/lib/batch-fill/parse.js'
import { isNumeric } from '~/lib/batch-fill/display.js'

/**
 * The roster as a grid: the list's columns, the values every row shares
 * (muted, inherited), and the status column that carries the run.
 *
 * One tab stop, with the active cell named through aria-activedescendant so
 * the grid can be virtualised and still read cell by cell. Arrows follow the
 * reading direction, Enter or F2 or typing edits a cell, Escape cancels, Space
 * ticks the row, Delete clears, Ctrl+Z undoes, and a block pasted from a
 * spreadsheet lands on the active cell. Nothing animates while the keyboard
 * moves: the active cell is drawn where it is.
 */
const ROW_HEIGHT = 44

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
  locked: { type: Boolean, default: false },
  label: { type: String, default: '' },
})

const emit = defineEmits([
  'toggle', 'toggle-visible', 'edit-cell', 'clear-cell', 'paste', 'remove-row',
  'undo', 'redo', 'pdf', 'fix',
])

const { isRtl } = useAppDirection()
const uid = useId()
const gridId = `batch-fill-grid-${uid}`
const frame = ref(null)
const grid = ref(null)

const gridColumns = computed(() => {
  const columns = []
  if (props.mode !== 'edit') columns.push({ key: '__tick', kind: 'tick', width: 52 })
  props.columns.forEach((field, index) => columns.push({
    key: field.id,
    kind: 'field',
    field,
    shared: false,
    width: index === 0 ? 208 : (isNumeric(field) ? 120 : 160),
  }))
  if (props.mode !== 'edit') {
    props.sharedFields.forEach(field => columns.push({
      key: `shared:${field.id}`,
      kind: 'field',
      field,
      shared: true,
      width: isNumeric(field) ? 120 : 152,
    }))
    columns.push({ key: '__status', kind: 'status', width: 216 })
  } else {
    columns.push({ key: '__actions', kind: 'actions', width: 56 })
  }
  return columns
})

const template = computed(() => gridColumns.value.map(column => `${column.width}px`).join(' '))
const totalWidth = computed(() => gridColumns.value.reduce((sum, column) => sum + column.width, 0))

/** The tick and the first field column stay put while the rest scroll. */
const stickyCount = computed(() => (props.mode === 'edit' ? 1 : 2))
function stickyStyle(index) {
  if (index >= stickyCount.value) return undefined
  const offset = gridColumns.value.slice(0, index).reduce((sum, column) => sum + column.width, 0)
  return { position: 'sticky', insetInlineStart: `${offset}px`, zIndex: 10 }
}

const virtualizer = useVirtualizer(computed(() => ({
  count: props.rows.length,
  getScrollElement: () => frame.value,
  estimateSize: () => ROW_HEIGHT,
  overscan: 12,
  scrollPaddingStart: ROW_HEIGHT,
})))

// ---- the active cell -------------------------------------------------------

const cursor = reactive({ row: 0, col: 0 })
const activeCellId = computed(() => (props.rows.length ? cellId(cursor.row, cursor.col) : null))

function cellId(row, col) {
  return `${gridId}-r${row}-c${col}`
}

function ensureActive() {
  if (cursor.row >= props.rows.length) cursor.row = Math.max(0, props.rows.length - 1)
  if (cursor.col >= gridColumns.value.length) cursor.col = 0
}

watch(() => props.rows.length, ensureActive)

function setCursor(row, col) {
  cursor.row = row
  cursor.col = col
  virtualizer.value.scrollToIndex(row, { align: 'auto' })
}

/** Move the active cell to a row and field and take focus there. */
function focusCell(rowKey, fieldId) {
  const row = props.rows.findIndex(candidate => candidate.key === rowKey)
  if (row < 0) return
  let col = gridColumns.value.findIndex(column => column.kind === 'field' && column.field.id === fieldId)
  if (col < 0) col = gridColumns.value.findIndex(column => column.kind === 'status')
  setCursor(row, Math.max(0, col))
  nextTick(() => grid.value?.focus({ preventScroll: true }))
}

defineExpose({ focusCell, focus: () => grid.value?.focus() })

// ---- editing ---------------------------------------------------------------

const editing = reactive({ row: -1, col: -1, seed: null })
const editBuffer = ref(null)

function isEditable(column) {
  return column.kind === 'field' && !props.locked && column.field.type !== 'checkbox'
}

function isEditingCell(row, col) {
  return editing.row === row && editing.col === col
}

function beginEdit(row, col, seed = null) {
  const column = gridColumns.value[col]
  const target = props.rows[row]
  if (!target || !column || column.kind !== 'field' || props.locked) return
  if (column.field.type === 'checkbox') {
    const current = cellValue(target, column)
    emit('edit-cell', { key: target.key, field: column.field.id, value: !(current === true || current === 'true') })
    return
  }
  editing.row = row
  editing.col = col
  editing.seed = seed
  editBuffer.value = seed !== null ? null : cellValue(target, column)
}

function commitEdit({ down = 0, across = 0 } = {}) {
  if (editing.row < 0) return
  const target = props.rows[editing.row]
  const column = gridColumns.value[editing.col]
  const row = editing.row
  const col = editing.col
  if (target && column) {
    emit('edit-cell', { key: target.key, field: column.field.id, value: editBuffer.value })
  }
  editing.row = -1
  editing.col = -1
  editing.seed = null
  const next = moveCursor({ row, col }, down
    ? { key: down > 0 ? 'ArrowDown' : 'ArrowUp' }
    : across ? { key: (across > 0) === isRtl.value ? 'ArrowLeft' : 'ArrowRight' } : { key: '' },
  { rows: props.rows.length, cols: gridColumns.value.length, rtl: isRtl.value })
  if (next) setCursor(next.row, next.col)
  nextTick(() => grid.value?.focus({ preventScroll: true }))
}

function cancelEdit() {
  editing.row = -1
  editing.col = -1
  editing.seed = null
  nextTick(() => grid.value?.focus({ preventScroll: true }))
}

function onEditorBlur(event) {
  // Leaving the editor for somewhere else on the page keeps what was typed,
  // as a spreadsheet does. Moving within the editor (a select's list) does not.
  const leaving = !event.relatedTarget || !event.currentTarget.contains(event.relatedTarget)
  if (leaving && editing.row >= 0) commitEdit()
}

// ---- keyboard and pointer --------------------------------------------------

function onKeydown(event) {
  if (editing.row >= 0) return
  const size = { rows: props.rows.length, cols: gridColumns.value.length, rtl: isRtl.value, pageSize: 10 }
  const moved = moveCursor(cursor, event, size)
  if (moved) {
    event.preventDefault()
    setCursor(moved.row, moved.col)
    return
  }

  const row = props.rows[cursor.row]
  const column = gridColumns.value[cursor.col]
  if (!row || !column) return
  const command = event.ctrlKey || event.metaKey

  if (command && event.key.toLowerCase() === 'z' && props.mode === 'edit') {
    event.preventDefault()
    emit(event.shiftKey ? 'redo' : 'undo')
    return
  }
  if (command && event.key.toLowerCase() === 'y' && props.mode === 'edit') {
    event.preventDefault()
    emit('redo')
    return
  }
  if (event.key === ' ' && props.mode === 'round') {
    event.preventDefault()
    emit('toggle', row.key)
    return
  }
  if (event.key === 'Enter' || event.key === 'F2') {
    event.preventDefault()
    beginEdit(cursor.row, cursor.col)
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && column.kind === 'field' && !props.locked) {
    event.preventDefault()
    emit('clear-cell', { key: row.key, field: column.field.id })
    return
  }
  if (startsTyping(event) && column.kind === 'field' && !props.locked && column.field.type !== 'checkbox' && column.field.type !== 'select' && column.field.type !== 'multi_select') {
    event.preventDefault()
    beginEdit(cursor.row, cursor.col, event.key)
  }
}

function onCellPointer(row, col, event) {
  if (editing.row === row && editing.col === col) return
  if (editing.row >= 0) commitEdit()
  const wasActive = cursor.row === row && cursor.col === col
  cursor.row = row
  cursor.col = col
  if (event.target.closest('button, a, input, select, [role="checkbox"]')) return
  event.preventDefault()
  grid.value?.focus({ preventScroll: true })
  if (wasActive) beginEdit(row, col)
}

function onPaste(event) {
  if (editing.row >= 0 || props.locked) return
  const text = event.clipboardData?.getData('text/plain')
  if (!text) return
  event.preventDefault()
  const block = parseTable(text).rows
  const fieldColumns = gridColumns.value.map(column => (column.kind === 'field' ? column.field.id : null))
  emit('paste', { start: { row: cursor.row, col: cursor.col }, block, columnIds: fieldColumns })
}

// ---- reading cells ---------------------------------------------------------

function cellValue(row, column) {
  return props.mode === 'edit' ? row.values?.[column.field.id] : props.effectiveValue(row, column.field.id)
}

function overridden(row, column) {
  return props.mode !== 'edit' && column.kind === 'field' && props.isOverridden(row.key, column.field.id)
}

function problem(row, column) {
  if (column.kind !== 'field' || column.shared) return null
  return row.problems?.[column.field.id] ?? null
}

function cellError(row, column) {
  if (column.kind !== 'field') return null
  const messages = props.errorsByRow.get(row.key)?.[column.field.id]
  return messages?.length ? messages[0] : null
}

function errorCount(row) {
  return Object.keys(props.errorsByRow.get(row.key) ?? {}).length
}

function rowName(row) {
  const first = props.columns[0]
  return first ? String(row.values?.[first.id] ?? '') : ''
}

function pdfPending(item) {
  return !!item?.submission_id && props.pdfPendingIds.has(item.submission_id)
}

const headerChecked = computed(() => {
  if (!props.rows.length) return false
  const all = props.rows.every(row => props.selected.has(row.key))
  if (all) return true
  return props.rows.some(row => props.selected.has(row.key)) ? 'indeterminate' : false
})

function headerClass(column, index) {
  return {
    'justify-end text-end': column.kind === 'field' && isNumeric(column.field),
    'text-ink-500': column.shared,
    'bg-surface-muted': index < stickyCount.value,
  }
}

function rowClass(row) {
  if (!row) return ''
  const item = props.runItems.get(row.key)
  return {
    'batch-fill-grid__row--selected': props.mode === 'round' && props.selected.has(row.key),
    'batch-fill-grid__row--failed': item?.status === 'failed',
  }
}

function cellClass(row, column, rowIndex, colIndex) {
  const active = rowIndex === cursor.row && colIndex === cursor.col
  return {
    'batch-fill-grid__cell--active': active,
    'batch-fill-grid__cell--error': !!cellError(row, column),
    'justify-end': column.kind === 'field' && isNumeric(column.field),
    'batch-fill-grid__cell--sticky': colIndex < stickyCount.value,
    'px-1': isEditingCell(rowIndex, colIndex),
  }
}

function valueClass(row, column) {
  if (column.kind !== 'field') return ''
  if (overridden(row, column)) return 'font-semibold text-ink-900'
  return column.shared ? 'text-ink-500' : 'text-ink-900'
}
</script>

<style scoped>
.batch-fill-grid-frame {
  max-height: min(70vh, 46rem);
  scroll-padding-top: 2.75rem;
}

.batch-fill-grid {
  font-size: var(--text-sm);
}

.batch-fill-grid__row {
  background: var(--color-surface);
}

.batch-fill-grid__cell--sticky {
  background: inherit;
}

.batch-fill-grid__row--selected {
  background: var(--color-brand-50);
}

.batch-fill-grid__row--failed {
  background: color-mix(in oklab, var(--color-red-50) 70%, var(--color-surface));
}

.batch-fill-grid__cell--active {
  box-shadow: inset 0 0 0 2px var(--color-brand-600);
}

.batch-fill-grid:not(:focus-within) .batch-fill-grid__cell--active {
  box-shadow: none;
}

.batch-fill-grid__cell--error {
  background-image: linear-gradient(var(--color-red-700), var(--color-red-700));
  background-size: calc(100% - 1.5rem) 2px;
  background-position: center bottom 6px;
  background-repeat: no-repeat;
}

.batch-fill-grid__override {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

.batch-fill-grid__row {
  transition: background-color var(--dur-fast) var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .batch-fill-grid__row {
    transition: none;
  }
}
</style>
