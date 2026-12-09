import { describe, expect, it } from 'vitest'
import { resolvePopoverAlign } from '../../lib/forms/popover-align.js'

// The phone field's country list opened hanging off to the left of the field:
// the list is as wide as the whole field, its trigger sits on the physical left
// of a `dir="ltr"` grid, and `start` in the RTL body meant the trigger's right
// edge. `left` has to name the left edge whatever the page direction.
describe('resolvePopoverAlign', () => {
  it('maps the physical left edge to the logical value for the body direction', () => {
    expect(resolvePopoverAlign('left', 'rtl')).toBe('end')
    expect(resolvePopoverAlign('left', 'ltr')).toBe('start')
  })

  it('maps the physical right edge the other way round', () => {
    expect(resolvePopoverAlign('right', 'rtl')).toBe('start')
    expect(resolvePopoverAlign('right', 'ltr')).toBe('end')
  })

  it('passes logical alignments through unchanged', () => {
    for (const dir of ['rtl', 'ltr']) {
      expect(resolvePopoverAlign('start', dir)).toBe('start')
      expect(resolvePopoverAlign('center', dir)).toBe('center')
      expect(resolvePopoverAlign('end', dir)).toBe('end')
    }
  })

  it('falls back to start for anything else', () => {
    expect(resolvePopoverAlign(undefined, 'rtl')).toBe('start')
    expect(resolvePopoverAlign('sideways', 'ltr')).toBe('start')
  })
})
