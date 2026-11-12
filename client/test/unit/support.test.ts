import { describe, expect, it } from 'vitest'
import { isSupportExcludedRoute, isSupportLauncherHiddenRoute, supportMailto, SUPPORT_TOPICS } from '../../lib/support.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

describe('support route coverage', () => {
  it.each([
    '/', '/login', '/register', '/password/email', '/password/reset/token',
    '/home', '/contacts', '/bulk-send', '/admin', '/pricing', '/checkout',
    '/forms/create', '/forms/create/guest', '/forms/example/edit',
    '/forms/example/show', '/forms/example/show/submissions',
  ])('keeps support available on %s', (path) => {
    expect(isSupportExcludedRoute({ path })).toBe(false)
  })

  it.each([
    { path: '/forms/example' },
    { path: '/forms/example/' },
    { path: '/signing/private-token' },
    { name: 'forms-slug', path: '/custom-domain-form' },
    { name: 'forms-slug___he', path: '/' },
    { name: 'signing-token', path: '/signing/private-token' },
  ])('does not add Formy support to respondent surfaces: %o', (route) => {
    expect(isSupportExcludedRoute(route)).toBe(true)
  })

  it.each([
    { path: '/forms/example/edit' },
    { path: '/forms/example/edit/' },
    { name: 'forms-slug-edit___he', path: '/custom-editor-path' },
    { path: '/redirect/checkout' },
    { name: 'redirect-checkout___he', path: '/redirect/checkout' },
  ])('hides the floating launcher in the form editor and at checkout: %o', (route) => {
    expect(isSupportLauncherHiddenRoute(route)).toBe(true)
    expect(isSupportExcludedRoute(route)).toBe(false)
  })

  it.each([
    { path: '/home' }, { path: '/forms/example/show' }, { path: '/forms/create' },
    { path: '/studios' }, { name: 'studios-x', path: '/studios/x' },
    { path: '/reviews' }, { path: '/reviewer' },
  ])('keeps the floating launcher outside the form editor: %o', (route) => {
    expect(isSupportLauncherHiddenRoute(route)).toBe(false)
  })

  it.each([
    { name: 'studio', path: '/studio' },
    { name: 'studio___he', path: '/studio/' },
    { name: 'studio-runs-id', path: '/studio/runs/run-1' },
    { path: '/studio/documents/doc-1' },
  ])('hides the floating launcher in the document studio, whose side column sits in its corner: %o', (route) => {
    expect(isSupportLauncherHiddenRoute(route)).toBe(true)
    expect(isSupportExcludedRoute(route)).toBe(false)
  })

  it.each([
    { name: 'review', path: '/review' },
    { name: 'review___he', path: '/review/' },
    { name: 'review-id', path: '/review/0c8f-uuid' },
    { path: '/review/0c8f-uuid' },
  ])('hides the floating launcher on the proposal checker, whose table and queue reach its corner: %o', (route) => {
    expect(isSupportLauncherHiddenRoute(route)).toBe(true)
    expect(isSupportExcludedRoute(route)).toBe(false)
  })

  it.each([
    { name: 'register', path: '/register' },
    { name: 'login___he', path: '/login' },
    { path: '/register/' },
    { name: 'password-email', path: '/password/email' },
    { path: '/password/reset/private-token' },
    { name: 'oauth-provider-callback', path: '/oauth/apple/callback' },
    { path: '/auth/acme/callback' },
    { name: 'onboarding-phone', path: '/onboarding/phone' },
  ])('hides the floating launcher on the sign-in pages, which link help from their footer: %o', (route) => {
    expect(isSupportLauncherHiddenRoute(route)).toBe(true)
    expect(isSupportExcludedRoute(route)).toBe(false)
  })

  it('encodes email subjects and messages without introducing query parameters', () => {
    const message = 'Hello & thanks?\nLine two + an idea'
    const href = supportMailto('mailto:support@example.test', 'Help & feedback', message)
    const url = new URL(href)
    expect(url.searchParams.get('subject')).toBe('Help & feedback')
    expect(url.searchParams.get('body')).toBe(message)
    expect([...url.searchParams.keys()]).toEqual(['subject', 'body'])
    expect(href).not.toContain('+')
  })

  it('provides matching localized copy for every contact topic', () => {
    expect(Object.keys(he.support).sort()).toEqual(Object.keys(en.support).sort())
    expect(Object.keys(he.support.topics)).toEqual(SUPPORT_TOPICS)
    expect(Object.keys(en.support.topics)).toEqual(SUPPORT_TOPICS)
  })
})
