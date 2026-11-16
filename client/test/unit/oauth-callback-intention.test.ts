import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { safeIntention } from '../../lib/oauth/intention.js'

/**
 * Connecting Google Sheets navigates the whole tab to Google, so the form the
 * owner was configuring is gone when they come back. The API returns the
 * originating path as `intention` for exactly this reason; the redirect
 * callback used to ignore it and push everyone to the dashboard root, which
 * turned "connect an account" into "connect an account, then go find your form
 * again".
 */
describe('oauth callback intention', () => {
  it('returns an internal path so the owner lands back on their form', () => {
    expect(safeIntention('/forms/my-form/show/integrations'))
      .toBe('/forms/my-form/show/integrations')
  })

  it('keeps the query string that identifies which panel was open', () => {
    expect(safeIntention('/forms/abc/show?tab=integrations'))
      .toBe('/forms/abc/show?tab=integrations')
  })

  it.each([
    ['an absolute URL', 'https://evil.example/steal'],
    ['a protocol-relative URL', '//evil.example/steal'],
    ['a backslash-smuggled host', '/\\evil.example'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a bare path', 'forms/my-form'],
    ['an empty string', ''],
  ])('refuses %s', (_label, value) => {
    // `intention` is echoed back to us through the OAuth provider, so it is
    // untrusted: anything that could leave our origin falls back to the default.
    expect(safeIntention(value)).toBeNull()
  })

  it.each([null, undefined, 42, {}, ['/forms']])('refuses the non-string %s', (value) => {
    expect(safeIntention(value)).toBeNull()
  })

  it('is actually used by the redirect callback, not just exported', () => {
    // The whole bug was a value the API took care to return and the page threw
    // away, so pin the wiring as well as the helper.
    const source = readFileSync(
      resolve(__dirname, '../../pages/oauth/[provider]/callback.vue'),
      'utf8'
    )

    expect(source).toContain("import { safeIntention } from \"~/lib/oauth/intention\"")
    expect(source).toMatch(/safeIntention\(response\.intention\)/)
    expect(source).toMatch(/router\.push\(returnTo \?\? \{ name: "home" \}\)/)
  })
})
