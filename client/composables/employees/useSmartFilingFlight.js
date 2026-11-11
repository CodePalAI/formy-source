import { onBeforeUnmount } from 'vue'
import { createSpring, prefersReducedMotion } from '~/lib/motion/spring'

/**
 * Smart filing's signature motion: a page tile travels from the tray to the
 * station it was filed under. A ghost of the tile (the tile itself is about to
 * leave the tray) flies on a critically damped spring from where the tile was
 * to the station's mark, shrinking into it, and fades over the last stretch.
 *
 * Interruptible: a new flight to the same target cancels nothing, flights run
 * side by side, and leaving the page removes every ghost at once. Under
 * reduced motion nothing flies; the station's own state change says it.
 */
export function useSmartFilingFlight() {
  const active = new Set()

  function cleanup(flight) {
    flight.spring.stop()
    flight.ghost.remove()
    active.delete(flight)
  }

  /**
   * @param {DOMRect} fromRect where the tile was
   * @param {Element} source the tile (cloned for its look)
   * @param {Element} target the station mark to land in
   * @param {{ delay?: number, stiffness?: number }} [options]
   * @returns {Promise<void>} resolves when the ghost has landed
   */
  function fly(fromRect, source, target, { delay = 0, stiffness = 260 } = {}) {
    if (!fromRect || !source || !target || prefersReducedMotion() || typeof document === 'undefined') {
      return Promise.resolve()
    }
    const to = target.getBoundingClientRect()
    if (!to.width && !to.height) return Promise.resolve()

    const ghost = source.cloneNode(true)
    ghost.removeAttribute('id')
    ghost.setAttribute('aria-hidden', 'true')
    ghost.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'))
    Object.assign(ghost.style, {
      position: 'fixed',
      top: `${fromRect.top}px`,
      left: `${fromRect.left}px`,
      width: `${fromRect.width}px`,
      height: `${fromRect.height}px`,
      margin: '0',
      zIndex: '80',
      pointerEvents: 'none',
      transformOrigin: '0 0',
      willChange: 'transform, opacity',
      boxShadow: '0 12px 28px -12px rgb(15 23 42 / 0.35)',
    })

    const dx = to.left + to.width / 2 - (fromRect.left + fromRect.width / 2)
    const dy = to.top + to.height / 2 - (fromRect.top + fromRect.height / 2)
    const scale = Math.max(0.08, Math.min(1, (to.width * 1.6) / (fromRect.width || 1)))
    // Scaling about the top-left corner: keep the centre on the path.
    const offsetX = (fromRect.width * (1 - scale)) / 2
    const offsetY = (fromRect.height * (1 - scale)) / 2

    return new Promise((resolve) => {
      const flight = { ghost, spring: null }
      flight.spring = createSpring({
        value: 0,
        stiffness,
        onUpdate: (p) => {
          const s = 1 + (scale - 1) * p
          ghost.style.transform = `translate(${(dx + offsetX) * p}px, ${(dy + offsetY) * p}px) scale(${s})`
          ghost.style.opacity = String(p < 0.7 ? 1 : Math.max(0, 1 - (p - 0.7) / 0.3))
        },
        onRest: () => {
          cleanup(flight)
          resolve()
        },
      })
      active.add(flight)
      document.body.appendChild(ghost)
      const start = () => flight.spring.to(1)
      if (delay > 0) setTimeout(start, delay)
      else start()
    })
  }

  onBeforeUnmount(() => {
    Array.from(active).forEach(cleanup)
  })

  return { fly }
}
