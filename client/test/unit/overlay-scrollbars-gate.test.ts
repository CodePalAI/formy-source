import { describe, expect, it } from 'vitest'
import { shouldLoadOverlayScrollbars } from '../../lib/forms/overlay-scrollbars-gate.js'

describe('shouldLoadOverlayScrollbars', () => {
  it('keeps the overlay library inactive by default', () => {
    expect(shouldLoadOverlayScrollbars(false)).toBe(false)
    expect(shouldLoadOverlayScrollbars(undefined)).toBe(false)
  })

  it('loads the overlay library only for an explicit enabled flag', () => {
    expect(shouldLoadOverlayScrollbars(true)).toBe(true)
  })
})