import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { creditedSignupRef, normalizeSignupRef, signupRefFromSearch, signupRefPayload } from '../../lib/auth/signup-ref'
import { buildAuthIntention, buildAuthSwitchTarget } from '../../lib/auth/template-intent'

/**
 * The client forwards the raw `ref` query value as `signup_ref`; the server
 * (SignupRefAttribution) decides what to keep. The client-side allowlist must
 * match the server's, because it decides which refs survive the
 * login ↔ register hop.
 */
describe('signup ref', () => {
  it.each([
    ['home_hero', 'home_hero'],
    ['home_start_price-quote-form-template', 'home_start_price_quote_form_template'],
    [' Pricing_Org_Quote ', 'pricing_org_quote'],
    ['compare_google-forms', 'compare_google_forms'],
    ['welcome', 'welcome'],
    ['Partner_Example', 'partner_example'],
    ['referral_k7m2q9', 'referral_k7m2q9'],
    ['badge_thank_you', 'badge_thank_you'],
    ['about_facts', 'about_facts'],
    ['help', 'help'],
    ['help_add-calculated-field', 'help_add_calculated_field'],
    ['guides', 'guides'],
    ['guides_employee-onboarding', 'guides_employee_onboarding'],
    ['developers', 'developers'],
    ['developers_signing-requests', 'developers_signing_requests'],
    [`home_${'a'.repeat(91)}`, `home_${'a'.repeat(91)}`],
  ])('canonicalises allowlisted %s', (value, expected) => {
    expect(normalizeSignupRef(value)).toBe(expected)
  })

  it.each([
    'private-person', 'none', 'unknown', 'other_recorded', 'home__hero', '_home', '1home', 'home hero',
    'person@example.test', 'https://evil.example/?ref=home_hero', '', `home_${'a'.repeat(92)}`,
  ])('rejects %s', (value) => {
    expect(normalizeSignupRef(value)).toBeNull()
  })

  it.each([undefined, null, 42, ['home_hero']])('rejects a non-string %s', (value) => {
    expect(normalizeSignupRef(value)).toBeNull()
  })

  it('forwards the raw query value and lets the server classify it', () => {
    expect(signupRefPayload('Home_Hero')).toBe('Home_Hero')
    expect(signupRefPayload('private-person')).toBe('private-person')
    expect(signupRefPayload(['home_hero', 'pricing_hero'])).toBe('home_hero,pricing_hero')
    expect(signupRefPayload('x'.repeat(1000))).toHaveLength(256)
    expect(signupRefPayload(undefined)).toBeNull()
    expect(signupRefPayload(null)).toBeNull()
    expect(signupRefPayload('')).toBeNull()
    expect(signupRefPayload([])).toBeNull()
  })

  it('reads the ref from a location search string', () => {
    expect(signupRefFromSearch('?template=x&ref=home_org_quote')).toBe('home_org_quote')
    expect(signupRefFromSearch('?ref=a&ref=b')).toBe('a,b')
    expect(signupRefFromSearch('')).toBeNull()
    expect(signupRefFromSearch(undefined)).toBeNull()
  })

  it('carries a non-template CTA ref across the auth switch without widening the template intention', () => {
    expect(buildAuthIntention('/register?ref=home_hero')).toBe('/register')
    expect(buildAuthSwitchTarget('register', '/register?ref=home_hero')).toEqual({ name: 'login', query: { ref: 'home_hero' } })
    expect(buildAuthSwitchTarget('login', '/login?ref=Home-Org-Quote')).toEqual({ name: 'register', query: { ref: 'home_org_quote' } })
    expect(buildAuthSwitchTarget('login', '/login?template=price-quote-form-template&ref=home_start_price_quote_form_template')).toEqual({
      name: 'register',
      query: { template: 'price-quote-form-template', ref: 'home_start_price_quote_form_template' },
    })
    expect(buildAuthSwitchTarget('register', '/register?template=price-quote-form-template&ref=compare_jotform')).toEqual({
      name: 'login', query: { template: 'price-quote-form-template', ref: 'compare_jotform' },
    })
  })

  it.each([
    '/register?ref=private-person',
    '/register?ref=home_hero&ref=pricing_hero',
    '/register',
    '/forms/private?ref=home_hero',
  ])('drops refs it cannot vouch for when switching: %s', (value) => {
    expect(buildAuthSwitchTarget('register', value).query?.ref).toBeUndefined()
  })

  it('accepts the same families as the server', () => {
    const php = readFileSync(resolve(__dirname, '../../../api/app/Service/Acquisition/SignupRefAttribution.php'), 'utf8')
    const block = php.match(/public const FAMILIES = \[([^\]]+)\]/)?.[1] ?? ''
    const families = [...block.matchAll(/'([a-z]+)'/g)].map(match => match[1])
    expect(families.length).toBeGreaterThan(10)
    for (const family of families) expect(normalizeSignupRef(`${family}_x`)).toBe(`${family}_x`)
    expect(normalizeSignupRef('badfamily_x')).toBeNull()
  })

  it.each([
    ['partner_example', 'partner_example'],
    ['Referral_K7M2Q9', 'referral_k7m2q9'],
    ['partner', null],
    ['referral', null],
    ['home_hero', null],
    ['partner__x', null],
    [['partner_a'], null],
  ])('treats %s as credited: %s', (value, expected) => {
    expect(creditedSignupRef(value)).toBe(expected)
  })

  // Credentials signup is covered by the auth continuity spec; the OAuth
  // launchers are composables/components with heavy runtime wiring, so pin
  // that they send the key (null included, which the server records as none).
  it.each([
    ['composables/query/useOAuth.js', 'signup_ref: signupRefForSearch(window.location.search)'],
    ['components/vendor/GoogleOneTap.vue', 'signup_ref: signupRefForRequest(route.query.ref)'],
    ['components/pages/auth/components/RegisterForm.vue', 'signup_ref: signupRefForRequest(route.query?.ref)'],
  ])('%s always sends signup_ref', (file, expression) => {
    expect(readFileSync(resolve(__dirname, '../..', file), 'utf8')).toContain(expression)
  })
})
