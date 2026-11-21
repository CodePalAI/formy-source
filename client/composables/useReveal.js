/**
 * useReveal — lightweight, GSAP-free in-view reveals.
 *
 * Why this exists:
 *  - The cinematic homepage previously used `gsap.from()` for every entrance
 *    reveal. GSAP is dynamically imported (so the marketing bundle stays
 *    lean), which means it loads *after* first paint. `gsap.from()` then
 *    snaps the already-visible elements back to their start state
 *    (opacity:0, translateY) and animates them in — producing a visible
 *    "flash of finished content → flash of empty content → animate in"
 *    on every page load.
 *
 *  - For static "fade up on enter" reveals we don't need a tweening engine
 *    at all. A CSS transition plus a single `IntersectionObserver` flip is
 *    smoother, runs on the compositor, and never depends on JS arriving
 *    after paint.
 *
 * Usage:
 *  - Add `data-reveal` (or `data-reveal="up"`/`"fade"`) to any element you
 *    want to animate in. Optional `data-reveal-delay="120"` (ms) staggers
 *    siblings.
 *  - Call `useReveal()` once in the page/section scope. It sets up a single
 *    shared observer and registers all matching descendants of the
 *    component's root.
 *  - Reduced-motion: respected automatically — elements simply appear in
 *    their final state.
 *
 * SSR: no-op on the server. Initial CSS hides reveal targets via a global
 *  `[data-reveal]` rule; on mount we add `data-reveal-ready` to the document
 *  so the rule only applies once JS is online — pages without JS still show
 *  fully composed content.
 */

import { onBeforeUnmount, onMounted } from 'vue'

const isClient = typeof window !== 'undefined'

let sharedObserver = null
let sharedRefCount = 0

function ensureReadyFlag() {
  if (!isClient) return
  if (!document.documentElement.hasAttribute('data-reveal-ready')) {
    document.documentElement.setAttribute('data-reveal-ready', '')
  }
}

function getObserver() {
  if (!isClient) return null
  if (sharedObserver) return sharedObserver
  sharedObserver = new IntersectionObserver(
    (entries, observer) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target
        const delay = Number(el.getAttribute('data-reveal-delay') || 0)
        if (delay > 0) {
          el.style.transitionDelay = `${delay}ms`
        }
        el.setAttribute('data-reveal-in', '')
        observer.unobserve(el)
      }
    },
    {
      // Trigger a touch before the element fully enters so the reveal
      // feels in-rhythm with the user's scroll, not late.
      rootMargin: '0px 0px -8% 0px',
      threshold: 0.05,
    },
  )
  return sharedObserver
}

function reduced() {
  if (!isClient || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * @param {{ root?: () => HTMLElement | null }} [opts]
 */
export function useReveal(opts = {}) {
  if (!isClient) return { refresh: () => {} }

  const targets = new Set()

  const refresh = () => {
    const scope = (opts.root && opts.root()) || document
    if (!scope) return
    const observer = getObserver()
    if (!observer) return

    if (reduced()) {
      // Reduced-motion users get the final state instantly — no animation.
      scope.querySelectorAll('[data-reveal]:not([data-reveal-in])').forEach((el) => {
        el.setAttribute('data-reveal-in', '')
      })
      return
    }

    scope.querySelectorAll('[data-reveal]:not([data-reveal-in])').forEach((el) => {
      if (targets.has(el)) return
      targets.add(el)
      observer.observe(el)
    })
  }

  onMounted(() => {
    ensureReadyFlag()
    sharedRefCount += 1
    refresh()
  })

  onBeforeUnmount(() => {
    if (sharedObserver) {
      targets.forEach((el) => sharedObserver.unobserve(el))
    }
    targets.clear()
    sharedRefCount -= 1
    if (sharedRefCount <= 0 && sharedObserver) {
      sharedObserver.disconnect()
      sharedObserver = null
      sharedRefCount = 0
    }
  })

  return { refresh }
}
