/**
 * Scroll a horizontally scrolling strip (a tab bar) so `item` is fully in
 * view, moving only the strip, never the page. `scrollIntoView` would also
 * scroll the document whenever the strip is not entirely on screen.
 *
 * Works in both directions: it compares on-screen boxes and scrolls by a
 * delta, so RTL's negative `scrollLeft` never comes into it. The strip's own
 * inline-start padding is kept as a margin on both edges.
 *
 * @param {HTMLElement | null | undefined} strip
 * @param {HTMLElement | null | undefined} item
 */
export function revealInStrip(strip, item) {
  if (!strip || !item) return
  const inset = parseFloat(getComputedStyle(strip).paddingInlineStart) || 0
  const stripBox = strip.getBoundingClientRect()
  const itemBox = item.getBoundingClientRect()
  const pastLeft = stripBox.left + inset - itemBox.left
  const pastRight = itemBox.right - (stripBox.right - inset)
  if (pastLeft > 0) strip.scrollBy({ left: -pastLeft })
  else if (pastRight > 0) strip.scrollBy({ left: pastRight })
}
