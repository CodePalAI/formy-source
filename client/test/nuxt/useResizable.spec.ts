// @vitest-environment nuxt
import { describe, it, expect } from 'vitest'
import { ref } from 'vue'
import { useResizable } from '~/composables/components/useResizable.js'

/**
 * Phase 3 — RTL-aware resize direction.
 *
 * `useResizable` exposes `effectiveDirection`, which mirrors the configured
 * resize direction when the UI is RTL so that the visually-correct edge of
 * a panel drives width changes. These tests exercise the pure computed
 * path only (no DOM mousemove simulation required).
 */
describe('useResizable.effectiveDirection (Phase 3)', () => {
  it('keeps the configured direction when LTR (default)', () => {
    const right = useResizable({ direction: 'right', isRtl: false })
    const left = useResizable({ direction: 'left', isRtl: false })
    expect(right.effectiveDirection.value).toBe('right')
    expect(left.effectiveDirection.value).toBe('left')
  })

  it('mirrors the direction when RTL is a static boolean', () => {
    const right = useResizable({ direction: 'right', isRtl: true })
    const left = useResizable({ direction: 'left', isRtl: true })
    expect(right.effectiveDirection.value).toBe('left')
    expect(left.effectiveDirection.value).toBe('right')
  })

  it('treats missing isRtl as LTR', () => {
    const r = useResizable({ direction: 'right' })
    expect(r.effectiveDirection.value).toBe('right')
  })

  it('reacts to a ref-based isRtl flag', () => {
    const isRtl = ref(false)
    const r = useResizable({ direction: 'right', isRtl })

    expect(r.effectiveDirection.value).toBe('right')

    isRtl.value = true
    expect(r.effectiveDirection.value).toBe('left')

    isRtl.value = false
    expect(r.effectiveDirection.value).toBe('right')
  })

  it('reacts to a computed-like isRtl ref in both directions', () => {
    const isRtl = ref(true)
    const r = useResizable({ direction: 'left', isRtl })

    expect(r.effectiveDirection.value).toBe('right')

    isRtl.value = false
    expect(r.effectiveDirection.value).toBe('left')
  })
})
