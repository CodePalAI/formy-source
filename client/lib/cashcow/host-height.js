/*
 * CashCow's admin grows the settings iframe to the height the page reports,
 * using the message its own appmarket_settings.js sends:
 * `parent.postMessage({ type: 'height', height }, '*')`.
 *
 * That script polls every 200 ms and replaces `window.onload`; this sends the
 * same message only when the content actually changes size. Only a number
 * leaves the frame, so the wildcard target origin discloses nothing.
 */

export function measureHeight(element, win = window) {
  if (!element) return 0
  const rect = element.getBoundingClientRect()
  const style = win.getComputedStyle(element)
  const margins = (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0)
  return Math.ceil(rect.height + margins)
}

export function startHostHeightSync(element, { win = window, target = win.parent } = {}) {
  if (!element || !target || target === win) return () => {}

  let last = -1
  let frame = 0

  const post = () => {
    frame = 0
    const height = measureHeight(element, win)
    if (height <= 0 || height === last) return
    last = height
    try {
      target.postMessage({ type: 'height', height }, '*')
    } catch {
      // The host went away; nothing to tell.
    }
  }

  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(post)
  }

  const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(schedule) : null
  observer?.observe(element)
  win.addEventListener('load', schedule)
  schedule()

  return () => {
    observer?.disconnect()
    win.removeEventListener('load', schedule)
    if (frame) win.cancelAnimationFrame(frame)
  }
}
