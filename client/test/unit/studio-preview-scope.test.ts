import { describe, expect, it } from 'vitest'
import { previewScope } from '~/lib/studio/plan'

describe('the check before a run, worded by the forms in scope', () => {
  it('one form: on the form itself', () => {
    expect(previewScope(1)).toEqual({ count: 1, bodyKey: 'body_one' })
  })

  it('two forms: on both', () => {
    expect(previewScope(2)).toEqual({ count: 2, bodyKey: 'body_two' })
  })

  it('three or more: on three samples', () => {
    expect(previewScope(3)).toEqual({ count: 3, bodyKey: 'body' })
    expect(previewScope(412)).toEqual({ count: 3, bodyKey: 'body' })
  })

  it('a scope not counted yet is taken as three', () => {
    expect(previewScope(null)).toEqual({ count: 3, bodyKey: 'body' })
    expect(previewScope(0)).toEqual({ count: 3, bodyKey: 'body' })
  })
})
