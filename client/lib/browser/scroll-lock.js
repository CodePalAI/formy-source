// Refcounted body scroll lock shared across every caller, so overlapping
// overlays cannot restore `overflow` out of order and leave the page stuck.
let holders = 0
let restoreOverflow = ''

export function lockBodyScroll() {
  if (typeof document === 'undefined') return () => {}

  let released = false
  if (holders === 0) restoreOverflow = document.body.style.overflow
  holders += 1
  document.body.style.overflow = 'hidden'

  return () => {
    if (released) return
    released = true
    holders = Math.max(0, holders - 1)
    if (holders === 0) document.body.style.overflow = restoreOverflow
  }
}
