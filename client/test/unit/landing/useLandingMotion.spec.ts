// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import { useLandingMotion } from '../../../composables/useLandingMotion.js'

/**
 * useLandingMotion — orchestrator contract.
 *
 * The composable is the only place the v2.1 cinematic landing imports
 * `gsap` / `gsap/ScrollTrigger`. It must:
 *   1. Be SSR-safe — calling `register()` on the server (no window) must
 *      never throw and must never load gsap.
 *   2. Honour `prefers-reduced-motion: reduce` — when the user has opted
 *      out, the setup callback receives a no-op context and gsap is not
 *      loaded. Static layout must always be sufficient.
 *   3. Lazy-load gsap only when motion is enabled, registering ScrollTrigger
 *      exactly once per mount.
 *   4. Tear down all created triggers/animations on `onBeforeUnmount` so
 *      route leaves and HMR don't leak handlers or pin spacers.
 *
 * These are unit-level checks — the real GSAP runtime is mocked so the
 * test stays in Node and doesn't depend on jsdom/raf timers.
 */

const gsapState = {
  killed: 0,
  triggers: [],
  reset() {
    this.killed = 0
    this.triggers = []
  },
}

vi.mock('gsap', () => {
  const anim = () => ({ kill: () => { gsapState.killed += 1 } })
  const gsap = {
    registerPlugin: vi.fn(),
    from: vi.fn(anim),
    to: vi.fn(anim),
    fromTo: vi.fn(anim),
    timeline: vi.fn(() => {
      const tl = {
        from: vi.fn(() => tl),
        to: vi.fn(() => tl),
        fromTo: vi.fn(() => tl),
        add: vi.fn(() => tl),
        kill: vi.fn(() => { gsapState.killed += 1 }),
      }
      return tl
    }),
    matchMedia: vi.fn(() => ({
      add: vi.fn((_query, cb) => { cb() }),
      revert: vi.fn(() => { gsapState.killed += 1 }),
    })),
  }
  return { default: gsap }
})

vi.mock('gsap/ScrollTrigger', () => {
  return {
    ScrollTrigger: {
      create: vi.fn((vars) => {
        const st = { kill: vi.fn(() => { gsapState.killed += 1 }), vars }
        gsapState.triggers.push(st)
        return st
      }),
    },
  }
})

function makeHost(setupFn) {
  return defineComponent({
    setup() {
      const m = useLandingMotion()
      setupFn?.(m)
      return () => h('div')
    },
  })
}

function setReducedMotion(matches) {
  // Patch jsdom's matchMedia for the duration of a single test. The
  // composable reads this at instantiation, so the spy must be in place
  // before `mount()` runs.
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: typeof matches === 'function' ? matches(query) : matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }))
}

beforeEach(() => {
  gsapState.reset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useLandingMotion', () => {
  it('mounts and unmounts cleanly with no register calls (SSR fallback shape)', () => {
    // Smoke test: composable must not throw or attach handlers when the
    // host never registers a setup callback. This is the same shape the
    // SSR boundary exercises (the server skips register() entirely).
    const Host = makeHost(() => {})
    expect(() => {
      const w = mount(Host)
      w.unmount()
    }).not.toThrow()
  })

  it('returns a no-op API when prefers-reduced-motion is reduce', async () => {
    setReducedMotion(true)

    const setup = vi.fn((ctx) => {
      // The no-op context exposes safe stubs that return null and don't
      // throw, so call sites can stay branch-free.
      expect(ctx.gsap).toBeNull()
      expect(typeof ctx.from).toBe('function')
      expect(ctx.from('x', {})).toBeNull()
    })

    const Host = makeHost((m) => {
      expect(m.isEnabled()).toBe(false)
      m.register(setup)
    })
    const wrapper = mount(Host)
    await nextTick()
    wrapper.unmount()
    // setup is never called when motion is disabled — register short-
    // circuits inside the onMounted hook.
    expect(setup).not.toHaveBeenCalled()
  })

  it('lazy-loads gsap and tears down triggers on unmount when motion is enabled', async () => {
    setReducedMotion(false)

    const setup = vi.fn((ctx) => {
      expect(ctx.gsap).not.toBeNull()
      ctx.from('selector', { y: 10 })
      ctx.scrollTrigger({ trigger: 'x', start: 'top top' })
    })

    const Host = makeHost((m) => {
      expect(m.isEnabled()).toBe(true)
      m.register(setup)
    })

    const wrapper = mount(Host)

    // Wait for the dynamic import + onMounted async chain to settle.
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    expect(setup).toHaveBeenCalledOnce()
    expect(gsapState.triggers.length).toBe(1)

    wrapper.unmount()

    // Both the `from` animation kill and the ScrollTrigger kill should fire.
    expect(gsapState.killed).toBeGreaterThanOrEqual(2)
  })
})
