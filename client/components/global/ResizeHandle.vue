<template>
  <UTooltip
    v-if="show"
    :delayDuration="400"
    :open="open"
    :reference="isHovered ? reference : undefined"
    :text="t('editor.resize.drag_hint')"
    :content="{ side: tooltipSide, sideOffset: 8, updatePositionStrategy: 'always' }"
    arrow
  >
    <div
      ref="handleRef"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      :aria-label="label || t('editor.resize.aria_label')"
      :aria-valuenow="Math.round(valueNow)"
      :aria-valuemin="valueMin"
      :aria-valuemax="valueMax"
      :aria-controls="controls"
      :aria-description="t('editor.resize.drag_hint')"
      aria-keyshortcuts="ArrowLeft ArrowRight Home End Enter"
      :class="[
        'absolute top-0 z-10 h-full w-3 cursor-col-resize touch-none rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400 group',
        direction === 'left'
          ? '-end-1.5'
          : '-start-1.5'
      ]"
      @pointerdown="$emit('start-resize', $event)"
      @keydown="onKeydown"
      @dblclick="$emit('reset')"
    >
      <span class="absolute inset-y-0 start-1/2 w-px ltr:-translate-x-1/2 rtl:translate-x-1/2 bg-transparent transition-colors group-hover:bg-brand-400 group-focus-visible:bg-brand-500" />
      <span
        aria-hidden="true"
        class="absolute top-1/2 start-1/2 h-8 w-1 -translate-y-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 rounded-full bg-ink-500 transition-colors group-hover:bg-brand-500 group-focus-visible:bg-brand-500"
      />
    </div>
  </UTooltip>
</template>

<script setup>
import { useElementHover, useFocus, useMouse } from '@vueuse/core'

const emit = defineEmits(['start-resize', 'resize', 'reset', 'set-width'])

const props = defineProps({
  show: {
    type: Boolean,
    default: true
  },
  direction: {
    type: String,
    default: 'right',
    validator: (value) => ['left', 'right'].includes(value)
  },
  isRtl: {
    type: Boolean,
    default: false
  },
  valueNow: {
    type: Number,
    default: 315
  },
  valueMin: {
    type: Number,
    default: 315
  },
  valueMax: {
    type: Number,
    default: 600
  },
  controls: {
    type: String,
    default: undefined
  },
  label: {
    type: String,
    default: undefined
  }
})

const { t } = useI18n()

const effectiveDirection = computed(() => {
  if (!props.isRtl) {
    return props.direction
  }

  return props.direction === 'left' ? 'right' : 'left'
})

const tooltipSide = computed(() => effectiveDirection.value === 'left' ? 'right' : 'left')

const handleRef = ref(null)

// Tooltip follows the mouse using a virtual reference anchored to the cursor
const isHovered = useElementHover(handleRef)
const { focused } = useFocus(handleRef)
const { x, y } = useMouse({ type: 'client' })

const open = computed(() => isHovered.value || focused.value)

const reference = computed(() => ({
  getBoundingClientRect: () => ({
    width: 0,
    height: 0,
    left: x.value,
    right: x.value,
    top: y.value,
    bottom: y.value,
    x: x.value,
    y: y.value
  })
}))

function onKeydown(event) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  if (['Home', 'End', 'Enter'].includes(event.key)) {
    event.preventDefault()
    if (event.key === 'Enter') emit('reset')
    else emit('set-width', event.key === 'Home' ? props.valueMin : props.valueMax)
    return
  }
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  event.preventDefault()

  const step = event.shiftKey ? 48 : 12
  const growsWithLeftArrow = effectiveDirection.value === 'right'
  const shouldGrow = event.key === 'ArrowLeft' ? growsWithLeftArrow : !growsWithLeftArrow
  emit('resize', shouldGrow ? step : -step)
}

defineExpose({
  handleRef
})
</script>