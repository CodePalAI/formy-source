import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock Nuxt-resolved alias modules used by the helper. The helper only depends
// on these for behavior we want to exercise here, so we stub them with the
// minimal API the helper consumes.
vi.mock('~/lib/forms/seed-focused-image', () => {
  const seed = vi.fn((content) => {
    if (!content || !Array.isArray(content.properties) || content.properties.length === 0) return
    const first = content.properties[0]
    first.image = first.image || {}
    first.image.url = first.image.url || 'https://images.unsplash.com/test.jpg'
    first.image.layout = first.image.layout || 'right-split'
  })
  return { default: seed, seedFocusedFirstBlockImage: seed }
})

vi.mock('~/composables/forms/initForm', () => ({
  ensureSettingsObject: (form) => {
    if (!form) return
    if (!form.settings || typeof form.settings !== 'object' || Array.isArray(form.settings)) {
      form.settings = {}
    }
  },
}))

vi.mock('~/data/blocks_types.json', () => ({
  default: {
    text: { name: 'text', title: 'Text', available_in: ['classic', 'focused'] },
    'nf-page-break': { name: 'nf-page-break', title: 'Page break', available_in: ['classic'] },
    'nf-divider': { name: 'nf-divider', title: 'Divider', available_in: ['classic'] },
    'nf-image': { name: 'nf-image', title: 'Image', available_in: ['classic'] },
    select: { name: 'select', title: 'Select', available_in: ['classic', 'focused'] },
    checkbox: { name: 'checkbox', title: 'Checkbox', available_in: ['classic', 'focused'] },
  },
}))

import { applyPresentationStyle, computeBlocksToRemove } from '../../lib/forms/presentation-style.js'

/**
 * Canonical presentation-style helper invariants. These are the rules every
 * style-switching surface (create-flow modal, settings switch, navbar chip)
 * must apply identically. Pinning them here protects parity if any single
 * surface drifts in the future.
 */
describe('applyPresentationStyle', () => {
  let form

  beforeEach(() => {
    form = {
      presentation_style: 'classic',
      size: 'md',
      settings: {},
      properties: [
        { type: 'text', name: 'Q1' },
        { type: 'select', name: 'Q2', select: { options: [{ name: 'A' }, { name: 'B' }] } },
        { type: 'nf-page-break', name: 'Page break' },
      ],
    }
  })

  it('returns false on missing form or invalid target', () => {
    expect(applyPresentationStyle({ form: null, target: 'focused' })).toBe(false)
    expect(applyPresentationStyle({ form, target: 'banana' })).toBe(false)
  })

  it('applies focused defaults on classic→focused transition', () => {
    applyPresentationStyle({ form, target: 'focused', seedImage: false })

    expect(form.presentation_style).toBe('focused')
    expect(form.size).toBe('lg')
    expect(form.settings).toBeTypeOf('object')
    expect(form.settings.navigation_arrows).toBe(true)
  })

  it('does not override an explicit navigation_arrows=false', () => {
    form.settings.navigation_arrows = false
    applyPresentationStyle({ form, target: 'focused', seedImage: false })
    expect(form.settings.navigation_arrows).toBe(false)
  })

  it('seeds auto_next only when the gated feature is enabled', () => {
    applyPresentationStyle({ form, target: 'focused', seedImage: false })
    expect(form.settings.auto_next).toBeUndefined()

    applyPresentationStyle({ form, target: 'focused', seedImage: false, autoNextEnabled: true })
    expect(form.settings.auto_next).toBe(true)
  })

  it('preserves an explicit auto_next=false', () => {
    form.settings.auto_next = false
    applyPresentationStyle({ form, target: 'focused', seedImage: false, autoNextEnabled: true })
    expect(form.settings.auto_next).toBe(false)
  })

  it('seeds first-block image when seedImage=true', () => {
    applyPresentationStyle({ form, target: 'focused', seedImage: true })
    expect(form.properties[0].image).toBeDefined()
    expect(form.properties[0].image.url).toMatch(/^https:\/\//)
    expect(form.properties[0].image.layout).toBe('right-split')
  })

  it('skips first-block image when seedImage=false', () => {
    applyPresentationStyle({ form, target: 'focused', seedImage: false })
    expect(form.properties[0].image).toBeUndefined()
  })

  it('resets size to md and clears focused-only flags on focused→classic', () => {
    form.presentation_style = 'focused'
    form.size = 'lg'
    form.properties[1].use_focused_selector = true
    form.properties.push({ type: 'checkbox', name: 'C1', use_focused_toggle: true, focused_checkbox_style: 'box' })

    applyPresentationStyle({ form, target: 'classic', seedImage: false })

    expect(form.presentation_style).toBe('classic')
    expect(form.size).toBe('md')
    expect(form.properties[1].use_focused_selector).toBeUndefined()
    const checkbox = form.properties.at(-1)
    expect(checkbox.use_focused_toggle).toBeUndefined()
    expect(checkbox.focused_checkbox_style).toBeUndefined()
  })

  it('does not prune blocks when prune=false (callers must opt in)', () => {
    applyPresentationStyle({ form, target: 'focused', prune: false, seedImage: false })
    expect(form.properties.find(p => p.type === 'nf-page-break')).toBeDefined()
  })

  it('prunes incompatible blocks when prune=true', () => {
    applyPresentationStyle({ form, target: 'focused', prune: true, seedImage: false })
    expect(form.properties.find(p => p.type === 'nf-page-break')).toBeUndefined()
    expect(form.properties.find(p => p.type === 'text')).toBeDefined()
  })
})

describe('computeBlocksToRemove', () => {
  it('returns classic-only blocks when targeting focused', () => {
    const form = {
      properties: [
        { type: 'text', name: 'Q1' },
        { type: 'nf-page-break', name: 'Page' },
        { type: 'nf-divider', name: 'Divider' },
      ],
    }
    const removed = computeBlocksToRemove(form, 'focused')
    expect(removed.map(r => r.type).sort()).toEqual(['nf-divider', 'nf-page-break'])
  })

  it('returns empty when targeting classic (all blocks compatible)', () => {
    const form = {
      properties: [
        { type: 'text', name: 'Q1' },
        { type: 'select', name: 'Q2' },
      ],
    }
    expect(computeBlocksToRemove(form, 'classic')).toEqual([])
  })

  it('returns empty for empty/missing properties', () => {
    expect(computeBlocksToRemove({}, 'focused')).toEqual([])
    expect(computeBlocksToRemove({ properties: [] }, 'focused')).toEqual([])
  })
})
