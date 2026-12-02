import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * Where the condition-editor popover should open.
 *
 * The popover is 650px wide and hangs off the field inspector, which is pinned
 * to the shell's inline end. On a desktop there is always room beside it, and a
 * side placement keeps the form preview visible next to the rule being edited.
 *
 * Below `xl` the inspector stops being a side-by-side column and becomes an
 * overlay — full-viewport below `md` — so no side placement fits. Floating-ui
 * flips between *left* and *right* but never changes axis, so when neither side
 * fits it leaves the popover off-screen instead of dropping it below the
 * trigger: measured at a 349px viewport, the content rendered at x=-305 with
 * its right edge at 12px, i.e. entirely outside the window. Switching to
 * `bottom` before that point is what keeps it reachable, and the width clamp
 * (`max-w-[calc(100vw-2rem)]`) does the rest.
 *
 * `xl` is deliberately the same breakpoint `EditorRightSidebar` uses to stop
 * being an overlay, so the two cannot drift apart.
 */
const SIDE_PLACEMENT_QUERY = '(min-width: 1280px)'

/**
 * Resolved eagerly rather than in `onMounted` so the very first render already
 * carries the right placement. Deferring it left one tick where a phone still
 * held the desktop side — harmless only for as long as nothing opens the
 * popover programmatically. No hydration risk: the side is a prop on a closed
 * popover, never rendered text.
 */
function hasRoomBesideInspector() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia(SIDE_PLACEMENT_QUERY).matches
}

export function useConditionPopoverSide() {
  const hasRoomBeside = ref(hasRoomBesideInspector())

  let mediaQuery = null
  const sync = () => {
    hasRoomBeside.value = mediaQuery ? mediaQuery.matches : true
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    mediaQuery = window.matchMedia(SIDE_PLACEMENT_QUERY)
    sync()
    mediaQuery.addEventListener('change', sync)
  })

  onBeforeUnmount(() => {
    mediaQuery?.removeEventListener('change', sync)
    mediaQuery = null
  })

  /**
   * `left` reads as an LTR assumption and is not one: Reka's popper mirrors
   * `left`/`right` under `dir="rtl"`, so it resolves to the physical right in
   * Hebrew — the content-facing side in both directions, since the inspector
   * sits on the inline end. Verified in a browser via the rendered `data-side`.
   */
  return computed(() => (hasRoomBeside.value ? 'left' : 'bottom'))
}
