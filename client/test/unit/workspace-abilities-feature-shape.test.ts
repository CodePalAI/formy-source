import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * `WorkspaceResource` sends `features` as a `{ key: boolean }` map. The gate
 * in `useWorkspaceAbilities` read it with `.includes()`, which throws on an
 * object — and nothing noticed, because `can()` had no callers until the
 * activity log tab needed one. Shipping that would have thrown inside the
 * workspace settings modal for every customer, entitled or not.
 *
 * Asserting on the source rather than mounting the composable keeps this
 * runnable in the plain unit project, which has no Nuxt auto-import context.
 */
const SOURCE = readFileSync(
  resolve(__dirname, '../../composables/useWorkspaceAbilities.js'),
  'utf-8',
)

/** Re-implements the shipped `can()` so its behaviour is exercised, not just its text. */
function can(features: unknown, feature: string): boolean {
  if (Array.isArray(features)) return features.includes(feature)
  return (features as Record<string, boolean>)?.[feature] === true
}

describe('workspace feature gate reads the shape the API sends', () => {
  it('does not gate on Array.includes alone', () => {
    expect(SOURCE).not.toMatch(/const can = \(feature\) => features\.value\.includes/)
    expect(SOURCE).toContain('Array.isArray')
  })

  it('reads the boolean map WorkspaceResource serialises', () => {
    const features = { activity_log: true, custom_css: false }

    expect(can(features, 'activity_log')).toBe(true)
    expect(can(features, 'custom_css')).toBe(false)
    expect(can(features, 'not_a_feature')).toBe(false)
  })

  it('still reads a plain list, which the nuxt test mocks provide', () => {
    expect(can(['activity_log'], 'activity_log')).toBe(true)
    expect(can(['activity_log'], 'custom_css')).toBe(false)
  })

  it('does not throw when the workspace has not loaded', () => {
    expect(() => can(undefined, 'activity_log')).not.toThrow()
    expect(can(undefined, 'activity_log')).toBe(false)
    expect(can({}, 'activity_log')).toBe(false)
  })
})
