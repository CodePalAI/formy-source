import { ref, computed, readonly, unref, watch } from 'vue'
import { useLocalStorage, useEventListener, useElementSize, useWindowSize, breakpointsTailwind, useBreakpoints, tryOnBeforeUnmount } from '@vueuse/core'

/**
 * Composable for making elements resizable with mouse drag
 * @param {Object} options - Configuration options
 * @param {string} options.storageKey - localStorage key for persisting width
 * @param {number} options.defaultWidth - Default width in pixels
 * @param {number} options.minWidth - Minimum width in pixels
 * @param {number | Function} options.maxWidth - Maximum width in pixels, or function of the container width
 * @param {'left' | 'right'} options.direction - Resize direction (left = drag to resize right, right = drag to resize left)
 * @param {boolean | import('vue').Ref<boolean> | import('vue').ComputedRef<boolean>} options.isRtl - Whether current UI direction is RTL
 * @param {string} options.breakpoint - Minimum breakpoint where resizing is enabled (default: 'lg')
 */
export function useResizable(options = {}) {
  const {
    storageKey,
    defaultWidth = 350,
    minWidth = 315,
    maxWidth = 600,
    direction = 'right',
    isRtl = false,
    breakpoint = 'lg'
  } = options

  // Breakpoint detection
  const breakpoints = useBreakpoints(breakpointsTailwind)
  const isResizableBreakpoint = breakpoints.greaterOrEqual(breakpoint)

  // Persisted width using VueUse
  const preferredWidth = storageKey
    ? useLocalStorage(storageKey, defaultWidth)
    : ref(defaultWidth)

  // Resize state
  const isResizing = ref(false)
  const elementRef = ref(null)
  const handleRef = ref(null)
  const containerRef = computed(() => elementRef.value?.parentElement)
  const { width: containerWidth } = useElementSize(containerRef)
  const { width: viewportWidth } = useWindowSize()
  const availableWidth = computed(() => containerWidth.value || viewportWidth.value)
  const resolvedMaxWidth = computed(() => {
    const baseMax = typeof maxWidth === 'function' ? maxWidth(availableWidth.value) : maxWidth
    return Math.max(minWidth, Math.min(baseMax, availableWidth.value * 0.6))
  })
  const clampWidth = (value) => Math.max(minWidth, Math.min(resolvedMaxWidth.value, value))
  // Constrain the rendered width, not the saved preference: a smaller window
  // or an open inspector must not permanently discard the author's wide rail.
  const width = computed(() => {
    const stored = Number(preferredWidth.value)
    return clampWidth(Number.isFinite(stored) ? stored : defaultWidth)
  })

  // Computed properties
  const isResizable = computed(() => isResizableBreakpoint.value)

  const effectiveDirection = computed(() => {
    const rtl = Boolean(unref(isRtl))

    if (!rtl) {
      return direction
    }

    return direction === 'left' ? 'right' : 'left'
  })
  
  const dynamicStyles = computed(() => {
    if (!isResizable.value) return {}
    
    return {
      width: `${width.value}px`,
      minWidth: `${minWidth}px`,
      maxWidth: `${resolvedMaxWidth.value}px`
    }
  })

  let dragStartX = 0
  let dragStartWidth = 0
  let bodyCursor = ''
  let bodyUserSelect = ''

  // Resize handlers
  const handlePointerMove = (event) => {
    if (!isResizing.value || !elementRef.value) return

    const delta = event.clientX - dragStartX
    setWidth(dragStartWidth + (effectiveDirection.value === 'left' ? delta : -delta))
  }

  const handlePointerUp = () => {
    if (!isResizing.value) return
    
    isResizing.value = false
    document.body.style.cursor = bodyCursor
    document.body.style.userSelect = bodyUserSelect
  }

  const startResize = (event) => {
    if (!isResizable.value || isResizing.value) return
    if (event.button !== undefined && event.button !== 0) return
    
    isResizing.value = true
    dragStartX = event.clientX
    dragStartWidth = width.value
    bodyCursor = document.body.style.cursor
    bodyUserSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    event.preventDefault()
  }

  const setWidth = (newWidth) => {
    if (!Number.isFinite(newWidth)) return
    preferredWidth.value = clampWidth(newWidth)
  }

  const resizeBy = (delta) => {
    if (!isResizable.value || !Number.isFinite(delta)) return
    setWidth(Number(width.value) + delta)
  }

  const resetWidth = () => {
    setWidth(defaultWidth)
  }

  // Auto-cleanup event listeners using VueUse
  useEventListener(document, 'pointermove', handlePointerMove, { passive: true })
  useEventListener(document, 'pointerup', handlePointerUp, { passive: true })
  useEventListener(document, 'pointercancel', handlePointerUp, { passive: true })
  useEventListener(window, 'blur', handlePointerUp)
  watch(isResizable, (enabled) => {
    if (!enabled) handlePointerUp()
  })

  // Internal cleanup on component unmount - handle edge case where component unmounts while resizing
  tryOnBeforeUnmount(() => {
    if (isResizing.value) {
      handlePointerUp()
    }
  })

  return {
    // Refs
    elementRef,
    handleRef,
    
    // Reactive state
    width: readonly(width),
    isResizing: readonly(isResizing),
    isResizable,
    
    // Computed styles
    dynamicStyles,
    minWidth,
    maxWidth: resolvedMaxWidth,
    
    // Methods
    startResize,
    effectiveDirection,
    resizeBy,
    resetWidth,
    
    // For advanced usage
    setWidth,
  }
}