import { describe, expect, it } from 'vitest'
import { studioInlineRun } from '~/composables/studio/useStudioInlineRun'

/**
 * The one-panel change flow is on unless the deploy says, in so many words,
 * that it is off (FORMY_STUDIO_INLINE_RUN=false): a mistyped value keeps it.
 */
describe('the studio change-flow switch', () => {
  it('is on by default and for anything but an explicit false', () => {
    expect(studioInlineRun(undefined)).toBe(true)
    expect(studioInlineRun(null)).toBe(true)
    expect(studioInlineRun(true)).toBe(true)
    expect(studioInlineRun('true')).toBe(true)
    expect(studioInlineRun('flase')).toBe(true)
    expect(studioInlineRun('')).toBe(true)
  })

  it('is off for false, as a value or as the environment writes it', () => {
    expect(studioInlineRun(false)).toBe(false)
    expect(studioInlineRun('false')).toBe(false)
    expect(studioInlineRun(' FALSE ')).toBe(false)
  })
})
