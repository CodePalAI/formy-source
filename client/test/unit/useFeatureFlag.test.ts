import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'

// Stub Nuxt's auto-imported `useState` — `useFeatureFlag` / `useFeatureFlagRef`
// rely on it for reactive global state. The real implementation lives in
// Nuxt's runtime; here we only need a ref-returning factory that preserves
// identity across calls with the same key.
const states = new Map()
;(globalThis).useState = (key, factory) => {
  if (!states.has(key)) {
    states.set(key, ref(typeof factory === 'function' ? factory() : factory))
  }
  return states.get(key)
}

const { useFeatureFlag, useFeatureFlagRef } = await import('../../composables/useFeatureFlag.js')

/**
 * Wave 2 — feature-flag reactivity.
 *
 * `useFeatureFlag` is the original snapshot reader (returns the raw value at
 * call time). `useFeatureFlagRef` is the reactive sibling used by query
 * `enabled` bindings and gated UI — it must track underlying state changes
 * without remount so `invalidateFlags()` actually propagates.
 */
describe('useFeatureFlag (snapshot)', () => {
  it('returns the default when state is empty', () => {
    states.clear()
    expect(useFeatureFlag('missing', 'fallback')).toBe('fallback')
  })

  it('reads nested keys with dot-paths', () => {
    states.clear()
    const featureFlags = (globalThis).useState('featureFlags', () => ({}))
    featureFlags.value = { services: { unsplash: true } }
    expect(useFeatureFlag('services.unsplash', false)).toBe(true)
    expect(useFeatureFlag('services.missing', 'd')).toBe('d')
  })

  it('does NOT track later mutations (snapshot semantics)', () => {
    states.clear()
    const featureFlags = (globalThis).useState('featureFlags', () => ({}))
    featureFlags.value = { ai_features: false }
    const captured = useFeatureFlag('ai_features', null)
    featureFlags.value = { ai_features: true }
    // captured was a snapshot — still false.
    expect(captured).toBe(false)
  })
})

describe('useFeatureFlagRef (reactive)', () => {
  it('returns a ref that tracks underlying state changes', () => {
    states.clear()
    const featureFlags = (globalThis).useState('featureFlags', () => ({}))
    featureFlags.value = { ai_features: false }

    const reactive = useFeatureFlagRef('ai_features', null)
    expect(reactive.value).toBe(false)

    featureFlags.value = { ai_features: true }
    expect(reactive.value).toBe(true)

    featureFlags.value = {}
    expect(reactive.value).toBe(null)
  })

  it('honors defaultValue when path is absent', () => {
    states.clear()
    const featureFlags = (globalThis).useState('featureFlags', () => ({}))
    featureFlags.value = {}
    const reactive = useFeatureFlagRef('billing.enabled', false)
    expect(reactive.value).toBe(false)
    featureFlags.value = { billing: { enabled: true } }
    expect(reactive.value).toBe(true)
  })

  it('survives an invalidate-and-replace sequence (simulates invalidateFlags)', () => {
    states.clear()
    const featureFlags = (globalThis).useState('featureFlags', () => ({}))
    featureFlags.value = { setup_required: true, self_hosted: true }

    const setupRequired = useFeatureFlagRef('setup_required', false)
    const selfHosted = useFeatureFlagRef('self_hosted', false)
    expect(setupRequired.value).toBe(true)
    expect(selfHosted.value).toBe(true)

    // Simulate `invalidateFlags()` replacing the whole flags object.
    featureFlags.value = { setup_required: false, self_hosted: true }
    expect(setupRequired.value).toBe(false)
    expect(selfHosted.value).toBe(true)
  })
})
