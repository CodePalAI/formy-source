/**
 * A critically damped spring for values the CSS cannot interpolate on its own
 * (FLIP offsets, counters). Interruptible: starting a new target from the
 * current presentation value keeps velocity, so a reversed gesture never
 * jumps. With reduced motion the value lands at once.
 *
 *   const s = createSpring({ value: 0, stiffness: 380, onUpdate: (v) => (el.style.transform = `translateY(${v}px)`) })
 *   s.to(120)
 */
export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

export function createSpring({ value = 0, stiffness = 380, mass = 1, precision = 0.01, onUpdate = () => {}, onRest = () => {} } = {}) {
  // Critical damping: zeta = 1, so c = 2 * sqrt(k * m). No overshoot, fastest settle.
  const damping = 2 * Math.sqrt(stiffness * mass)
  let current = value
  let velocity = 0
  let target = value
  let frame = null
  let last = 0

  const step = (now) => {
    const dt = Math.min(0.064, (now - last) / 1000 || 0.016)
    last = now
    const force = -stiffness * (current - target) - damping * velocity
    velocity += (force / mass) * dt
    current += velocity * dt
    if (Math.abs(velocity) < precision && Math.abs(current - target) < precision) {
      current = target
      velocity = 0
      frame = null
      onUpdate(current)
      onRest(current)
      return
    }
    onUpdate(current)
    frame = requestAnimationFrame(step)
  }

  return {
    get value() { return current },
    to(next) {
      target = next
      if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') {
        current = next
        velocity = 0
        onUpdate(current)
        onRest(current)
        return
      }
      if (frame === null) {
        last = performance.now()
        frame = requestAnimationFrame(step)
      }
    },
    /** Push the value with an impulse; it springs back to the target from wherever it is. */
    kick(impulse) {
      if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') return
      velocity += impulse
      if (frame === null) {
        last = performance.now()
        frame = requestAnimationFrame(step)
      }
    },
    set(next) {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      current = target = next
      velocity = 0
      onUpdate(current)
    },
    stop() {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
    },
  }
}

/**
 * FLIP an element from a previous rect to where it is now, with a critically
 * damped spring on transform. Returns a cancel function.
 */
export function flipFrom(el, fromRect, { stiffness = 420 } = {}) {
  if (!el || !fromRect || prefersReducedMotion()) return () => {}
  const to = el.getBoundingClientRect()
  const dx = fromRect.left - to.left
  const dy = fromRect.top - to.top
  const sx = fromRect.width / (to.width || 1)
  const sy = fromRect.height / (to.height || 1)
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return () => {}
  el.style.transformOrigin = '0 0'
  el.style.willChange = 'transform'
  const spring = createSpring({
    value: 1,
    stiffness,
    onUpdate: (p) => {
      el.style.transform = `translate(${dx * p}px, ${dy * p}px) scale(${1 + (sx - 1) * p}, ${1 + (sy - 1) * p})`
    },
    onRest: () => {
      el.style.transform = ''
      el.style.willChange = ''
      el.style.transformOrigin = ''
    },
  })
  spring.to(0)
  return () => spring.stop()
}
