import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { oneClickForwardUrl } from '../../lib/email/one-click-unsubscribe.js'

const signed = 'email=reader%40example.com&category=lifecycle&signature=4f1c9a'

describe('one-click unsubscribe sent to the landing page address', () => {
  it('forwards the signed query to the API byte for byte', () => {
    expect(oneClickForwardUrl(`/email/unsubscribe?${signed}`, 'https://formy.co.il/api/'))
      .toBe(`https://formy.co.il/api/email/unsubscribe?${signed}`)
  })

  it.each([
    ['no query', '/email/unsubscribe', 'https://formy.co.il/api'],
    ['no signature', '/email/unsubscribe?email=reader%40example.com', 'https://formy.co.il/api'],
    ['no address', '/email/unsubscribe?signature=4f1c9a', 'https://formy.co.il/api'],
    ['no API base', `/email/unsubscribe?${signed}`, ''],
    ['a relative API base', `/email/unsubscribe?${signed}`, '/api'],
  ])('refuses a request with %s', (_label, url, base) => {
    expect(oneClickForwardUrl(url, base)).toBeNull()
  })

  it('answers POST only, and outside the paths the edge sends to Laravel', () => {
    const route = resolve(__dirname, '../../server/routes/email/unsubscribe.post.js')
    const alb = readFileSync(resolve(__dirname, '../../../infra/terraform/alb.tf'), 'utf8')

    expect(readFileSync(route, 'utf8')).toContain("body: 'List-Unsubscribe=One-Click'")
    expect(alb).not.toMatch(/["']\/email\/\*["']/)
  })
})
