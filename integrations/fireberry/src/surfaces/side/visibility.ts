/*
 * Whether the side panel's frame is on screen. Fireberry keeps the frame
 * loaded with every page, and a closed panel can still give it a size: in
 * Firefox on 2026-10-25 the app mounted and fetched the card at page load,
 * minutes before anyone opened Formy. So a size alone is not "open"; the
 * frame must also intersect the page's viewport. Fireberry's own
 * side-menu-state event, once it has spoken, outranks both (side/main.ts).
 */
type Frame = Pick<Window, 'innerWidth' | 'innerHeight' | 'addEventListener' | 'removeEventListener' | 'document'> & {
  IntersectionObserver?: typeof IntersectionObserver
}

export function watchShown(onChange: (shown: boolean) => void, win: Frame = window): () => void {
  const sized = () => win.innerWidth > 0 && win.innerHeight > 0

  const Observer = win.IntersectionObserver
  if (typeof Observer !== 'function') {
    const onResize = () => onChange(sized())
    win.addEventListener('resize', onResize)
    onChange(sized())
    return () => win.removeEventListener('resize', onResize)
  }

  // Unknown until the first observation: a frame that is not rendered never reports.
  let intersecting = false
  const report = () => onChange(intersecting && sized())
  const observer = new Observer((entries) => {
    intersecting = entries.some((entry) => entry.isIntersecting)
    report()
  })
  observer.observe(win.document.documentElement)
  win.addEventListener('resize', report)
  return () => {
    observer.disconnect()
    win.removeEventListener('resize', report)
  }
}
