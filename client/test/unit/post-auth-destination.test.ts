import { describe, expect, it } from 'vitest'
import {
  defaultEntryDestination,
  isPostAuthLandingUrl,
  resolveDefaultAuthenticatedDestination,
  resolvePostAuthDestination,
} from '../../lib/auth/post-auth-destination'

// Signing in without a specific destination no longer commits to one: the
// dashboard is right for an account with forms and wrong for an account
// without any, and the login response says nothing about which this is. The
// marker carries the question to `middleware/03.default-entry.global.js`.
const DEFAULT_ENTRY = { name: 'home', query: { entry: 'default' } }

describe('post-auth destination', () => {
  it('preserves selection and bounded reference for returning users', () => {
    expect(resolvePostAuthDestination({
      template: 'rental-agreement-form-template',
      templateRef: 'compare_jotform',
    })).toEqual({
      name: 'forms-create',
      query: { template: 'rental-agreement-form-template', ref: 'compare_jotform' },
    })
  })

  it('does not replace a returning user document intention with a template', () => {
    expect(resolvePostAuthDestination({
      template: 'rental-agreement-form-template',
      intendedUrl: '/forms/create?base=ai',
    })).toBe('/forms/create?base=ai')
  })

  it('keeps reference through new-user creation but drops arbitrary references', () => {
    expect(resolvePostAuthDestination({
      isNewUser: true, template: 'price-quote-form-template', templateRef: 'compare_tally',
    })).toEqual({
      name: 'forms-create', query: { template: 'price-quote-form-template', ref: 'compare_tally' },
    })
    expect(resolvePostAuthDestination({
      isNewUser: true, template: 'price-quote-form-template', templateRef: 'private-customer',
    })).toEqual({
      name: 'forms-create', query: { template: 'price-quote-form-template' },
    })
  })
  it.each([
    { isQuick: true },
    { isSetup: true },
  ])('does not navigate for embedded auth: %o', (context) => {
    expect(resolvePostAuthDestination(context)).toBeNull()
  })

  it('sends invited users to their workspace', () => {
    expect(resolvePostAuthDestination({
      isInvited: true,
      isNewUser: true,
      intendedUrl: '/forms/create',
      checkoutPlan: 'pro',
      checkoutYearly: 'true',
      template: 'price-quote-form-template',
      templateRef: 'compare_jotform',
    })).toEqual({ name: 'home' })
  })

  it('sends standalone new users straight into creation', () => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      intendedUrl: '/forms/create',
    })).toEqual({ name: 'forms-create' })
  })

  it('carries a selected template into new-user creation', () => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      template: 'price-quote-form-template',
    })).toEqual({
      name: 'forms-create',
      query: { template: 'price-quote-form-template' },
    })
  })

  it.each([
    'https://evil.example/template',
    '../admin',
    'price_quote_form',
  ])('drops an unsafe new-user template intent: %s', (template) => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      template,
    })).toEqual({ name: 'forms-create' })
  })

  it('sends a new user with a paid plan choice straight to checkout', () => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      checkoutPlan: 'lite',
      checkoutYearly: 'true',
      template: 'price-quote-form-template',
    })).toEqual({
      name: 'redirect-checkout',
      query: {
        plan: 'lite',
        yearly: 'true',
        source_surface: 'pricing_page',
        gate: 'pricing_page_cta',
      },
    })
  })

  it('keeps a monthly choice monthly', () => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      checkoutPlan: 'pro',
      checkoutYearly: 'false',
    })).toEqual({
      name: 'redirect-checkout',
      query: {
        plan: 'pro',
        yearly: 'false',
        source_surface: 'pricing_page',
        gate: 'pricing_page_cta',
      },
    })
  })

  it.each([
    'enterprise',
    'free',
    'https://evil.example',
    null,
  ])('ignores an unusable checkout plan intent: %s', (checkoutPlan) => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      checkoutPlan,
      checkoutYearly: 'true',
    })).toEqual({ name: 'forms-create' })
  })

  /**
   * The task-shaped destinations: a specific form, a payment in flight, a
   * signature request, a backoffice deep link. These are the reason
   * `intended_url` exists, and each carries state that /home cannot stand in
   * for.
   */
  it.each([
    '/redirect/checkout?_ptxn=txn_test#resume',
    '/redirect/billing-portal',
    '/subscriptions/success',
    '/forms/my-form/show/submissions',
    '/forms/create?base=ai',
    '/signing/tok_abc',
    '/admin/users?q=226',
    '/admin',
  ])('resumes a task the visitor was already trying to reach: %s', (intendedUrl) => {
    expect(resolvePostAuthDestination({ intendedUrl })).toBe(intendedUrl)
  })

  it.each([
    null,
    '',
    'https://evil.example/steal',
    '//evil.example/steal',
  ])('falls back to the default entry for an unusable intended route: %s', (intendedUrl) => {
    expect(resolvePostAuthDestination({ intendedUrl })).toEqual(DEFAULT_ENTRY)
  })

  /**
   * `middleware/auth.js` writes `intended_url` on *every* unauthenticated hit
   * of *any* protected route, into a cookie with no expiry. One logged-out
   * glance at a sidebar tab therefore used to become the landing page of the
   * next sign-in — which is how signing in with Google dropped people on
   * /contacts instead of their forms. A dashboard tab holds nothing /home
   * cannot show, so it is never worth overriding the destination for.
   */
  it.each([
    '/contacts',
    '/contacts?group=leads',
    '/trash',
    '/bulk-send',
    '/templates/my-templates',
    '/welcome',
  ])('ignores a stale dashboard tab and shows returning users their forms: %s', (intendedUrl) => {
    expect(resolvePostAuthDestination({ intendedUrl })).toEqual(DEFAULT_ENTRY)
  })

  // /home is allowlisted rather than ignored: it is the destination the stale
  // tabs above fall back to, so honouring it and defaulting to it agree.
  it('treats a remembered /home as the dashboard it already is', () => {
    expect(resolvePostAuthDestination({ intendedUrl: '/home' })).toBe('/home')
  })

  // A trial link from a signing-quota email is a decision someone was in the
  // middle of making; a lapsed session must not drop it on the dashboard.
  it('resumes the trial offer opened from an email', () => {
    expect(resolvePostAuthDestination({ intendedUrl: '/plan-trial?surface=signer_blocked_email' }))
      .toBe('/plan-trial?surface=signer_blocked_email')
  })

  it('never lets an intended route outrank a new user\'s first form', () => {
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/contacts' }))
      .toEqual({ name: 'forms-create' })
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/admin/users' }))
      .toEqual({ name: 'forms-create' })
  })

  it('takes a nonprofit or student who signed up to ask for the discount straight to the request', () => {
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/discount-request' }))
      .toBe('/discount-request')
    // Ahead of a plan picked on the way, too: the discount comes before paying.
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/discount-request', checkoutPlan: 'lite' }))
      .toBe('/discount-request')
    // Exactly that page, not anything that starts like it.
    expect(resolvePostAuthDestination({ isNewUser: true, intendedUrl: '/discount-requests-elsewhere' }))
      .toEqual({ name: 'forms-create' })
  })

  it('returns a signed-in user to the discount request page', () => {
    expect(isPostAuthLandingUrl('/discount-request')).toBe(true)
    expect(resolvePostAuthDestination({ intendedUrl: '/discount-request' })).toBe('/discount-request')
  })

  /**
   * Sending someone who has just signed in back to a sign-in page is never
   * right — and when it is the page they are standing on, the router calls it
   * a duplicate and does nothing, leaving them looking at the form they
   * already completed.
   */
  it.each([
    '/login',
    '/login?ref=x',
    '/register',
    '/setup',
    '/password/reset?token=abc',
    '/password/email',
  ])('refuses to send a signed-in user back to an auth page: %s', (intendedUrl) => {
    expect(resolvePostAuthDestination({ intendedUrl })).toEqual(DEFAULT_ENTRY)
  })

  it('matches resumable prefixes on segment boundaries, not substrings', () => {
    expect(resolvePostAuthDestination({ intendedUrl: '/administration' }))
      .toEqual(DEFAULT_ENTRY)
    expect(resolvePostAuthDestination({ intendedUrl: '/checkout-guide' }))
      .toEqual(DEFAULT_ENTRY)
  })

  /**
   * The personal template shelf is sidebar-only, so `intended_url` points there
   * exactly when a session lapsed on it or a stale cookie outlived an earlier
   * visit. Finishing a sign-in on the template shelf instead of the dashboard
   * is the symptom users report as "login sent me to the wrong place".
   */
  it.each([
    '/templates/my-templates',
    '/templates/my-templates/',
    '/templates/my-templates?view=list',
    '/templates/my-templates#recent',
  ])('never lands a returning user on the personal template shelf: %s', (intendedUrl) => {
    expect(resolvePostAuthDestination({ intendedUrl })).toEqual(DEFAULT_ENTRY)
  })

  it('sends a first-time user into creation even from the template shelf', () => {
    expect(resolvePostAuthDestination({
      isNewUser: true,
      intendedUrl: '/templates/my-templates',
    })).toEqual({ name: 'forms-create' })
  })

  it('still honours the public template pages the shelf path shadows', () => {
    expect(resolvePostAuthDestination({ intendedUrl: '/templates/my-templates-example' }))
      .toBe('/templates/my-templates-example')
    expect(resolvePostAuthDestination({ intendedUrl: '/templates' })).toBe('/templates')
  })
})

describe('default authenticated entry', () => {
  it('takes an account with no forms straight into creation', () => {
    expect(resolveDefaultAuthenticatedDestination({ hasForms: false }))
      .toEqual({ name: 'forms-create' })
  })

  it('leaves an account with forms on its dashboard', () => {
    expect(resolveDefaultAuthenticatedDestination({ hasForms: true }))
      .toEqual({ name: 'home' })
  })

  /**
   * Unknown must never mean "first-timer". Guessing wrong towards the
   * dashboard costs a returning user nothing they will notice; guessing wrong
   * towards the wizard drops someone with twenty forms into "let's make your
   * first form" and reads as the app having lost their work.
   */
  it.each([
    undefined,
    {},
    { hasForms: null },
    { hasForms: 'false' },
    { hasForms: 0 },
  ])('falls back to the dashboard when form presence is not known: %o', (input) => {
    expect(resolveDefaultAuthenticatedDestination(input)).toEqual({ name: 'home' })
  })

  it('asks the question in the URL when the answer is not available yet', () => {
    expect(defaultEntryDestination()).toEqual({ name: 'home', query: { entry: 'default' } })
  })
})

describe('isPostAuthLandingUrl', () => {
  it.each([
    '/home',
    '/forms/create?base=ai',
    '/redirect/checkout?_ptxn=txn_test#resume',
    '/admin/lookup',
  ])('accepts a destination worth returning to: %s', (url) => {
    expect(isPostAuthLandingUrl(url)).toBe(true)
  })

  it.each([
    '/login',
    '/register',
    '/setup',
    '/password/reset?token=abc',
    '/templates/my-templates',
    '/templates/my-templates?view=list',
  ])('rejects a destination a sign-in must never end on: %s', (url) => {
    expect(isPostAuthLandingUrl(url)).toBe(false)
  })

  it.each([
    null,
    '',
    'https://evil.example/steal',
    '//evil.example/steal',
  ])('rejects anything unusable as an internal path: %s', (url) => {
    expect(isPostAuthLandingUrl(url)).toBe(false)
  })
})