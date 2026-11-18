import { describe, expect, it } from 'vitest'
import {
  isDashboardFullModeEnabled,
  isMvpModeEnabled,
} from '../../lib/mvp-guards.js'

describe('Phase 5: dashboardFullMode flag', () => {
  describe('isDashboardFullModeEnabled', () => {
    it('defaults to true when value is missing', () => {
      expect(isDashboardFullModeEnabled(undefined)).toBe(true)
      expect(isDashboardFullModeEnabled(null)).toBe(true)
      expect(isDashboardFullModeEnabled('')).toBe(true)
    })

    it('parses true/false strings and booleans', () => {
      expect(isDashboardFullModeEnabled(true)).toBe(true)
      expect(isDashboardFullModeEnabled(false)).toBe(false)
      expect(isDashboardFullModeEnabled('true')).toBe(true)
      expect(isDashboardFullModeEnabled('TRUE')).toBe(true)
      expect(isDashboardFullModeEnabled('false')).toBe(false)
      expect(isDashboardFullModeEnabled(' FALSE ')).toBe(false)
    })

    it('respects the caller-provided defaultValue when the input is absent', () => {
      expect(isDashboardFullModeEnabled(undefined, false)).toBe(false)
      expect(isDashboardFullModeEnabled(null, false)).toBe(false)
    })
  })

  describe('independence from mvpMode', () => {
    // Phase 5 locked decision: the two flags must be orthogonal so
    // the Hebrew dashboard can ship full-product without flipping
    // `mvpMode` globally (which gates API routes + admin visibility).
    it('allows dashboardFullMode=true while mvpMode=true', () => {
      expect(isMvpModeEnabled('true')).toBe(true)
      expect(isDashboardFullModeEnabled('true')).toBe(true)
    })

    it('allows dashboardFullMode=false while mvpMode=false', () => {
      expect(isMvpModeEnabled('false')).toBe(false)
      expect(isDashboardFullModeEnabled('false')).toBe(false)
    })

    it('allows each flag to move independently', () => {
      expect(isMvpModeEnabled('true')).toBe(true)
      expect(isDashboardFullModeEnabled('false')).toBe(false)
      expect(isMvpModeEnabled('false')).toBe(false)
      expect(isDashboardFullModeEnabled('true')).toBe(true)
    })
  })
})
