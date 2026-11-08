<template>
  <!--
    Below `xl` this panel is an overlay stacked on top of the editor, and below
    `md` it covers the entire viewport. That makes it a modal in every sense
    except the ones assistive tech can detect, so at those widths it now
    declares `role="dialog"` + `aria-modal`, draws a scrim, closes on Escape,
    and returns focus to whatever opened it. At `xl` and up it's a genuine
    side-by-side column and stays a plain region.
  -->
  <!--
    The scrim is deliberately NOT teleported to <body>. An ancestor of the
    editor sets `isolation: isolate`, so the panel's z-40 only ranks inside that
    stacking context; a body-level scrim would paint over the panel it is meant
    to sit behind. Rendered here it shares the panel's context, and `fixed
    inset-0` still covers the viewport because no ancestor establishes a
    containing block for fixed positioning.
  -->
  <div
    v-if="show && isOverlay"
    class="editor-sidebar-scrim fixed inset-0 z-30 bg-ink-900/25 backdrop-blur-[1px] xl:hidden"
    @click="emit('close')"
  />

  <div
    v-if="show"
    ref="elementRef"
    class="editor-sidebar absolute top-0 end-0 z-40 flex h-full flex-shrink-0 flex-col border-s border-ink-100 bg-white shadow-xl xl:relative xl:z-30 xl:shadow-none"
    :class="[
      isResizable ? '' : 'w-full md:w-1/2 lg:w-2/5',
      widthClass
    ]"
    :style="sidebarStyle"
    :role="isOverlay ? 'dialog' : undefined"
    :aria-modal="isOverlay ? 'true' : undefined"
    :aria-label="isOverlay ? ariaLabel : undefined"
    :tabindex="isOverlay ? -1 : undefined"
    @keydown.esc.stop="onEscape"
    @keydown.tab="onTab"
  >
    <ResizeHandle
      :show="isResizable"
      :is-rtl="isRtl"
      :value-now="Number(sidebarWidth)"
      :value-max="maxSidebarWidth"
      direction="right"
      @start-resize="startResize"
      @resize="resizeSidebarBy"
      @reset="resetSidebarWidth"
      @set-width="setSidebarWidth"
    />

    <OverlayScrollbarsComponent
      defer
      class="h-full min-h-0 flex-1 overflow-y-auto"
    >
      <slot />
    </OverlayScrollbarsComponent>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, watch } from 'vue'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import { useResizable } from '~/composables/components/useResizable'
import { useAppDirection } from '~/composables/useAppDirection'
import ResizeHandle from '@/components/global/ResizeHandle.vue'

const props = defineProps({
  show: {
    type: Boolean,
    default: false,
  },
  widthClass: {
    type: String,
    default: 'md:max-w-[20rem]',
  },
  resizable: {
    type: Boolean,
    default: false,
  },
  ariaLabel: {
    type: String,
    default: '',
  },
})

const emit = defineEmits(['close'])

const { isRtl } = useAppDirection()

// Below `xl` the panel is positioned over the editor rather than beside it.
const breakpoints = useBreakpoints(breakpointsTailwind)
const isOverlay = breakpoints.smaller('xl')

const {
  elementRef,
  isResizable: isResizableBase,
  dynamicStyles,
  startResize,
  width: sidebarWidth,
  resizeBy: resizeSidebarBy,
  resetWidth: resetSidebarWidth,
  setWidth: setSidebarWidth,
  maxWidth: maxSidebarWidth,
} = useResizable({
  storageKey: 'formEditorRightSidebarWidth',
  defaultWidth: 315,
  direction: 'right',
  isRtl,
  maxWidth: () => Math.min(600, window.innerWidth * 0.6),
})

let focusBeforeOpen = null

const onEscape = () => emit('close')

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const focusableItems = () => {
  const root = elementRef.value
  if (!root) return []
  // tabIndex >= 0 matters: several panels use a roving tabindex, so most of their
  // buttons are tabindex="-1" and must not count as trap boundaries.
  return Array.from(root.querySelectorAll(FOCUSABLE))
    .filter(el => el.tabIndex >= 0 && (el.offsetParent !== null || el === document.activeElement))
}

const focusInsidePanel = () => {
  const root = elementRef.value
  if (!root || root.contains(document.activeElement)) return
  const target = root.querySelector('input, button, [href], select, textarea, [tabindex]:not([tabindex="-1"])')
  ;(target || root).focus?.({ preventScroll: true })
}

// While the panel behaves as a modal, Tab must cycle inside it. Without this,
// tabbing off the last control silently lands on the editor behind the scrim —
// which is visually dimmed and click-blocked, so focus appears to vanish.
const onTab = (event) => {
  if (!isOverlay.value) return
  const items = focusableItems()
  if (items.length === 0) {
    event.preventDefault()
    elementRef.value?.focus({ preventScroll: true })
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (event.shiftKey && (active === first || !elementRef.value?.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(() => props.show, (open) => {
  if (!import.meta.client) return

  if (open) {
    focusBeforeOpen = document.activeElement
    if (!isOverlay.value) return
    // Move focus into the panel so keyboard users don't have to tab through
    // the whole editor to reach the content that just appeared over it.
    nextTick(focusInsidePanel)
    return
  }

  const previous = focusBeforeOpen
  focusBeforeOpen = null
  if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
    previous.focus({ preventScroll: true })
  }
}, { immediate: true })

// An async sidebar can mount with `show` already true. Its immediate watcher
// captures the opener before mount, then this hook focuses once the ref exists.
onMounted(() => {
  if (props.show && isOverlay.value) {
    focusInsidePanel()
  }
})

const isResizable = computed(() => props.resizable && isResizableBase.value)

const sidebarStyle = computed(() => isResizable.value ? dynamicStyles.value : {})
</script>
