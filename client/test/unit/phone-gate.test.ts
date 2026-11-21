import { describe, expect, it } from 'vitest'
import { isImpersonatedSession, phoneGateRedirect } from '../../lib/auth/phone-gate.js'

/**
 * The decision behind the phone step: who is held, where they are sent, and
 * who is never held. Kept apart from the middleware so the rule can be read
 * and tested without a router.
 */
describe('phoneGateRedirect', () => {
  const held = { needs_phone: true }

  it('sends a held account to the phone step with the page it asked for', () => {
    expect(phoneGateRedirect({ to: { name: 'home', fullPath: '/home' }, user: held }))
      .toEqual({ name: 'onboarding-phone', query: { next: '/home' } })
  })

  it.each([
    ['the step itself', { to: { name: 'onboarding-phone', fullPath: '/onboarding/phone' }, user: held }],
    ['an account that gave its number', { to: { name: 'home', fullPath: '/home' }, user: { needs_phone: false } }],
    ['a truthy but not true flag', { to: { name: 'home', fullPath: '/home' }, user: { needs_phone: 'yes' } }],
    ['impersonation', { to: { name: 'home', fullPath: '/home' }, user: held, impersonating: true }],
    ['local actor mode', { to: { name: 'home', fullPath: '/home' }, user: held, localActor: true }],
  ])('lets %s through', (_case, input) => {
    expect(phoneGateRedirect(input)).toBeNull()
  })
})

describe('isImpersonatedSession', () => {
  it.each([
    [{ adminToken: 'admin' }, true],
    [{ claims: { admin_impersonating: true } }, true],
    [{ claims: { impersonating: true } }, true],
    [{ claims: { impersonator_id: 3 } }, true],
    [{ claims: { sub: 7 } }, false],
    [{}, false],
  ])('reads %j as %s', (session, expected) => {
    expect(isImpersonatedSession(session)).toBe(expected)
  })
})
