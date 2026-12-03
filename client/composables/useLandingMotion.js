/**
 * useLandingMotion — single GSAP + ScrollTrigger orchestrator for the v2.1
 * cinematic homepage.
 *
 * Contract:
 *  - SSR-safe: returns no-op API on the server. All real work happens in
 *    `onMounted` on the client only.
 *  - Reduced-motion safe: when `prefers-reduced-motion: reduce` is active
 *    (or the user has not opted into motion), the registry skips animation
 *    entirely. Decorative motion never gates content visibility — sections
 *    must be readable without it.
 *  - Lazy-loads `gsap` and `gsap/ScrollTrigger` so the marketing landing page
 *    only ships the animation runtime when actually used (and after first
 *    paint).
 *  - Owns explicit cleanup contracts: every animation/ScrollTrigger registered
 *    via this composable is killed on `onBeforeUnmount`, so route leaves and
 *    HMR don't leak handlers or pin-spacers.
 *
 * Usage:
 *   const motion = useLandingMotion()
 *   onMounted(() => {
 *     motion.register((ctx) => {
 *       ctx.from(el, { y: 24, opacity: 0, duration: 0.6 })
 *       ctx.scrollTrigger({ trigger: section, start: 'top top', pin: true, ... })
 *     })
 *   })
 *
 * The `register` callback receives a context with stable helpers that quietly
 * no-op when motion is disabled, so call sites never need to branch on
 * reduced-motion themselves.
 */

import { onBeforeUnmount, onMounted } from 'vue'

const isClient = typeof window !== 'undefined'
let sharedGsap = null
let sharedScrollTrigger = null
let sharedLoadedPromise = null

function prefersReducedMotion() {
  if (!isClient || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * @returns {{
 *   register: (setup: (ctx: LandingMotionContext) => void) => void,
 *   ready: () => Promise<boolean>,
 *   isEnabled: () => boolean,
 * }}
 */
export function useLandingMotion() {
  const cleanups = []
  const triggers = []
  const reduced = prefersReducedMotion()

  const isEnabled = () => isClient && !reduced

  async function ensureLoaded() {
    if (!isClient) return false
    if (sharedLoadedPromise) return sharedLoadedPromise
    sharedLoadedPromise = (async () => {
      try {
        const [{ default: gsap }, { ScrollTrigger }] = await Promise.all([
          import('gsap'),
          import('gsap/ScrollTrigger'),
        ])
        gsap.registerPlugin(ScrollTrigger)
        sharedGsap = gsap
        sharedScrollTrigger = ScrollTrigger
        return true
      } catch (err) {
        // Animation runtime is non-essential — log and continue silently so
        // the page still renders the static, polished baseline.
        if (import.meta.dev) {
          console.warn('[useLandingMotion] failed to load gsap', err)
        }
        sharedLoadedPromise = null
        return false
      }
    })()
    return sharedLoadedPromise
  }

  function makeContext() {
    if (!isEnabled() || !sharedGsap) {
      // No-op context — call sites stay clean and side-effect-free.
      const noop = () => null
      return {
        gsap: null,
        ScrollTrigger: null,
        from: noop,
        to: noop,
        fromTo: noop,
        timeline: () => ({ from: noop, to: noop, fromTo: noop, add: noop, kill: noop }),
        scrollTrigger: noop,
        matchMedia: () => ({ kill: noop }),
        addCleanup: (fn) => cleanups.push(fn),
      }
    }

    const track = (anim) => {
      if (anim) cleanups.push(() => anim.kill && anim.kill())
      return anim
    }

    return {
      gsap: sharedGsap,
      ScrollTrigger: sharedScrollTrigger,
      from: (target, vars) => track(sharedGsap.from(target, vars)),
      to: (target, vars) => track(sharedGsap.to(target, vars)),
      fromTo: (target, fromVars, toVars) => track(sharedGsap.fromTo(target, fromVars, toVars)),
      timeline: (vars) => track(sharedGsap.timeline(vars)),
      scrollTrigger: (vars) => {
        const st = sharedScrollTrigger.create(vars)
        triggers.push(st)
        return st
      },
      matchMedia: () => {
        const mm = sharedGsap.matchMedia()
        cleanups.push(() => mm.revert && mm.revert())
        return mm
      },
      addCleanup: (fn) => cleanups.push(fn),
    }
  }

  if (isEnabled()) {
    // Warm the animation runtime as early as possible so above-the-fold
    // sections don't wait on an extra async boundary on mount.
    void ensureLoaded()
  }

  function register(setup) {
    if (!isClient) return
    onMounted(async () => {
      if (!isEnabled()) return
      const ok = await ensureLoaded()
      if (!ok) return
      try {
        setup(makeContext())
      } catch (err) {
        if (import.meta.dev) {
          console.warn('[useLandingMotion] setup error', err)
        }
      }
    })
  }

  onBeforeUnmount(() => {
    while (triggers.length) {
      const st = triggers.pop()
      try { st.kill() } catch { /* noop */ }
    }
    while (cleanups.length) {
      const fn = cleanups.pop()
      try { fn() } catch { /* noop */ }
    }
  })

  return {
    register,
    ready: ensureLoaded,
    isEnabled,
  }
}
