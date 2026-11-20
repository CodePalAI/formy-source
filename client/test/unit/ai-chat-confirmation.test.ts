import { describe, it, expect, vi } from 'vitest'

// `ai-chat-confirmation` reaches the block catalog through the real
// presentation-style helper, so the prune rules under test are the ones that
// actually ship. Only the helper's unrelated side-effect dependencies are
// stubbed.
vi.mock('~/lib/forms/seed-focused-image', () => {
  const seed = vi.fn()
  return { default: seed, seedFocusedFirstBlockImage: seed }
})

vi.mock('~/composables/forms/initForm', () => ({
  ensureSettingsObject: (form: any) => {
    if (form && !form.settings) form.settings = {}
  },
}))

vi.mock('~/data/blocks_types.json', () => ({
  default: {
    text: { name: 'text', title: 'Text', available_in: ['classic', 'focused'] },
    email: { name: 'email', title: 'Email', available_in: ['classic', 'focused'] },
    'nf-page-break': { name: 'nf-page-break', title: 'Page break', available_in: ['classic'] },
    'nf-divider': { name: 'nf-divider', title: 'Divider', available_in: ['classic'] },
  },
}))

const {
  buildConfirmation,
  removedBlocks,
  CONFIRM_REASON_DATA_LOSS,
  CONFIRM_REASON_STYLE_PRUNE,
} = await import('~/lib/forms/ai-chat-confirmation')

const textBlock = (id: string, name: string) => ({ id, name, type: 'text' })
const pageBreak = (id: string, name: string) => ({ id, name, type: 'nf-page-break' })

const formWith = (properties: any[]) => ({ properties })

describe('removedBlocks', () => {
  it('matches on the uuid answers are keyed by, not on name or position', () => {
    const current = [textBlock('a', 'Name'), textBlock('b', 'Email')]
    const next = [{ ...current[1], name: 'Email address' }, current[0]]

    expect(removedBlocks(current, next)).toEqual([])
  })

  it('reports a block that is gone', () => {
    const current = [textBlock('a', 'Name'), textBlock('b', 'Email')]

    expect(removedBlocks(current, [current[0]])).toEqual([current[1]])
  })

  it('is empty for non-array input rather than throwing', () => {
    expect(removedBlocks(null as any, [])).toEqual([])
    expect(removedBlocks([], undefined as any)).toEqual([])
  })
})

describe('buildConfirmation', () => {
  it('does not interrupt a turn that only adds', () => {
    const current = [textBlock('a', 'Name')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: [...current, textBlock('b', 'Email')],
      changes: [{ type: 'added', name: 'Email' }],
      proposals: [],
      hasSubmissions: true,
    })

    expect(result).toBeNull()
  })

  it('does not interrupt a deletion on a form with no answers', () => {
    const current = [textBlock('a', 'Name'), textBlock('b', 'Email')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: [current[0]],
      changes: [],
      proposals: [],
      hasSubmissions: false,
    })

    expect(result).toBeNull()
  })

  it('stops a deletion that would take answers with it, and withholds the edit', () => {
    const current = [textBlock('a', 'Name'), textBlock('b', 'Email')]
    const next = [current[0]]

    const result = buildConfirmation({
      form: formWith(current),
      properties: next,
      changes: [{ type: 'removed', name: 'Email' }],
      proposals: [],
      hasSubmissions: true,
    })

    expect(result).not.toBeNull()
    expect(result!.reasons).toEqual([CONFIRM_REASON_DATA_LOSS])
    expect(result!.status).toBe('pending')
    // Held back: applying it is what the owner is being asked to authorise.
    expect(result!.properties).toBe(next)
    expect(result!.changes).toHaveLength(1)
    expect(result!.removes.map(block => block.name)).toEqual(['Email'])
  })

  it('does not interrupt a style switch that prunes nothing', () => {
    const current = [textBlock('a', 'Name')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      hasSubmissions: true,
    })

    expect(result).toBeNull()
  })

  it('stops a style switch that prunes blocks, even with no answers at stake', () => {
    const current = [textBlock('a', 'Name'), pageBreak('b', 'Page 2')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: null,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      hasSubmissions: false,
    })

    expect(result).not.toBeNull()
    expect(result!.reasons).toEqual([CONFIRM_REASON_STYLE_PRUNE])
    expect(result!.style).toBe('focused')
    expect(result!.removes.map(block => block.name)).toEqual(['Page 2'])
  })

  it('lets harmless edits land while the style switch waits', () => {
    const current = [textBlock('a', 'Name'), pageBreak('b', 'Page 2')]
    const next = [...current, textBlock('c', 'Phone')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: next,
      changes: [{ type: 'added', name: 'Phone' }],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      hasSubmissions: true,
    })

    // Null properties tell the caller the edit was already applied, so
    // declining the switch cannot throw away the field it also asked for.
    expect(result!.properties).toBeNull()
    expect(result!.changes).toEqual([])
    expect(result!.style).toBe('focused')
  })

  it('prunes against the block list the turn produced, not the one it replaced', () => {
    const current = [textBlock('a', 'Name')]
    // The same turn adds a page break and asks to switch to focused, which
    // cannot hold one. The block never existed in `current`.
    const next = [...current, pageBreak('b', 'New page')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: next,
      changes: [],
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      hasSubmissions: false,
    })

    expect(result!.removes.map(block => block.name)).toEqual(['New page'])
  })

  it('lists a block lost to both causes once', () => {
    const current = [textBlock('a', 'Name'), pageBreak('b', 'Page 2')]
    const next = [current[0]]

    const result = buildConfirmation({
      form: formWith(current),
      properties: next,
      changes: [],
      // The switch and the edit both account for the page break.
      proposals: [{ action: 'set_presentation_style', style: 'focused' }],
      hasSubmissions: true,
    })

    expect(result!.reasons).toEqual([CONFIRM_REASON_DATA_LOSS])
    expect(result!.removes).toHaveLength(1)
    expect(result!.removes[0].name).toBe('Page 2')
  })

  it('ignores proposals it does not recognise', () => {
    const current = [textBlock('a', 'Name')]

    const result = buildConfirmation({
      form: formWith(current),
      properties: null,
      changes: [],
      proposals: [{ action: 'delete_the_whole_form' }],
      hasSubmissions: true,
    })

    expect(result).toBeNull()
  })

  it('survives a turn that changed nothing at all', () => {
    expect(buildConfirmation({ form: formWith([]) })).toBeNull()
    expect(buildConfirmation({})).toBeNull()
  })
})
