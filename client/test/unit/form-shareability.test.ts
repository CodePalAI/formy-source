import { describe, expect, it } from 'vitest'
import { isFormShareable } from '../../lib/forms/shareability.js'

describe('isFormShareable', () => {
  it.each([
    ['public', true],
    ['closed', true],
    ['draft', false],
  ])('treats %s forms as shareable: %s', (visibility, expected) => {
    expect(isFormShareable({ visibility, share_url: 'https://formy.test/f/example' })).toBe(expected)
  })

  it('requires a non-empty share URL', () => {
    expect(isFormShareable({ visibility: 'public', share_url: '' })).toBe(false)
    expect(isFormShareable({ visibility: 'closed' })).toBe(false)
  })
})