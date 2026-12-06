<template>
  <div class="group relative flex items-center" :style="{ width: `var(--header-${column.id}-size, 200px)` }">
    <UPopover>
      <UButton
        color="neutral"
        variant="ghost"
        class="min-w-0 flex-1 justify-start px-1 py-1.5 text-start"
        :aria-label="$t('forms.submissions.fields.options_for', { field: column.columnDef.header })"
        :title="column.columnDef.header"
      >
        <BlockTypeIcon
          v-if="column.columnDef.type"
          :type="column.columnDef.type"
          bg-class="bg-transparent"
          text-class="text-muted"
          class="shrink-0"
        />
        <span class="line-clamp-2 whitespace-normal text-xs leading-5 font-medium">{{ column.columnDef.header }}</span>
      </UButton>
      <template #content>
        <ColumnHeaderPopover :column="column" :table-state="tableState" />
      </template>
    </UPopover>
    <div
      v-if="column.getCanResize()"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      :aria-label="$t('forms.submissions.fields.resize', { field: column.columnDef.header })"
      :aria-valuenow="column.getSize()"
      :aria-valuemin="minWidth"
      :aria-valuemax="maxWidth"
      class="absolute -end-2 top-0 h-full w-2 cursor-col-resize touch-none rounded focus-visible:bg-primary/30 focus-visible:outline-2 focus-visible:outline-primary group-hover:bg-primary/20"
      @pointerdown="startResize"
      @pointermove="resize"
      @pointerup="finishResize"
      @pointercancel="finishResize"
      @keydown.left.prevent="resizeWithKey(-1)"
      @keydown.right.prevent="resizeWithKey(1)"
    />
  </div>
</template>

<script setup>
import BlockTypeIcon from '~/components/open/forms/components/BlockTypeIcon.vue'
import ColumnHeaderPopover from './ColumnHeaderPopover.vue'
import { PINNED_COLUMN_MAX_WIDTH } from '~/composables/components/tables/useTableState'

const props = defineProps({
  column: { type: Object, required: true },
  tableState: { type: Object, required: true },
  isWrapped: { type: Boolean, default: false },
})
const emit = defineEmits(['resize'])
const { locale } = useI18n()
const direction = computed(() => ['he', 'ar'].includes(locale.value) ? -1 : 1)
const minWidth = computed(() => props.column.columnDef.minSize ?? 80)
const maxWidth = computed(() => props.tableState.columnPinning.value.left.includes(props.column.id)
  ? Math.min(props.column.columnDef.maxSize ?? 500, PINNED_COLUMN_MAX_WIDTH)
  : (props.column.columnDef.maxSize ?? 500))
let startX = 0
let startWidth = 0
let pointerId = null

function startResize(event) {
  if (!event.isPrimary || event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  startX = event.clientX
  startWidth = props.column.getSize()
  pointerId = event.pointerId
  event.currentTarget.setPointerCapture(pointerId)
}

function resize(event) {
  if (pointerId !== event.pointerId) return
  emit('resize', props.column.id, Math.min(maxWidth.value, Math.max(minWidth.value, startWidth + (event.clientX - startX) * direction.value)))
}

function finishResize(event) {
  if (pointerId !== event.pointerId) return
  if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  pointerId = null
}

function resizeWithKey(sign) {
  emit('resize', props.column.id, Math.min(maxWidth.value, Math.max(minWidth.value, props.column.getSize() + sign * direction.value * 20)))
}
</script>
