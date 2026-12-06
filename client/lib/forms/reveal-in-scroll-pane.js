/**
 * Scrolls a settings pane so `panel` starts just under the pane's sticky
 * header, and keeps it there while the pane settles.
 *
 * Opening a field's settings re-renders what sits above the panel (the
 * previous field's settings go, async parts arrive), so one scroll made at
 * once lands off target. For `settleMs` the panel's place in the pane is
 * checked every frame and the pane follows it. The first scroll is smooth
 * unless the reader asked for reduced motion; the corrections are instant.
 * Any scroll, touch or key from the reader ends it, so it never fights them.
 *
 * Only the nearest pane that actually scrolls moves: scrollIntoView would
 * also scroll the page, and on a phone that slides the panel under the
 * editor's own header.
 *
 * @returns {() => void} stops following early
 */
export function revealInScrollPane(panel, { settleMs = 1500, gap = 12 } = {}) {
  const scroller = scrollingAncestor(panel)
  if (!scroller || typeof window === 'undefined') return () => {}

  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const deadline = performance.now() + settleMs
  const interrupts = ['wheel', 'touchstart', 'pointerdown', 'keydown']
  let stopped = false
  let aligned = null

  const stop = () => {
    stopped = true
    for (const type of interrupts) scroller.removeEventListener(type, stop)
  }
  for (const type of interrupts) scroller.addEventListener(type, stop, { passive: true })

  const tick = () => {
    if (stopped || !panel.isConnected) return stop()
    const top = panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    if (aligned === null || Math.abs(top - aligned) > 1) {
      const first = aligned === null
      aligned = top
      scroller.scrollTo({
        top: Math.max(0, top - stickyHeaderHeight(scroller, panel) - gap),
        behavior: first && !reduce ? 'smooth' : 'auto',
      })
    }
    if (performance.now() < deadline) requestAnimationFrame(tick)
    else stop()
  }
  requestAnimationFrame(tick)
  return stop
}

function scrollingAncestor(element) {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node
  }
  return null
}

/** The tallest sticky element in the pane that comes before the panel. */
function stickyHeaderHeight(scroller, panel) {
  let height = 0
  for (const element of scroller.querySelectorAll('.sticky')) {
    if (element.contains(panel)) continue
    if (!(element.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING)) continue
    height = Math.max(height, element.offsetHeight)
  }
  return height
}
