import { describe, expect, it, vi } from 'vitest'

vi.mock('~/lib/utils.js', () => ({
  generateUUID: () => 'test-uuid',
  hash: (s: string) => s,
}))

import { getDefaultProperties } from '../../composables/forms/initForm.js'
import { focusedQuestionPosition, focusedQuestionPositionFor, isQuestionBlock } from '../../lib/forms/progress.js'

describe('contact form starter', () => {
  it('requires the email so the owner can reply', () => {
    const email = getDefaultProperties().find(field => field.type === 'email')
    expect(email).toMatchObject({ name: 'אימייל', required: true })
  })
})

describe('isQuestionBlock', () => {
  it('counts input blocks and skips content blocks', () => {
    expect(isQuestionBlock({ type: 'text' })).toBe(true)
    expect(isQuestionBlock({ type: 'email' })).toBe(true)
    for (const type of ['nf-text', 'nf-image', 'nf-divider', 'nf-page-break', 'nf-unknown']) {
      expect(isQuestionBlock({ type }), type).toBe(false)
    }
    expect(isQuestionBlock(null)).toBe(false)
  })
})

describe('focusedQuestionPosition — "שאלה X מתוך Y" counts questions, not screens', () => {
  // The contact starter in focused mode: a cover text block, then three questions.
  const screens = getDefaultProperties()

  it('shows no count on the cover screen', () => {
    expect(screens[0].type).toBe('nf-text')
    expect(focusedQuestionPosition(screens, 0)).toBeNull()
  })

  it('numbers the questions from 1 and excludes the cover from the total', () => {
    expect(focusedQuestionPosition(screens, 1)).toEqual({ current: 1, total: 3 })
    expect(focusedQuestionPosition(screens, 2)).toEqual({ current: 2, total: 3 })
    expect(focusedQuestionPosition(screens, 3)).toEqual({ current: 3, total: 3 })
  })

  it('skips content blocks in the middle of the form too', () => {
    const blocks = [{ type: 'text' }, { type: 'nf-image' }, { type: 'email' }]
    expect(focusedQuestionPosition(blocks, 1)).toBeNull()
    expect(focusedQuestionPosition(blocks, 2)).toEqual({ current: 2, total: 2 })
  })

  it('reads the screens off a focused structure, falling back to screens when it cannot', () => {
    const structure = { pageCount: { value: screens.length }, getPageFields: (i: number) => [screens[i]] }
    expect(focusedQuestionPositionFor(structure, 0)).toBeNull()
    expect(focusedQuestionPositionFor(structure, 1)).toEqual({ current: 1, total: 3 })
    expect(focusedQuestionPositionFor({ pageCount: { value: 5 } }, 0)).toEqual({ current: 1, total: 5 })
    expect(focusedQuestionPositionFor({ pageCount: { value: 4 } }, 1, true)).toEqual({ current: 4, total: 4 })
  })

  it('reads as finished after submit and shows nothing on a form with no questions', () => {
    expect(focusedQuestionPosition(screens, 3, true)).toEqual({ current: 3, total: 3 })
    expect(focusedQuestionPosition([{ type: 'nf-text' }], 0)).toBeNull()
    expect(focusedQuestionPosition([], 0)).toBeNull()
  })
})
