import { describe, expect, it } from 'vitest'
import { normalizeIntendedUrl } from '../../lib/auth/intended-url'

describe('checkout intended URL normalization', () => {
  it('preserves Paddle transaction query and route hash', () => {
    expect(normalizeIntendedUrl('/redirect/checkout?_ptxn=txn_test#resume'))
      .toBe('/redirect/checkout?_ptxn=txn_test#resume')
  })

  it.each([
    'https://evil.example/steal',
    '//evil.example/steal',
    'javascript:alert(1)',
    '',
    null,
  ])('rejects unsafe intended URL %s', (value) => {
    expect(normalizeIntendedUrl(value)).toBeNull()
  })
})