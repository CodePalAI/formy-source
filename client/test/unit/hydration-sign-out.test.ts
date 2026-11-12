import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The report of a signed-in owner sent to sign in while a server-rendered page
 * hydrated: when it fires, and that it carries cookie names, never values.
 */
const sentry = vi.hoisted(() => {
  const scope = {
    setFingerprint: vi.fn(),
    setLevel: vi.fn(),
    setTag: vi.fn(),
    setContext: vi.fn(),
  }
  return {
    scope,
    client: { value: {} as unknown },
    captureException: vi.fn(),
  }
})

vi.mock('@sentry/nuxt', () => ({
  getClient: () => sentry.client.value,
  withScope: (callback: (scope: typeof sentry.scope) => void) => callback(sentry.scope),
  captureException: sentry.captureException,
}))

import { describeCookies, isHydrationSignOut, reportHydrationSignOut } from '~/lib/auth/hydration-sign-out.js'

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjd9.c2VjcmV0LXNpZ25hdHVyZQ'
const COOKIES = `currentWorkspace=1; opnform_token=; intended_url=%2Fforms%2Fa%2Fshow%2Fbatch-fill; token=${JWT}; opnform_token=${JWT}; _ga=GA1.2.3`

afterEach(() => {
  vi.clearAllMocks()
  sentry.client.value = {}
})

describe('hydration sign-out report', () => {
  it('fires only while hydrating a page the server rendered with a signed-in user', () => {
    const user = { id: 7 }
    expect(isHydrationSignOut({ isHydrating: true, serverRendered: true, serverUser: user })).toBe(true)
    expect(isHydrationSignOut({ isHydrating: false, serverRendered: true, serverUser: user })).toBe(false)
    expect(isHydrationSignOut({ isHydrating: true, serverRendered: false, serverUser: user })).toBe(false)
    expect(isHydrationSignOut({ isHydrating: true, serverRendered: true, serverUser: undefined })).toBe(false)
  })

  it('lists cookie names in order with duplicates, and only whether each auth cookie was empty or set', () => {
    expect(describeCookies(COOKIES)).toEqual({
      cookie_names: ['currentWorkspace', 'opnform_token', 'intended_url', 'token', 'opnform_token', '_ga'],
      auth_cookies: {
        opnform_token: ['empty', 'set'],
        token: ['set'],
        opnform_admin_token: [],
        admin_token: [],
      },
    })
    expect(describeCookies('')).toEqual({
      cookie_names: [],
      auth_cookies: { opnform_token: [], token: [], opnform_admin_token: [], admin_token: [] },
    })
  })

  it('sends one named issue with the route and cookie names, and no cookie value', async () => {
    await reportHydrationSignOut({ route: 'forms-slug-show-batch-fill', cookieString: COOKIES, embedded: false })

    expect(sentry.captureException).toHaveBeenCalledTimes(1)
    const error = sentry.captureException.mock.calls[0][0] as Error
    expect(error.name).toBe('HydrationSignOut')
    expect(error.message).toContain('forms-slug-show-batch-fill')
    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith(['hydration-sign-out'])

    const sent = JSON.stringify([sentry.scope.setContext.mock.calls, sentry.scope.setTag.mock.calls, error.message])
    expect(sent).toContain('opnform_token')
    expect(sent).not.toContain(JWT)
    expect(sent).not.toContain('GA1.2.3')
    expect(sent).not.toContain('batch-fill%2F')
    expect(sent).not.toContain('%2Fforms')
  })

  it('stays silent and never throws when Sentry is not running', async () => {
    sentry.client.value = undefined
    await expect(reportHydrationSignOut({ route: 'x', cookieString: COOKIES })).resolves.toBeUndefined()
    expect(sentry.captureException).not.toHaveBeenCalled()
  })
})
